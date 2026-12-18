/* global jest */
module.exports = {
  CachesDirectoryPath: '/cache',
  DocumentDirectoryPath: '/documents',
  exists: jest.fn(async () => false),
  mkdir: jest.fn(async () => {}),
};
