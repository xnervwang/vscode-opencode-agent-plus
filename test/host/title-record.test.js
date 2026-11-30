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
const cp = require('child_process');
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

const WIDE = (w) => `the title is ${w} wide and the limit is 32, where a Chinese, Japanese or Korean character counts 2; shorten it to 32 or less`;
/* Agent Plus's own examples for the shared word list (its test/parts/89h-shared-title-rules.js). */
const STALE = ['Release 2026-11-30', '修复构建 2026/1/5', '修复2026-11-30', '11月30日发布', '2026年11月计划', 'Notes for Nov 30', 'Plan 3rd March',
  'Parser rewrite 50%', 'Indexer ９０％', 'WIP parser', 'Parser (done)', '【进行中】修复构建', '修复构建（已完成）', 'Fix the build - done',
  'Done: fix build', 'Fix build — finished', '修复构建：已完成', 'Parser rewrite | in progress', '[completed] Parser', 'Parser (3/5)',
  'Step 2 of 5: parser', '✅ Parser', '百分之五十的测试'];
const KEPT = ['Show done rows', '隐藏已完成', '已完成的行归档', 'Rows in progress get a timer', 'Get it done', 'Make it work in May',
  'Parser v2.1.3', 'PG 18-19 upgrade', 'JetBrains 2024.1 plugin', 'Mark as done/undone', 'Follow-up done right', 'Sign-off flow',
  'Complete rewrite of the parser', 'Done button styling', 'Q4 roadmap', '进行中的行显示计时', 'Fix 3/4 layout', 'Top 10 tasks',
  'May 2x speed', 'TODO: cache', 'Unblocked queue', 'Pending requests', 'Fix build — blocked', 'may 5 retries', 'Plan for 2026-11',
  'Parser 3/5 split'];
const HOOKS = path.join(__dirname, '..', '..', 'opencode-plugin', 'agent-work-plan', 'hooks');
const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);

test('a title wider than 32 is refused with the width to reach, a CJK character counting 2; nothing is cut', () => {
  assert.equal(titles.checkWidth('x'.repeat(32)), '');
  assert.equal(titles.checkWidth('中'.repeat(16)), '', '16 CJK characters are 32 wide');
  assert.equal(titles.checkWidth('x'.repeat(33)), WIDE(33));
  assert.equal(titles.checkWidth('修复解析器的内存泄漏问题并补上测试用例'), WIDE(38));
  const long = `a\t\nb${'x'.repeat(200)}`;
  assert.equal(titles.cleanTitle(long), `a b${'x'.repeat(200)}`, 'white space is folded and nothing is cut');
  assert.equal(titles.cleanTitle(' \u{1F451} Release notes \u{1F4E9} '), 'Release notes', 'the marks the extensions draw go');
});

test('dates, percentages and words about progress are refused, naming what was found; the same words naming the work pass', () => {
  assert.deepEqual(STALE.filter((t) => !titles.checkWords(t)), [], 'each of these goes stale');
  assert.deepEqual(KEPT.filter((t) => titles.checkWords(t)).map((t) => [t, titles.checkWords(t)]), [], 'none of these is refused');
  assert.equal(titles.checkWords('Release 2026-11-30'), 'the title has "2026-11-30", a date, which goes stale; name the work instead');
  assert.equal(titles.checkWords('Parser (done)'), 'the title has "(done)", a progress word, which goes stale; name the work instead');
  assert.equal(titles.checkWords('Fix   the build -   done'), 'the title has "- done", a progress word, which goes stale; name the work instead', 'runs of white space count once');
  assert.equal(titles.checkTitle('Release 2026-11-30', { asked: true }), '', 'a title the user asked for is held to the width alone');
  assert.equal(titles.checkTitle('x'.repeat(40), { asked: true }), WIDE(40));
});

test("the word list finds what the shared scripts' stale_in finds in every example, as this extension ships them", { skip: !python && 'no Python 3.7 or later here' }, () => {
  const all = [...STALE, ...KEPT];
  const r = cp.spawnSync(python, ['-B', '-c', 'import json, sys; sys.path.insert(0, sys.argv[1]); import plan_common as C; '
    + 'print(json.dumps([C.stale_in(t) for t in json.loads(sys.argv[2])], ensure_ascii=False))', HOOKS, JSON.stringify(all)],
  { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(r.status, 0, r.stderr);
  const want = JSON.parse(r.stdout).map((s) => (s ? `the title has ${JSON.stringify(s[1])}, ${s[0]}, which goes stale; name the work instead` : ''));
  assert.deepEqual(all.map((t) => titles.checkWords(t)), want);
});

test('the source: a user title is refused, a rename by the conversation or its supervisor is refused for a day, then allowed', () => {
  assert.deepEqual(titles.checkSource(null, T0), { why: '', reason: '' });
  const user = titles.checkSource({ title: 'Mine', by: 'user', at: T0 - 100 * HOUR }, T0);
  assert.deepEqual(user, { why: 'user', reason: 'the user named this conversation, so it is renamed only when the user asks for it; suggest the new title in your reply instead' });
  const self = titles.checkSource({ title: 'Parser', by: 'self', at: T0 - HOUR }, T0);
  assert.deepEqual(self, { why: 'recent', reason: 'it was renamed by itself at 2026-11-30 07:00 UTC, and is renamed at most once a day; the next rename can come after 2026-12-01 07:00 UTC' });
  assert.equal(titles.checkSource({ title: 'Parser', by: 'supervisor', at: T0 - 23 * HOUR }, T0).reason,
    'it was renamed by a supervisor at 2026-11-29 09:00 UTC, and is renamed at most once a day; the next rename can come after 2026-11-30 09:00 UTC');
  assert.equal(titles.checkSource({ title: 'Parser', by: 'self', at: T0 - 25 * HOUR }, T0).why, '');
  assert.equal(titles.checkSource({ title: 'Parser', by: 'extension', at: T0 }, T0).why, '', "OpenCode's own title can be replaced at once");
});

test('a record is read as the shared scripts read it: an unknown by is the user\'s, one that does not parse is none', () => {
  const t = setup();
  fs.writeFileSync(t.file(A), JSON.stringify({ format: 1, title: 'X', by: 'someone', at: T0, steward: 'CC:ABC' }));
  assert.deepEqual(t.records.read(A), { format: 1, title: 'X', by: 'user', at: T0, steward: 'cc:abc' });
  fs.writeFileSync(t.file(A), '{"format": 1, "title": "half');
  assert.equal(t.records.read(A), null);
  fs.writeFileSync(t.file(A), JSON.stringify({ format: 0, title: 'X', by: 'self', at: T0 }));
  assert.equal(t.records.read(A), null);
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
  assert.deepEqual(t.json(B), { format: 1, title: 'Named by hand', by: 'user', at: T0 + HOUR, steward: '' }, 'a steward is kept only for its own rename');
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
  assert.deepEqual([wide.outcome, wide.reason], ['refused', `Not renamed: ${WIDE(33)}.`]);
  const mine = await t.rename(B, { title: 'x'.repeat(33), by: 'supervisor', steward: 'cc:ses1' });
  assert.deepEqual([mine.outcome, mine.reason], ['refused', 'Not renamed: the user named this conversation, so it is renamed only when the user asks for it; suggest the new title in your reply instead.'],
    "the user's title is checked before the width, as plan_common.check_title checks them");
  assert.deepEqual(await t.rename(A, { title: 'Parser rewrite', by: 'supervisor', steward: 'cc:ses1' }), { sessionId: A, outcome: 'done' });
  assert.deepEqual(t.json(A), { format: 1, title: 'Parser rewrite', by: 'supervisor', at: T0, steward: 'cc:ses1' });
  t.clock.at += HOUR;
  const again = await t.rename(A, { title: 'Parser work', by: 'supervisor', steward: 'cc:ses1' });
  assert.equal(again.reason, 'Not renamed: it was renamed by a supervisor at 2026-11-30 08:00 UTC, and is renamed at most once a day; the next rename can come after 2026-12-01 08:00 UTC.');
  assert.deepEqual(t.renamed.map((r) => r[1]), ['Parser rewrite']);
  assert.deepEqual(await t.rename(B, { title: 'Better', by: 'user', steward: 'cc:ses1' }), { sessionId: B, outcome: 'done' }, "the user's request relayed by a supervisor");
  assert.deepEqual([t.json(B).by, t.json(B).steward], ['user', ''], "recorded as the user's, with no steward");
});
