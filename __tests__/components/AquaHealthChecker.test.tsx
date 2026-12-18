import React from 'react';
import { Animated, StyleSheet } from 'react-native';
import type { JsonElement } from 'test-renderer';
import { render, act } from '@testing-library/react-native';
import { AquaHealthChecker } from '../../src/components/HealthChecker/AquaHealthChecker';
import { HealthStatus } from '../../src/services/connectivity/types';

jest.mock('../../src/services', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('../../src/theme/theme', () => ({
  useAquaTheme: () => ({
    theme: {
      colors: {
        accentSuccess: 'green',
        accentSuccessTransparent: 'green',
        accentDanger: 'red',
        accentDangerTransparent: 'red',
        textSecondary: 'grey',
      },
    },
  }),
}));

jest.mock('../../src/components/Text/AquaText', () => ({ AquaText: { caption1: () => null } }));

const opacityOf = (tree: Awaited<ReturnType<typeof render>>) =>
  StyleSheet.flatten((tree.toJSON() as JsonElement).props.style).opacity;

const advance = async (ms: number) =>
  await act(() => {
    jest.advanceTimersByTime(ms);
  });

describe('AquaHealthChecker', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    // The native-driver mock never advances animations, so jump straight to the target.
    jest.spyOn(Animated, 'timing').mockImplementation((value, config) => ({
      start: () => (value as Animated.Value).setValue(config.toValue as number),
      stop: jest.fn(),
      reset: jest.fn(),
    }));
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('shows nothing when mounted with a healthy connection', async () => {
    const tree = await render(<AquaHealthChecker.short status={HealthStatus.HEALTHY} />);
    await advance(1000);
    expect(opacityOf(tree)).toBe(0);
  });

  it('shows the dot while disconnected', async () => {
    const tree = await render(<AquaHealthChecker.short status={HealthStatus.UNHEALTHY} />);
    await advance(10_000);
    expect(opacityOf(tree)).toBe(1);
  });

  it('shows green on recovery, then hides it', async () => {
    const tree = await render(<AquaHealthChecker.short status={HealthStatus.UNHEALTHY} />);
    await tree.rerender(<AquaHealthChecker.short status={HealthStatus.HEALTHY} />);
    await advance(1000);
    expect(opacityOf(tree)).toBe(1);

    await advance(5000);
    expect(opacityOf(tree)).toBe(0);
  });

  it('shows the dot again when the connection drops after mounting healthy', async () => {
    const tree = await render(<AquaHealthChecker.short status={HealthStatus.HEALTHY} />);
    await tree.rerender(<AquaHealthChecker.short status={HealthStatus.UNHEALTHY} />);
    await advance(1000);
    expect(opacityOf(tree)).toBe(1);
  });
});
