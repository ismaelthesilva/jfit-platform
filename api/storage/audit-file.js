/* The activity log on disk: DATA_DIR/audit.log, one JSON object per line, appended and only
 * rewritten to apply the retention caps (server.js). The file adapter of the audit store.
 *
 *   rows()          every readable event, oldest first; a line torn by a crash is dropped
 *   append(event)   adds one; throws when it cannot be written
 *   replace(rows)   durably replaces the log with these
 *   clear()         removes it
 */
import fs from 'node:fs';
import { atomicWrite } from '../durable.js';

export function createFileAuditStore({ file }) {
  return {
    rows() {
      let text;
      try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
      const rows = [];
      for (const line of text.split('\n')) {
        if (!line) continue;
        try { const r = JSON.parse(line); if (r && r.id && r.ev) rows.push(r); } catch { /* torn line */ }
      }
      return rows;
    },
    append(rec) { fs.appendFileSync(file, JSON.stringify(rec) + '\n'); },
    replace(rows) { atomicWrite(file, rows.map(r => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '')); },
    clear() { try { fs.unlinkSync(file); } catch { /* nothing logged yet */ } }
  };
}
