import * as bitcoin from 'bitcoinjs-lib';
import * as liquid from 'liquidjs-lib';
import { BLOCKSTREAM_INFO_BASE_URL } from '../../../config/urls';
import type { LnSwapNetwork } from './NativeBoltzUniffi';

// Fail-open and on the path of every claim, including the fresh one the user is waiting on, so a
// hung explorer must not hold the claim long. A normal answer takes about a second.
const ESPLORA_TIMEOUT_MS = 5_000;

export type LnSwapLockupSpend =
  | { kind: 'unspent' }
  | { kind: 'claimed'; txid: string }
  | { kind: 'refunded'; txid: string };

interface EsploraTx {
  txid: string;
  vin: { witness?: string[]; prevout?: { scriptpubkey?: string } | null }[];
  vout: { scriptpubkey?: string }[];
}

/**
 * Whether a reverse swap lockup is still on chain, and who took it if not.
 *
 * Only the wallet claims: a key-path spend needs its MuSig2 half, and a script-path claim
 * reveals the preimage. Any other spend is the provider's refund after the timeout.
 *
 * A lockup address funded more than once counts as unspent while any output is left.
 */
export async function findLnSwapLockupSpend(
  lockupAddress: string,
  hashlock: string,
  network: LnSwapNetwork,
): Promise<LnSwapLockupSpend> {
  const isTestnet = network === 'LiquidTestnet';
  const script = liquid.address
    .toOutputScript(lockupAddress, isTestnet ? liquid.networks.testnet : liquid.networks.liquid)
    .toString('hex');
  const txs = await fetchScriptTxs(script, isTestnet);

  const fundings = txs.flatMap(tx => tx.vout.filter(out => out.scriptpubkey === script));
  const spends = txs.flatMap(tx =>
    tx.vin
      .filter(input => input.prevout?.scriptpubkey === script)
      .map(input => ({ txid: tx.txid, witness: input.witness ?? [] })),
  );
  if (spends.length === 0 || spends.length < fundings.length) {
    return { kind: 'unspent' };
  }

  const claim = spends.find(spend => isClaimWitness(spend.witness, hashlock));
  return claim ? { kind: 'claimed', txid: claim.txid } : { kind: 'refunded', txid: spends[0].txid };
}

function isClaimWitness(witness: string[], hashlock: string): boolean {
  const hasAnnex = witness.length > 1 && witness[witness.length - 1].startsWith('50');
  const stack = hasAnnex ? witness.slice(0, -1) : witness;
  if (stack.length === 1) return true;
  return stack.some(
    item =>
      item.length === 64 &&
      Buffer.from(bitcoin.crypto.hash160(Buffer.from(item, 'hex'))).toString('hex') === hashlock,
  );
}

async function fetchScriptTxs(script: string, isTestnet: boolean): Promise<EsploraTx[]> {
  // Esplora keys scripts by the plain SHA-256, not Electrum's byte-reversed form.
  const scriptHash = liquid.crypto.sha256(Buffer.from(script, 'hex')).toString('hex');
  const url = `${BLOCKSTREAM_INFO_BASE_URL}/${
    isTestnet ? 'liquidtestnet' : 'liquid'
  }/api/scripthash/${scriptHash}/txs`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), ESPLORA_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Esplora returned HTTP ${response.status} for the lockup script`);
    }
    const body: unknown = await response.json();
    if (!Array.isArray(body)) {
      throw new Error('Esplora returned an unexpected response for the lockup script');
    }
    return body as EsploraTx[];
  } finally {
    clearTimeout(timeoutId);
  }
}
