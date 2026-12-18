import * as liquid from 'liquidjs-lib';
import { LwkNetworkType } from '../../lwk/LwkTypes';

// The fee estimate runs before the swap, and so its lockup address, exists. Paying a confidential
// P2TR address like the lockup's keeps the dry run the same size. Never signed or broadcast. The
// output key is BIP341's NUMS point H, which has no known private key; the blinding key is G.
const DRY_RUN_LOCKUP_OUTPUT = Buffer.from(
  '512050929b74c1a04954b78b4b6035e97a5e078a5a0f28ec96d547bfee9ace803ac0',
  'hex',
);
const DRY_RUN_LOCKUP_BLINDING_KEY = Buffer.from(
  '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
  'hex',
);

export function lockupDryRunAddress(networkType: LwkNetworkType): string {
  const network =
    networkType === LwkNetworkType.TESTNET ? liquid.networks.testnet : liquid.networks.liquid;
  return liquid.address.toConfidential(
    liquid.address.fromOutputScript(DRY_RUN_LOCKUP_OUTPUT, network),
    DRY_RUN_LOCKUP_BLINDING_KEY,
  );
}
