import RNFS from 'react-native-fs';
import { keepLocalCopy } from '@react-native-documents/picker';

/**
 * Read a picked file's text content. iOS yields a `file://` uri RNFS reads
 * directly; Android yields a `content://` uri RNFS can't always read, so copy
 * it into the cache dir first and read the local copy.
 */
export async function readPickedFile(uri: string, name: string | null): Promise<string> {
  if (uri.startsWith('content://')) {
    const [copy] = await keepLocalCopy({
      files: [{ uri, fileName: name ?? 'import.json' }],
      destination: 'cachesDirectory',
    });
    if (copy.status !== 'success') {
      throw new Error(copy.copyError || 'Could not access the selected file.');
    }
    return RNFS.readFile(copy.localUri, 'utf8');
  }
  return RNFS.readFile(uri, 'utf8');
}
