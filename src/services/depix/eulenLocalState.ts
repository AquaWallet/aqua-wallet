import { TABLES } from '../database/schema';
import { deleteEavRow, readEavRow, upsertEavRow } from '../settings/eav';
import {
  EULEN_DEPOSIT_QUOTES_PROP,
  EULEN_KYC_IDENTITY_CONFLICT_PROP,
  EULEN_KYC_SESSION_PROP,
} from '../settings/internalWalletProps';

const QUOTE_CAP = 50;

const walletScope = (walletId: string) => ({ column: 'wallet_id', value: walletId });

export interface EulenKycSessionRecord {
  jan3UserId: string;
  sessionId: string;
  amountBrlCents: number;
  destinationWallet: string;
  verificationMethods: ['pix'];
  createdAt: string;
}

export interface StoredDepixQuote {
  depositId: number;
  netAmountBrlCents: number;
  grossAmountBrlCents: number;
  extraChargesBrlCents: number;
  savedAt: string;
}

function isSessionRecord(value: unknown): value is EulenKycSessionRecord {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Partial<EulenKycSessionRecord>;
  return (
    typeof record.jan3UserId === 'string' &&
    record.jan3UserId.length > 0 &&
    typeof record.sessionId === 'string' &&
    record.sessionId.length > 0 &&
    typeof record.amountBrlCents === 'number' &&
    typeof record.destinationWallet === 'string' &&
    record.destinationWallet.length > 0 &&
    typeof record.createdAt === 'string' &&
    Array.isArray(record.verificationMethods) &&
    record.verificationMethods.length === 1 &&
    record.verificationMethods[0] === 'pix'
  );
}

function isQuote(value: unknown): value is StoredDepixQuote {
  if (typeof value !== 'object' || value === null) return false;
  const quote = value as Partial<StoredDepixQuote>;
  return (
    typeof quote.depositId === 'number' &&
    typeof quote.netAmountBrlCents === 'number' &&
    typeof quote.grossAmountBrlCents === 'number' &&
    typeof quote.extraChargesBrlCents === 'number' &&
    typeof quote.savedAt === 'string'
  );
}

export async function readKycSession(
  walletId: string,
  jan3UserId: string,
): Promise<EulenKycSessionRecord | null> {
  const raw = await readEavRow(
    TABLES.walletSettings,
    walletScope(walletId),
    EULEN_KYC_SESSION_PROP,
  );
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isSessionRecord(parsed) || parsed.jan3UserId !== jan3UserId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function writeKycSession(
  walletId: string,
  session: EulenKycSessionRecord,
): Promise<void> {
  await upsertEavRow(
    TABLES.walletSettings,
    walletScope(walletId),
    EULEN_KYC_SESSION_PROP,
    JSON.stringify(session),
  );
}

export async function clearKycSession(walletId: string, jan3UserId: string): Promise<void> {
  if (!(await readKycSession(walletId, jan3UserId))) return;
  await deleteEavRow(TABLES.walletSettings, walletScope(walletId), EULEN_KYC_SESSION_PROP);
}

export async function readIdentityConflict(walletId: string, jan3UserId: string): Promise<boolean> {
  const raw = await readEavRow(
    TABLES.walletSettings,
    walletScope(walletId),
    EULEN_KYC_IDENTITY_CONFLICT_PROP,
  );
  return raw === jan3UserId;
}

export async function writeIdentityConflict(walletId: string, jan3UserId: string): Promise<void> {
  await upsertEavRow(
    TABLES.walletSettings,
    walletScope(walletId),
    EULEN_KYC_IDENTITY_CONFLICT_PROP,
    jan3UserId,
  );
}

export async function clearIdentityConflict(walletId: string, jan3UserId: string): Promise<void> {
  if (!(await readIdentityConflict(walletId, jan3UserId))) return;
  await deleteEavRow(
    TABLES.walletSettings,
    walletScope(walletId),
    EULEN_KYC_IDENTITY_CONFLICT_PROP,
  );
}

interface StoredQuoteBlob {
  jan3UserId: string;
  quotes: StoredDepixQuote[];
}

async function readQuotes(walletId: string, jan3UserId: string): Promise<StoredDepixQuote[]> {
  const raw = await readEavRow(
    TABLES.walletSettings,
    walletScope(walletId),
    EULEN_DEPOSIT_QUOTES_PROP,
  );
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return [];
    const blob = parsed as Partial<StoredQuoteBlob>;
    if (blob.jan3UserId !== jan3UserId || !Array.isArray(blob.quotes)) return [];
    return blob.quotes.filter(isQuote);
  } catch {
    return [];
  }
}

export async function readDepositQuote(
  walletId: string,
  jan3UserId: string,
  depositId: number,
): Promise<StoredDepixQuote | null> {
  const quotes = await readQuotes(walletId, jan3UserId);
  return quotes.find(quote => quote.depositId === depositId) ?? null;
}

export async function saveDepositQuote(
  walletId: string,
  jan3UserId: string,
  quote: StoredDepixQuote,
): Promise<void> {
  const existing = await readQuotes(walletId, jan3UserId);
  const next = [quote, ...existing.filter(item => item.depositId !== quote.depositId)].slice(
    0,
    QUOTE_CAP,
  );
  const blob: StoredQuoteBlob = { jan3UserId, quotes: next };
  await upsertEavRow(
    TABLES.walletSettings,
    walletScope(walletId),
    EULEN_DEPOSIT_QUOTES_PROP,
    JSON.stringify(blob),
  );
}
