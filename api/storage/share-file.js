/* A member's sharing log on disk: DATA_DIR/share/<uid>.json (share-log.js,
 * docs/CLOUD_STORAGE.md). The file adapter of the share store; interface in storage/file-doc.js.
 * `dir` is the share/ folder itself, made on the first write. */
import { createFileDocStore } from './file-doc.js';

export const createFileShareStore = ({ dir }) => createFileDocStore({ dir, mode: 0o600, dirMode: 0o700 });
