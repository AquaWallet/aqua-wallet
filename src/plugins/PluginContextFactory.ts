import { AppState } from 'react-native';
import { appService } from '../services/appService';
import { walletService } from '../services/wallet/WalletService';
import { swapService } from '../services/swap/SwapService';
import { addressValidatorService } from '../services/address/AddressValidatorService';
import { utilsService } from '../services/utils/UtilsService';
import { exchangeRateService } from '../services/price/ExchangeRateService';
import { walletSettingsService } from '../services/settings';
import {
  databaseService,
  buildUpsert,
  makeQuerySubscribable,
  SQL_IDENTIFIER,
  type SqlParam,
} from '../services/database';
import { SwapProviderError, SwapProviderErrorCode } from '../services/swap/errors';
import { SwapFlowState } from '../services/swap/types';
import { Asset, AssetId } from '../services/wallet/types';
import { logger } from '../utils/logger';
import { type PluginHostContext, type PluginQueryOptions } from './PluginContext';

import { classifyPaymentQuoteError } from './classifyPaymentQuoteError';

const LOG_TAG = 'PluginContextFactory';

const lbtcAsset = Asset.fromId(AssetId.LBTC);
const btcAsset = Asset.fromId(AssetId.BTC);
const lightningAsset = Asset.fromId(AssetId.LIGHTNING);

/** Build `WHERE col = ? AND …` from equality filters; validates column identifiers. */
function buildPluginWhere(where: Record<string, SqlParam> | undefined): {
  sql: string;
  params: SqlParam[];
} {
  const cols = where ? Object.keys(where) : [];
  for (const col of cols) {
    if (!SQL_IDENTIFIER.test(col)) throw new Error(`[PluginDatabase] Invalid column name: ${col}`);
  }
  return {
    sql: cols.length ? ` WHERE ${cols.map(c => `${c} = ?`).join(' AND ')}` : '',
    params: cols.map(c => where![c]),
  };
}

function buildPluginSelect(
  table: string,
  options: PluginQueryOptions | undefined,
): { sql: string; params: SqlParam[] } {
  const where = buildPluginWhere(options?.where);
  let sql = `SELECT * FROM ${table}${where.sql}`;
  const params: SqlParam[] = [...where.params];
  if (options?.orderBy) {
    if (!SQL_IDENTIFIER.test(options.orderBy.column)) {
      throw new Error(`[PluginDatabase] Invalid orderBy column: ${options.orderBy.column}`);
    }
    sql += ` ORDER BY ${options.orderBy.column} ${
      options.orderBy.direction === 'DESC' ? 'DESC' : 'ASC'
    }`;
  }
  if (options?.limit != null) {
    sql += ' LIMIT ?';
    params.push(Number(options.limit));
  }
  return { sql, params };
}

export function createPluginContext(): PluginHostContext {
  return {
    wallet: {
      getCurrent() {
        const w = appService.getCurrentWallet();
        return w ? { id: w.id } : null;
      },
      subscribe(listener) {
        return appService.subscribe(({ currentWallet }) => {
          listener(currentWallet ? { id: currentWallet.id } : null);
        });
      },
    },

    payments: {
      decodeLightningInvoice(payreq) {
        try {
          const result = addressValidatorService.validateLightningInvoice(payreq);
          if (!result || !result.isValid) return null;
          return {
            payreq,
            amount: result.amount ?? null,
            description: result.description ?? null,
            expiresAt: result.expiryDate ?? null,
          };
        } catch {
          return null;
        }
      },

      async getSwapQuote(payreq, retrySwapId) {
        try {
          const decoded = addressValidatorService.validateLightningInvoice(payreq);
          if (!decoded?.amount) throw new Error('Invoice has no amount.');
          const quote = await swapService.getQuote({
            sendAsset: lbtcAsset,
            receiveAsset: lightningAsset,
            sendAmount: decoded.amount,
          });
          const boltzFees = quote.serviceFee + quote.networkFee;
          // Also catches dust/insufficient funds before the user taps Pay.
          const { lockupAmount, lockupTxFee } = await swapService.estimateLightningPayment(
            decoded.amount + boltzFees,
            retrySwapId ? { invoice: payreq, swapId: retrySwapId } : undefined,
          );

          return {
            totalCost: lockupAmount + lockupTxFee,
            fees: lockupAmount + lockupTxFee - decoded.amount,
          };
        } catch (error) {
          throw classifyPaymentQuoteError(error);
        }
      },

      async payLightningInvoice(payreq, confirmedAmount, confirmedTotal, retrySwapId) {
        const decoded = addressValidatorService.validateLightningInvoice(payreq);
        if (!decoded?.amount) {
          return {
            status: 'failed',
            dispatched: false,
            errorMessage: 'Invalid or amount-less invoice.',
          };
        }
        if (decoded.amount !== confirmedAmount) {
          logger.error(LOG_TAG, 'Amount mismatch — payment aborted', {
            decoded: decoded.amount,
            confirmed: confirmedAmount,
          });
          return {
            status: 'failed',
            dispatched: false,
            errorMessage: 'Amount mismatch — payment aborted.',
          };
        }
        if (!Number.isSafeInteger(confirmedTotal) || confirmedTotal < confirmedAmount) {
          return { status: 'failed', dispatched: false, failureReason: 'priceChanged' };
        }
        let dispatched = false;
        try {
          const quote = await swapService.getQuote({
            sendAsset: lbtcAsset,
            receiveAsset: lightningAsset,
            sendAmount: confirmedAmount,
          });
          quote.providerData = {
            ...quote.providerData,
            invoice: payreq,
            maxTotal: confirmedTotal,
            retrySwapId,
          };
          const order = await swapService.createOrder(quote);
          dispatched = true;
          const executed = await swapService.executeSwap(order.id);
          if (executed.status === SwapFlowState.FAILED) {
            return {
              status: 'failed',
              dispatched: executed.paymentDispatched ?? dispatched,
              errorMessage: executed.errorMessage,
              retrySwapId:
                executed.paymentDispatched === false ? executed.serviceOrderId : undefined,
              failureReason: executed.paymentNeedsNewInvoice
                ? 'newInvoiceRequired'
                : executed.error instanceof SwapProviderError &&
                  executed.error.code === SwapProviderErrorCode.SWAP_ORDER_MISMATCH
                ? 'priceChanged'
                : undefined,
            };
          }
          return { status: 'success' };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return { status: 'failed', dispatched, errorMessage: message };
        }
      },
    },

    balances: {
      getLbtcBalance() {
        return walletService.getBalance(AssetId.LBTC)?.spendable ?? 0;
      },
    },

    format: {
      cryptoSats(satoshis) {
        const settings = walletSettingsService.getCurrentSettings();
        return utilsService.format.crypto(
          satoshis,
          btcAsset,
          settings.displayUnit,
          settings.referenceCurrency,
        );
      },
      fiat(amount) {
        const settings = walletSettingsService.getCurrentSettings();
        return utilsService.format.fiat(amount, settings.referenceCurrency);
      },
      satoshisToFiat(satoshis) {
        try {
          return exchangeRateService.satoshiToFiat(satoshis) ?? null;
        } catch {
          return null;
        }
      },
    },

    events: {
      onAppForeground(handler) {
        const subscription = AppState.addEventListener('change', state => {
          if (state === 'active') handler();
        });
        return () => subscription.remove();
      },
    },

    // Unscoped handle; `PluginRegistry.scopeContext` restricts `table` to the
    // plugin's own tables. Statements are built from `table` + structured
    // options, so a plugin can't express access to another table.
    database: {
      select(table, options) {
        const { sql, params } = buildPluginSelect(table, options);
        return databaseService.query(sql, params);
      },
      upsert(table, cols, keyColumns) {
        // Validate column identifiers (like select/remove do) so a bad name is a
        // clear error, not a raw SQLite throw. Values stay parameterized.
        for (const col of [...Object.keys(cols), ...keyColumns]) {
          if (!SQL_IDENTIFIER.test(col)) {
            throw new Error(`[PluginDatabase] Invalid column name: ${col}`);
          }
        }
        // Every key column must be provided: an omitted key is stored NULL, and
        // SQLite UNIQUE treats NULLs as distinct — ON CONFLICT would never match
        // and each "upsert" would silently insert another row.
        for (const key of keyColumns) {
          if (!(key in cols)) {
            throw new Error(`[PluginDatabase] upsert() is missing a value for key column: ${key}`);
          }
        }
        const { sql, params } = buildUpsert(table, cols, keyColumns, Date.now());
        return databaseService.mutate([table], async tx => {
          tx.execute(sql, params);
        });
      },
      remove(table, where) {
        const w = buildPluginWhere(where);
        if (!w.sql) throw new Error('[PluginDatabase] remove() requires at least one filter.');
        return databaseService.mutate([table], async tx => {
          tx.execute(`DELETE FROM ${table}${w.sql}`, w.params);
        });
      },
      observe(table, transform, options) {
        return makeQuerySubscribable([table], async () => {
          try {
            const { sql, params } = buildPluginSelect(table, options);
            return transform(await databaseService.query(sql, params));
          } catch (error) {
            // Self-catch so subscribers get an empty result instead of hanging
            // (the emitter has no error channel — see M8).
            logger.error(LOG_TAG, `[PluginDatabase] observe(${table}) failed`, error);
            return transform([]);
          }
        });
      },
    },
  };
}
