// Metadata is intentionally never imported at runtime, so this test is the sync guard.
import en from '../../src/i18n/locales/en.json';
import meta from '../../src/i18n/meta/en.json';

const translations: Record<string, unknown> = en;
const approvals: Record<string, { approved?: unknown }> = meta;

describe('en locale approval metadata', () => {
  it('has metadata for every translation key', () => {
    const missing = Object.keys(translations).filter(key => !Object.hasOwn(approvals, key));
    expect(missing).toEqual([]);
  });

  it('has no metadata key without a matching translation', () => {
    const orphaned = Object.keys(approvals).filter(key => !Object.hasOwn(translations, key));
    expect(orphaned).toEqual([]);
  });

  it('gives every metadata entry a boolean approved field', () => {
    const invalid = Object.entries(approvals)
      .filter(([, value]) => typeof value?.approved !== 'boolean')
      .map(([key]) => key);
    expect(invalid).toEqual([]);
  });

  it('keeps the runtime locale string-only', () => {
    const nonString = Object.entries(translations)
      .filter(([, value]) => typeof value !== 'string')
      .map(([key]) => key);
    expect(nonString).toEqual([]);
  });
});
