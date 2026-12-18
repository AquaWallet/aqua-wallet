/**
 * URL validation for custom Electrum server settings.
 *
 * Accepts bare hostnames with optional port (blockstream.info:700),
 * and http/https prefixed URLs. Does NOT accept ssl:// prefix — users
 * should enter the hostname directly without a scheme prefix.
 */
import { t } from '../../i18n';

// Intentionally permissive — supports onion addresses, bare host:port
// (e.g. blockstream.info:700), and non-standard TLDs.
export const ELECTRUM_URL_REGEX =
  /^(https?:\/\/)?(www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_+.~#?&/=]*)$/;

export function validateElectrumUrl(url: string): boolean {
  return ELECTRUM_URL_REGEX.test(url.trim());
}

/** Empty is allowed (optional field); non-empty must pass URL validation. */
export function getElectrumUrlValidationError(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) {
    return null;
  }
  return validateElectrumUrl(trimmed) ? null : t('pleaseEnterAValidUrl');
}

export function getElectrumAtLeastOneUrlError(btcUrl: string, liquidUrl: string): string | null {
  if (!btcUrl.trim() && !liquidUrl.trim()) {
    return t('electrumServerAtLeastOneUrl');
  }
  return null;
}
