/**
 * Send-flow validation policy over AddressValidatorService.parseInput: expired
 * invoices are rejected, Boltz limits enforced, near-expiry warned, and every
 * outcome mapped to a localized ValidationResult.
 */

import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { logger } from '../../utils/logger';
import { Asset, AssetId } from '../wallet/types';
import { useAddressValidator } from './useAddressValidator';
import { useLnSendLimits } from '../swap/lightning/useLnSwapLimits';
import { LnurlFailure } from '../lightning/lnurlErrors';
import { useErrorMessage } from '../errors/useErrorMessage';
import { isValidLightningAddressFormat, isValidLNURL } from './patterns';
import { AddressParseFailureReason } from './types';
import type { LnurlPayParams, ParseInputOptions, ParsedAddress } from './types';

const LOG_TAG = 'SendAddressValidation';

const EXPIRY_WARNING_THRESHOLD_SECONDS = 5 * 60;

// Limit errors format their bound with the Lightning asset so switched flows
// render the same message as the Lightning route.
const LIGHTNING_ASSET = Asset.fromId(AssetId.LIGHTNING);

export interface LightningInvoiceData {
  invoice: string;
  /** Embedded amount in satoshis */
  amount?: number;
  isExpired: boolean;
  /** Unix timestamp when invoice expires */
  expiresAt: number;
  /** Time remaining in seconds (0 if expired) */
  timeRemaining: number;
  paymentHash?: string;
}

/** Validation result — pure data, no side effects */
export interface ValidationResult {
  isValid: boolean;
  error?: string;
  lightningData?: LightningInvoiceData;
  lnurlPayParams?: LnurlPayParams;
  /** Set when the invoice is close to expiry — warn, but don't reject. */
  expiryWarning?: string;
  parsedAddress?: ParsedAddress;
}

function parseFailureMessageKey(reason: AddressParseFailureReason) {
  switch (reason) {
    case AddressParseFailureReason.Empty:
      return 'sendAddressEmptyAddress';
    case AddressParseFailureReason.AssetNotInManagedAssets:
      return 'assetNotInList';
    case AddressParseFailureReason.NonMatchingAssetId:
    case AddressParseFailureReason.InvalidAddress:
      return 'sendAddressInvalidAddress';
    case AddressParseFailureReason.LnInvoiceError:
      return 'sendAddressBoltzInvoiceError';
  }
}

export function useSendAddressValidation(assetId: AssetId) {
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();
  const { validateLightningInvoice, parseInput } = useAddressValidator();
  const { validateLightningSendAmount, getLightningSendLimits } = useLnSendLimits();

  const asset = Asset.fromId(assetId);
  const isLightning = asset.isLightning();

  const decodeInvoiceData = useCallback(
    (invoice: string): LightningInvoiceData | null => {
      const decoded = validateLightningInvoice(invoice);

      if (!decoded.isValid) {
        return null;
      }

      const currentTime = Math.floor(Date.now() / 1000);
      const expiresAt = decoded.expiryDate || 0;
      const timeRemaining = Math.max(0, expiresAt - currentTime);

      return {
        invoice,
        amount: decoded.amount,
        isExpired: decoded.isExpired,
        expiresAt,
        timeRemaining,
        paymentHash: decoded.paymentHash,
      };
    },
    [validateLightningInvoice],
  );

  /**
   * Lightning-specific checks for a parse result that resolved to a Lightning payment —
   * shared by the Lightning route and flows auto-switched from a compatible asset
   * (BOLT11 / lightning address / LNURL / unified BIP21 entered on a BTC or L-BTC flow).
   */
  const validateLightningPayment = useCallback(
    (parsed: ParsedAddress): ValidationResult => {
      // Lightning address / LNURL — parseInput resolved the pay params.
      if (parsed.lnurlPayParams) {
        const lnurl = parsed.lnurlPayParams;
        logger.log(LOG_TAG, 'LNURL-pay params resolved', {
          minSats: lnurl.minSendableSats,
          maxSats: lnurl.maxSendableSats,
          isFixed: lnurl.isFixedAmount,
        });
        // Fixed-amount LNURL skips the amount page — reject out-of-range early.
        if (lnurl.isFixedAmount) {
          const lnurlCheck = validateLightningSendAmount(
            lnurl.minSendableSats,
            LIGHTNING_ASSET,
            lnurl,
          );
          if (!lnurlCheck.isValid) {
            return { isValid: false, error: lnurlCheck.error };
          }
        }
        return { isValid: true, lnurlPayParams: lnurl, parsedAddress: parsed };
      }

      // A withdraw voucher is a source of funds, not a destination — say so rather
      // than letting it fall through to the generic resolution failure below.
      if (parsed.lnurlWithdrawParams) {
        return { isValid: false, error: t('sendAddressLnurlWithdrawNotPayable') };
      }

      // LNURL-format input whose resolution failed — the service echoes the raw
      // input back as the address, without pay params.
      if (isValidLightningAddressFormat(parsed.address) || isValidLNURL(parsed.address)) {
        const { lnurlError } = parsed;
        if (!lnurlError) {
          return { isValid: false, error: t('sendAddressResolveLightningFailed') };
        }
        // The field has no Details slot, so the service's own refusal goes in the line itself.
        return {
          isValid: false,
          error:
            lnurlError.failure === LnurlFailure.ServiceRejected
              ? t('sendAddressResolveLightningFailedWithReason', { reason: lnurlError.message })
              : formatError(lnurlError),
        };
      }

      // BOLT11 — bare, `lightning:`-prefixed, or embedded in a BIP21 `lightning=` param.
      const invoiceData = decodeInvoiceData(parsed.lightningInvoice ?? parsed.address);
      if (!invoiceData) {
        return { isValid: false, error: t('sendAddressInvalidLightningInvoice') };
      }
      if (invoiceData.isExpired) {
        return { isValid: false, error: t('sendAddressInvoiceExpired') };
      }

      // A parsed BOLT11 invoice carries its amount and skips the amount page, so
      // validate against limits here; amountless invoices are rejected (noAmount).
      const amountCheck = validateLightningSendAmount(invoiceData.amount, LIGHTNING_ASSET);
      if (!amountCheck.isValid) {
        return { isValid: false, error: amountCheck.error };
      }

      let expiryWarn: string | undefined;
      if (
        invoiceData.timeRemaining > 0 &&
        invoiceData.timeRemaining < EXPIRY_WARNING_THRESHOLD_SECONDS
      ) {
        const minutes = Math.floor(invoiceData.timeRemaining / 60);
        const seconds = invoiceData.timeRemaining % 60;
        expiryWarn = t('sendAddressInvoiceExpiresIn', { minutes, seconds });
      }

      logger.log(LOG_TAG, 'Lightning invoice parsed', {
        hasAmount: !!invoiceData.amount,
        amount: invoiceData.amount,
        timeRemaining: invoiceData.timeRemaining,
      });

      return {
        isValid: true,
        lightningData: invoiceData,
        expiryWarning: expiryWarn,
        parsedAddress: parsed,
      };
    },
    [decodeInvoiceData, formatError, t, validateLightningSendAmount],
  );

  const validateAddress = useCallback(
    async (addr: string, options?: ParseInputOptions): Promise<ValidationResult> => {
      // Asset.fromId falls back to the UNKNOWN asset for an unregistered id.
      if (asset.isUnknown()) {
        logger.error(LOG_TAG, 'Asset not found for assetId:', assetId);
        return { isValid: false, error: t('sendAddressAssetNotFound') };
      }

      if (!addr || addr.trim().length === 0) {
        return { isValid: false };
      }

      const trimmed = addr.trim();

      try {
        // Early expiry check for a pasted BOLT11, only where Lightning is payable:
        // rejects before parseInput's Boltz-to-Boltz network fetch ("expired beats
        // BoB"). Incompatible routes fall through to the nonMatchingAssetId error.
        if (asset.isCompatibleWith(LIGHTNING_ASSET)) {
          const earlyInvoice = decodeInvoiceData(trimmed);
          if (earlyInvoice?.isExpired) {
            return { isValid: false, error: t('sendAddressInvoiceExpired') };
          }
        }

        // Parse first; the parsed result — not the route asset — decides the branch,
        // so compatible inputs (BOLT11 / LNURL / unified BIP21 on a BTC or L-BTC flow)
        // resolve to a Lightning send.
        const result = await parseInput(trimmed, asset, options);
        if (!result.ok) {
          // Keep the lightning-route wording for unrecognized input.
          const errorText =
            isLightning && result.reason === AddressParseFailureReason.InvalidAddress
              ? t('sendAddressInvalidLightningInvoice')
              : t(parseFailureMessageKey(result.reason));
          return { isValid: false, error: errorText };
        }
        const parsed = result.parsed;

        // Boltz-to-Boltz resolves to a direct Liquid send — lightning checks don't apply.
        if (parsed.isAquaToAquaSwap) {
          logger.log(LOG_TAG, 'Boltz-to-Boltz routing hint detected — resolving to Liquid address');
          return { isValid: true, parsedAddress: parsed };
        }

        if (parsed.assetId === AssetId.LIGHTNING) {
          return validateLightningPayment(parsed);
        }

        // The Lightning route accepts only lightning payments (or BoB above) — a plain
        // on-chain address here is a mistake even when technically compatible.
        if (isLightning) {
          return { isValid: false, error: t('sendAddressInvalidLightningInvoice') };
        }

        return { isValid: true, parsedAddress: parsed };
      } catch (err) {
        logger.error(LOG_TAG, 'Address validation error:', err);
        return { isValid: false, error: t('sendAddressValidationFailed') };
      }
    },
    [asset, assetId, isLightning, validateLightningPayment, decodeInvoiceData, parseInput, t],
  );

  // The live send range validateAddress enforces, for screens that show it.
  return { validateAddress, getLightningSendLimits };
}
