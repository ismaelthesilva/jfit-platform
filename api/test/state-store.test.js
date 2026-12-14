/* The file adapter of the state store (storage/state-file.js): the behaviour server.js relied on
   when it read and wrote state-<uid>.json inline. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFileStateStore, safeUid, UNREADABLE } from '../storage/state-file.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jfit-state-'));

test('a profile with no document reads as null, strictly and loosely', () => {
  const s = createFileStateStore({ dir: tmp() });
  assert.equal(s.read('u1'), null);
  assert.equal(s.readStrict('u1'), null);
  assert.equal(s.stat('u1'), null);
});

test('write then read returns the document, and stat names the file', () => {
  const dir = tmp();
  const s = createFileStateStore({ dir });
  s.write('u1', JSON.stringify({ _rev: 3, workouts: [] }));
  assert.deepEqual(s.read('u1'), { _rev: 3, workouts: [] });
  assert.deepEqual(s.readStrict('u1'), { _rev: 3, workouts: [] });
  const st = s.stat('u1');
  assert.ok(st.size > 0 && st.mtimeMs > 0);
  assert.ok(fs.existsSync(path.join(dir, 'state-u1.json')));
  assert.ok(!fs.existsSync(path.join(dir, 'state-u1.json.tmp')), 'no temporary file is left behind');
});

test('a file that cannot be parsed is UNREADABLE when strict, null when not', () => {
  const dir = tmp();
  const s = createFileStateStore({ dir });
  fs.writeFileSync(path.join(dir, 'state-u2.json'), '{"half":');
  assert.equal(s.readStrict('u2'), UNREADABLE);
  assert.equal(s.read('u2'), null);
});

test('remove is idempotent and ids lists only state files', () => {
  const dir = tmp();
  const s = createFileStateStore({ dir });
  s.write('a', '{}'); s.write('b-2', '{}');
  fs.writeFileSync(path.join(dir, 'watch-a.json'), '{}');
  fs.writeFileSync(path.join(dir, 'db.json'), '{}');
  assert.deepEqual(s.ids().sort(), ['a', 'b-2']);
  s.remove('a');
  s.remove('a');
  assert.deepEqual(s.ids(), ['b-2']);
});

test('an id cannot reach outside the data directory', () => {
  assert.equal(safeUid('../../etc/passwd'), 'etcpasswd');
  const dir = tmp();
  const s = createFileStateStore({ dir });
  s.write('../evil', '{"x":1}');
  assert.deepEqual(fs.readdirSync(dir), ['state-evil.json']);
});
