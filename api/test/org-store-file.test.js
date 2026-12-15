/* The file adapter of the org store (storage/org-file.js): same files, permissions and recovery as
   trainers/org-store.js had inline. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFileOrgStore } from '../storage/org-file.js';
import { createOrgStore } from '../trainers/org-store.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jfit-org-')), 'org.json');

test('no file yet loads as null and writes nothing', () => {
  const file = tmp();
  assert.equal(createFileOrgStore({ file }).load(), null);
  assert.ok(!fs.existsSync(file));
});

test('save writes the document and its copy, private to the server', () => {
  const file = tmp();
  const s = createFileOrgStore({ file });
  s.save('{"v":1,"gyms":[]}');
  assert.deepEqual(s.load(), { v: 1, gyms: [] });
  assert.equal(fs.readFileSync(file + '.bak', 'utf8'), '{"v":1,"gyms":[]}');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(file + '.bak').mode & 0o777, 0o600);
});

test('a damaged document is kept aside and the copy is used', () => {
  const file = tmp();
  const s = createFileOrgStore({ file, now: () => 7 });
  s.save('{"v":1,"gyms":[{"id":"g1"}]}');
  fs.writeFileSync(file, '{"v":1,');
  assert.equal(s.load().gyms[0].id, 'g1');
  assert.equal(fs.readFileSync(file + '.unreadable-7', 'utf8'), '{"v":1,');
});

test('with neither file readable it loads as null', () => {
  const file = tmp();
  fs.writeFileSync(file, '[]');
  fs.writeFileSync(file + '.bak', 'nope');
  assert.equal(createFileOrgStore({ file }).load(), null);
});

test('the org store keeps its changes through the adapter it is given', () => {
  let text = null;
  const store = { load: () => (text ? JSON.parse(text) : null), save: t => { text = t; } };
  createOrgStore({ store }).createGym({ name: 'Iron' });
  assert.equal(createOrgStore({ store }).get().gyms[0].name, 'Iron');
});
