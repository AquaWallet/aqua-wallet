import {
  Asset,
  AssetId,
  AssetLiquidId,
  TESTNET_LIQUID_ASSET_IDS,
  feeAssetIdFor,
} from '../../src/services/wallet/types';

// Hex literals rather than AssetLiquidId references: an edited enum value must fail here.
const LBTC_ID = '6f0279e9ed041c3d710a9f57d0c02928416460c4b722ae3457a11eec381c526d';
const USDT_ID = 'ce091c998b83c78bb71a632313ba3760f1763d9cfcffae02258ffa9865a37bd2';
const DEPIX_ID = '02f22f8d9c76ab41661a2729e4752e2c5d1a263012141b86ea98af5472df5189';
const EURX_ID = '18729918ab4bca843656f08d4dd877bed6641fbd596a0a963abbf199cfeb3cec';
const MEX_ID = '26ac924263ba547b706251635550a8649545ee5c074fe5db8d7140557baaf32e';

type AssetRow = [
  resolvesTo: AssetId,
  liquidId: string,
  liquidIdResolvesTo: AssetId,
  feeAsset: AssetId,
  precision: number,
];

const EXPECTED: Record<AssetId, AssetRow> = {
  [AssetId.BTC]: [AssetId.BTC, 'btc', AssetId.BTC, AssetId.BTC, 8],
  [AssetId.LBTC]: [AssetId.LBTC, LBTC_ID, AssetId.LBTC, AssetId.LBTC, 8],
  [AssetId.LIGHTNING]: [AssetId.LIGHTNING, 'btc', AssetId.BTC, AssetId.BTC, 8],
  [AssetId.USDT_LIQUID]: [AssetId.USDT_LIQUID, USDT_ID, AssetId.USDT_LIQUID, AssetId.LBTC, 8],
  [AssetId.DEPIX]: [AssetId.DEPIX, DEPIX_ID, AssetId.DEPIX, AssetId.LBTC, 8],
  [AssetId.EURX]: [AssetId.EURX, EURX_ID, AssetId.EURX, AssetId.LBTC, 8],
  [AssetId.MEXAS]: [AssetId.MEXAS, MEX_ID, AssetId.MEXAS, AssetId.LBTC, 8],
  [AssetId.USDT_ETH]: [AssetId.USDT_ETH, '', AssetId.UNKNOWN, AssetId.LBTC, 8],
  [AssetId.USDT_TRX]: [AssetId.USDT_TRX, '', AssetId.UNKNOWN, AssetId.LBTC, 8],
  [AssetId.USDT_BEP]: [AssetId.USDT_BEP, '', AssetId.UNKNOWN, AssetId.LBTC, 8],
  [AssetId.USDT_SOL]: [AssetId.USDT_SOL, '', AssetId.UNKNOWN, AssetId.LBTC, 8],
  [AssetId.USDT_POL]: [AssetId.USDT_POL, '', AssetId.UNKNOWN, AssetId.LBTC, 8],
  [AssetId.USDT_TON]: [AssetId.UNKNOWN, '', AssetId.UNKNOWN, AssetId.BTC, 8],
  [AssetId.USDT_TETHER]: [AssetId.UNKNOWN, '', AssetId.UNKNOWN, AssetId.BTC, 8],
  [AssetId.UNKNOWN]: [AssetId.UNKNOWN, '', AssetId.UNKNOWN, AssetId.BTC, 8],
};

const rowOf = (id: AssetId): AssetRow => {
  const asset = Asset.fromId(id);
  const liquidId = asset.toLiquidId();
  const liquidAsset = Asset.fromLiquidId(liquidId);
  return [asset.id, liquidId, liquidAsset.id, feeAssetIdFor(asset), asset.precision];
};

describe('Asset ids', () => {
  it('resolves every asset id to its Liquid id, its fee asset and its precision', () => {
    const actual = Object.fromEntries(Object.values(AssetId).map(id => [id, rowOf(id)]));
    expect(actual).toEqual(EXPECTED);
  });

  it('resolves a Liquid id the wallet does not list to the unknown asset', () => {
    const unlisted = [AssetLiquidId.JPYS, TESTNET_LIQUID_ASSET_IDS.LBTC, 'ff'.repeat(32)];
    expect(unlisted.map(id => Asset.fromLiquidId(id).id)).toEqual([
      AssetId.UNKNOWN,
      AssetId.UNKNOWN,
      AssetId.UNKNOWN,
    ]);
  });

  it('charges a fee paid in the sent asset to that asset', () => {
    const assets = Asset.all();
    expect(assets.map(asset => feeAssetIdFor(asset, true))).toEqual(assets.map(asset => asset.id));
  });
});
