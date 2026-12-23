import * as lwk from 'aqua-neo-lwk';

import { lwkService } from '../../src/services/lwk/LwkService';
import { LwkNetworkType } from '../../src/services/lwk/LwkTypes';
import type { ChipUtxo } from '../../src/services/pokerchip/ChipService';
import { AssetLiquidId } from '../../src/services/wallet/types';
import type { FetchStub } from './fakes/fetchStub';

// The root __mocks__/aqua-neo-lwk.js stands in for the native bindings.
export const { __mocks: lwkMocks } = lwk as unknown as {
  __mocks: {
    descriptor: { toString: () => string; uniffiDestroy: jest.Mock };
    wollet: {
      applyUpdateAsync: jest.Mock;
      balanceAsync: jest.Mock;
      buildChipSweepTxAsync: jest.Mock;
      buildTaxiTxAsync: jest.Mock;
      finalizeAsync: jest.Mock;
      utxosFlatAsync: jest.Mock;
      uniffiDestroy: jest.Mock;
    };
    electrum: { broadcastAsync: jest.Mock; fullScanAsync: jest.Mock; uniffiDestroy: jest.Mock };
    signer: { signAsync: jest.Mock; wpkhSlip77Descriptor: jest.Mock; uniffiDestroy: jest.Mock };
    network: { txBuilder: jest.Mock };
  };
};

export const WALLET_ID = 'wallet1';

export const NATIVE_SIGNED = { tag: 'Signed', inner: { txHex: 'ab', txid: 'cd', fee: 47n } };
export const nativeSigned = (inner: Partial<typeof NATIVE_SIGNED.inner>) => ({
  ...NATIVE_SIGNED,
  inner: { ...NATIVE_SIGNED.inner, ...inner },
});
export const SIGNED_SWEEP = { kind: 'signed', txHex: 'ab', txid: 'cd', fee: 47 };

const blinder = (byte: string) => byte.repeat(32);

// What a native Taxi build returns for the recipient's output and the server's input, and the
// string the app stores for them.
export const TAXI_SECRETS = [
  { value: 50_000_000n, asset: AssetLiquidId.USDt, valueBf: blinder('1a'), assetBf: blinder('2b') },
  { value: 4_951n, asset: AssetLiquidId.LBTC, valueBf: blinder('3c'), assetBf: blinder('4d') },
];
export const TAXI_BLINDERS = ['1a', '2b', '3c', '4d'].map(blinder);
export const TAXI_BLINDING_DATA =
  `50000000,${AssetLiquidId.USDt},${blinder('1a')},${blinder('2b')},` +
  `4951,${AssetLiquidId.LBTC},${blinder('3c')},${blinder('4d')}`;

// Queues the native chip sweep build's outcome (an Error rejects) and records what it receives:
// the key bytes as they were at call time, and the buffer itself to look at once the build settled.
export function mockNativeChipSweep(outcome: unknown) {
  const received: { buffer?: ArrayBuffer; key?: Uint8Array } = {};
  lwkMocks.wollet.buildChipSweepTxAsync.mockImplementationOnce(
    async (_signer: unknown, buffer: ArrayBuffer) => {
      received.buffer = buffer;
      received.key = Uint8Array.from(new Uint8Array(buffer));
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  );
  return received;
}

export const CHIP_PARENT_HEX = '0200aa';

export const liquidParentHexUrl = (txid: string) =>
  `https://blockstream.info/liquid/api/tx/${txid}/hex`;

// Scripts one Liquid chip sweep build per outcome: the explorer serves each parent transaction of
// `utxos` once per build, and the native build answers the outcomes in order. Returns what each
// native build receives, as mockNativeChipSweep does.
export function scriptLiquidSweepBuilds(
  explorer: FetchStub,
  utxos: ChipUtxo[],
  ...outcomes: unknown[]
) {
  for (const txid of new Set(utxos.map(utxo => utxo.txid))) {
    explorer.on(liquidParentHexUrl(txid), ...outcomes.map(() => ({ text: CHIP_PARENT_HEX })));
  }
  return outcomes.map(outcome => mockNativeChipSweep(outcome));
}

// The shape the generated bindings throw: the variant in `message`, LWK's text in `inner.msg`.
export const uniffiError = (msg: string) =>
  Object.assign(new Error('LwkError.Generic'), { inner: Object.freeze({ msg }) });

export async function openWallet({
  synced,
  viaMnemonic,
  walletId = WALLET_ID,
}: {
  synced: boolean;
  viaMnemonic: boolean;
  walletId?: string;
}): Promise<void> {
  lwkService.initialize(LwkNetworkType.MAINNET, '/tmp/lwk-test');
  if (viaMnemonic) {
    await lwkService.loginWithMnemonic('test mnemonic', walletId);
  } else {
    await lwkService.loginWithDescriptor('test mnemonic', 'ct(desc)', walletId);
  }
  lwkService.checkLoginStatus();
  if (synced) {
    await lwkService.syncWallet();
  }
}
