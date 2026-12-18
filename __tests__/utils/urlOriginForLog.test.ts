import { urlOriginForLog } from '../../src/utils/logger';

describe('urlOriginForLog', () => {
  it.each([
    ['https://example.com:8443/pop?preimage=abc#x', 'https://example.com:8443'],
    ['https://user:secret@example.com/path', 'https://example.com'],
    ['lightning:lnbc1secret', 'lightning:'],
    ['lightning://lnurl1secret', 'lightning:'],
    ['aqua://lnbc1secret', 'aqua:'],
    ['wss://api.example.com/ws?token=abc', 'wss://api.example.com'],
    ['not a url', '<unrecognized url>'],
  ])('%s → %s', (url, expected) => {
    expect(urlOriginForLog(url)).toBe(expected);
  });
});
