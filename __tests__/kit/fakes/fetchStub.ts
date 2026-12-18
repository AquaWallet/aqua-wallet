export interface RecordedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

export interface FetchReply {
  status?: number;
  json?: unknown;
  text?: string;
  headers?: Record<string, string>;
  abort?: boolean;
}

interface Route {
  pattern: string | RegExp;
  replies: FetchReply[];
}

// search() ignores a RegExp's g flag and lastIndex, so a /g pattern matches on every call.
const matches = (pattern: string | RegExp, url: string): boolean =>
  typeof pattern === 'string' ? url.includes(pattern) : url.search(pattern) !== -1;

// Services test `error instanceof Error && error.name === 'AbortError'`; Node's DOMException comes
// from outside jest's sandbox realm and fails that instanceof.
const abortError = (): Error => {
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
};

// Built in the sandbox realm on purpose: Node's Response parses JSON in its own realm, and those
// objects fail toStrictEqual against literals.
const toResponse = (url: string, reply: FetchReply): Response => {
  const status = reply.status ?? 200;
  const isJson = reply.text === undefined && reply.json !== undefined;
  const body = reply.text ?? (isJson ? JSON.stringify(reply.json) : '');
  const headers = new Headers({
    'content-type': isJson ? 'application/json' : 'text/plain;charset=UTF-8',
  });
  for (const [name, value] of Object.entries(reply.headers ?? {})) {
    headers.set(name, value);
  }
  const response = {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    url,
    headers,
    json: async (): Promise<unknown> => JSON.parse(body),
    text: async (): Promise<string> => body,
  };
  return response as unknown as Response;
};

export class FetchStub {
  readonly calls: RecordedRequest[] = [];
  private readonly routes: Route[] = [];

  on(pattern: string | RegExp, ...replies: FetchReply[]): this {
    if (replies.length === 0) {
      throw new Error(`FetchStub.on(${String(pattern)}) needs at least one reply`);
    }
    this.routes.push({ pattern, replies: [...replies] });
    return this;
  }

  install(): this {
    globalThis.fetch = this.fetch;
    return this;
  }

  assertNeverCalled(pattern: string | RegExp): void {
    const hits = this.calls
      .filter(call => matches(pattern, call.url))
      .map(call => `${call.method} ${call.url}`);
    expect(hits).toEqual([]);
  }

  private readonly fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = typeof input === 'string' ? input : 'url' in input ? input.url : input.href;
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = init?.body;
    this.calls.push({
      url,
      method,
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: body === undefined || body === null ? null : String(body),
    });

    const route = this.routes.find(r => r.replies.length > 0 && matches(r.pattern, url));
    if (!route) {
      const known = this.routes.some(r => matches(r.pattern, url));
      throw new Error(`FetchStub: ${known ? 'no reply left for' : 'unexpected'} ${method} ${url}`);
    }
    const reply = route.replies.shift() as FetchReply;
    if (reply.abort) {
      throw abortError();
    }
    return toResponse(url, reply);
  };
}

// The global setup reinstalls the network guard after each test, so nothing restores here.
export function installFetchStub(): FetchStub {
  return new FetchStub().install();
}
