/**
 * Minimal stand-in for the global WebSocket, for socket-lifecycle tests.
 *
 * Lives in a `.helper.ts` because jest.config ignores that suffix - a double in
 * a `.test.ts` file would be collected as an empty suite.
 *
 * `close()` records the call and nothing else, like React Native on Android,
 * where a close issued before the handshake finished is dropped and one issued
 * after it reports back asynchronously. A test that needs the close event
 * fires `drop()`.
 */

type Handler<T> = ((arg: T) => void) | null;

export class FakeWebSocket {
  static created: FakeWebSocket[] = [];

  static reset(): void {
    FakeWebSocket.created = [];
  }

  static get last(): FakeWebSocket {
    const socket = FakeWebSocket.created[FakeWebSocket.created.length - 1];
    if (!socket) throw new Error('No FakeWebSocket has been constructed');
    return socket;
  }

  readonly sent: string[] = [];
  closeCalls = 0;

  onopen: Handler<void> = null;
  onmessage: Handler<{ data: unknown }> = null;
  onerror: Handler<unknown> = null;
  onclose: Handler<void> = null;

  constructor(readonly url: string) {
    FakeWebSocket.created.push(this);
  }

  get closed(): boolean {
    return this.closeCalls > 0;
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closeCalls++;
  }

  /** Drive the socket from the "server" side. */
  open(): void {
    this.onopen?.();
  }

  drop(): void {
    this.onclose?.();
  }

  fail(): void {
    this.onerror?.({ type: 'error' });
  }

  deliver(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

/** Installs the fake as the global WebSocket; returns the restore function. */
export function installFakeWebSocket(): () => void {
  const globalRef = globalThis as unknown as { WebSocket?: unknown };
  const original = globalRef.WebSocket;
  globalRef.WebSocket = FakeWebSocket;
  FakeWebSocket.reset();
  return () => {
    globalRef.WebSocket = original;
  };
}
