/** `Linking.openURL` opens any scheme, including the app's own `bitcoin:` and `lightning:`. */
export function isHttpsUrl(value: string): boolean {
  return value.trim().toLowerCase().startsWith('https://');
}
