// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * src/host/title-record.js: who set each conversation's title (<id>.title.json), the titles it suggested
 * (<id>.titling.json), the rules a new title must meet, and the rename action of the session list that records them.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const titles = require('../../src/host/title-record');
const { createSessionSource } = require('../../src/host/session-source');
const workplan = require('../../src/workplan');

const A = 'ses_titlerecord000000000a';
const B = 'ses_titlerecord000000000b';
const KID = 'ses_titlerecord00000000kid';
const T0 = Date.UTC(2026, 10, 30, 8, 0);
const HOUR = 60 * 60 * 1000;

function setup(start = T0) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-titles-'));
  const clock = { at: start };
  const logs = [];
  const records = titles.createTitleRecords({ dir: () => dir, now: () => clock.at, log: (l) => logs.push(l) });
  const file = (id, suffix = titles.TITLE_SUFFIX) => path.join(dir, `${id}${suffix}`);
  const json = (id, suffix) => { try { return JSON.parse(fs.readFileSync(file(id, suffix), 'utf8')); } catch (_) { return null; } };
  return { dir, clock, logs, records, file, json };
}

test('a title wider than 32 is refused with the width to reach, a CJK character counting 2; nothing is cut', () => {
  assert.equal(titles.checkWidth('x'.repeat(32)), '');
  assert.equal(titles.checkWidth('解析器重写'.repeat(3) + 'ab'), '', '15 CJK characters and 2 others are 32 wide');
  const why = titles.checkWidth('修复解析器的内存泄漏问题并补上测试用例');
  assert.equal(why, 'the title is 38 wide and the limit is 32, a CJK character counting 2 and any other 1; shorten it to 32 or less');
  const long = `a\t\nb${'x'.repeat(200)}`;
  assert.equal(titles.cleanTitle(long), `a b${'x'.repeat(200)}`, 'white space is folded and nothing is cut');
  assert.equal(titles.cleanTitle(' \u{1F451} Release notes \u{1F4E9} '), 'Release notes', 'the marks the extensions draw go');
});

test('dates, percentages and progress words are refused, naming what was found; titles naming the work pass', () => {
  const refused = {
    'Release 2026-11-30': '2026-11-30', 'Sync 2026/12/1': '2026/12/1', '重写 11月30日': '11月30日', '2026年11月 规划': '2026年11月',
    'Nov 30 sync': 'Nov 30', 'Notes 3 March': '3 March', '进度 50%': '50%', 'Coverage 12.5 ％': '12.5 ％', '百分之八十': '百分之',
    'WIP parser': 'WIP', 'Parser rewrite done': 'done', 'Migration in progress': 'in progress', 'Tests completed': 'completed',
    '解析器重写（已完成）': '已完成', '迁移进行中': '进行中', 'Fix (3/5)': '(3/5)', 'Port step 2 of 4': 'step 2 of 4', 'Parser ✅': '✅',
  };
  for (const [title, found] of Object.entries(refused)) {
    const why = titles.checkWords(title);
    assert.ok(why.startsWith(`the title has ${JSON.stringify(found)}, `), `${title}: ${why}`);
    assert.match(why, /which goes stale; name the work instead$/);
  }
  for (const title of ['Parser rewrite', 'Unblocked vacuum', 'May I rename', 'Release v1.13.0', 'Fix 3 bugs in 2 files', '日期解析器', 'Doneness probe', 'march of tests']) {
    assert.equal(titles.checkWords(title), '', title);
  }
  assert.equal(titles.checkTitle('Release 2026-11-30', { asked: true }), '', 'a title the user asked for is held to the width alone');
  assert.match(titles.checkTitle('x'.repeat(40), { asked: true }), /40 wide/);
});

test('the source: a user title is refused, a rename by the conversation or its supervisor is refused for a day, then allowed', () => {
  assert.deepEqual(titles.checkSource(null, T0), { why: '', reason: '' });
  const user = titles.checkSource({ title: 'Mine', by: 'user', at: T0 - 100 * HOUR }, T0);
  assert.equal(user.why, 'user');
  assert.equal(user.reason, 'the user chose the current title "Mine", so only the user\'s own request renames it');
  const self = titles.checkSource({ title: 'Parser', by: 'self', at: T0 - HOUR }, T0);
  assert.deepEqual(self, { why: 'recent', reason: 'it was renamed by this conversation at 2026-11-30 07:00 UTC, and the next rename can come no sooner than 2026-12-01 07:00 UTC' });
  assert.match(titles.checkSource({ title: 'Parser', by: 'supervisor', at: T0 - 23 * HOUR }, T0).reason, /by its supervisor at 2026-11-29 09:00 UTC.*2026-11-30 09:00 UTC$/);
  assert.equal(titles.checkSource({ title: 'Parser', by: 'self', at: T0 - 25 * HOUR }, T0).why, '');
  assert.equal(titles.checkSource({ title: 'Parser', by: 'extension', at: T0 }, T0).why, '', "OpenCode's own title can be replaced at once");
});

test('a rename writes title.json first and renames after; a failed rename puts the file back, or removes one that was not there', async () => {
  const t = setup();
  let seen = null;
  await t.records.rename(A, 'Parser rewrite', { by: 'self' }, async () => { seen = t.json(A); });
  assert.deepEqual(seen, { format: 1, title: 'Parser rewrite', by: 'self', at: T0, steward: '' }, 'the record is there when the rename runs');

  const before = fs.readFileSync(t.file(A), 'utf8');
  t.clock.at += HOUR;
  await assert.rejects(t.records.rename(A, 'Other', { by: 'supervisor', steward: 'cc:abc' }, async () => {
    assert.equal(t.json(A).title, 'Other');
    throw new Error('OpenCode did not rename the conversation: busy');
  }), /busy/);
  assert.equal(fs.readFileSync(t.file(A), 'utf8'), before, 'the record is as it was');

  await assert.rejects(t.records.rename(B, 'New one', { by: 'user' }, async () => { throw new Error('gone'); }), /gone/);
  assert.equal(fs.existsSync(t.file(B)), false, 'no record is left for a rename that failed');

  await t.records.rename(B, 'Named by hand', { by: 'user', steward: 'cc:abc' }, async () => {});
  assert.deepEqual(t.json(B), { format: 1, title: 'Named by hand', by: 'user', at: T0 + HOUR, steward: 'cc:abc' });
});

test('a record that cannot be written stops a rename by the conversation, not the user\'s own', async () => {
  const t = setup();
  fs.mkdirSync(t.file(A));
  let renamed = 0;
  await assert.rejects(t.records.rename(A, 'X', { by: 'self' }, async () => { renamed++; }), /record of who set the title could not be written/);
  await t.records.rename(A, 'X', { by: 'user' }, async () => { renamed++; });
  assert.equal(renamed, 1);
});

test('reading the list: the same title leaves the record; a placeholder replaced is OpenCode\'s, any other change the user\'s', () => {
  const t = setup();
  t.records.noteListed([{ id: A, title: 'New session - 2026-11-30T08:00:00.000Z' }, { id: B, title: 'Old work' }, { id: KID, title: 'x', parentId: A }]);
  assert.deepEqual([t.json(A).by, t.json(A).title, t.json(B).by, t.json(B).title], ['extension', 'New session - 2026-11-30T08:00:00.000Z', 'user', 'Old work'],
    'first seen: OpenCode\'s default is the extension\'s, any other title the user\'s');
  assert.equal(fs.existsSync(t.file(KID)), false, 'a subagent session gets no record');

  t.clock.at += 3 * 60 * 1000;
  t.records.noteListed([{ id: A, title: 'Parser rewrite' }, { id: B, title: 'Old work' }]);
  assert.deepEqual([t.json(A).by, t.json(A).title, t.json(A).at], ['extension', 'Parser rewrite', t.clock.at], 'OpenCode named it');
  assert.equal(t.json(B).at, T0, 'an unchanged title keeps its record');

  t.clock.at += 3 * 60 * 1000;
  t.records.noteListed([{ id: A, title: 'Parser work' }]);
  assert.deepEqual([t.json(A).by, t.json(A).title], ['user', 'Parser work'], 'renamed elsewhere');
  assert.ok(t.logs.some((l) => /recorded as set by the user/.test(l)));
});

test('reading the list leaves a record younger than two minutes, which a rename in progress may have just written', () => {
  const t = setup();
  t.records.write(A, { title: 'Requested title', by: 'self' });
  t.clock.at += 30 * 1000;
  t.records.noteListed([{ id: A, title: 'Title before the rename' }]);
  assert.deepEqual([t.json(A).title, t.json(A).by], ['Requested title', 'self']);
  t.clock.at += titles.SETTLE_MS;
  t.records.noteListed([{ id: A, title: 'Title before the rename' }]);
  assert.deepEqual([t.json(A).title, t.json(A).by], ['Title before the rename', 'user']);
});

test('a conversation started or forked here starts with the placeholder, so the title OpenCode then gives is its own', () => {
  const t = setup();
  t.records.noteCreated(A);
  assert.deepEqual(t.json(A), { format: 1, title: titles.PLACEHOLDER, by: 'extension', at: T0, steward: '' });
  t.clock.at += 3 * 60 * 1000;
  t.records.noteListed([{ id: A, title: 'Parser rewrite (fork #1)' }]);
  assert.equal(t.json(A).by, 'extension');
  t.records.write(B, { title: 'Mine', by: 'user' });
  t.records.noteCreated(B);
  assert.equal(t.json(B).title, 'Mine', 'an existing record is kept');
});

test('a suggestion is recorded once per title in titling.json, keeping what else the file holds', () => {
  const t = setup();
  fs.writeFileSync(t.file(A, titles.TITLING_SUFFIX), JSON.stringify({ format: 1, last: { at: 5, kind: 'rename', key: 'x' } }));
  assert.deepEqual(t.records.suggest(A, { from: 'Old', to: 'Parser rewrite' }), { added: true, at: T0 });
  t.clock.at += HOUR;
  assert.deepEqual(t.records.suggest(A, { from: 'Old', to: 'Parser rewrite' }), { added: false, at: T0 });
  t.records.suggest(A, { from: 'Old', to: 'Parser work', why: 'broader' });
  assert.deepEqual(t.json(A, titles.TITLING_SUFFIX), { format: 1, last: { at: 5, kind: 'rename', key: 'x' }, suggested: [
    { key: A, from: 'Old', to: 'Parser rewrite', why: '', at: T0 }, { key: A, from: 'Old', to: 'Parser work', why: 'broader', at: T0 + HOUR }] });
});

test('deleting a conversation removes its title.json and titling.json with its plan', () => {
  const t = setup();
  t.records.write(A, { title: 'X', by: 'user' });
  t.records.suggest(A, { to: 'Y' });
  fs.writeFileSync(path.join(t.dir, `${A}.json`), '{}');
  assert.deepEqual(workplan.removePlan(A, t.dir).sort(), [`${A}.json`, `${A}.title.json`, `${A}.titling.json`]);
});

/* ---------- the rename action of the session list ---------- */

function listSetup(stored = {}) {
  const t = setup();
  const renamed = [];
  const recs = Object.entries(stored).map(([id, title]) => ({ id, title, cwd: '/w', parentId: '' }));
  const source = createSessionSource({
    index: { list: async () => recs, all: async () => recs, invalidate: () => {} },
    elsewhere: { scan: async () => ({ at: 1, procs: [], tabs: new Map(), active: new Set() }), placesOf: () => [], kindOf: () => 'user', noteRuns: () => ({}) },
    manager: { has: () => false, snapshot: () => null },
    ours: () => false, holder: () => null, open: async () => true, create: async () => '',
    canRename: () => true,
    rename: async (id, title) => {
      renamed.push([id, title, t.json(id) && t.json(id).by]);
      for (const r of recs) if (r.id === id) r.title = title;
    },
    records: t.records, remove: async () => {}, now: () => t.clock.at,
    setInterval: () => 0, clearInterval: () => {},
  });
  const rename = async (id, args) => (await source.runSessionAction('rename', [id], args)).results[0];
  return { ...t, renamed, rename };
}

test("the list's rename from the user is recorded as the user's, with no limit on width; an unknown by is refused", async () => {
  const t = listSetup();
  const long = '一个很长很长的标题，用户在列表里自己改的，不受三十二的限制';
  assert.deepEqual(await t.rename(A, { title: ` ${long} ` }), { sessionId: A, outcome: 'done' });
  assert.deepEqual(t.renamed, [[A, long, 'user']], 'renamed after the record was written');
  assert.deepEqual([t.json(A).by, t.json(A).title], ['user', long]);
  const odd = await t.rename(A, { title: 'X', by: 'self' });
  assert.deepEqual([odd.outcome, odd.reason], ['refused', 'Not renamed: by is user or supervisor, not "self".']);
});

test("a supervisor's rename through the list: refused when too wide, over a user's title or within a day, else recorded with its steward", async () => {
  const t = listSetup({ [A]: 'Placeholder work', [B]: 'Mine' });
  t.records.write(A, { title: 'Placeholder work', by: 'extension' });
  t.records.write(B, { title: 'Mine', by: 'user' });
  const wide = await t.rename(A, { title: 'x'.repeat(33), by: 'supervisor', steward: 'cc:ses1' });
  assert.deepEqual([wide.outcome, wide.reason], ['refused', 'Not renamed: the title is 33 wide and the limit is 32, a CJK character counting 2 and any other 1; shorten it to 32 or less.']);
  const mine = await t.rename(B, { title: 'Better', by: 'supervisor', steward: 'cc:ses1' });
  assert.deepEqual([mine.outcome, mine.reason], ['refused', 'Not renamed: the user chose the current title "Mine", so only the user\'s own request renames it. Suggest the new title to the user instead.']);
  assert.deepEqual(await t.rename(A, { title: 'Parser rewrite', by: 'supervisor', steward: 'cc:ses1' }), { sessionId: A, outcome: 'done' });
  assert.deepEqual(t.json(A), { format: 1, title: 'Parser rewrite', by: 'supervisor', at: T0, steward: 'cc:ses1' });
  t.clock.at += HOUR;
  const again = await t.rename(A, { title: 'Parser work', by: 'supervisor', steward: 'cc:ses1' });
  assert.match(again.reason, /^Not renamed: it was renamed by its supervisor at 2026-11-30 08:00 UTC, and the next rename can come no sooner than 2026-12-01 08:00 UTC\.$/);
  assert.deepEqual(t.renamed.map((r) => r[1]), ['Parser rewrite']);
  assert.deepEqual(await t.rename(B, { title: 'Better', by: 'user', steward: 'cc:ses1' }), { sessionId: B, outcome: 'done' }, "the user's request relayed by a supervisor");
  assert.deepEqual([t.json(B).by, t.json(B).steward], ['user', 'cc:ses1']);
});
