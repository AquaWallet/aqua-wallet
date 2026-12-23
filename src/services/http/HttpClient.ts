import { logger } from '../../utils/logger';
import { toCamel } from '../../utils/caseConvert';
import type { LocalizableError, ErrorLocalizationContext } from '../errors/LocalizableError';

const DEFAULT_TIMEOUT_MS = 10_000;

export class HttpError extends Error {
  readonly status: number;
  readonly body?: unknown;
  /** Delta-seconds `Retry-After`, when the response sent one. */
  readonly retryAfterSeconds?: number;

  constructor(status: number, message: string, body?: unknown, retryAfterSeconds?: number) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.body = body;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class HttpTimeoutError extends HttpError implements LocalizableError {
  constructor(message: string) {
    super(0, message);
    this.name = 'HttpTimeoutError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('errorRequestTimedOut');
  }
}

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface HttpClientOptions {
  timeoutMs?: number;
  convertToCamel?: boolean;
  /**
   * Called by authedRequest() to resolve a Bearer token.
   * Inject this in subclasses that own authenticated endpoints so the
   * transport stays decoupled from app-layer services (appService, accountService).
   */
  getToken?: () => Promise<string>;
  /** Extra headers resolved per request, for host-specific needs such as a dev tunnel's bypass header. */
  headers?: () => Record<string, string>;
}

interface HttpRequestOptions {
  body?: unknown;
  /** Sent as `Authorization: Bearer <token>`. */
  token?: string;
  /** Sent verbatim as the `Authorization` header, for endpoints that expect a raw credential rather than a Bearer token. */
  authorization?: string;
  query?: Record<string, string | boolean | undefined>;
  /** Logged and put in error messages in place of `path`, for paths that carry a secret. */
  logPath?: string;
}

/** Noviuz sends delta-seconds. An HTTP-date is ignored. */
function retryAfterSeconds(headers: { get(name: string): string | null }): number | undefined {
  const raw = headers.get('retry-after');
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 0) return undefined;
  return seconds;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function extractErrorMessage(json: unknown): string | undefined {
  if (!isRecord(json)) {
    return undefined;
  }
  if (typeof json.message === 'string') return json.message;
  // The swap API returns `error` as a bare string and its text is load-bearing: a
  // 400 saying cooperative claim is disabled means fall back to the script path.
  if (typeof json.error === 'string') return json.error;
  if (isRecord(json.error) && typeof json.error.message === 'string') return json.error.message;
  if (typeof json.detail === 'string') return json.detail;
  if (typeof json.result === 'string') return json.result;
  if (isRecord(json.result) && typeof json.result.message === 'string') return json.result.message;
  if (isRecord(json.result) && typeof json.result.error === 'string') return json.result.error;
  return undefined;
}

/**
 * Shared JSON-over-HTTP transport: AbortController timeout, Bearer or raw
 * Authorization, content-type validation, structured error parsing, optional
 * snake→camel response conversion and a per-client envelope hook.
 *
 * Extend this class and call the protected request() / authedRequest() methods.
 */
export abstract class HttpClient {
  private readonly timeoutMs: number;
  private readonly convertToCamel: boolean;
  private readonly getToken?: () => Promise<string>;
  private readonly extraHeaders?: () => Record<string, string>;

  constructor(
    private readonly baseUrl: string | (() => string),
    private readonly logTag: string,
    options: HttpClientOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.convertToCamel = options.convertToCamel ?? false;
    this.getToken = options.getToken;
    this.extraHeaders = options.headers;
  }

  /** Override to peel a provider-specific envelope off a successful JSON body. */
  protected unwrapResponse(json: unknown): unknown {
    return json;
  }

  protected async authedRequest<T>(method: HttpMethod, path: string, body?: unknown): Promise<T> {
    if (!this.getToken) throw new Error('No getToken configured for this client');
    const token = await this.getToken();
    return this.request<T>(method, path, { body, token });
  }

  protected async request<T>(
    method: HttpMethod,
    path: string,
    opts: HttpRequestOptions = {},
  ): Promise<T> {
    const { body, token, authorization, query, logPath = path } = opts;
    const resolvedBaseUrl = typeof this.baseUrl === 'function' ? this.baseUrl() : this.baseUrl;
    let url = `${resolvedBaseUrl}${path}`;
    if (query) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) {
          params.set(key, String(value));
        }
      }
      const qs = params.toString();
      if (qs) {
        url += path.includes('?') ? `&${qs}` : `?${qs}`;
      }
    }

    logger.debug(this.logTag, `${method} ${logPath}`);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

    // FormData bodies (multipart file uploads) must not be JSON-stringified, and fetch needs to
    // set its own Content-Type so the multipart boundary is included.
    const isMultipart = body instanceof FormData;

    try {
      const headers: Record<string, string> = {
        ...this.extraHeaders?.(),
        Accept: 'application/json',
        ...(body !== undefined && !isMultipart ? { 'Content-Type': 'application/json' } : {}),
        ...(authorization
          ? { Authorization: authorization }
          : token
          ? { Authorization: `Bearer ${token}` }
          : {}),
      };

      const response = await fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : isMultipart ? body : JSON.stringify(body),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const contentType = response.headers.get('content-type');
      if (!contentType?.includes('application/json')) {
        const text = await response.text();
        logger.error(this.logTag, `Non-JSON response from ${method} ${logPath}`, {
          status: response.status,
          contentType,
          bodyPreview: text.substring(0, 200),
        });
        throw new HttpError(
          response.status,
          `Unexpected response type: ${contentType ?? 'unknown'}`,
        );
      }

      const json: unknown = await response.json();

      if (!response.ok) {
        const message = extractErrorMessage(json) ?? `HTTP ${response.status}`;
        logger.error(this.logTag, `Error from ${method} ${logPath}`, {
          status: response.status,
          message,
        });
        // The parsed body travels with the error, so a caller can tell an API
        // answer (a 404 for an unknown resource) from a proxy's status page.
        throw new HttpError(response.status, message, json, retryAfterSeconds(response.headers));
      }

      logger.debug(this.logTag, `Response from ${method} ${logPath}`);
      const payload = this.unwrapResponse(json);
      return this.convertToCamel ? toCamel<T>(payload) : (payload as T);
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof Error && error.name === 'AbortError') {
        throw new HttpTimeoutError(`Request timeout: ${method} ${logPath}`);
      }
      throw error;
    }
  }
}
