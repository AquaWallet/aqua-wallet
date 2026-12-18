import { hasInsufficientPegLiquidity } from '../../src/services/swap/swapWarnings';
import { SwapType } from '../../src/services/swap/types';
import type { ServerStatusResult } from '../../src/services/swap/sideswap/SideSwapTypes';

const status = (over: Partial<ServerStatusResult>): ServerStatusResult => ({
  elements_fee_rate: 0.1,
  min_peg_in_amount: 1000,
  min_peg_out_amount: 1000,
  server_fee_percent_peg_in: 0.1,
  server_fee_percent_peg_out: 0.1,
  ...over,
});

describe('hasInsufficientPegLiquidity', () => {
  it('warns when a peg-in/peg-out deliver exceeds the matching wallet balance', () => {
    expect(
      hasInsufficientPegLiquidity({
        swapType: SwapType.PEG_IN,
        deliverAmount: 6000,
        serverStatus: status({ PegInWalletBalance: 5000 }),
      }),
    ).toBe(true);
    expect(
      hasInsufficientPegLiquidity({
        swapType: SwapType.PEG_OUT,
        deliverAmount: 6000,
        serverStatus: status({ PegOutWalletBalance: 5000 }),
      }),
    ).toBe(true);
  });

  it('does not warn when the amount does not exceed the balance (strict <)', () => {
    // Equal → no warn (the strict-< boundary).
    expect(
      hasInsufficientPegLiquidity({
        swapType: SwapType.PEG_IN,
        deliverAmount: 5000,
        serverStatus: status({ PegInWalletBalance: 5000 }),
      }),
    ).toBe(false);
    // Below → no warn.
    expect(
      hasInsufficientPegLiquidity({
        swapType: SwapType.PEG_IN,
        deliverAmount: 4000,
        serverStatus: status({ PegInWalletBalance: 5000 }),
      }),
    ).toBe(false);
  });

  it('compares only the matching direction (peg-in ignores the peg-out balance)', () => {
    expect(
      hasInsufficientPegLiquidity({
        swapType: SwapType.PEG_IN,
        deliverAmount: 6000,
        serverStatus: status({ PegOutWalletBalance: 1 }),
      }),
    ).toBe(false);
  });

  it('never warns for non-peg swap types', () => {
    expect(
      hasInsufficientPegLiquidity({
        swapType: SwapType.ATOMIC_SWAP,
        deliverAmount: 6000,
        serverStatus: status({ PegInWalletBalance: 1 }),
      }),
    ).toBe(false);
    expect(
      hasInsufficientPegLiquidity({
        swapType: null,
        deliverAmount: 6000,
        serverStatus: status({ PegInWalletBalance: 1 }),
      }),
    ).toBe(false);
  });

  it('never warns for a non-positive deliver amount', () => {
    expect(
      hasInsufficientPegLiquidity({
        swapType: SwapType.PEG_IN,
        deliverAmount: 0,
        serverStatus: status({ PegInWalletBalance: 1 }),
      }),
    ).toBe(false);
  });

  it('fails open when liquidity is unknown (nullish) or serverStatus is null', () => {
    expect(
      hasInsufficientPegLiquidity({
        swapType: SwapType.PEG_IN,
        deliverAmount: 6000,
        serverStatus: status({}),
      }),
    ).toBe(false);
    expect(
      hasInsufficientPegLiquidity({
        swapType: SwapType.PEG_IN,
        deliverAmount: 6000,
        serverStatus: null,
      }),
    ).toBe(false);
  });
});
