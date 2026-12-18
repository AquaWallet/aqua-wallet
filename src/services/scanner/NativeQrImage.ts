import { NativeModules } from 'react-native';

interface INativeQrImage {
  decode(uri: string): Promise<string | null>;
}

export function decodeQrImage(uri: string): Promise<string | null> {
  const module = NativeModules.AquaQrImage as INativeQrImage | undefined;
  if (!module) {
    return Promise.reject(new Error('AquaQrImage native module is not linked'));
  }
  return module.decode(uri);
}
