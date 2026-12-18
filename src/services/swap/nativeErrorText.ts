// kind=API, msg=HTTPStatusNotSuccess(400, Object {"error": String("…")})

const RUST_STRING = /String\("((?:[^"\\]|\\.)*)"\)/g;
const ERROR_FIELD = /"error":\s*String\("((?:[^"\\]|\\.)*)"\)/;
const HTTP_STATUS = /HTTPStatusNotSuccess\((\d{3})\b/;

const unescape = (s: string): string => s.replace(/\\(["\\])/g, '$1');

export function readableNativeError(raw: string): string {
  if (!raw) return raw;

  const field = ERROR_FIELD.exec(raw);
  let message = field ? unescape(field[1]) : undefined;

  if (message === undefined) {
    const all = [...raw.matchAll(RUST_STRING)];
    if (all.length > 0) message = unescape(all[all.length - 1][1]);
  }

  const status = HTTP_STATUS.exec(raw)?.[1];

  if (message === undefined) {
    return status ? `HTTP ${status}` : raw;
  }

  return status ? `${message} (HTTP ${status})` : message;
}
