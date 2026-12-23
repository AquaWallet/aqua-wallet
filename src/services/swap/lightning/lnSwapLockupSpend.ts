import * as bitcoin from 'bitcoinjs-lib';
import * as liquid from 'liquidjs-lib';
import { esploraClient, type EsploraChain, type EsploraTx } from '../../esplora/EsploraClient';
import type { LnSwapNetwork } from './NativeBoltzUniffi';

// On the path of every claim the user waits on and of refunds, so a hung explorer must not hold
// them long. A normal answer takes about a second.
const ESPLORA_TIMEOUT_MS = 5_000;

/** `confirmed` is false while the spend is only in the mempool, where it can still be dropped. */
export type LnSwapLockupSpend =
  | { kind: 'unspent' }
  | { kind: 'claimed'; txid: string; confirmed: boolean }
  | { kind: 'refunded'; txid: string; confirmed: boolean };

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
  // An empty or stale answer reads as unspent, which only lets the claim go ahead.
  const spends = await finalLockupSpends(lockupAddress, network);
  if (spends.length === 0) return { kind: 'unspent' };

  const claim = spends.find(
    ({ witness }) => isKeyPathSpend(witness) || revealsPreimage(witness, hashlock),
  );
  const { txid, confirmed } = claim ?? spends[0];
  return { kind: claim ? 'claimed' : 'refunded', txid, confirmed };
}

/**
 * Hands a swap transaction to the public explorers, a path that does not depend on the swap
 * provider relaying it. Throws EsploraBroadcastRejectedError when the node itself refuses it.
 */
export async function broadcastLnSwapTx(rawHex: string, network: LnSwapNetwork): Promise<string> {
  return esploraClient.broadcast(esploraChain(network), rawHex, ESPLORA_TIMEOUT_MS);
}

function esploraChain(network: LnSwapNetwork): EsploraChain {
  return network === 'LiquidTestnet' ? 'liquidtestnet' : 'liquid';
}

export async function isSubmarineLockupClaimed(
  lockupAddress: string,
  hashlock: string,
  network: LnSwapNetwork,
): Promise<boolean> {
  const spends = await finalLockupSpends(lockupAddress, network);
  return spends.some(({ witness }) => revealsPreimage(witness, hashlock));
}

export async function hasLnSwapLockupHistory(
  lockupAddress: string,
  network: LnSwapNetwork,
): Promise<boolean> {
  // An empty answer writes the swap off for good, so it has to come from the usual host.
  const { txs } = await lockupHistory(lockupAddress, network, false);
  return txs.length > 0;
}

async function finalLockupSpends(
  lockupAddress: string,
  network: LnSwapNetwork,
): Promise<{ txid: string; witness: string[]; confirmed: boolean }[]> {
  const { script, txs } = await lockupHistory(lockupAddress, network, true);

  const fundings = txs.flatMap(tx => tx.vout.filter(out => out.scriptpubkey === script));
  const spends = txs.flatMap(tx =>
    tx.vin
      .filter(input => input.prevout?.scriptpubkey === script)
      .map(input => ({
        txid: tx.txid,
        witness: input.witness ?? [],
        confirmed: tx.status?.confirmed === true,
      })),
  );
  return spends.length < fundings.length ? [] : spends;
}

async function lockupHistory(
  lockupAddress: string,
  network: LnSwapNetwork,
  fallback: boolean,
): Promise<{ script: string; txs: EsploraTx[] }> {
  const isTestnet = network === 'LiquidTestnet';
  const script = liquid.address
    .toOutputScript(lockupAddress, isTestnet ? liquid.networks.testnet : liquid.networks.liquid)
    .toString('hex');
  const txs = await esploraClient.scriptHashTxs(esploraChain(network), script, {
    timeoutMs: ESPLORA_TIMEOUT_MS,
    fallback,
  });
  return { script, txs };
}

function isKeyPathSpend(witness: string[]): boolean {
  const hasAnnex = witness.length > 1 && witness[witness.length - 1].startsWith('50');
  return witness.length === (hasAnnex ? 2 : 1);
}

function revealsPreimage(witness: string[], hashlock: string): boolean {
  return witness.some(
    item =>
      item.length === 64 &&
      Buffer.from(bitcoin.crypto.hash160(Buffer.from(item, 'hex'))).toString('hex') === hashlock,
  );
}
