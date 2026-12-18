/* global jest */
const { View } = jest.requireActual('react-native');

module.exports = {
  __esModule: true,
  default: View,
  captureRef: jest.fn(async () => 'file:///mock/view-shot.jpg'),
  captureScreen: jest.fn(async () => 'file:///mock/view-shot.jpg'),
  releaseCapture: jest.fn(),
};
