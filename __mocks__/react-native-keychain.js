/* global jest */
const actual = jest.requireActual('react-native-keychain');

const entries = new Map();
let nextReadError = null;

const serviceOf = options => (options && options.service) || '';

// A root mock is created once per test file, and `clearMocks` wipes only recorded calls, so an
// implementation a test sets (`mockRejectedValue`, `mockImplementation`) would leak into the next
// test. `__reset()` puts every function back to these defaults after each test.
const defaults = {
  setGenericPassword: async (username, password, options) => {
    const service = serviceOf(options);
    const storage = (options && options.storage) || actual.STORAGE_TYPE.AES_GCM_NO_AUTH;
    entries.set(service, { service, username, password, storage });
    return { service, storage };
  },
  getGenericPassword: async options => {
    if (nextReadError) {
      const error = nextReadError;
      nextReadError = null;
      throw error;
    }
    const entry = entries.get(serviceOf(options));
    return entry ? { ...entry } : false;
  },
  getAllGenericPasswordServices: async () => [...entries.keys()],
  hasGenericPassword: async options => entries.has(serviceOf(options)),
  resetGenericPassword: async options => entries.delete(serviceOf(options)),
  getSupportedBiometryType: async () => null,
};

const mocks = Object.fromEntries(
  Object.entries(defaults).map(([name, implementation]) => [name, jest.fn(implementation)]),
);

module.exports = {
  ACCESSIBLE: actual.ACCESSIBLE,
  ACCESS_CONTROL: actual.ACCESS_CONTROL,
  AUTHENTICATION_TYPE: actual.AUTHENTICATION_TYPE,
  BIOMETRY_TYPE: actual.BIOMETRY_TYPE,
  SECURITY_LEVEL: actual.SECURITY_LEVEL,
  STORAGE_TYPE: actual.STORAGE_TYPE,
  ...mocks,
  __reset() {
    entries.clear();
    nextReadError = null;
    for (const [name, implementation] of Object.entries(defaults)) {
      mocks[name].mockReset();
      mocks[name].mockImplementation(implementation);
    }
  },
  __failNextReadWith(error) {
    nextReadError = error;
  },
};

// The global setup resets this mock after each test through this handle, so a suite that never
// loads the keychain never loads react-native-keychain's real enums either.
globalThis.__keychainMock = module.exports;
