import { act, renderHook } from '@testing-library/react-native';
import { useRetryableLoad } from '../../src/hooks/useRetryableLoad';

const SEEDED = ['seeded A'];

// As useMarketplaceTiles does: data at hand for the key the hook mounted with, none for another.
function useLoadByKey(key: string, load: (key: string) => Promise<string[]>) {
  return useRetryableLoad(() => load(key), [key], {
    empty: [],
    seed: key === 'A' ? SEEDED : null,
    logTag: 'test',
  });
}

it('skips the first load when seeded, and loads again when the key comes back', async () => {
  const load = jest.fn(async (key: string) => [`loaded ${key}`]);
  const { result, rerender } = await renderHook(
    ({ key }: { key: string }) => useLoadByKey(key, load),
    {
      initialProps: { key: 'A' },
    },
  );

  expect(result.current.data).toBe(SEEDED);
  expect(load).not.toHaveBeenCalled();

  await act(async () => rerender({ key: 'B' }));
  expect(result.current.data).toEqual(['loaded B']);

  await act(async () => rerender({ key: 'A' }));
  expect(result.current.data).toEqual(['loaded A']);
});

it('stops loading when the key comes back to the seeded one before the other load lands', async () => {
  const load = () => new Promise<string[]>(() => undefined);
  const { result, rerender } = await renderHook(
    ({ key }: { key: string }) => useLoadByKey(key, load),
    { initialProps: { key: 'A' } },
  );

  await act(async () => rerender({ key: 'B' }));
  expect(result.current.isLoading).toBe(true);

  await act(async () => rerender({ key: 'A' }));
  expect(result.current).toMatchObject({ data: SEEDED, isLoading: false });
});
