import { decode, type DecodedInvoice } from 'light-bolt11-decoder';
import { stripLightningScheme } from './lightningUri';

// light-bolt11-decoder exposes invoice fields as a discriminated union on `name`.
// These helpers narrow that union and convert the millisatoshi amount to sats.
type Section = DecodedInvoice['sections'][number];
type SectionByName<N extends Section['name']> = Extract<Section, { name: N }>;

export const MSATS_PER_SAT = 1000;

const DEFAULT_EXPIRY_SECONDS = 3600;

/** The app runs on mainnet only. */
export const MAINNET_BOLT11_PREFIX = 'bc';

export const getSection = <N extends Section['name']>(
  decoded: DecodedInvoice,
  name: N,
): SectionByName<N> | undefined =>
  decoded.sections.find((s): s is SectionByName<N> => s.name === name);

export const getAmountMsat = (decoded: DecodedInvoice): string | undefined =>
  getSection(decoded, 'amount')?.value || undefined;

export const getNetworkPrefix = (decoded: DecodedInvoice): string | undefined =>
  getSection(decoded, 'coin_network')?.value?.bech32;

export const getExpiryDate = (decoded: DecodedInvoice): number =>
  (getSection(decoded, 'timestamp')?.value ?? 0) + (decoded.expiry ?? DEFAULT_EXPIRY_SECONDS);

/** Accepts a `lightning:` prefix. */
export function decodeBolt11(invoice: string): DecodedInvoice | undefined {
  try {
    return decode(stripLightningScheme(invoice).toLowerCase());
  } catch {
    return undefined;
  }
}

export const getAmountSats = (decoded: DecodedInvoice): number => {
  const amountMsat = getAmountMsat(decoded);
  if (!amountMsat) return 0;
  return Math.round(Number(amountMsat) / MSATS_PER_SAT);
};

export function invoiceAmountMsats(invoice: string): number | undefined {
  const decoded = decodeBolt11(invoice);
  const msats = Number(decoded && getAmountMsat(decoded));
  return Number.isSafeInteger(msats) && msats > 0 ? msats : undefined;
}

/**
 * A BOLT11 invoice's amount in sats; undefined when it names none, names one a number cannot hold
 * exactly, or does not decode.
 */
export function invoiceAmountSats(invoice: string): number | undefined {
  const msats = invoiceAmountMsats(invoice);
  return msats === undefined ? undefined : Math.round(msats / MSATS_PER_SAT) || undefined;
}
