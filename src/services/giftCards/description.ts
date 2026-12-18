import { isHttpsUrl } from '../../utils/isHttpsUrl';
import type { GiftCardDescriptionBlock, GiftCardDescriptionPart } from './types';

/**
 * Provider descriptions arrive as HTML (with U+2028/U+2029 separators) or Markdown; the details
 * screen shows text with Markdown links kept tappable. For HTML, strip markup before decoding
 * entities to avoid treating escaped tags as real HTML.
 */

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  apos: "'",
  gt: '>',
  hellip: '\u2026',
  ldquo: '\u201c',
  lsquo: '\u2018',
  lt: '<',
  mdash: '\u2014',
  ndash: '\u2013',
  nbsp: ' ',
  quot: '"',
  rdquo: '\u201d',
  rsquo: '\u2019',
};

const MAX_CODE_POINT = 0x10ffff;
const SURROGATE_START = 0xd800;
const SURROGATE_END = 0xdfff;
const BULLET = '\u2022';

function stripTags(html: string): string {
  return (
    html
      .replace(/<br\b[^>]*>/gi, '\n')
      .replace(/\s*<li\b[^>]*>/gi, `\n${BULLET} `)
      .replace(/<\/(?:p|ul|ol|div|h[1-6])\s*>/gi, '\n\n')
      // Requiring a letter after `<` leaves a literal "a < b" alone.
      .replace(/<\/?[a-z][^>]*>/gi, '')
  );
}

// String.fromCodePoint accepts lone surrogates, so reject them explicitly.
function isEncodable(codePoint: number): boolean {
  return (
    Number.isInteger(codePoint) &&
    codePoint > 0 &&
    codePoint <= MAX_CODE_POINT &&
    !(codePoint >= SURROGATE_START && codePoint <= SURROGATE_END)
  );
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, body: string) => {
    if (body.startsWith('#')) {
      const isHex = body[1] === 'x' || body[1] === 'X';
      const codePoint = parseInt(isHex ? body.slice(2) : body.slice(1), isHex ? 16 : 10);
      return isEncodable(codePoint) ? String.fromCodePoint(codePoint) : entity;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? entity;
  });
}

function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2028\u2029]/g, '\n')
    .split('\n')
    .map(line => line.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function toPlainDescription(raw: string): string {
  return normalizeWhitespace(decodeEntities(stripTags(raw)));
}

export function textDescription(text: string): GiftCardDescriptionBlock[] {
  return text
    .split(/\n{2,}/)
    .filter(paragraph => paragraph.trim())
    .map(paragraph => ({ kind: 'paragraph', parts: [{ text: paragraph }] }));
}

const MARKDOWN_HEADING = /^\s{0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/;
const MARKDOWN_RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const MARKDOWN_LIST_ITEM = /^\s*(?:([-*+])|(\d{1,9})[.)])\s+(.*)$/;
const BARE_URL = /https:\/\/[^\s<>()[\]]+/gi;
/** Sentence punctuation right after a bare URL belongs to the sentence. */
const URL_TRAILING_PUNCTUATION = /[.,;:!?'"]+$/;

const MARKDOWN_ESCAPE = /\\([\\`*_{}[\]()#+\-.!])/g;
/** Escaped characters are parked in the Private Use Area so the emphasis rules can't match them. */
const ESCAPE_PLACEHOLDER_BASE = 0xe000;
const ESCAPE_PLACEHOLDER = /[\ue000-\ue0ff]/g;

/**
 * A link survives inline stripping as `START label SEPARATOR index END` (Private Use Area
 * characters, after the escape placeholders), and is split into its own part at the end. Its URL
 * waits in a side list, so nothing inside the text can be mistaken for one.
 */
const LINK_START = '\ue100';
const LINK_SEPARATOR = '\ue101';
const LINK_END = '\ue102';
const LINK_TOKEN = /\ue100([^\ue101]*)\ue101(\d+)\ue102/g;
const MARKDOWN_LINK = /\[([^\]]+)\]\(([^)]*)\)/g;

function restoreEscapes(text: string): string {
  return text.replace(ESCAPE_PLACEHOLDER, placeholder =>
    String.fromCharCode(placeholder.charCodeAt(0) - ESCAPE_PLACEHOLDER_BASE),
  );
}

function stripInlineMarkdown(line: string, urls: string[]): string {
  return restoreEscapes(
    line
      .replace(MARKDOWN_ESCAPE, (_, char: string) =>
        String.fromCharCode(ESCAPE_PLACEHOLDER_BASE + char.charCodeAt(0)),
      )
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(MARKDOWN_LINK, (_, label: string, url: string) => {
        const target = restoreEscapes(url.trim());
        if (!isHttpsUrl(target)) {
          return label;
        }
        const index = urls.push(target) - 1;
        return `${LINK_START}${label}${LINK_SEPARATOR}${index}${LINK_END}`;
      })
      .replace(/(\*\*|__)(.+?)\1/g, '$2')
      // Single `*` only: a single `_` is too common inside words and URLs to treat as emphasis.
      .replace(/\*(\S(?:.*?\S)?)\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1'),
  );
}

function autolink(text: string): GiftCardDescriptionPart[] {
  const parts: GiftCardDescriptionPart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(BARE_URL)) {
    const url = match[0].replace(URL_TRAILING_PUNCTUATION, '');
    if (match.index > cursor) {
      parts.push({ text: text.slice(cursor, match.index) });
    }
    parts.push({ text: url, url });
    cursor = match.index + url.length;
  }
  if (cursor < text.length) {
    parts.push({ text: text.slice(cursor) });
  }
  return parts;
}

function splitLinks(text: string, urls: string[]): GiftCardDescriptionPart[] {
  const parts: GiftCardDescriptionPart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(LINK_TOKEN)) {
    if (match.index > cursor) {
      parts.push(...autolink(text.slice(cursor, match.index)));
    }
    parts.push({ text: match[1], url: urls[Number(match[2])] });
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) {
    parts.push(...autolink(text.slice(cursor)));
  }
  return parts;
}

function toParts(line: string, urls: string[]): GiftCardDescriptionPart[] {
  return splitLinks(stripInlineMarkdown(line.trim(), urls), urls).filter(part => part.text);
}

const isLinkOnly = (parts: GiftCardDescriptionPart[]) =>
  parts.length > 0 && parts.every(part => part.url || !part.text.trim());

/**
 * Markdown as headings, paragraphs and list items. A line under a list item continues it
 * (indented or not, as Markdown allows), unless it is a link alone at the left margin: that
 * starts its own paragraph. Only https links stay tappable; any other target keeps just its label.
 */
export function markdownToDescription(raw: string): GiftCardDescriptionBlock[] {
  const urls: string[] = [];
  const blocks: GiftCardDescriptionBlock[] = [];
  // The block later lines may still extend; null after a blank line, heading or link line.
  let open: Extract<GiftCardDescriptionBlock, { kind: 'paragraph' | 'listItem' }> | null = null;

  for (const line of raw.split(/\r\n?|\n|[\u2028\u2029]/)) {
    if (!line.trim() || MARKDOWN_RULE.test(line)) {
      open = null;
      continue;
    }
    const heading = line.match(MARKDOWN_HEADING);
    if (heading) {
      blocks.push({ kind: 'heading', parts: toParts(heading[1], urls) });
      open = null;
      continue;
    }
    const item = line.match(MARKDOWN_LIST_ITEM);
    if (item) {
      open = {
        kind: 'listItem',
        marker: item[2] ? `${item[2]}.` : BULLET,
        parts: toParts(item[3], urls),
      };
      blocks.push(open);
      continue;
    }
    const parts = toParts(line, urls);
    const isIndented = /^\s/.test(line);
    if (isLinkOnly(parts) && !(open?.kind === 'listItem' && isIndented)) {
      blocks.push({ kind: 'paragraph', parts });
      open = null;
      continue;
    }
    if (open) {
      open.parts.push({ text: '\n' }, ...parts);
      continue;
    }
    open = { kind: 'paragraph', parts };
    blocks.push(open);
  }
  return blocks.filter(block => block.parts.length > 0);
}
