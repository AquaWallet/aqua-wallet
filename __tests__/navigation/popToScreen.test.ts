import type { NavigationState } from '@react-navigation/native';
import { popToScreen } from '../../src/navigation/navUtils';

// The package ships untransformed ESM; only the action shapes matter here.
jest.mock('@react-navigation/native', () => ({
  CommonActions: {
    navigate: (name: string, params: object) => ({ type: 'NAVIGATE', payload: { name, params } }),
    reset: (state: object) => ({ type: 'RESET', payload: state }),
  },
}));

function stackOf(routes: { name: string; params?: object }[]): NavigationState {
  return {
    key: 'stack',
    index: routes.length - 1,
    routeNames: routes.map(r => r.name),
    routes: routes.map((r, i) => ({ key: `${r.name}-${i}`, ...r })),
    type: 'stack',
    stale: false,
  } as NavigationState;
}

function resetState(action: ReturnType<ReturnType<typeof popToScreen>>): NavigationState {
  expect(action.type).toBe('RESET');
  return (action as unknown as { payload: NavigationState }).payload;
}

describe('popToScreen', () => {
  it('navigates forward when the route is not in the stack', () => {
    const action = popToScreen('/b', { x: 1 })(stackOf([{ name: '/a' }]));

    expect(action).toMatchObject({ type: 'NAVIGATE', payload: { name: '/b', params: { x: 1 } } });
  });

  it('pops to the existing route and drops everything above it', () => {
    const state = stackOf([{ name: '/a' }, { name: '/b', params: { keep: true } }, { name: '/c' }]);
    const payload = resetState(popToScreen('/b', { x: 1 })(state));

    expect(payload.routes.map(r => r.name)).toEqual(['/a', '/b']);
    expect(payload.index).toBe(1);
    expect(payload.routes[1].key).toBe('/b-1');
  });

  it('replaces the params by default', () => {
    const state = stackOf([{ name: '/b', params: { keep: true } }, { name: '/c' }]);
    const payload = resetState(popToScreen('/b', { x: 1 })(state));

    expect(payload.routes[0].params).toEqual({ x: 1 });
  });

  it('merges into the existing params with mergeParams', () => {
    const state = stackOf([{ name: '/b', params: { keep: true, x: 0 } }, { name: '/c' }]);
    const payload = resetState(popToScreen('/b', { x: 1 }, { mergeParams: true })(state));

    expect(payload.routes[0].params).toEqual({ keep: true, x: 1 });
  });
});
