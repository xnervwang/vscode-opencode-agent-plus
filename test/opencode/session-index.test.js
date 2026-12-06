// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Tests for src/opencode/session-index.js: OpenCode's /api session.list rows as the session list needs them, read from
 * the background service or a private server, page by page, and filtered to the window's folders.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { createSessionIndex, toRecord, within, HOLD_MS } = require('../../src/opencode/session-index');

/* A row as OpenCode 2.4.1 printed it. */
const row = (id, dir, time, extra = {}) => ({ id, projectID: 'p', cost: 0.5, tokens: { input: 10, output: 2, reasoning: 1, cache: { read: 5, write: 0 } }, time, location: { directory: dir }, ...extra });

test('a row becomes a record: activity from busy and idle (never from updated), the start of the last turn, and the viewed and archived times', () => {
  const r = toRecord(row('ses_a', '/w/p', { created: 100, updated: 900, busy: 200, idle: 300, viewed: 300, archived: 900 }, { title: 'T', parentID: 'ses_p', model: { id: 'x.m', providerID: 'amazon-bedrock' }, outcome: 'succeeded' }));
  assert.deepEqual(r, {
    id: 'ses_a', title: 'T', cwd: '/w/p', parentId: 'ses_p', forkOf: '', createdAt: 100, lastActiveAt: 300, lastReplyAt: 300, lastTurnAt: 200, viewedAt: 300,
    archivedAt: 900, busy: false, cost: 0.5, tokens: { input: 10, output: 2, reasoning: 1, cacheRead: 5, cacheWrite: 0 }, model: 'amazon-bedrock/x.m', outcome: 'succeeded',
  });
  assert.equal(toRecord(row('ses_b', '/w', { created: 100, updated: 500 })).lastActiveAt, 100, 'a session that never ran a turn was last active when it was created');
  const mid = toRecord(row('ses_c', '/w', { created: 100, updated: 500, busy: 400, idle: 300 }));
  assert.equal(mid.busy, true, 'a turn began after the last one ended');
  assert.equal(mid.lastActiveAt, 400);
  assert.equal(toRecord({ time: {} }), null);
  const fork = toRecord(row('ses_f', '/w', { created: 700, updated: 701 }, { fork: { sessionID: 'ses_a', boundary: { type: 'through', messageID: 'msg_1' } } }));
  assert.deepEqual([fork.forkOf, fork.lastReplyAt, fork.lastActiveAt], ['ses_a', 0, 700], 'a fork names the session it was copied from, and has no turn of its own');
  assert.equal(r.forkOf, '');
});

test('a folder contains itself and the folders below it, and not a folder whose name only begins the same', () => {
  assert.equal(within('/w/p', '/w/p', 'linux'), true);
  assert.equal(within('/w/p/sub/deeper', '/w/p', 'linux'), true);
  assert.equal(within('/w/p/', '/w/p', 'linux'), true);
  assert.equal(within('/w/proj', '/w/p', 'linux'), false);
  assert.equal(within('/w', '/w/p', 'linux'), false);
  assert.equal(within('C:\\Work\\P\\sub', 'c:\\work\\p', 'win32'), true, 'Windows paths compare without case');
  assert.equal(within('', '/w', 'linux'), false);
});

function setup(t, { service = null, pages = [], answers = {}, statuses = {}, refuse = '', http = false, clock = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-agent-plus-index-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const state = path.join(root, 'state');
  fs.mkdirSync(state);
  const db = path.join(root, 'opencode.db');
  fs.writeFileSync(db, 'x');
  if (service) fs.writeFileSync(path.join(state, 'service.json'), JSON.stringify(service));
  const calls = [];
  const requests = [];
  const logs = [];
  const ctl = { refuse };
  const execFile = (file, args, opts, cb) => {
    calls.push(args);
    const cursor = (args.find((a) => a.startsWith('cursor=')) || '').slice(7);
    const page = pages[cursor ? Number(cursor) : 0];
    cb(null, JSON.stringify(page || { data: [], cursor: { next: null } }), '');
  };
  const request = async (url, opts) => {
    requests.push({ url, opts });
    if (ctl.refuse) throw Object.assign(new Error(`connect ${ctl.refuse} ${new URL(url).host}`), { code: ctl.refuse });
    const u = new URL(url);
    if (statuses[u.pathname]) return { status: statuses[u.pathname], body: '' };
    if (answers[u.pathname]) return { status: 200, body: JSON.stringify(answers[u.pathname]) };
    const page = pages[u.searchParams.get('cursor') ? Number(u.searchParams.get('cursor')) : 0];
    return { status: 200, body: JSON.stringify(page || { data: [] }) };
  };
  const index = createSessionIndex({ found: () => ({ path: '/fake/opencode', version: { major: 2 } }), paths: async () => ({ state, db }), execFile, request: http ? undefined : request, platform: 'linux', log: (m) => logs.push(m),
    ...(clock ? { now: () => clock.at } : {}) });
  return { index, calls, requests, logs, ctl, db, state };
}

const full = (n, dir, from = 0) => Array.from({ length: n }, (_, i) => row(`ses_${from + i}`, dir, { created: 1000 - from - i }));

test('with no background service it reads a private server page by page, and keeps the window\'s folders and those below', async (t) => {
  const { PAGE } = require('../../src/opencode/session-index');
  const pages = [
    { data: [...full(PAGE - 2, '/w/p'), row('ses_sub', '/w/p/sub', { created: 5 }), row('ses_other', '/w/other', { created: 4 })], cursor: { next: '1' } },
    { data: [row('ses_last', '/w/p', { created: 1 })], cursor: { next: 'ignored-after-a-short-page' } },
  ];
  const { index, calls, requests } = setup(t, { pages });
  const got = await index.list({ folders: ['/w/p'] });
  assert.equal(requests.length, 0, 'no service, no HTTP');
  assert.equal(calls.length, 2, 'two pages, the second one short');
  for (const args of calls) {
    assert.equal(args[0], 'api');
    assert.ok(args.includes('--standalone'), 'never `opencode api` without --standalone: it would start the background service');
  }
  assert.deepEqual(calls[1].slice(-3), ['--param', 'cursor=1', '--standalone']);
  assert.equal(got.length, PAGE);
  assert.ok(got.some((r) => r.id === 'ses_sub') && got.some((r) => r.id === 'ses_last'));
  assert.ok(!got.some((r) => r.id === 'ses_other'));
});

test('an OpenCode older than 1.19.6 is not started for a private read: the read fails as too old, naming the version', async (t) => {
  const { tooOld } = require('../../src/opencode/server');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-index-old-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const state = path.join(root, 'state');
  fs.mkdirSync(state);
  const db = path.join(root, 'opencode.db');
  fs.writeFileSync(db, 'x');
  const calls = [];
  const index = createSessionIndex({ found: () => ({ path: '/fake/opencode', version: { major: 1, minor: 2, patch: 27, text: '1.2.27' } }),
    paths: async () => ({ state, db }), execFile: (file, args, opts, cb) => { calls.push(args); cb(null, '{"data":[]}', ''); }, platform: 'linux', log: () => {} });
  await assert.rejects(index.list({ folders: ['/w/p'] }), (e) => e.code === 'tooOld' && /OpenCode 1\.2\.27 is too old/.test(e.message)
    && /needs 1\.19\.6 or later/.test(e.message) && /npm install -g opencode-ai@latest and reload the window/.test(e.message));
  await assert.rejects(index.stats(0, 1000, 'UTC'), (e) => e.code === 'tooOld');
  assert.deepEqual(calls, [], 'nothing is run');
  assert.deepEqual([tooOld({ major: 1, minor: 19, patch: 5 }), tooOld({ major: 1, minor: 19, patch: 6 }), tooOld({ major: 2, minor: 0, patch: 0 }), tooOld(null),
    tooOld({ major: 0, minor: 0, patch: 0, text: '0.0.0' })],
    [true, false, false, false, false], 'only versions before 1.19.6 are too old; an unknown version and a 0.0.0 build are not');
});

test('the database is read again only after a write to it', async (t) => {
  const pages = [{ data: [row('ses_a', '/w', { created: 1 })], cursor: { next: null } }];
  const clock = { at: 1e12 };
  const { index, calls, db } = setup(t, { pages, clock });
  await index.list({ folders: ['/w'] });
  await index.list({ folders: ['/w'] });
  assert.equal(calls.length, 1);
  fs.writeFileSync(`${db}-wal`, 'changed');
  clock.at += HOLD_MS;
  await index.list({ folders: ['/w'] });
  assert.equal(calls.length, 2);
  index.invalidate();
  await index.list({ folders: ['/w'] });
  assert.equal(calls.length, 3);
});

/* Two windows' indexes over one database, whose private server writes the database each time it starts, as 2.4.1's
   does. */
function twoWindows(t, clock = { at: 1e12 }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-agent-plus-reads-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const state = path.join(root, 'state');
  fs.mkdirSync(state);
  const db = path.join(root, 'opencode.db');
  fs.writeFileSync(db, 'x');
  const calls = [];
  let writes = 0;
  const execFile = (file, args, opts, cb) => {
    calls.push(args);
    fs.writeFileSync(db, 'x'.repeat(2 + (++writes % 7)));
    setImmediate(() => cb(null, JSON.stringify(args[1] === 'session.list' ? { data: [row('ses_a', '/w', { created: 1 })], cursor: { next: null } } : { data: { cost: 0 } }), ''));
  };
  const make = () => createSessionIndex({ found: () => ({ path: '/fake/opencode', version: { major: 2 } }), paths: async () => ({ state, db }), execFile,
    platform: 'linux', readsFile: path.join(root, 'reads.json'), now: () => clock.at });
  return { a: make(), b: make(), calls, db, clock };
}

test("a private server's own write to the database is not taken for a change, in this window or another", async (t) => {
  const { a, b, calls } = twoWindows(t);
  const before = await a.stamp();
  await a.list({ folders: ['/w'] });
  assert.equal(calls.length, 1);
  assert.equal(await a.stamp(), before, 'the read leaves the stamp unchanged');
  await a.list({ folders: ['/w'] });
  await a.all();
  assert.equal(calls.length, 1);
  await b.list({ folders: ['/w'] });
  assert.equal(calls.length, 2, 'the other window reads once');
  await a.list({ folders: ['/w'] });
  await b.list({ folders: ['/w'] });
  assert.equal(calls.length, 2, "neither window takes the other one's read for a change");
  await a.stats(1000, 2000, '');
  assert.equal(calls.length, 3);
  await b.list({ folders: ['/w'] });
  assert.equal(calls.length, 3, 'nor a reading of the statistics');
});

test('a write by anyone else, or a turn marked seen, is still taken for a change in every window', async (t) => {
  const { a, b, calls, db, clock } = twoWindows(t);
  await a.list({ folders: ['/w'] });
  await b.list({ folders: ['/w'] });
  assert.equal(calls.length, 2);
  fs.writeFileSync(`${db}-wal`, 'a turn ran');
  clock.at += HOLD_MS;
  await a.list({ folders: ['/w'] });
  await b.list({ folders: ['/w'] });
  assert.equal(calls.length, 4, 'both windows read the change');
  await a.view('ses_a', 3);
  const n = calls.length;
  clock.at += HOLD_MS;
  await b.list({ folders: ['/w'] });
  assert.equal(calls.length, n + 1, 'the other window reads a turn marked seen');
});

test('marking a turn seen updates that row\'s viewed time in the rows already read, and the write itself is read once the wait is over', async (t) => {
  const { a, calls, clock } = twoWindows(t);
  assert.equal(a.known('ses_a'), false, 'nothing is known before the first reading');
  await a.list({ folders: ['/w'] });
  assert.equal(calls.length, 1);
  assert.deepEqual([a.known('ses_a'), a.known('ses_b')], [true, false]);
  await a.view('ses_a', 3);
  assert.equal(calls.length, 2);
  const rows = await a.all();
  assert.equal(calls.length, 2, 'not read again while the wait lasts');
  assert.equal(rows[0].viewedAt, 3);
  clock.at += HOLD_MS;
  await a.all();
  assert.equal(calls.length, 3);
});

test('with no background service, a change made elsewhere waits until 30 seconds after the last private read, and fresh: true reads at once', async (t) => {
  const { a, calls, db, clock } = twoWindows(t);
  await a.list({ folders: ['/w'] });
  assert.equal(calls.length, 1);
  fs.writeFileSync(`${db}-wal`, 'one');
  await a.list({ folders: ['/w'] });
  assert.equal(calls.length, 1, 'the last rows read are returned');
  assert.equal(await a.holding(), HOLD_MS);
  clock.at += 20000;
  fs.writeFileSync(`${db}-wal`, 'two');
  await a.all();
  assert.equal(calls.length, 1);
  assert.equal(await a.holding(), HOLD_MS - 20000);
  await a.list({ folders: ['/w'], fresh: true });
  assert.equal(calls.length, 2);
  fs.writeFileSync(`${db}-wal`, 'three');
  clock.at += HOLD_MS - 1;
  await a.all();
  assert.equal(calls.length, 2);
  clock.at += 1;
  await a.all();
  assert.equal(calls.length, 3, 'read once the wait is over');
  assert.equal(a.readStamp(), await a.stamp(), 'the rows match the database\'s current stamp');
});

/* Windows over one database that share the files of their private reads. When a private server answers, it writes
   the database and returns the title in `ctl.title` at that time. It answers at once unless ctl.manual is set; then it
   waits until the test calls answer() on its entry in `runs`. write() is a write by someone else. */
function sharedWindows(t, clock = { at: 1e12 }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-agent-plus-shared-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const state = path.join(root, 'state');
  fs.mkdirSync(state);
  const db = path.join(root, 'opencode.db');
  fs.writeFileSync(db, 'x');
  const calls = [];
  const runs = [];
  const ctl = { title: 'zero', manual: false, cost: 0 };
  let leases = 0;
  let writes = 0;
  const execFile = (file, args, opts, cb) => {
    calls.push(args);
    const answer = () => {
      fs.writeFileSync(db, 'x'.repeat(2 + (++leases % 7)));
      cb(null, JSON.stringify(args[1] === 'session.list' ? { data: [row('ses_a', '/w', { created: 1 }, { title: ctl.title })], cursor: { next: null } } : { data: { cost: ++ctl.cost } }), '');
    };
    if (ctl.manual) runs.push({ args, answer }); else setImmediate(answer);
  };
  const files = { readsFile: path.join(root, 'reads.json'), rowsFile: path.join(root, 'rows.json'), statsFile: path.join(root, 'stats.json') };
  const make = () => createSessionIndex({ found: () => ({ path: '/fake/opencode', version: { major: 2 } }), paths: async () => ({ state, db }), execFile, platform: 'linux', ...files, now: () => clock.at });
  const write = (title) => { ctl.title = title; fs.writeFileSync(`${db}-wal`, 'w'.repeat(++writes)); };
  const lists = () => calls.filter((a) => a[1] === 'session.list').length;
  const titles = async (w) => (await w.list({ folders: ['/w'] })).map((r) => r.title);
  return { make, write, calls, runs, ctl, clock, files, lists, titles };
}

const until = async (f) => { for (let i = 0; i < 500 && !f(); i++) await new Promise((r) => setImmediate(r)); assert.ok(f()); };

test('a window takes the rows another window read at the same stamp, with no private read of its own', async (t) => {
  const w = sharedWindows(t);
  const a = w.make();
  const b = w.make();
  assert.deepEqual(await w.titles(a), ['zero']);
  assert.equal(w.lists(), 1);
  assert.notEqual(await b.othersReading(), '');
  assert.deepEqual(await w.titles(b), ['zero']);
  assert.equal(w.lists(), 1, "b takes a's rows");
  assert.equal(await b.othersReading(), '', 'and has them now');
  assert.equal(b.readStamp(), await a.stamp());
  w.write('one');
  w.clock.at += HOLD_MS;
  assert.deepEqual(await w.titles(b), ['one']);
  assert.equal(w.lists(), 2);
  assert.deepEqual(await w.titles(a), ['one']);
  assert.deepEqual(await w.titles(w.make()), ['one'], 'and so does a window opened later');
  assert.equal(w.lists(), 2);
});

test('rows read at another stamp are not taken, and the window reads the database itself', async (t) => {
  const w = sharedWindows(t);
  const a = w.make();
  const b = w.make();
  await w.titles(a);
  w.write('one');
  assert.equal(await b.othersReading(), '', 'the rows were read before the write');
  assert.deepEqual(await w.titles(b), ['one']);
  assert.equal(w.lists(), 2);
  assert.ok((await a.holding()) > 0);
  assert.deepEqual(await w.titles(a), ['one'], "a takes b's rows at once, though its own private read was less than HOLD_MS ago");
  assert.equal(w.lists(), 2);
});

test("a shared file that is damaged, half written or of another format is not taken, and neither are rows read before the window's own", async (t) => {
  const w = sharedWindows(t);
  await w.titles(w.make());
  assert.equal(w.lists(), 1);
  const good = fs.readFileSync(w.files.rowsFile, 'utf8');
  const v = JSON.parse(good);
  const bad = ['', 'not json', good.slice(0, Math.floor(good.length / 2)), JSON.stringify({ ...v, format: 2 }), JSON.stringify({ ...v, rows: {} }), JSON.stringify({ ...v, sig: undefined }), JSON.stringify({ ...v, stamp: '' })];
  for (const text of bad) {
    fs.writeFileSync(w.files.rowsFile, text);
    const c = w.make();
    assert.equal(await c.othersReading(), '');
    const n = w.lists();
    assert.deepEqual(await w.titles(c), ['zero']);
    assert.equal(w.lists(), n + 1, `reads the database itself when the file holds ${JSON.stringify(text.slice(0, 30))}`);
  }
  const d = w.make();
  await w.titles(d);
  const n = w.lists();
  const mine = JSON.parse(fs.readFileSync(w.files.rowsFile, 'utf8'));
  const other = (at, title) => fs.writeFileSync(w.files.rowsFile, JSON.stringify({ ...mine, at, sig: `sig-${title}`, rows: [row('ses_a', '/w', { created: 1 }, { title })] }));
  other(mine.at - 1, 'older');
  assert.equal(await d.othersReading(), '');
  assert.deepEqual(await w.titles(d), ['zero'], 'rows read before its own');
  other(mine.at + 1, 'newer');
  assert.deepEqual(await w.titles(d), ['newer'], 'rows read after its own');
  assert.equal(w.lists(), n);
});

test('a write by someone else while two windows read reaches both: the rows read later are taken, whatever the stamp says', async (t) => {
  const w = sharedWindows(t);
  const a = w.make();
  const b = w.make();
  await w.titles(a);
  await w.titles(b);
  assert.equal(w.lists(), 1);
  w.write('one');
  w.clock.at += HOLD_MS;
  w.ctl.manual = true;
  const pa = w.titles(a);
  await until(() => w.runs.length === 1);
  const pb = w.titles(b);
  await until(() => w.runs.length === 2);
  const [ra, rb] = w.runs;
  rb.answer();
  assert.deepEqual(await pb, ['one'], "b's private server answers first");
  w.write('two');
  w.clock.at += 1000;
  ra.answer();
  assert.deepEqual(await pa, ['two'], "the write lands before a's private server answers");
  const s = await a.stamp();
  assert.equal(await b.stamp(), s, 'the write landed during a private read, so the stamp does not show it');
  assert.equal(b.readStamp(), s);
  assert.notEqual(await b.othersReading(), '');
  assert.deepEqual(await w.titles(b), ['two'], "b takes a's rows");
  assert.equal(w.lists(), 3);
});

test("after invalidate() a window reads the database itself, not rows another window read before", async (t) => {
  const w = sharedWindows(t);
  const a = w.make();
  const b = w.make();
  await w.titles(a);
  w.clock.at += 1;
  b.invalidate();
  assert.equal(await b.othersReading(), '');
  await w.titles(b);
  assert.equal(w.lists(), 2);
});

test("the day's statistics are shared for the same stamp, start of day and time zone, up to any later end", async (t) => {
  const w = sharedWindows(t);
  const a = w.make();
  const b = w.make();
  const reads = () => w.calls.filter((x) => x[1] === 'experimental.session.stats').length;
  assert.deepEqual(await a.stats(1000, 2000, 'UTC'), { cost: 1 });
  assert.deepEqual(await b.stats(1000, 5000, 'UTC'), { cost: 1 }, 'a later end, with nothing written since');
  assert.equal(reads(), 1);
  assert.deepEqual(await b.stats(1000, 1500, 'UTC'), { cost: 2 }, 'an earlier end');
  assert.deepEqual(await b.stats(1000, 5000, ''), { cost: 3 }, 'another time zone');
  assert.deepEqual(await b.stats(9000, 9500, ''), { cost: 4 }, 'another day');
  assert.deepEqual(await a.stats(9000, 9600, ''), { cost: 4 });
  w.write('one');
  assert.deepEqual(await a.stats(9000, 9700, ''), { cost: 5 }, 'a write to the database');
  fs.writeFileSync(w.files.statsFile, 'not json');
  assert.deepEqual(await b.stats(9000, 9800, ''), { cost: 6 }, 'a damaged file');
  assert.equal(reads(), 6);
});

test('with a background service running, every change is read at once', async (t) => {
  const pages = [{ data: [row('ses_a', '/w', { created: 1 })], cursor: { next: null } }];
  const { index, calls, requests, db } = setup(t, { pages, clock: { at: 1e12 }, service: { url: 'http://127.0.0.1:4321', pid: process.pid, password: 'pw' } });
  await index.list({ folders: ['/w'] });
  fs.writeFileSync(`${db}-wal`, 'a turn ran');
  await index.list({ folders: ['/w'] });
  assert.equal(requests.length, 2);
  assert.equal(calls.length, 0);
  assert.equal(await index.holding(), 0);
});

test('a running background service is asked over HTTP, with its password, for the session list and the running turns', async (t) => {
  const pages = [{ data: [row('ses_a', '/w', { created: 1, busy: 2 })], cursor: { next: null } }];
  const { index, calls, requests } = setup(t, { pages, service: { url: 'http://127.0.0.1:4321', pid: process.pid, password: 'pw' }, answers: { '/api/session/active': { data: { ses_a: { type: 'running' } } } } });
  const got = await index.list({ folders: ['/w'] });
  assert.equal(got[0].busy, true);
  assert.equal(calls.length, 0, 'no private server while the service runs');
  assert.equal(requests[0].opts.headers.authorization, `Basic ${Buffer.from('opencode:pw').toString('base64')}`);
  assert.match(requests[0].url, /^http:\/\/127\.0\.0\.1:4321\/api\/session\?limit=1000$/);
  assert.deepEqual([...await index.active()], ['ses_a']);
});

test('a service file left by a crashed service, or one naming another host, counts as no service', async (t) => {
  const dead = setup(t, { service: { url: 'http://127.0.0.1:4321', pid: 2 ** 22 + 12345, password: 'pw' } });
  assert.equal(await dead.index.service(), null);
  assert.deepEqual([...await dead.index.active()], [], 'and nobody is asked which sessions run');
  assert.equal(dead.requests.length, 0);
  const remote = setup(t, { service: { url: 'http://example.test:4321', pid: process.pid, password: 'pw' } });
  assert.equal(await remote.index.service(), null);
});

test('a stale service file is ignored until it is written again', async (t) => {
  const pages = [{ data: [row('ses_a', '/w', { created: 1, busy: 2, idle: 3 })], cursor: { next: null } }];
  const { index, calls, requests, logs, ctl, state } = setup(t, { pages, refuse: 'ECONNREFUSED', service: { url: 'http://127.0.0.1:4321', pid: process.pid, password: 'pw' }, answers: { '/api/session/active': { data: { ses_a: { type: 'running' } } } } });
  assert.deepEqual((await index.list({ folders: ['/w'] })).map((r) => r.id), ['ses_a'], 'the list still comes, from a private server');
  assert.equal(requests.length, 1);
  assert.ok(calls[0].includes('--standalone'));
  assert.equal(logs.length, 1);
  assert.match(logs[0], /does not answer at http:\/\/127\.0\.0\.1:4321 \(ECONNREFUSED\)/);
  assert.equal(await index.service(), null, 'index.service() returns null for that file');
  assert.deepEqual([...await index.active()], [], 'a private server runs no turns');
  await index.view('ses_a', 3);
  assert.deepEqual(calls[1].slice(0, 2), ['api', 'session.view']);
  await index.stats(1000, 2000, '');
  assert.deepEqual(calls[2].slice(0, 2), ['api', 'experimental.session.stats']);
  assert.equal(requests.length, 1, 'the address is not tried again');
  assert.equal(logs.length, 1, 'the log says so once');

  ctl.refuse = '';
  const file = path.join(state, 'service.json');
  fs.writeFileSync(file, JSON.stringify({ url: 'http://127.0.0.1:4322', pid: process.pid, password: 'pw2' }));
  const later = new Date(Date.now() + 60000);
  fs.utimesSync(file, later, later);
  assert.equal((await index.service()).url, 'http://127.0.0.1:4322', 'a restarted service writes the file again');
  assert.deepEqual([...await index.active()], ['ses_a']);
  assert.match(requests[1].url, /^http:\/\/127\.0\.0\.1:4322\/api\/session\/active$/);
});

test('when plain HTTP finds nothing listening at the address, the sessions are read from a private server', async (t) => {
  const port = await new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  const pages = [{ data: [row('ses_a', '/w', { created: 1 })], cursor: { next: null } }];
  const { index, calls, logs } = setup(t, { pages, http: true, service: { url: `http://127.0.0.1:${port}`, pid: process.pid, password: 'pw' } });
  assert.deepEqual((await index.list({ folders: ['/w'] })).map((r) => r.id), ['ses_a']);
  assert.equal(calls.length, 1);
  assert.match(logs[0], /\(ECONNREFUSED\)/);
});

test('a service that answers with an error still counts as running', async (t) => {
  const { index, calls, logs } = setup(t, { statuses: { '/api/experimental/session/stats': 500 }, service: { url: 'http://127.0.0.1:4321', pid: process.pid, password: 'pw' } });
  await assert.rejects(index.stats(1000, 2000, ''), /answered 500/);
  assert.equal(calls.length, 0);
  assert.equal(logs.length, 0);
  assert.notEqual(await index.service(), null);
});

test('a seen turn and the day\'s statistics go to the background service when it runs, else to a private server', async (t) => {
  const svc = setup(t, { service: { url: 'http://127.0.0.1:4321', pid: process.pid, password: 'pw' }, answers: { '/api/experimental/session/stats': { data: { cost: 1.25 } } } });
  await svc.index.view('ses_a', 300);
  assert.equal(svc.requests[0].opts.method, 'POST');
  assert.match(svc.requests[0].url, /\/api\/session\/ses_a\/view$/);
  assert.equal(svc.requests[0].opts.body, JSON.stringify({ idle: 300 }));
  assert.deepEqual(await svc.index.stats(1000, 2000, 'America/Los_Angeles'), { cost: 1.25 });
  assert.match(svc.requests[1].url, /stats\?from=1000&to=2000&timezone=America%2FLos_Angeles$/);
  const priv = setup(t);
  await priv.index.view('ses_b', 400);
  assert.deepEqual(priv.calls[0], ['api', 'session.view', '--param', 'sessionID=ses_b', '-d', '{"idle":400}', '--standalone']);
  await priv.index.stats(1000, 2000, '');
  assert.deepEqual(priv.calls[1], ['api', 'experimental.session.stats', '--param', 'from=1000', '--param', 'to=2000', '--standalone']);
});

test('a backend with its own records (the window tests\' fake) is read instead of OpenCode, and nothing of OpenCode runs', async (t) => {
  const { calls, requests, state, db } = setup(t);
  void state; void db;
  const viewed = [];
  const own = { rows: async () => [row('ses_f', '/w/p', { created: 1, busy: 2, idle: 3 })], view: async (id, idle) => viewed.push([id, idle]), stats: async () => ({ cost: 2 }) };
  const index = createSessionIndex({ found: () => { throw new Error('no OpenCode'); }, paths: async () => ({}), store: async () => own, execFile: () => { throw new Error('ran'); } });
  assert.deepEqual((await index.list({ folders: ['/w/p'] })).map((r) => r.id), ['ses_f']);
  assert.deepEqual([...await index.active()], []);
  await index.view('ses_f', 3);
  assert.deepEqual(viewed, [['ses_f', 3]]);
  assert.deepEqual(await index.stats(0, 10, ''), { cost: 2 });
  assert.equal(calls.length + requests.length, 0);
});
