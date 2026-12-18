import { bech32 } from 'bech32';
import { decodeLnurlToUrl } from '../../src/services/address/lightningUri';
import { isValidLNURL } from '../../src/services/address/patterns';
import {
  VALID_LNURL_BECH32_1 as LNURL,
  VALID_LNURL_DECODED_URL_1 as LNURL_URL,
  VALID_LNURL_BECH32_2,
  VALID_LNURL_DECODED_URL_2,
} from '../kit/vectors/invoices';

const lnurlEncoding = (text: string): string =>
  bech32.encode('lnurl', bech32.toWords(Buffer.from(text, 'utf8')), 1023);

// isValidLNURL gates parseInput's LNURL branch and decodeLnurlToUrl feeds resolveAddress,
// so every row checks both: an input must never pass one and fail the other.
test.each<[string, string, string | null]>([
  ['bare bech32', LNURL, LNURL_URL],
  ['another bech32', VALID_LNURL_BECH32_2, VALID_LNURL_DECODED_URL_2],
  ['uppercase bech32', LNURL.toUpperCase(), LNURL_URL],
  ['lightning: wrapper', `lightning:${LNURL}`, LNURL_URL],
  ['uppercase lightning: QR', `LIGHTNING:${LNURL.toUpperCase()}`, LNURL_URL],
  ['lightning:// wrapper', `lightning://${LNURL}`, LNURL_URL],
  [
    'LUD-01 https fallback',
    `https://service.com/redeem?lightning=${LNURL.toUpperCase()}`,
    LNURL_URL,
  ],
  ['LUD-01 fallback after another param', `https://service.com/?a=1&lightning=${LNURL}`, LNURL_URL],
  [
    'LUD-01 fallback carrying a LUD-17 URL',
    'https://service.com/?lightning=lnurlp%3A%2F%2Fservice.com%2Fpay',
    'https://service.com/pay',
  ],
  ['LUD-17 lnurlp', 'lnurlp://service.com/pay', 'https://service.com/pay'],
  ['LUD-17 lnurlw', 'lnurlw://service.com/withdraw', 'https://service.com/withdraw'],
  ['LUD-17 lnurlc', 'lnurlc://service.com/channel', 'https://service.com/channel'],
  ['LUD-17 keyauth', 'keyauth://service.com/auth', 'https://service.com/auth'],
  ['LUD-17 uppercase scheme', 'LNURLP://service.com/Pay', 'https://service.com/Pay'],
  ['LUD-17 single colon', 'lnurlp:service.com/pay', 'https://service.com/pay'],
  ['LUD-17 in lightning:', 'lightning:lnurlp://service.com/pay', 'https://service.com/pay'],
  ['LUD-17 onion', 'lnurlp://abcdef.onion/pay', 'http://abcdef.onion/pay'],
  ['LUD-17 onion trailing dot', 'lnurlp://abcdef.onion./pay', 'http://abcdef.onion./pay'],
  ['LUD-17 onion with port', 'lnurlp://abcdef.onion:8080/pay', 'http://abcdef.onion:8080/pay'],
  ['empty', '', null],
  ['plain text', 'not-an-lnurl', null],
  ['lnurl prefix without bech32 data', 'lnurlabc', null],
  ['bad bech32 checksum', 'lnurl1invalidbech32data', null],
  ['valid bech32 that decodes to text, not a URL', lnurlEncoding('hello world'), null],
  ['bech32 inside other text', `pay ${LNURL} now`, null],
  [
    'bech32 of plain http to a host that only looks like an onion',
    lnurlEncoding('http://attacker.example\\.onion/pay'),
    null,
  ],
  ['bare lightning:', 'lightning:', null],
  ['lightning: invoice', 'lightning:lnbc10u1pjexample', null],
  ['LUD-17 without host', 'lnurlp://', null],
  ['LUD-17 single colon without host', 'lnurlp:/pay', null],
  ['https URL without lightning=', 'https://service.com/pay', null],
  ['https fallback holding junk', 'https://service.com/?lightning=nope', null],
  ['BIP21 carrying an LNURL', `bitcoin:bc1qexample?lightning=${LNURL}`, null],
])('%s', (_, input, expected) => {
  expect(decodeLnurlToUrl(input)).toBe(expected);
  expect(isValidLNURL(input)).toBe(expected !== null);
});
