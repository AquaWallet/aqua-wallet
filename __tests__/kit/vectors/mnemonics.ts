// Sources, copied 2026-10-19:
// - BIP-39: four "english" entries of https://github.com/trezor/python-mnemonic/blob/master/
//   vectors.json (entropy and mnemonic; the seeds there use the passphrase "TREZOR", which the
//   wallet never applies). `walletId` is the BIP-32 master fingerprint under an empty passphrase;
//   wallets are stored under it, so a locked value must never change; null where none is locked.
//   Invalid entries are hand-made.
// - SeedQR: the Standard SeedQR test vectors of
//   https://github.com/SeedSigner/seedsigner/blob/dev/docs/seed_qr/README.md#test-seedqrs.
import type { Vector } from './addresses';

export interface Bip39Vector extends Vector {
  entropyHex: string;
  walletId: string | null;
}

export const VALID_BIP39_MNEMONICS: readonly Bip39Vector[] = [
  {
    label: '12 words from zero entropy',
    value:
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
    entropyHex: '00000000000000000000000000000000',
    walletId: '73c5da0a',
  },
  {
    label: '12 words from 7f7f entropy',
    value: 'legal winner thank year wave sausage worth useful legal winner thank yellow',
    entropyHex: '7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f',
    walletId: 'b8688df1',
  },
  {
    label: '12 words from mixed entropy',
    value: 'ozone drill grab fiber curtain grace pudding thank cruise elder eight picnic',
    entropyHex: '9e885d952ad362caeb4efe34a8e91bd2',
    walletId: null,
  },
  {
    label: '24 words from all-ones entropy',
    value:
      'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo vote',
    entropyHex: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
    walletId: '244c267a',
  },
];

export const INVALID_BIP39_MNEMONICS: readonly Vector[] = [
  {
    label: 'checksum word mismatch',
    value:
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon',
  },
  {
    label: 'eleven words',
    value: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
  },
  {
    label: 'word outside the English list',
    value:
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon aboot',
  },
];

export interface SeedQrVector extends Vector {
  digits: string;
}

export const SEEDQR_VECTORS: readonly SeedQrVector[] = [
  {
    label: 'SeedSigner vector 1 (24 words)',
    value:
      'attack pizza motion avocado network gather crop fresh patrol unusual wild holiday candy pony ranch winter theme error hybrid van cereal salon goddess expire',
    digits:
      '011513251154012711900771041507421289190620080870026613431420201617920614089619290300152408010643',
  },
  {
    label: 'SeedSigner vector 2 (24 words)',
    value:
      'atom solve joy ugly ankle message setup typical bean era cactus various odor refuse element afraid meadow quick medal plate wisdom swap noble shallow',
    digits:
      '011416550964188800731119157218870156061002561932122514430573003611011405110613292018175411971576',
  },
  {
    label: 'SeedSigner vector 3 (24 words)',
    value:
      'sound federal bonus bleak light raise false engage round stock update render quote truck quality fringe palace foot recipe labor glow tortoise potato still',
    digits:
      '166206750203018810361417065805941507171219081456140818651401074412730727143709940798183613501710',
  },
  {
    label: 'SeedSigner vector 4 (12 words)',
    value: 'forum undo fragile fade shy sign arrest garment culture tube off merit',
    digits: '073318950739065415961602009907670428187212261116',
  },
  {
    label: 'SeedSigner vector 5 (12 words)',
    value: 'good battle boil exact add seed angle hurry success glad carbon whisper',
    digits: '080301540200062600251559007008931730078802752004',
  },
  {
    label: 'SeedSigner vector 6 (12 words)',
    value: 'approve fruit lens brass ring actual stool coin doll boss strong rate',
    digits: '008607501025021714880023171503630517020917211425',
  },
  {
    label: 'SeedSigner vector 7 (12 words)',
    value: 'dignity utility vacant shiver thought canoe feel multiply item youth actor coyote',
    digits: '049619221923158517990268067811630950204300210397',
  },
  {
    label: 'SeedSigner vector 8 (12 words)',
    value: 'corn voice scrap arrow original diamond trial property benefit choose junk lock',
    digits: '038719631547010112530489185713790169032209701051',
  },
  {
    label: 'SeedSigner vector 9 (12 words)',
    value: 'vocal tray giggle tool duck letter category pattern train magnet excite swamp',
    digits: '196218530783182905421028028912901848107106301753',
  },
];
