import { createFileCache } from '../../utils/fileCache';

/** Size for capturing SVG to PNG (2x for quality) */
export const CAPTURE_SIZE = 144;

export const flagCache = createFileCache({
  dirName: 'flags',
  extension: 'png',
  logTag: 'FlagCache',
});
