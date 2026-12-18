// Sources, copied 2026-10-19:
// - Bitcoin: BIP-173 and BIP-350 test vectors (https://github.com/bitcoin/bips/blob/master/
//   bip-0173.mediawiki, bip-0350.mediawiki); base58 and the P2TR pair from "standard" and
//   "invalid.toOutputScript" of https://github.com/bitcoinjs/bitcoinjs-lib/blob/master/test/fixtures/
//   address.json. BIP-350 addresses that bitcoinjs-lib maps to no script (witness v1 with a 40-byte
//   program) or only with a console warning (v2, v16) are left out: the wallet's validator is
//   bitcoinjs-lib.
// - Liquid: regtest entries from the two "blech32" entries of https://github.com/vulpemventures/
//   liquidjs-lib/blob/master/test/fixtures/address.json; mainnet entries generated with liquidjs-lib
//   6.0.2-liquid.38 `payments` from public key 0279be66...f81798 (private key 1, never fund it),
//   blinded with the fixture's blinding key.
// - alt-USDt: TRON (TR7NH... is the USDT TRC-20 contract) and Solana (Es9v... the USDT SPL mint)
//   from the wallet's earlier suites; Ethereum from the first "Normal" case of
//   https://eips.ethereum.org/EIPS/eip-55 (only its shape is checkable: nothing in the dependency
//   tree computes keccak-256). The guard checks these with the wallet's own isTronAddress /
//   isSolAddress / isEthAddress, the functions they later test, so an alt-USDt sample must be one
//   the outside world vouches for (a published contract, mint or spec example), never one only
//   this code has ever accepted.
// - alt-USDt payment URIs: the four Bitrefill checkout QRs (TRON, BSC, Ethereum, Polygon, 38.78 USDt
//   each) from the wallet's earlier suites.
// - BIP-21: the "Examples" of https://github.com/bitcoin/bips/blob/master/bip-0021.mediawiki with
//   the query strings verbatim; the spec's address fails Base58Check, so the P2PKH vector stands in.

export interface Vector {
  label: string;
  value: string;
}

export function vectorByLabel<T extends Vector>(vectors: readonly T[], label: string): T {
  const vector = vectors.find(v => v.label === label);
  if (!vector) {
    throw new Error(`No vector labelled "${label}"`);
  }
  return vector;
}

export type BitcoinNetworkName = 'bitcoin' | 'testnet';

export interface BitcoinAddressVector extends Vector {
  network: BitcoinNetworkName;
  scriptHex: string;
}

export const BITCOIN_P2PKH: BitcoinAddressVector = {
  label: 'mainnet P2PKH',
  value: '1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH',
  network: 'bitcoin',
  scriptHex: '76a914751e76e8199196d454941c45d1b3a323f1433bd688ac',
};

export const BITCOIN_P2WPKH: BitcoinAddressVector = {
  label: 'mainnet P2WPKH',
  value: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
  network: 'bitcoin',
  scriptHex: '0014751e76e8199196d454941c45d1b3a323f1433bd6',
};

export const BITCOIN_P2TR: BitcoinAddressVector = {
  label: 'mainnet P2TR',
  value: 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0',
  network: 'bitcoin',
  scriptHex: '512079be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
};

export const VALID_BITCOIN_ADDRESSES: readonly BitcoinAddressVector[] = [
  BITCOIN_P2PKH,
  {
    label: 'mainnet P2SH',
    value: '3LRW7jeCvQCRdPF8S3yUCfRAx4eqXFmdcr',
    network: 'bitcoin',
    scriptHex: 'a914cd7b44d0b03f2d026d1e586d7ae18903b0d385f687',
  },
  BITCOIN_P2WPKH,
  {
    label: 'mainnet P2WPKH in uppercase',
    value: 'BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4',
    network: 'bitcoin',
    scriptHex: '0014751e76e8199196d454941c45d1b3a323f1433bd6',
  },
  {
    label: 'testnet P2WSH',
    value: 'tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3q0sl5k7',
    network: 'testnet',
    scriptHex: '00201863143c14c5166804bd19203356da136c985678cd4d27a1b8c6329604903262',
  },
  {
    label: 'testnet P2WSH with leading zero bytes',
    value: 'tb1qqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesrxh6hy',
    network: 'testnet',
    scriptHex: '0020000000c4a5cad46221b2a187905e5266362b99d5e91c6ce24d165dab93e86433',
  },
  BITCOIN_P2TR,
  {
    label: 'mainnet P2TR from bitcoinjs-lib',
    value: 'bc1p3efq8ujsj0qr5xvms7mv89p8cz0crqdtuxe9ms6grqgxc9sgsntslthf6w',
    network: 'bitcoin',
    scriptHex: '51208e5203f25093c03a199b87b6c39427c09f8181abe1b25dc34818106c160884d7',
  },
  {
    label: 'testnet P2TR',
    value: 'tb1pqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesf3hn0c',
    network: 'testnet',
    scriptHex: '5120000000c4a5cad46221b2a187905e5266362b99d5e91c6ce24d165dab93e86433',
  },
];

export const INVALID_BITCOIN_ADDRESSES: readonly Vector[] = [
  { label: 'invalid human-readable part', value: 'tc1qw508d6qejxtdg4y5r3zarvary0c5xw7kg3g4ty' },
  { label: 'invalid checksum', value: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5' },
  { label: 'invalid witness version', value: 'BC13W508D6QEJXTDG4Y5R3ZARVARY0C5XW7KN40WF2' },
  { label: 'invalid program length', value: 'bc1rw5uspcuh' },
  {
    label: 'invalid program length, 41 bytes in bech32',
    value: 'bc10w508d6qejxtdg4y5r3zarvary0c5xw7kw508d6qejxtdg4y5r3zarvary0c5xw7kw5rljs90',
  },
  {
    label: 'invalid program length for witness version 0',
    value: 'BC1QR508D6QEJXTDG4Y5R3ZARVARYV98GJ9P',
  },
  {
    label: 'mixed case',
    value: 'tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3q0sL5k7',
  },
  { label: 'zero padding of more than 4 bits', value: 'bc1zw508d6qejxtdg4y5r3zarvaryvqyzf3du' },
  {
    label: 'non-zero padding in 8-to-5 conversion',
    value: 'tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3pjxtptv',
  },
  { label: 'empty data section', value: 'bc1gmk9yu' },
  {
    label: 'invalid human-readable part on a v1 address',
    value: 'tc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vq5zuyut',
  },
  {
    label: 'mainnet v1 with a bech32 instead of a bech32m checksum',
    value: 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqh2y7hd',
  },
  {
    label: 'testnet v2 with a bech32 instead of a bech32m checksum',
    value: 'tb1z0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqglt7rf',
  },
  {
    label: 'mainnet v16 with a bech32 instead of a bech32m checksum',
    value: 'BC1S0XLXVLHEMJA6C4DQV22UAPCTQUPFHLXM9H8Z3K2E72Q4K9HCZ7VQ54WELL',
  },
  {
    label: 'mainnet v0 with a bech32m instead of a bech32 checksum',
    value: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kemeawh',
  },
  {
    label: 'testnet v0 with a bech32m instead of a bech32 checksum',
    value: 'tb1q0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vq24jc47',
  },
  {
    label: 'invalid character in checksum',
    value: 'bc1p38j9r5y49hruaue7wxjce0updqjuyyx0kh56v8s25huc6995vvpql3jow4',
  },
  {
    label: 'invalid witness version 17',
    value: 'BC130XLXVLHEMJA6C4DQV22UAPCTQUPFHLXM9H8Z3K2E72Q4K9HCZ7VQ7ZWS8R',
  },
  { label: 'invalid program length, 1 byte', value: 'bc1pw5dgrnzv' },
  {
    label: 'invalid program length, 41 bytes in bech32m',
    value: 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7v8n0nx0muaewav253zgeav',
  },
  {
    label: 'mixed case on a v1 address',
    value: 'tb1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vq47Zagq',
  },
  {
    label: 'zero padding of more than 4 bits on a v1 address',
    value: 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7v07qwwzcrf',
  },
  {
    label: 'non-zero padding in 8-to-5 conversion on a v1 address',
    value: 'tb1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vpggkg4j',
  },
  { label: 'base58 version of no Bitcoin network', value: '24kPZCmVgzfkpGdXExy56234MRHrsqQxNWE' },
  { label: 'base58check checksum mismatch', value: '1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMJ' },
];

export type LiquidNetworkName = 'liquid' | 'testnet' | 'regtest';

export interface LiquidAddressVector extends Vector {
  network: LiquidNetworkName;
  unconfidential: string;
  blindingPubkeyHex: string;
  scriptHex: string;
}

const BLINDING_PUBKEY_HEX = '03a398eed59a2368563bbd2bc68a7ccdbbd6dcbf43b298edc810d22edb6d761800';

export const LIQUID_CONFIDENTIAL_P2WPKH: LiquidAddressVector = {
  label: 'mainnet confidential P2WPKH',
  value:
    'lq1qqw3e3mk4ng3ks43mh54udznuekaadh9lgwef3mwgzrfzakmdwcvqqag7wm5pnyvk632fg8z96xe6xgl3gvaavgmwvhd5rzfsv',
  network: 'liquid',
  unconfidential: 'ex1qw508d6qejxtdg4y5r3zarvary0c5xw7kxw5fx4',
  blindingPubkeyHex: BLINDING_PUBKEY_HEX,
  scriptHex: '0014751e76e8199196d454941c45d1b3a323f1433bd6',
};

export const VALID_LIQUID_ADDRESSES: readonly LiquidAddressVector[] = [
  LIQUID_CONFIDENTIAL_P2WPKH,
  {
    label: 'mainnet confidential P2WSH',
    value:
      'lq1qqw3e3mk4ng3ks43mh54udznuekaadh9lgwef3mwgzrfzakmdwcvqqxrrzs7pf3gkdqzt6xfqxdtd5ymvnpt83n2dy7sm333jjczfqvnz70ph9pqzw9hq',
    network: 'liquid',
    unconfidential: 'ex1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qyhzwvh',
    blindingPubkeyHex: BLINDING_PUBKEY_HEX,
    scriptHex: '00201863143c14c5166804bd19203356da136c985678cd4d27a1b8c6329604903262',
  },
  {
    label: 'mainnet confidential P2PKH',
    value: 'VTq5PiqhqHUts2a3782Pvh9wbpo2ceoCwhGLwcvHYD5uG3fTH8nwNrgCogTgXCFYeqM1gN2ZPSCEqDyp',
    network: 'liquid',
    unconfidential: 'Q7wegLt2qMGhm28vch6VTzvpzs8KXvs4X7',
    blindingPubkeyHex: BLINDING_PUBKEY_HEX,
    scriptHex: '76a914751e76e8199196d454941c45d1b3a323f1433bd688ac',
  },
  {
    label: 'mainnet confidential P2SH-P2WPKH',
    value: 'VJLGus2vPJMhsGrPkczuSSwxXcd5c7VJnoZw9Td2wYQWdejhAersddAcjZtfTH1gnhYeEhyjF6jsgaVe',
    network: 'liquid',
    unconfidential: 'GzQqaEugGVFJWw7E2P8LxN363S8NWdL9ce',
    blindingPubkeyHex: BLINDING_PUBKEY_HEX,
    scriptHex: 'a914bcfeb728b584253d5f3f70bcb780e9ef218a68f487',
  },
  {
    label: 'regtest confidential P2WPKH',
    value:
      'el1qqw3e3mk4ng3ks43mh54udznuekaadh9lgwef3mwgzrfzakmdwcvqpe4ppdaa3t44v3zv2u6w56pv6tc666fvgzaclqjnkz0sd',
    network: 'regtest',
    unconfidential: 'ert1qu6ssk77c466kg3x9wd82dqkd9udddykyfykm9k',
    blindingPubkeyHex: BLINDING_PUBKEY_HEX,
    scriptHex: '0014e6a10b7bd8aeb56444c5734ea682cd2f1ad692c4',
  },
  {
    label: 'regtest confidential P2WSH',
    value:
      'el1qqw3e3mk4ng3ks43mh54udznuekaadh9lgwef3mwgzrfzakmdwcvqqfxftvrt6mm8ee4u7cj8x9uhz0tqwsc6hxuxl9sccxuqa682k2p34j69q77djwvn',
    network: 'regtest',
    unconfidential: 'ert1qyny4kp4adanuu670vfrnz7t384s8gvdtnwr0jcvvrwqwar4t9qcs2m7c20',
    blindingPubkeyHex: BLINDING_PUBKEY_HEX,
    scriptHex: '002024c95b06bd6f67ce6bcf62473179713d607431ab9b86f9618c1b80ee8eab2831',
  },
];

export const INVALID_LIQUID_ADDRESSES: readonly Vector[] = [
  {
    label: 'blech32 checksum mismatch',
    value:
      'lq1qqf8er278e6nyvuwtgf39e6ewvdcnjupn9a86rzpx655y5lhkt0walu3djf9cklkxd3ryld97hu8h3xkcgh3re9e3h8zqv2z0mt0aspg',
  },
  {
    label: 'base58 checksum mismatch',
    value: 'VTq5PiqhqHUts2a3782Pvh9wbpo2ceoCwhGLwcvHYD5uG3fTH8nwNrgCogTgXCFYeqM1gN2ZPSCEqDyq',
  },
  { label: 'Bitcoin mainnet address', value: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4' },
];

export type AltUsdtChain = 'tron' | 'solana' | 'ethereum';

export interface AltUsdtAddressVector extends Vector {
  chain: AltUsdtChain;
}

export const VALID_ALT_USDT_ADDRESSES: readonly AltUsdtAddressVector[] = [
  { label: 'TRON USDT contract', value: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', chain: 'tron' },
  { label: 'TRON account', value: 'TDzaPQXdb1tDzq4Hacpwp1XT4Br1ZFHVPU', chain: 'tron' },
  {
    label: 'Solana USDT mint',
    value: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    chain: 'solana',
  },
  {
    label: 'Ethereum EIP-55 checksummed',
    value: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
    chain: 'ethereum',
  },
];

export function altUsdtAddress(chain: AltUsdtChain): string {
  const vector = VALID_ALT_USDT_ADDRESSES.find(v => v.chain === chain);
  if (!vector) {
    throw new Error(`No valid ${chain} vector`);
  }
  return vector.value;
}

export const INVALID_ALT_USDT_ADDRESSES: readonly AltUsdtAddressVector[] = [
  {
    label: 'TRON USDT contract with a broken checksum',
    value: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6X',
    chain: 'tron',
  },
  {
    label: 'TRON account with a broken checksum',
    value: 'TDzaPQXdb1tDzq4Hacpwp1XT4Br1ZFHVPV',
    chain: 'tron',
  },
  {
    label: 'Solana mint truncated to 40 characters',
    value: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8Ben',
    chain: 'solana',
  },
  {
    label: 'Ethereum address one hex digit short',
    value: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAe',
    chain: 'ethereum',
  },
];

export type AltUsdtNetwork = 'tron' | 'ethereum' | 'bsc' | 'polygon';

export interface AltUsdtPaymentUriVector extends Vector {
  network: AltUsdtNetwork;
  /** Address format of the recipient inside the URI. */
  chain: AltUsdtChain;
  address: string;
  /** 38.78 USDt in the wallet's 8-decimal smallest unit. */
  amount: number;
}

export const ALT_USDT_PAYMENT_URIS: readonly AltUsdtPaymentUriVector[] = [
  {
    label: 'USDt on TRON',
    value: 'tron:TPA9hWCpAjC2bN978L8KrBNBUuVAc1VbwX?amount=38.78',
    network: 'tron',
    chain: 'tron',
    address: 'TPA9hWCpAjC2bN978L8KrBNBUuVAc1VbwX',
    amount: 3_878_000_000,
  },
  {
    label: 'USDt on BSC',
    value:
      'ethereum:0x55d398326f99059ff775485246999027b3197955@56/transfer?address=0x3a1F63f48154EF1DEB3eCdd25260EFC8fe0F0F3F&uint256=3.878e19',
    network: 'bsc',
    chain: 'ethereum',
    address: '0x3a1F63f48154EF1DEB3eCdd25260EFC8fe0F0F3F',
    amount: 3_878_000_000,
  },
  {
    label: 'USDt on Ethereum',
    value:
      'ethereum:0xdAC17F958D2ee523a2206206994597C13D831ec7@1/transfer?address=0xfDCDe83f147a1d72a716f693dF9b36977648A778&uint256=3.878e7',
    network: 'ethereum',
    chain: 'ethereum',
    address: '0xfDCDe83f147a1d72a716f693dF9b36977648A778',
    amount: 3_878_000_000,
  },
  {
    label: 'USDt on Polygon',
    value:
      'ethereum:0xc2132D05D31c914a87C6611C10748AEb04B58e8F@137/transfer?address=0xaa4c296a0ff9b8257807cF3a56E0dD7DfFbe0224&uint256=3.878e7',
    network: 'polygon',
    chain: 'ethereum',
    address: '0xaa4c296a0ff9b8257807cF3a56E0dD7DfFbe0224',
    amount: 3_878_000_000,
  },
];

export function altUsdtPaymentUri(network: AltUsdtNetwork): AltUsdtPaymentUriVector {
  const vector = ALT_USDT_PAYMENT_URIS.find(v => v.network === network);
  if (!vector) {
    throw new Error(`No ${network} payment URI vector`);
  }
  return vector;
}

export interface Bip21Vector extends Vector {
  address: string;
}

export interface DecodedBip21Vector extends Bip21Vector {
  amount: number | null;
  uriLabel: string | null;
  message: string | null;
}

const BIP21_ADDRESS = BITCOIN_P2PKH.value;

export const VALID_BIP21_URIS: readonly DecodedBip21Vector[] = [
  {
    label: 'just the address',
    value: `bitcoin:${BIP21_ADDRESS}`,
    address: BIP21_ADDRESS,
    amount: null,
    uriLabel: null,
    message: null,
  },
  {
    label: 'address with name',
    value: `bitcoin:${BIP21_ADDRESS}?label=Luke-Jr`,
    address: BIP21_ADDRESS,
    amount: null,
    uriLabel: 'Luke-Jr',
    message: null,
  },
  {
    label: 'request 20.30 BTC to Luke-Jr',
    value: `bitcoin:${BIP21_ADDRESS}?amount=20.3&label=Luke-Jr`,
    address: BIP21_ADDRESS,
    amount: 2_030_000_000,
    uriLabel: 'Luke-Jr',
    message: null,
  },
  {
    label: 'request 50 BTC with message',
    value: `bitcoin:${BIP21_ADDRESS}?amount=50&label=Luke-Jr&message=Donation%20for%20project%20xyz`,
    address: BIP21_ADDRESS,
    amount: 5_000_000_000,
    uriLabel: 'Luke-Jr',
    message: 'Donation for project xyz',
  },
  {
    label: 'unknown optional parameters',
    value: `bitcoin:${BIP21_ADDRESS}?somethingyoudontunderstand=50&somethingelseyoudontget=999`,
    address: BIP21_ADDRESS,
    amount: null,
    uriLabel: null,
    message: null,
  },
];

export const INVALID_BIP21_URIS: readonly Bip21Vector[] = [
  {
    label: 'unknown required req- parameters',
    value: `bitcoin:${BIP21_ADDRESS}?req-somethingyoudontunderstand=50&req-somethingelseyoudontget=999`,
    address: BIP21_ADDRESS,
  },
];
