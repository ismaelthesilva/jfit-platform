/* The member's training document on disk: DATA_DIR/state-<uid>.json (docs/CLOUD_STORAGE.md).
 *
 * This is the file adapter of the state store: exactly what server.js did inline before, behind a
 * small interface (storage/file-doc.js), so a Postgres adapter can sit next to it. It is
 * synchronous on purpose: server.js relies on read-modify-write with nothing running in between
 * (see writeStateAs), and the self-hosted version keeps that guarantee.
 */
import { createFileDocStore } from './file-doc.js';

export { UNREADABLE, safeUid } from './file-doc.js';

export const createFileStateStore = ({ dir }) => createFileDocStore({ dir, prefix: 'state-' });
