/* The file adapters of the watch mailbox and the sharing log (storage/watch-file.js,
   storage/share-file.js): same files and permissions as server.js and share-log.js wrote inline. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFileWatchStore } from '../storage/watch-file.js';
import { createFileShareStore } from '../storage/share-file.js';
import { UNREADABLE } from '../storage/file-doc.js';
import { createShareLog } from '../share-log.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jfit-store-'));
const mode = f => fs.statSync(f).mode & 0o777;

const STORES = [
  { label: 'watch', make: createFileWatchStore, fileName: uid => `watch-${uid}.json` },
  { label: 'share', make: createFileShareStore, fileName: uid => `${uid}.json` }
];

for (const { label, make, fileName } of STORES) {
  test(`${label}: a member with no document reads as null`, () => {
    const s = make({ dir: tmp() });
    assert.equal(s.read('u1'), null);
    assert.equal(s.readStrict('u1'), null);
    assert.equal(s.stat('u1'), null);
  });

  test(`${label}: write then read, private to the server, no temporary file left`, () => {
    const dir = tmp();
    const s = make({ dir });
    s.write('u1', '{"a":1}');
    assert.deepEqual(s.read('u1'), { a: 1 });
    assert.ok(s.stat('u1').size > 0);
    assert.deepEqual(fs.readdirSync(dir), [fileName('u1')]);
    assert.equal(mode(path.join(dir, fileName('u1'))), 0o600);
  });

  test(`${label}: a file that cannot be parsed is UNREADABLE when strict, null when not`, () => {
    const dir = tmp();
    const s = make({ dir });
    fs.writeFileSync(path.join(dir, fileName('u2')), '{"half":');
    assert.equal(s.readStrict('u2'), UNREADABLE);
    assert.equal(s.read('u2'), null);
  });

  test(`${label}: remove is idempotent, ids lists only its own files`, () => {
    const dir = tmp();
    const s = make({ dir });
    s.write('a', '{}'); s.write('b-2', '{}');
    fs.writeFileSync(path.join(dir, 'note.txt'), 'x');
    assert.deepEqual(s.ids().sort(), ['a', 'b-2']);
    s.remove('a');
    s.remove('a');
    assert.deepEqual(s.ids(), ['b-2']);
  });

  test(`${label}: an id cannot reach outside its folder`, () => {
    const dir = tmp();
    make({ dir }).write('../evil', '{}');
    assert.deepEqual(fs.readdirSync(dir), [fileName('evil')]);
  });
}

test('the share folder is made on the first write, not before', () => {
  const dir = path.join(tmp(), 'share');
  const s = createFileShareStore({ dir });
  assert.equal(s.read('u1'), null);
  assert.ok(!fs.existsSync(dir));
  s.write('u1', '{}');
  assert.equal(mode(dir), 0o700);
});

test('the sharing log reads and writes through the store it is given', () => {
  const docs = new Map();
  const store = {
    read: uid => (docs.has(uid) ? JSON.parse(docs.get(uid)) : null),
    write: (uid, text) => docs.set(uid, text),
    remove: uid => docs.delete(uid)
  };
  const log = createShareLog({ store });
  log.append('u1', { ev: 'grant.create' });
  assert.equal(JSON.parse(docs.get('u1')).log.length, 1);
  log.remove('u1');
  assert.equal(docs.has('u1'), false);
});
