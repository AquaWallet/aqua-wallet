import { SAME_VALUE_COOLDOWN_MS, createScanGate } from '../../src/components/QrScanner/scanGate';

describe('createScanGate', () => {
  it('admits one scan at a time until it is released', () => {
    const gate = createScanGate();

    expect(gate.tryAcquire('a', 0)).toBe(true);
    expect(gate.tryAcquire('b', 1)).toBe(false);

    gate.release(2);
    expect(gate.tryAcquire('b', 3)).toBe(true);
  });

  it('ignores the released value during the cooldown and admits it afterwards', () => {
    const gate = createScanGate();
    gate.tryAcquire('a', 0);
    gate.release(1000);

    expect(gate.tryAcquire('a', 1000 + SAME_VALUE_COOLDOWN_MS - 1)).toBe(false);
    expect(gate.tryAcquire('a', 1000 + SAME_VALUE_COOLDOWN_MS)).toBe(true);
  });

  it('admits a different value right after a release', () => {
    const gate = createScanGate();
    gate.tryAcquire('a', 0);
    gate.release(100);

    expect(gate.tryAcquire('b', 101)).toBe(true);
  });

  // Paste and gallery alerts call releaseScan() although they never acquired the gate.
  it('a release without a hold does not restart the cooldown', () => {
    const gate = createScanGate();
    gate.tryAcquire('a', 0);
    gate.release(100);
    gate.release(1500);

    expect(gate.tryAcquire('a', 100 + SAME_VALUE_COOLDOWN_MS)).toBe(true);
  });

  it('reset drops both the hold and the cooldown', () => {
    const gate = createScanGate();
    gate.tryAcquire('a', 0);
    gate.reset();
    expect(gate.tryAcquire('a', 1)).toBe(true);

    gate.release(2);
    gate.reset();
    expect(gate.tryAcquire('a', 3)).toBe(true);
  });
});
