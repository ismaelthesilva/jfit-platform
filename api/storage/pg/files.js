/* The Postgres adapters of the integrations (storage/integrations-file.js) and the coach's records
 * (storage/coach-file.js). Sealed secrets arrive sealed and are stored as they are. */
import { createMirror } from './mirror.js';

const value = t => (t === null ? null : JSON.parse(t));

export async function createPgIntegrationStore({ db, queue }) {
  const rows = await createMirror({ db, queue, table: 'integrations', key: 'user_id', doc: 'sealed' });
  // The queue of owed deliveries is one row; nobody's answer waits for it, as a failed write of the
  // file was only logged.
  const outbox = await createMirror({ db, queue, table: 'integration_outbox', key: 'id', doc: 'job', tracked: false });
  return {
    init() {},
    read: uid => value(rows.get(uid))?.connections || [],
    write(uid, list) { if (list.length) rows.put(uid, JSON.stringify({ v: 1, connections: list })); else rows.remove(uid); },
    remove: uid => rows.remove(uid),
    readOutbox: () => value(outbox.get('outbox')),
    writeOutbox: v => outbox.put('outbox', JSON.stringify(v))
  };
}

export async function createPgCoachStore({ db, queue }) {
  const config = await createMirror({ db, queue, table: 'coach_config', key: 'id', doc: 'cfg' });
  const auth = await createMirror({ db, queue, table: 'coach_auth', key: 'user_id', doc: 'sealed' });
  const jobs = await createMirror({ db, queue, table: 'coach_jobs', key: 'id', doc: 'job', extra: { user_id: id => id } });
  return {
    readConfig: () => value(config.get('1')),
    writeConfig: cfg => config.put('1', JSON.stringify(cfg)),
    readAuth: uid => value(auth.get(uid)),
    writeAuth: (uid, a) => auth.put(uid, JSON.stringify(a)),
    removeAuth(uid) { const had = auth.get(uid) !== null; if (had) auth.remove(uid); return had; },
    readJob: uid => value(jobs.get(uid)),
    writeJob: (uid, rec) => jobs.put(uid, JSON.stringify(rec)),
    removeJob(uid) { if (jobs.get(uid) !== null) jobs.remove(uid); },
    jobIds: () => jobs.keys()
  };
}
