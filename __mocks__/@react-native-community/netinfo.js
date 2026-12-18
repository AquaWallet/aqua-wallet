/* global jest */
const netInfo = jest.requireActual('@react-native-community/netinfo/jest/netinfo-mock.js');

const listeners = new Set();

netInfo.addEventListener.mockImplementation(listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
});

netInfo.__emit = state => {
  for (const listener of [...listeners]) listener(state);
};

module.exports = netInfo;
