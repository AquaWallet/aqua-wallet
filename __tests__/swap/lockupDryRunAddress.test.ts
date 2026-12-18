import * as liquid from 'liquidjs-lib';
import { lockupDryRunAddress } from '../../src/services/swap/lightning/lockupDryRunAddress';
import { LwkNetworkType } from '../../src/services/lwk/LwkTypes';

describe('lockupDryRunAddress', () => {
  it.each([
    [LwkNetworkType.MAINNET, liquid.networks.liquid],
    [LwkNetworkType.TESTNET, liquid.networks.testnet],
  ])('is a confidential P2TR address on %s', (networkType, network) => {
    const address = lockupDryRunAddress(networkType);

    expect(liquid.address.isConfidential(address)).toBe(true);
    const script = liquid.address.toOutputScript(address, network);
    expect(script).toHaveLength(34);
    expect(script.subarray(0, 2).toString('hex')).toBe('5120');
  });
});
