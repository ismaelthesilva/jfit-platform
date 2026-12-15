/* The AI Coach's files (docs/CLOUD_STORAGE.md): DATA_DIR/coach.json (instance settings),
 * coach-auth-<uid>.json (one profile's sealed credential) and coach/<uid>.json (one profile's
 * jobs, waiting plan and history). The file adapter of the coach store.
 *
 * The ids are checked by the callers (coach/config.js, coach/jobs.js) before they reach here.
 */
import fs from 'node:fs';
import path from 'node:path';

// Temporary file and rename, without fsync, as these files were always written.
function replace(file, content, mode) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, content, mode ? { mode } : undefined);
  fs.renameSync(tmp, file);
}
const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

export function createFileCoachStore({ dir }) {
  const configFile = path.join(dir, 'coach.json');
  const jobsDir = path.join(dir, 'coach');
  const authFile = uid => path.join(dir, `coach-auth-${uid}.json`);
  const jobFile = uid => path.join(jobsDir, uid + '.json');
  return {
    authFile,
    readConfig: () => readJson(configFile),
    writeConfig: cfg => replace(configFile, JSON.stringify(cfg, null, 2), 0o600),
    readAuth: uid => readJson(authFile(uid)),
    writeAuth: (uid, auth) => replace(authFile(uid), JSON.stringify(auth, null, 2), 0o600),
    removeAuth(uid) { try { fs.unlinkSync(authFile(uid)); return true; } catch { return false; } },
    readJob: uid => readJson(jobFile(uid)),
    writeJob(uid, rec) {
      fs.mkdirSync(jobsDir, { recursive: true, mode: 0o700 });
      replace(jobFile(uid), JSON.stringify(rec), 0o600);
    },
    removeJob(uid) { try { fs.unlinkSync(jobFile(uid)); } catch { /* nothing kept */ } },
    jobIds() {
      try { return fs.readdirSync(jobsDir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)); }
      catch { return []; }   // no coach folder yet
    }
  };
}
