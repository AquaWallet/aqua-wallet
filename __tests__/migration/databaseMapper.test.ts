import { readFileSync } from 'fs';
import { join } from 'path';

import { parseDatabaseExport } from '../../src/services/migration/mappers/databaseExport';
import {
  lightningSwapsNeedingSecrets,
  mapDatabaseExport,
} from '../../src/services/migration/mappers/databaseMapper';
import type {
  DatabaseMapperContext,
  FlutterDatabaseExport,
} from '../../src/services/migration/types';
import { LnSwapKind } from '../../src/services/swap/lightning/LnSwapTypes';
import { ServiceFeeType, SwapOrderStatus, SwapType } from '../../src/services/swap/types';
import { TransactionMetadataType } from '../../src/services/transactions/types';
import { AssetId, AssetLiquidId } from '../../src/services/wallet/types';

const W1 = '73c5da0a';
const W2 = 'b8688df1';
const US = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const T0 = Date.parse('2026-09-24T08:36:30.173Z');
const EXPORTED_AT = Date.parse('2026-09-24T09:51:49.509Z');
const IMPORTED_AT = Date.parse('2026-10-06T12:00:00.000Z');
/** The BOLT11 specification's 2500u test vector: 250 000 sats. */
const INVOICE =
  'lnbc2500u1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpuaztrnwngzn3kdzw5hydlzf03qdgm2hdq27cqv3agm2awhz5se903vruatfhq77w3ls4evs3ch9zw97j25emudupq63nyw24cg27h2rspfj9srp';
const hash = (n: number): string => n.toString(16).padStart(64, '0');

const exportOf = (
  collections: Partial<FlutterDatabaseExport['collections']>,
): FlutterDatabaseExport => ({
  version: 1,
  exportedAt: EXPORTED_AT,
  collections: { transactions: [], swapOrders: [], boltzSwaps: [], pegOrders: [], ...collections },
});

const context = (over: Partial<DatabaseMapperContext> = {}): DatabaseMapperContext => ({
  fallbackWalletId: W1,
  boltzIdsWithSecrets: new Set(['swapLn1']),
  importedAt: IMPORTED_AT,
  ...over,
});

/** Every property present, as Isar exports a transaction. */
const txRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  assetId: null,
  blindingData: null,
  currencyAtExecution: null,
  estimatedFee: null,
  exchangeRateAtExecution: null,
  feeAssetId: null,
  ghostTxnAmount: null,
  ghostTxnCreatedAt: null,
  ghostTxnFee: null,
  ghostTxnSideswapDeliverAmount: null,
  id: 1,
  isGhost: false,
  note: null,
  receiveAddress: null,
  serviceAddress: null,
  serviceOrderId: null,
  swapServiceSource: null,
  txhash: hash(1),
  type: null,
  walletId: W1,
  ...over,
});

/** Shaped like flutter_m06's SideShift order: L-USDt by hex id to Tron USDt, a flat USD fee, unpaid. */
const crossChainRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  createdAt: T0 * US,
  depositAddress: 'lq1-deposit',
  depositAmount: '31.67337033',
  depositCoinNetworkFee: '0',
  depositExtraId: null,
  expiresAt: (T0 + 15 * 60_000) * US,
  fromAsset: AssetLiquidId.USDt,
  id: 1,
  onchainTxHash: null,
  orderId: 'shift-1',
  serviceFeeCurrency: 'usd',
  serviceFeeType: 'flatFee',
  serviceFeeValue: '2.67337033',
  serviceType: 'sideshift',
  settleAddress: 'T-settle',
  settleAmount: '29',
  settleCoinNetworkFee: '0',
  settleExtraId: null,
  status: 'waiting',
  toAsset: 'trx-usdt',
  type: 'fixed',
  updatedAt: (T0 - 5_900) * US,
  walletId: W2,
  ...over,
});

/** Shaped like flutter_m05's swap: a submarine send frozen with its lockup on chain. */
const lightningRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  blindingKey: 'b'.repeat(64),
  boltzId: 'swapLn1',
  boltzUrl: 'https://indra.test/v2',
  claimTxId: null,
  createdAt: T0 * US,
  electrumUrl: 'electrum.test:50002',
  fundingAddrs: 'lq1p-lockup',
  hashlock: 'c'.repeat(40),
  id: 1,
  invoice: INVOICE,
  kind: 'submarine',
  lastKnownStatus: 'invoicePending',
  locktime: 4122230,
  network: 'liquid',
  onchainSubmarineTxId: hash(9),
  outAddress: null,
  outAmount: 250570,
  receiverPubkey: `02${'d'.repeat(64)}`,
  redeemScript: null,
  referralId: 'AQUA',
  refundTxId: null,
  scriptAddress: 'lq1p-lockup',
  senderPubkey: `03${'e'.repeat(64)}`,
  version: 'v2',
  walletId: W2,
  ...over,
});

/** Shaped like flutter_m06's peg-in: opened, then never refreshed by Flutter. */
const pegRow = (
  over: Record<string, unknown> = {},
  status: Record<string, unknown> = {},
): Record<string, unknown> => ({
  amount: 0,
  createdAt: T0 * US,
  depositAddress: 'bc1p-peg',
  id: 1,
  isPegIn: true,
  orderId: 'peg-1',
  receiveAddress: 'VJL-receive',
  statusJson: JSON.stringify({
    addr: 'bc1p-peg',
    addr_recv: 'VJL-receive',
    created_at: T0,
    expires_at: 0,
    list: [],
    order_id: 'peg-1',
    peg_in: true,
    ...status,
  }),
  txhash: null,
  walletId: W2,
  ...over,
});

describe('mapDatabaseExport', () => {
  describe('cross-chain orders', () => {
    it('maps the order flutter_m06 holds into smallest units, open for its provider to settle', () => {
      const plan = mapDatabaseExport(exportOf({ swapOrders: [crossChainRow()] }), context());

      expect(plan.swapOrders).toEqual([
        {
          orderId: 'shift-1',
          walletId: W2,
          fromAsset: AssetId.USDT_LIQUID,
          toAsset: AssetId.USDT_TRX,
          depositAddress: 'lq1-deposit',
          settleAddress: 'T-settle',
          depositAmount: '3167337033',
          settleAmount: '2900000000',
          depositNetworkFee: '0',
          settleNetworkFee: '0',
          serviceFeeType: ServiceFeeType.FLAT,
          serviceFeeValue: '2.67337033',
          status: SwapOrderStatus.WAITING,
          serviceType: 'sideshift',
          swapType: SwapType.CROSS_CHAIN_SWAP,
          orderType: 'fixed',
          createdAt: T0,
          updatedAt: T0 - 5_900,
        },
      ]);
      expect(plan.counts.crossChainSwaps).toBe(1);
      expect(plan.warnings).toEqual(['serviceFeeUsd:shift-1']);
    });

    it('keeps the expiry of a finished order, asks again about an unknown status, and invalidates one Flutter never had', () => {
      const plan = mapDatabaseExport(
        exportOf({
          swapOrders: [
            crossChainRow({ orderId: 'done', status: 'completed' }),
            crossChainRow({ orderId: 'lost', status: 'unknown' }),
            crossChainRow({ orderId: 'odd', status: 'teleported' }),
          ],
        }),
        context(),
      );

      const byId = Object.fromEntries(plan.swapOrders.map(order => [order.orderId, order]));
      expect(byId.done).toMatchObject({
        status: SwapOrderStatus.COMPLETED,
        expiresAt: new Date(T0 + 15 * 60_000),
      });
      expect(byId.lost.status).toBe(SwapOrderStatus.WAITING);
      expect(byId.lost.expiresAt).toBeUndefined();
      expect(byId.odd.status).toBe(SwapOrderStatus.INVALID);
      expect(plan.warnings).toContain('orderStatusUnknown:odd');
      expect(plan.warnings).not.toContain('orderStatusUnknown:lost');
    });
  });

  describe('Lightning swaps', () => {
    it('imports a pending swap whose secrets came over, in the shape aqua-neo restores it from', () => {
      const plan = mapDatabaseExport(exportOf({ boltzSwaps: [lightningRow()] }), context());

      expect(plan.swapOrders).toHaveLength(1);
      const [order] = plan.swapOrders;
      expect(order).toMatchObject({
        orderId: 'swapLn1',
        walletId: W2,
        fromAsset: AssetId.LBTC,
        toAsset: AssetId.LIGHTNING,
        depositAddress: 'lq1p-lockup',
        settleAddress: INVOICE,
        depositAmount: '250570',
        settleAmount: '250000',
        serviceFeeType: ServiceFeeType.PERCENTAGE,
        serviceFeeValue: '0.1',
        status: SwapOrderStatus.PROCESSING,
        serviceType: 'boltz',
        swapType: SwapType.LIGHTNING_SWAP,
        orderType: 'fixed',
        invoice: INVOICE,
        htlcLocktime: 4122230,
        lnApiUrl: 'https://indra.test/v2',
        lnProviderName: 'Indra',
        onchainTxHash: hash(9),
        createdAt: T0,
      });
      expect(order.expiresAt).toBeUndefined();
      expect(order.refundAddress).toBeUndefined();
      expect(order.lnSwapKeyIndex).toBeUndefined();
      expect(JSON.parse(order.boltzSwapScript ?? '')).toEqual({
        swap_type: 'Submarine',
        funding_addrs: 'lq1p-lockup',
        hashlock: 'c'.repeat(40),
        receiver_pubkey: `02${'d'.repeat(64)}`,
        locktime: 4122230,
        sender_pubkey: `03${'e'.repeat(64)}`,
        blinding_key: 'b'.repeat(64),
        side: null,
      });
    });

    it('names the provider from the stored host: Boltz for its hosts or no URL, Indra otherwise', () => {
      const plan = mapDatabaseExport(
        exportOf({
          boltzSwaps: [
            lightningRow({ boltzId: 'api', boltzUrl: 'https://api.boltz.exchange/v2' }),
            lightningRow({ boltzId: 'apex', boltzUrl: 'https://boltz.exchange/api' }),
            lightningRow({ boltzId: 'path', boltzUrl: 'https://indra.test/boltz.exchange/v2' }),
            lightningRow({ boltzId: 'none', boltzUrl: null }),
          ],
        }),
        context({ boltzIdsWithSecrets: new Set(['api', 'apex', 'path', 'none']) }),
      );

      expect(plan.swapOrders.map(order => [order.orderId, order.lnProviderName])).toEqual([
        ['api', 'Boltz'],
        ['apex', 'Boltz'],
        ['path', 'Indra'],
        ['none', 'Boltz'],
      ]);
    });

    it('skips a pending Lightning swap without its secrets, but keeps a finished one as history', () => {
      const plan = mapDatabaseExport(
        exportOf({
          boltzSwaps: [
            lightningRow(),
            lightningRow({ boltzId: 'swapLn2', lastKnownStatus: 'transactionClaimed' }),
          ],
        }),
        context({ boltzIdsWithSecrets: new Set() }),
      );

      expect(plan.swapOrders.map(order => [order.orderId, order.status])).toEqual([
        ['swapLn2', SwapOrderStatus.COMPLETED],
      ]);
      expect(plan.rows).toContainEqual({
        collection: 'boltzSwaps',
        id: 'swapLn1',
        outcome: 'boltzNoSecrets',
      });
      expect(plan.warnings).toContain('boltzNoSecrets:swapLn1');
    });

    it('skips a refundable Lightning swap without its secrets, and imports it with them', () => {
      const boltzSwaps = [
        lightningRow({ boltzId: 'failed', lastKnownStatus: 'invoiceFailedToPay' }),
        lightningRow({
          boltzId: 'expired',
          lastKnownStatus: 'swapExpired',
          onchainSubmarineTxId: hash(10),
        }),
      ];

      const without = mapDatabaseExport(
        exportOf({ boltzSwaps }),
        context({ boltzIdsWithSecrets: new Set() }),
      );
      expect(without.swapOrders).toEqual([]);
      expect(without.rows.map(row => [row.id, row.outcome])).toEqual([
        ['failed', 'boltzNoSecrets'],
        ['expired', 'boltzNoSecrets'],
      ]);

      const withSecrets = mapDatabaseExport(
        exportOf({ boltzSwaps }),
        context({ boltzIdsWithSecrets: new Set(['failed', 'expired']) }),
      );
      expect(withSecrets.swapOrders.map(order => [order.orderId, order.status])).toEqual([
        ['failed', SwapOrderStatus.FAILED],
        ['expired', SwapOrderStatus.EXPIRED],
      ]);
    });

    it('imports a swap Flutter refunded or claimed as settled, whatever status it stored after', () => {
      const plan = mapDatabaseExport(
        exportOf({
          boltzSwaps: [
            lightningRow({
              boltzId: 'refunded',
              lastKnownStatus: 'invoiceFailedToPay',
              refundTxId: hash(11),
            }),
            lightningRow({
              boltzId: 'claimed',
              kind: 'reverse',
              lastKnownStatus: 'transactionMempool',
              claimTxId: hash(12),
              onchainSubmarineTxId: null,
            }),
          ],
        }),
        context({ boltzIdsWithSecrets: new Set() }),
      );

      expect(plan.swapOrders.map(order => [order.orderId, order.status])).toEqual([
        ['refunded', SwapOrderStatus.REFUNDED],
        ['claimed', SwapOrderStatus.COMPLETED],
      ]);
      expect(plan.warnings).not.toContain('boltzNoSecrets:refunded');
    });

    it('treats a submarine swap whose lockup went out as in progress, whatever Flutter last stored', () => {
      const plan = mapDatabaseExport(
        exportOf({
          boltzSwaps: [
            lightningRow({ lastKnownStatus: 'invoiceSet' }),
            lightningRow({
              boltzId: 'swapLn2',
              kind: 'reverse',
              lastKnownStatus: 'created',
              onchainSubmarineTxId: null,
            }),
          ],
        }),
        context({ boltzIdsWithSecrets: new Set(['swapLn1', 'swapLn2']) }),
      );

      const [funded, unpaid] = plan.swapOrders;
      expect(funded.status).toBe(SwapOrderStatus.PROCESSING);
      expect(funded.expiresAt).toBeUndefined();
      expect(unpaid.status).toBe(SwapOrderStatus.WAITING);
      expect(unpaid.expiresAt).toEqual(new Date(T0 + DAY_MS));
    });

    it('leaves a Lightning send that was never paid behind, without reading its secrets', () => {
      const unpaid = (boltzId: string, lastKnownStatus: string | null): Record<string, unknown> =>
        lightningRow({ boltzId, lastKnownStatus, onchainSubmarineTxId: null });
      const boltzSwaps = [
        unpaid('set', 'invoiceSet'),
        unpaid('new', 'created'),
        unpaid('blank', null),
        unpaid('lapsedUnpaid', 'swapExpired'),
        // The provider tried the invoice, so the lockup is on chain although Flutter never
        // recorded it: dated at the import, so the refund sweep asks about it.
        unpaid('refused', 'invoiceFailedToPay'),
        lightningRow({
          boltzId: 'lapsed',
          lastKnownStatus: 'swapExpired',
          onchainSubmarineTxId: hash(10),
        }),
      ];
      const neverPaid = ['set', 'new', 'blank', 'lapsedUnpaid'];

      const needing = lightningSwapsNeedingSecrets(exportOf({ boltzSwaps }));
      expect(needing).toEqual([
        { boltzId: 'refused', kind: LnSwapKind.SUBMARINE },
        { boltzId: 'lapsed', kind: LnSwapKind.SUBMARINE },
      ]);
      // As the migration runs it: the keychain is read only for the swaps listed.
      const plan = mapDatabaseExport(
        exportOf({ boltzSwaps }),
        context({ boltzIdsWithSecrets: new Set(needing.map(swap => swap.boltzId)) }),
      );
      expect(plan.swapOrders.map(order => [order.orderId, order.status, order.createdAt])).toEqual([
        ['refused', SwapOrderStatus.FAILED, IMPORTED_AT],
        ['lapsed', SwapOrderStatus.EXPIRED, T0],
      ]);
      expect(plan.warnings).toContain('lockupUnrecorded:refused');
      expect(plan.rows).toEqual(
        expect.arrayContaining(
          neverPaid.map(id => ({ collection: 'boltzSwaps', id, outcome: 'boltzNeverFunded' })),
        ),
      );
      expect(plan.warnings).toEqual(
        expect.arrayContaining(neverPaid.map(id => `boltzNeverFunded:${id}`)),
      );
      expect(plan.counts).toMatchObject({ lightningSwaps: 2, ordersSkipped: 4 });
    });

    it("counts a Lightning send as paid once its lockup is on the send's own transaction row", () => {
      const exported = exportOf({
        boltzSwaps: [
          lightningRow({
            boltzId: 'recorded',
            lastKnownStatus: 'invoiceSet',
            onchainSubmarineTxId: null,
          }),
          lightningRow({
            boltzId: 'unsent',
            lastKnownStatus: 'invoiceSet',
            onchainSubmarineTxId: null,
          }),
          lightningRow({
            boltzId: 'claimed',
            kind: 'reverse',
            lastKnownStatus: 'transactionClaimed',
            onchainSubmarineTxId: null,
            claimTxId: hash(14),
          }),
        ],
        transactions: [
          // Flutter writes the lockup here before it writes it on the swap row.
          txRow({ txhash: hash(11), serviceOrderId: 'recorded', type: 'boltzSwap' }),
          txRow({ txhash: '', serviceOrderId: 'unsent', type: 'boltzSwap' }),
          // A reverse swap's own row holds its claim, not a lockup.
          txRow({ txhash: hash(14), serviceOrderId: 'claimed', type: 'boltzReverseSwap' }),
        ],
      });

      expect(lightningSwapsNeedingSecrets(exported)).toEqual([
        { boltzId: 'recorded', kind: LnSwapKind.SUBMARINE },
      ]);
      const plan = mapDatabaseExport(
        exported,
        context({ boltzIdsWithSecrets: new Set(['recorded']) }),
      );
      expect(
        plan.swapOrders.map(order => [order.orderId, order.status, order.onchainTxHash]),
      ).toEqual([
        ['recorded', SwapOrderStatus.PROCESSING, hash(11)],
        ['claimed', SwapOrderStatus.COMPLETED, undefined],
      ]);
      expect(plan.rows).toContainEqual({
        collection: 'boltzSwaps',
        id: 'unsent',
        outcome: 'boltzNeverFunded',
      });
    });

    it('imports a reverse swap that ended without its secrets, but not one still in flight', () => {
      const boltzSwaps = [
        lightningRow({
          boltzId: 'lapsed',
          kind: 'reverse',
          lastKnownStatus: 'invoiceExpired',
          onchainSubmarineTxId: null,
        }),
        lightningRow({
          boltzId: 'paying',
          kind: 'reverse',
          lastKnownStatus: 'transactionMempool',
          onchainSubmarineTxId: null,
        }),
      ];

      expect(lightningSwapsNeedingSecrets(exportOf({ boltzSwaps }))).toEqual([
        { boltzId: 'paying', kind: LnSwapKind.REVERSE },
      ]);
      const plan = mapDatabaseExport(
        exportOf({ boltzSwaps }),
        context({ boltzIdsWithSecrets: new Set() }),
      );
      expect(plan.swapOrders.map(order => [order.orderId, order.status])).toEqual([
        ['lapsed', SwapOrderStatus.EXPIRED],
      ]);
      expect(plan.rows).toContainEqual({
        collection: 'boltzSwaps',
        id: 'paying',
        outcome: 'boltzNoSecrets',
      });
    });

    it('maps a reverse swap: the invoice paid in, the claim to its out address', () => {
      const plan = mapDatabaseExport(
        exportOf({
          boltzSwaps: [
            lightningRow({
              kind: 'reverse',
              lastKnownStatus: 'transactionMempool',
              onchainSubmarineTxId: null,
              outAddress: 'lq1-out',
              outAmount: 249000,
            }),
          ],
        }),
        context(),
      );

      expect(plan.swapOrders[0]).toMatchObject({
        fromAsset: AssetId.LIGHTNING,
        toAsset: AssetId.LBTC,
        depositAddress: INVOICE,
        settleAddress: 'lq1-out',
        depositAmount: '250000',
        settleAmount: '249000',
        serviceFeeValue: '0.25',
        status: SwapOrderStatus.PROCESSING,
      });
      expect(JSON.parse(plan.swapOrders[0].boltzSwapScript ?? '').swap_type).toBe('Reverse');
    });

    it('skips v0, chain, non-Liquid and malformed swaps by id', () => {
      const plan = mapDatabaseExport(
        exportOf({
          boltzSwaps: [
            lightningRow({ boltzId: 'old', version: null }),
            lightningRow({ boltzId: 'chain', kind: 'chain' }),
            lightningRow({ boltzId: 'odd', kind: 'teleport' }),
            lightningRow({ boltzId: 'onchain', network: 'bitcoin' }),
            lightningRow({ boltzId: 'broken', hashlock: null }),
            lightningRow({ boltzId: null, id: 7 }),
          ],
        }),
        context({ boltzIdsWithSecrets: new Set(['old', 'chain', 'onchain', 'broken']) }),
      );

      expect(plan.swapOrders).toEqual([]);
      expect(plan.rows.map(row => [row.id, row.outcome])).toEqual([
        ['old', 'boltzV0'],
        ['chain', 'boltzChain'],
        ['odd', 'boltzMalformed'],
        ['onchain', 'boltzNotLiquid'],
        ['broken', 'boltzMalformed'],
        ['#7', 'boltzMalformed'],
      ]);
      expect(plan.counts.ordersSkipped).toBe(6);
    });

    describe('a receive the provider settled with no claim on record', () => {
      const settledReceive = (over: Record<string, unknown> = {}): Record<string, unknown> =>
        lightningRow({
          boltzId: 'rev',
          kind: 'reverse',
          lastKnownStatus: 'invoiceSettled',
          onchainSubmarineTxId: null,
          ...over,
        });
      const orderOf = (row: Record<string, unknown>, withSecrets: boolean) => {
        const plan = mapDatabaseExport(
          exportOf({ boltzSwaps: [row] }),
          context({ boltzIdsWithSecrets: new Set(withSecrets ? ['rev'] : []) }),
        );
        return { plan, order: plan.swapOrders.find(order => order.orderId === 'rev') };
      };

      it('imports as claiming, so the chain decides and the claim can be sent', () => {
        const { order } = orderOf(settledReceive(), true);

        expect(order).toMatchObject({ status: SwapOrderStatus.CLAIMING, claimTxHash: undefined });
        expect(order?.expiresAt).toBeUndefined();
      });

      it('counts among the swaps whose secrets the import looks for', () => {
        expect(lightningSwapsNeedingSecrets(exportOf({ boltzSwaps: [settledReceive()] }))).toEqual([
          { boltzId: 'rev', kind: LnSwapKind.REVERSE },
        ]);
      });

      it('imports without its secrets and says so', () => {
        const { plan, order } = orderOf(settledReceive(), false);

        expect(order?.status).toBe(SwapOrderStatus.CLAIMING);
        expect(plan.warnings).toContain('claimWithoutSecrets:rev');
      });

      it('stays completed when Flutter recorded the claim', () => {
        const { order } = orderOf(settledReceive({ claimTxId: hash(11) }), false);

        expect(order).toMatchObject({ status: SwapOrderStatus.COMPLETED, claimTxHash: hash(11) });
      });

      it('leaves a settled send completed', () => {
        const plan = mapDatabaseExport(
          exportOf({ boltzSwaps: [lightningRow({ lastKnownStatus: 'invoiceSettled' })] }),
          context(),
        );

        expect(plan.swapOrders[0]?.status).toBe(SwapOrderStatus.COMPLETED);
      });
    });

    it('lists the unsettled v2 swaps whose import waits on their secrets', () => {
      expect(
        lightningSwapsNeedingSecrets(
          exportOf({
            boltzSwaps: [
              lightningRow(),
              lightningRow({ boltzId: 'rev', kind: 'reverse' }),
              lightningRow({ boltzId: 'done', lastKnownStatus: 'invoiceSettled' }),
              lightningRow({ boltzId: 'old', version: 'v0' }),
              lightningRow({ boltzId: 'onchain', network: 'bitcoin' }),
              'not a row',
            ],
          }),
        ),
      ).toEqual([
        { boltzId: 'swapLn1', kind: LnSwapKind.SUBMARINE },
        { boltzId: 'rev', kind: LnSwapKind.REVERSE },
      ]);
    });
  });

  describe('pegs', () => {
    it('imports the peg-in flutter_m06 holds as still open, so the poller asks SideSwap', () => {
      // flutter_m06 funded it with an ordinary send typed to the peg address.
      const plan = mapDatabaseExport(
        exportOf({
          pegOrders: [pegRow()],
          transactions: [
            txRow({
              txhash: hash(4),
              type: 'aquaSend',
              assetId: 'btc',
              receiveAddress: 'bc1p-peg',
            }),
          ],
        }),
        context(),
      );

      expect(plan.swapOrders).toEqual([
        {
          orderId: 'peg-1',
          walletId: W2,
          fromAsset: AssetId.BTC,
          toAsset: AssetId.LBTC,
          depositAddress: 'bc1p-peg',
          settleAddress: 'VJL-receive',
          depositAmount: '0',
          serviceFeeType: ServiceFeeType.PERCENTAGE,
          serviceFeeValue: '0.1',
          status: SwapOrderStatus.WAITING,
          serviceType: 'sideswap',
          swapType: SwapType.PEG_IN,
          orderType: 'variable',
          exchangeRate: '1',
          onchainTxHash: hash(4),
          pegStatusJson: {
            orderId: 'peg-1',
            pegIn: true,
            depositAddress: 'bc1p-peg',
            receiveAddress: 'VJL-receive',
            createdAt: T0,
            expiresAt: 0,
            transactions: [],
          },
          createdAt: T0,
          updatedAt: T0,
        },
      ]);
    });

    it('reads a finished peg from its status: completed, with its deposit and payout, and drops an expiry that is not a date', () => {
      const done = {
        tx_hash: hash(4),
        vout: 0,
        amount: 20000,
        status: 'Done',
        tx_state: 'Done',
        tx_state_code: 3,
        detected_confs: 2,
        total_confs: 2,
        created_at: T0,
        payout: 19970,
        payout_txid: hash(5),
      };
      const plan = mapDatabaseExport(
        exportOf({
          pegOrders: [
            pegRow({}, { list: [done], expires_at: T0 + DAY_MS }),
            pegRow(
              { orderId: 'peg-far' },
              { order_id: 'peg-far', list: [done], expires_at: 9_000_000_000_000_000 },
            ),
            pegRow(
              {
                orderId: 'peg-out',
                isPegIn: false,
                depositAddress: 'lq1-peg',
                receiveAddress: 'bc1q-receive',
              },
              { order_id: 'peg-out', peg_in: false, list: [done] },
            ),
          ],
        }),
        context(),
      );

      expect(plan.swapOrders[0]).toMatchObject({
        status: SwapOrderStatus.COMPLETED,
        onchainTxHash: hash(4),
        payoutTxHash: hash(5),
        depositAmount: '20000',
        settleAmount: '19970',
        expiresAt: new Date(T0 + DAY_MS),
      });
      expect(plan.swapOrders[1]).toMatchObject({
        orderId: 'peg-far',
        status: SwapOrderStatus.COMPLETED,
      });
      expect(plan.swapOrders[1].expiresAt).toBeUndefined();
      expect(plan.swapOrders[2]).toMatchObject({
        orderId: 'peg-out',
        fromAsset: AssetId.LBTC,
        toAsset: AssetId.BTC,
        swapType: SwapType.PEG_OUT,
        status: SwapOrderStatus.COMPLETED,
      });
    });

    it("expires a peg nobody funded: at SideSwap's own expiry, else a day after it was opened", () => {
      const plan = mapDatabaseExport(
        exportOf({
          pegOrders: [
            pegRow(
              { orderId: 'peg-quoted' },
              { order_id: 'peg-quoted', expires_at: T0 + 2 * DAY_MS },
            ),
            pegRow({ orderId: 'peg-visited' }, { order_id: 'peg-visited' }),
            // Two sends typed to its address fund it, though neither can be linked.
            pegRow(
              { orderId: 'peg-twice', depositAddress: 'bc1p-twice' },
              { order_id: 'peg-twice', addr: 'bc1p-twice' },
            ),
          ],
          transactions: [
            txRow({ txhash: hash(4), receiveAddress: 'bc1p-twice' }),
            txRow({ txhash: hash(7), receiveAddress: 'bc1p-twice' }),
          ],
        }),
        context(),
      );

      expect(plan.swapOrders.map(order => [order.orderId, order.status, order.expiresAt])).toEqual([
        ['peg-quoted', SwapOrderStatus.WAITING, new Date(T0 + 2 * DAY_MS)],
        ['peg-visited', SwapOrderStatus.WAITING, new Date(T0 + DAY_MS)],
        ['peg-twice', SwapOrderStatus.WAITING, undefined],
      ]);
      expect(plan.swapOrders[2].onchainTxHash).toBeUndefined();
    });

    it("keeps an open peg funded by Flutter's own record of its deposit from expiring", () => {
      const plan = mapDatabaseExport(
        exportOf({
          pegOrders: [
            pegRow({ orderId: 'peg-row' }, { order_id: 'peg-row' }),
            pegRow({ orderId: 'peg-hash', txhash: hash(13) }, { order_id: 'peg-hash' }),
            pegRow({ orderId: 'peg-rows' }, { order_id: 'peg-rows' }),
          ],
          // Flutter writes the deposit on the peg's own transaction row before its status has it.
          transactions: [
            txRow({ txhash: hash(12), serviceOrderId: 'peg-row' }),
            txRow({ txhash: hash(15), serviceOrderId: 'peg-rows' }),
            txRow({ txhash: hash(16), serviceOrderId: 'peg-rows' }),
          ],
        }),
        context(),
      );

      expect(
        plan.swapOrders.map(order => [order.orderId, order.expiresAt, order.onchainTxHash]),
      ).toEqual([
        ['peg-row', undefined, hash(12)],
        ['peg-hash', undefined, hash(13)],
        ['peg-rows', undefined, undefined],
      ]);
    });

    it('links a peg Flutter never linked to the one send it made to the deposit address', () => {
      const linked = mapDatabaseExport(
        exportOf({
          pegOrders: [pegRow()],
          transactions: [
            txRow({
              txhash: hash(4),
              type: 'aquaSend',
              assetId: 'btc',
              receiveAddress: 'bc1p-peg',
            }),
          ],
        }),
        context(),
      );
      expect(linked.swapOrders[0].onchainTxHash).toBe(hash(4));
      expect(linked.swapOrders[0].expiresAt).toBeUndefined();

      const ambiguous = mapDatabaseExport(
        exportOf({
          pegOrders: [pegRow()],
          transactions: [
            txRow({ txhash: hash(4), receiveAddress: 'bc1p-peg' }),
            txRow({ txhash: hash(7), receiveAddress: 'bc1p-peg' }),
          ],
        }),
        context(),
      );
      expect(ambiguous.swapOrders[0].onchainTxHash).toBeUndefined();
    });

    it('imports a peg whose status is not JSON as open, with a warning', () => {
      const plan = mapDatabaseExport(
        exportOf({ pegOrders: [pegRow({ statusJson: '{"addr":' })] }),
        context(),
      );

      expect(plan.swapOrders[0]).toMatchObject({
        status: SwapOrderStatus.WAITING,
        depositAddress: 'bc1p-peg',
        settleAddress: 'VJL-receive',
      });
      expect(plan.warnings).toContain('pegStatusMalformed:peg-1');
    });
  });

  describe('transactions', () => {
    it('keeps notes, the address as typed, a rate with its currency and valid blinding data', () => {
      const blinding = '100000000,ce09,aa01,bb02,445938,6f02,cc03,dd04';
      const plan = mapDatabaseExport(
        exportOf({
          transactions: [
            txRow({ id: 1, txhash: hash(1), note: 'note-lbtc-recv' }),
            txRow({
              id: 4,
              txhash: hash(4),
              type: 'aquaSend',
              assetId: 'btc',
              feeAssetId: 'btc',
              estimatedFee: 459,
              receiveAddress: 'bc1p-peg',
              currencyAtExecution: 'USD',
              exchangeRateAtExecution: 84267.05,
            }),
            txRow({
              id: 6,
              txhash: hash(6),
              type: 'aquaSend',
              feeAssetId: AssetLiquidId.USDt,
              ghostTxnFee: 7263864,
              receiveAddress: 'VJL-dest',
              blindingData: blinding,
            }),
          ],
        }),
        context(),
      );

      const common = { walletId: W1, createdAt: EXPORTED_AT, updatedAt: EXPORTED_AT };
      expect(plan.transactions).toEqual([
        {
          ...common,
          txHash: hash(1),
          assetId: AssetId.UNKNOWN,
          network: 'liquid',
          txType: TransactionMetadataType.SEND,
          note: 'note-lbtc-recv',
        },
        {
          ...common,
          txHash: hash(4),
          assetId: AssetId.BTC,
          network: 'bitcoin',
          txType: TransactionMetadataType.SEND,
          receiveAddress: 'bc1p-peg',
          fiatRateAtExecution: '84267.05',
          currencyAtExecution: 'USD',
        },
        {
          ...common,
          txHash: hash(6),
          assetId: AssetId.UNKNOWN,
          network: 'liquid',
          txType: TransactionMetadataType.SEND,
          receiveAddress: 'VJL-dest',
          blindingData: blinding,
        },
      ]);
      expect(plan.counts.transactions).toBe(3);
    });

    it('drops rows without a real hash or wallet and rows with nothing to keep', () => {
      const plan = mapDatabaseExport(
        exportOf({
          transactions: [
            txRow({ txhash: '', note: 'not broadcast yet' }),
            txRow({ txhash: hash(2), note: 'odd wallet', walletId: 'not-an-id' }),
            txRow({ txhash: hash(3), type: 'sideswapSwap', assetId: AssetLiquidId.USDt }),
            txRow({ txhash: hash(4), exchangeRateAtExecution: 83046.97, currencyAtExecution: '' }),
            txRow({ txhash: hash(6), blindingData: 'not blinding data' }),
            'not a row',
          ],
        }),
        context(),
      );

      expect(plan.transactions).toEqual([]);
      expect(plan.counts).toMatchObject({
        transactions: 0,
        txNoHash: 1,
        txNoWallet: 1,
        txMalformed: 1,
        txNothingToKeep: 3,
        txBlindingMalformed: 1,
        txRateCurrencyMissing: 1,
      });
    });

    it('imports a send Flutter still showed as pending, with its note', () => {
      const plan = mapDatabaseExport(
        exportOf({
          transactions: [
            txRow({
              id: 5,
              txhash: hash(5),
              type: 'aquaSend',
              isGhost: true,
              note: 'rent',
              receiveAddress: 'VJL-dest',
            }),
            txRow({ id: 6, txhash: hash(6), isGhost: true, note: 'first' }),
            txRow({ id: 7, txhash: hash(6), isGhost: false, note: 'second' }),
          ],
        }),
        context(),
      );

      expect(plan.transactions).toEqual([
        expect.objectContaining({ txHash: hash(5), note: 'rent', receiveAddress: 'VJL-dest' }),
        expect.objectContaining({ txHash: hash(6), note: 'first' }),
      ]);
      expect(plan.counts).toMatchObject({ txFlutterPending: 2, txMerged: 1, txNoteConflict: 1 });
    });

    it('keeps a rate with a currency aqua-neo cannot show yet, and counts it', () => {
      const plan = mapDatabaseExport(
        exportOf({
          transactions: [
            txRow({
              txhash: hash(5),
              exchangeRateAtExecution: 83046.97,
              currencyAtExecution: 'XYZ',
            }),
          ],
        }),
        context(),
      );

      expect(plan.transactions).toEqual([
        expect.objectContaining({ fiatRateAtExecution: '83046.97', currencyAtExecution: 'XYZ' }),
      ]);
      expect(plan.counts.txRateCurrencyUnknown).toBe(1);
    });

    it('merges the two rows Flutter writes for one Lightning send', () => {
      const plan = mapDatabaseExport(
        exportOf({
          transactions: [
            txRow({
              id: 7,
              txhash: hash(9),
              type: 'boltzSwap',
              assetId: 'lightning',
              receiveAddress: INVOICE,
              walletId: W2,
            }),
            txRow({
              id: 8,
              txhash: hash(9),
              type: 'boltzSwap',
              assetId: 'lightning',
              exchangeRateAtExecution: 83046.97,
              currencyAtExecution: 'EUR',
              note: 'coffee',
              walletId: W2,
            }),
          ],
        }),
        context(),
      );

      expect(plan.transactions).toEqual([
        expect.objectContaining({
          txHash: hash(9),
          walletId: W2,
          assetId: AssetId.LIGHTNING,
          txType: TransactionMetadataType.SUBMARINE_SWAP,
          receiveAddress: INVOICE,
          note: 'coffee',
          fiatRateAtExecution: '83046.97',
          currencyAtExecution: 'EUR',
        }),
      ]);
      expect(plan.counts.txMerged).toBe(1);
    });

    it('sends a row with no wallet to the fallback wallet, and drops it when there is none', () => {
      const rows = [txRow({ walletId: null, note: 'from before multi-wallet' })];

      const assumed = mapDatabaseExport(exportOf({ transactions: rows }), context());
      expect(assumed.transactions).toEqual([
        expect.objectContaining({ walletId: W1, note: 'from before multi-wallet' }),
      ]);
      expect(assumed.counts.txWalletAssumed).toBe(1);

      const none = mapDatabaseExport(
        exportOf({ transactions: rows }),
        context({ fallbackWalletId: null }),
      );
      expect(none.transactions).toEqual([]);
      expect(none.counts.txNoWallet).toBe(1);
    });

    it('reads asset ids by hex, by name and by the chain name refund rows carry', () => {
      const plan = mapDatabaseExport(
        exportOf({
          transactions: [
            txRow({ txhash: hash(1), note: 'a', assetId: AssetLiquidId.LBTC }),
            txRow({ txhash: hash(2), note: 'b', assetId: 'liquid', type: 'boltzRefund' }),
            txRow({ txhash: hash(3), note: 'c', assetId: 'eth-usdt', type: 'sideshiftSwap' }),
            txRow({ txhash: hash(4), note: 'd', assetId: 'btc', type: 'moonTopUp' }),
          ],
        }),
        context(),
      );

      expect(plan.transactions.map(tx => [tx.assetId, tx.network, tx.txType])).toEqual([
        [AssetId.LBTC, 'liquid', TransactionMetadataType.SEND],
        [AssetId.LBTC, 'liquid', TransactionMetadataType.REFUND],
        [AssetId.USDT_ETH, 'liquid', TransactionMetadataType.SWAP],
        [AssetId.BTC, 'bitcoin', TransactionMetadataType.SEND],
      ]);
    });
  });

  it('reports a broken row by id and imports the rest', () => {
    const plan = mapDatabaseExport(
      exportOf({
        swapOrders: [
          crossChainRow({ orderId: 'good' }),
          crossChainRow({ orderId: 'when', createdAt: 'yesterday' }),
          crossChainRow({ orderId: 'amount', depositAmount: '1e5' }),
          crossChainRow({
            orderId: 'settle',
            settleAmount: '99999999999',
            depositCoinNetworkFee: 'n/a',
          }),
          crossChainRow({ orderId: 'asset', toAsset: 'doge' }),
          crossChainRow({ orderId: 'service', serviceType: 'fixedfloat' }),
          crossChainRow({ orderId: 'nowallet', walletId: 'xyz' }),
          crossChainRow({ orderId: null, id: 12 }),
          crossChainRow({ orderId: 'good', status: 'completed' }),
          42,
        ],
      }),
      context(),
    );

    expect(plan.swapOrders.map(order => order.orderId)).toEqual([
      'good',
      'when',
      'amount',
      'settle',
    ]);
    expect(plan.swapOrders[1].createdAt).toBe(EXPORTED_AT);
    expect(plan.swapOrders[2]).toMatchObject({ depositAmount: '0', settleAmount: '2900000000' });
    expect(plan.swapOrders[3].settleAmount).toBeUndefined();
    expect(plan.warnings.filter(code => code === 'amountUnreadable:settle')).toHaveLength(1);
    expect(plan.rows.map(row => [row.id, row.outcome])).toEqual([
      ['good', 'planned'],
      ['when', 'planned'],
      ['amount', 'planned'],
      ['settle', 'planned'],
      ['asset', 'orderAssetUnknown'],
      ['service', 'orderServiceUnknown'],
      ['nowallet', 'noWallet'],
      ['#12', 'orderMalformed'],
      ['good', 'duplicateOrder'],
      ['#?', 'orderMalformed'],
    ]);
    expect(plan.counts.ordersSkipped).toBe(6);
    expect(plan.warnings).toEqual(
      expect.arrayContaining(['amountUnreadable:amount', 'duplicateOrder:good']),
    );
  });
});

/**
 * `fixtures/aqua_db_export.isar.json` was written by Isar 3.1.0+1 itself: Flutter's
 * `IsarExportService` run over the release models (v0.5.4+275), with rows shaped like the rig's
 * flutter_m05 and flutter_m06 fixtures. Dates are Isar's microseconds (one with a sub-millisecond
 * part), nulls are nulls, both peg directions are there, and every enum reads as Isar names it.
 */
describe('an export written by Isar itself', () => {
  it('reads its dates, flags and names the way Flutter stored them', () => {
    const source = parseDatabaseExport(
      readFileSync(join(__dirname, 'fixtures', 'aqua_db_export.isar.json'), 'utf8'),
    );
    const plan = mapDatabaseExport(
      source,
      context({ fallbackWalletId: null, boltzIdsWithSecrets: new Set(['1NxrTBhd', 'Fa1LedSw']) }),
    );
    const orders = new Map(plan.swapOrders.map(order => [order.orderId, order]));

    expect(source.exportedAt).toBe(Date.parse('2026-10-05T23:09:02.437Z'));
    expect(orders.get('1NxrTBhd')).toMatchObject({
      status: SwapOrderStatus.PROCESSING,
      createdAt: Date.parse('2026-09-24T08:36:30.173Z'),
      onchainTxHash: expect.stringMatching(/^6bc04318/),
    });
    expect(orders.get('1NxrTBhd')?.expiresAt).toBeUndefined();
    expect(orders.get('Fa1LedSw')).toMatchObject({
      status: SwapOrderStatus.FAILED,
      createdAt: IMPORTED_AT,
    });
    expect(orders.get('Fa1LedSw')?.onchainTxHash).toBeUndefined();
    expect(orders.get('RvClaim1')).toMatchObject({
      status: SwapOrderStatus.COMPLETED,
      createdAt: Date.parse('2026-06-10T12:00:00.000Z'),
      claimTxHash: expect.stringMatching(/^e5c3a18f/),
    });
    expect(orders.get('639211192907e5c3a18f6d4bb8627e70')).toMatchObject({
      swapType: SwapType.PEG_IN,
      fromAsset: AssetId.BTC,
      toAsset: AssetId.LBTC,
      status: SwapOrderStatus.COMPLETED,
      createdAt: Date.parse('2026-09-24T09:10:00.000Z'),
      settleAmount: '29826',
    });
    // Flutter stored no date for this one: SideSwap's own stamp is used.
    expect(orders.get('7a01c3e2d4b2907e5c3a18f641d9f0b5')).toMatchObject({
      swapType: SwapType.PEG_OUT,
      fromAsset: AssetId.LBTC,
      toAsset: AssetId.BTC,
      status: SwapOrderStatus.WAITING,
      createdAt: Date.parse('2025-09-24T09:26:40.000Z'),
    });
    expect(orders.get('3bb11d0a3cbaf11ce90f')).toMatchObject({
      status: SwapOrderStatus.WAITING,
      createdAt: Date.parse('2026-09-24T08:36:30.173Z'),
      updatedAt: Date.parse('2026-09-24T08:36:24.273Z'),
      depositAmount: '3167337033',
    });
    // Still in progress, so asked about again: no local expiry.
    expect(orders.get('3bb11d0a3cbaf11ce90f')?.expiresAt).toBeUndefined();
    expect(orders.get('chg8f6d4b2907e5c3a18f6d4b2907e5c')).toMatchObject({
      status: SwapOrderStatus.COMPLETED,
      updatedAt: Date.parse('2026-07-03T14:41:12.000Z'),
    });
    expect(
      plan.transactions.map(tx => [
        tx.note,
        tx.fiatRateAtExecution,
        tx.currencyAtExecution,
        tx.blindingData?.slice(0, 18),
      ]),
    ).toEqual([
      ['note-lbtc-recv', undefined, undefined, undefined],
      ['note-lbtc-sent', '61234.56', 'USD', undefined],
      [undefined, undefined, undefined, '500000000,ce091c99'],
    ]);
    expect(plan.counts).toMatchObject({
      lightningSwaps: 3,
      pegs: 2,
      crossChainSwaps: 2,
      transactions: 3,
      txFlutterPending: 4,
      txNothingToKeep: 3,
      ordersSkipped: 0,
    });
    expect(plan.warnings).toEqual([
      'lockupUnrecorded:Fa1LedSw',
      'serviceFeeUsd:3bb11d0a3cbaf11ce90f',
    ]);
  });
});
