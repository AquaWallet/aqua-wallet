jest.mock('../../../src/plugins/devtools/screens/DevToolsScreen', () => ({
  DevToolsScreen: () => null,
}));

jest.mock('../../../src/services/gdk/NativeGdk', () => ({}));

import { DevToolsPlugin, DEVTOOLS_ROUTE } from '../../../src/plugins/devtools';

describe('DevToolsPlugin manifest', () => {
  it('has the required fields', () => {
    expect(DevToolsPlugin.id).toBe('devtools');
    expect(DevToolsPlugin.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(DevToolsPlugin.tile).toBeDefined();
    expect(DevToolsPlugin.screen).toBeDefined();
  });

  it('screen routeKey matches DEVTOOLS_ROUTE constant', () => {
    expect(DevToolsPlugin.screen!.routeKey).toBe(DEVTOOLS_ROUTE);
  });

  it('has no database declaration', () => {
    expect(DevToolsPlugin.database).toBeUndefined();
  });

  it('has an onInitialize handler', () => {
    expect(DevToolsPlugin.onInitialize).toBeDefined();
  });
});
