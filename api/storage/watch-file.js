/* The watch relay's mailbox on disk: DATA_DIR/watch-<uid>.json (watch-relay.js,
 * docs/CLOUD_STORAGE.md). The file adapter of the watch store; interface in storage/file-doc.js. */
import { createFileDocStore } from './file-doc.js';

export const createFileWatchStore = ({ dir }) => createFileDocStore({ dir, prefix: 'watch-', mode: 0o600 });
