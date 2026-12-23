/* global jest */
const descriptor = { toString: jest.fn(() => 'ct(desc)'), uniffiDestroy: jest.fn() };
const wollet = {
  addressAsync: jest.fn(),
  applyUpdateAsync: jest.fn(async () => {}),
  balanceAsync: jest.fn(async () => new Map()),
  buildChipSweepTxAsync: jest.fn(),
  buildTaxiTxAsync: jest.fn(),
  finalizeAsync: jest.fn(async () => ({ toString: () => 'pset(finalized)' })),
  psetDetails: jest.fn(),
  utxosFlatAsync: jest.fn(async () => []),
  uniffiDestroy: jest.fn(),
};
const electrum = {
  broadcastAsync: jest.fn(),
  fullScanAsync: jest.fn(async () => undefined),
  uniffiDestroy: jest.fn(),
};
const signer = {
  signAsync: jest.fn(),
  wpkhSlip77Descriptor: jest.fn(() => descriptor),
  uniffiDestroy: jest.fn(),
};
const network = { txBuilder: jest.fn() };

module.exports = {
  __mocks: { descriptor, wollet, electrum, signer, network },
  ChipSweepBuild_Tags: { Signed: 'Signed', InsufficientFee: 'InsufficientFee' },
  TaxiBuild_Tags: { Signed: 'Signed', UnapprovedSpend: 'UnapprovedSpend' },
  Network: { mainnet: jest.fn(() => network), testnet: jest.fn(() => network) },
  Mnemonic: jest.fn(),
  Signer: jest.fn(() => signer),
  WolletDescriptor: jest.fn(() => descriptor),
  Pset: jest.fn(),
  Transaction: jest.fn(),
  createWolletAsync: jest.fn(async () => wollet),
  createElectrumClientAsync: jest.fn(async () => electrum),
};
