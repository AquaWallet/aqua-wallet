// slice() cuts UTF-16 units, so a cut inside a surrogate pair leaves a lone surrogate that renders
// as a replacement glyph. The text is server-controlled, so the half character is dropped.
export function truncateChars(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastUnit = cut.charCodeAt(cut.length - 1);
  return lastUnit >= 0xd800 && lastUnit <= 0xdbff ? cut.slice(0, -1) : cut;
}
