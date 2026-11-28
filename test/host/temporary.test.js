// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Tests for src/host/temporary.js and the parts of src/host/session-source.js and src/host/agentplus-source.js that
 * serve Agent Plus's temporary conversations: the features, the create and delete actions, and the hourglass.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fake = require('./fake-vscode');

const { vscode } = fake.create();
fake.install(vscode);
const temporary = require('../../src/host/temporary');
const { createSessionSource } = require('../../src/host/session-source');
const { createAgentPlusSource } = require('../../src/host/agentplus-source');
const workplan = require('../../src/workplan');

const SOURCE = 'opencode-plus';
const ID = 'ses_temporary000000000001';
const KID = 'ses_temporary0000000000k1';
const GRANDKID = 'ses_temporary0000000000k2';
const OTHER = 'ses_temporary0000000other';
const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));

/* Agent Plus's interface as far as temporary conversations go; `ids` is what it has as temporary for this source. */
function fakeCore({ features = ['temporary'], addAnswer = { ok: true, reason: '' }, members = true } = {}) {
  const listeners = new Set();
  const core = {
    features,
    ids: new Set(),
    added: [],
    fire(sourceId = SOURCE) { for (const fn of [...listeners]) fn({ sourceId }); },
    listeners,
  };
  if (members) {
    Object.assign(core, {
      isTemporary: (sourceId, id) => sourceId === SOURCE && core.ids.has(id),
      temporaryIds: (sourceId) => Object.freeze(sourceId === SOURCE ? [...core.ids].sort() : []),
      onDidChangeTemporary(fn) { listeners.add(fn); return { dispose: () => listeners.delete(fn) }; },
      async addTemporary(sourceId, id, opts) {
        core.added.push([sourceId, id, opts]);
        if (addAnswer.ok) { core.ids.add(id); core.fire(); }
        return addAnswer;
      },
    });
  }
  return core;
}

/* A tracker whose confirmation timer the test runs by hand. */
function tracker(opts = {}) {
  const timers = [];
  const t = temporary.createTemporary({ sourceId: SOURCE, setTimeout: (fn, ms) => { const h = { fn, ms, cleared: false }; timers.push(h); return h; },
    clearTimeout: (h) => { if (h) h.cleared = true; }, ...opts });
  return { t, timers, run: async () => { for (const h of timers.splice(0)) if (!h.cleared) h.fn(); await settle(); } };
}

test('the hourglass goes before the title once, the other marks stay, and a title loses it wherever it stands', () => {
  assert.equal(temporary.HOURGLASS, '⏳');
  assert.equal(temporary.withTemporary('Fix the build'), '⏳ Fix the build');
  assert.equal(temporary.withTemporary('⏳ Fix the build \u{1F4E9}'), '⏳ Fix the build \u{1F4E9}', 'one hourglass, with the envelope after the title');
  assert.equal(temporary.withTemporary('Fix \u23F3\uFE0F the \u23F3 build'), '⏳ Fix the build');
  assert.equal(temporary.withTemporary(''), '⏳');
  assert.equal(temporary.withTemporary('⏳ Fix the build', false), 'Fix the build', 'an ordinary conversation shows none');
  assert.equal(temporary.withoutTemporary('⏳ Fix the build'), 'Fix the build');
  assert.equal(temporary.withoutTemporary('Fix  the build'), 'Fix  the build', 'a title without one is left as it is');
  assert.equal(temporary.withoutTemporary(null), '');
});

test('descendants: a conversation\'s subagents and theirs, from OpenCode\'s records', () => {
  const records = [{ id: ID }, { id: KID, parentId: ID }, { id: GRANDKID, parentId: KID }, { id: OTHER }, { id: 'ses_x', parentId: OTHER }];
  assert.deepEqual(temporary.descendants(records, ID), [KID, GRANDKID]);
  assert.deepEqual(temporary.descendants(records, OTHER), ['ses_x']);
  assert.deepEqual(temporary.descendants(records, 'ses_none'), []);
});

test('the tracker: supported only with an Agent Plus that has the feature and all its members; is() follows it and its changes', () => {
  const { t } = tracker();
  let told = 0;
  t.onDidChange(() => { told++; });
  assert.equal(t.supported(), false, 'nothing attached');
  assert.equal(t.attach(fakeCore({ features: [] })), false, 'no feature');
  assert.equal(t.attach(fakeCore({ members: false })), false, 'the feature without its members');
  const core = fakeCore();
  const before = told;
  assert.equal(t.attach(core), true);
  assert.ok(told > before, 'attaching tells the tabs to look again');
  assert.equal(t.is(ID), false);
  core.ids.add(ID);
  const n = told;
  core.fire();
  assert.equal(t.is(ID), true);
  assert.equal(t.registered(ID), true);
  assert.equal(told, n + 1, 'a change for this source is passed on');
  core.fire('claude-code');
  assert.equal(told, n + 1, 'a change for another source is not');
  core.ids.delete(ID);
  core.fire();
  assert.equal(t.is(ID), false, 'kept as an ordinary conversation: no hourglass');
  t.attach(null);
  assert.equal(t.supported(), false);
  assert.equal(core.listeners.size, 0, 'the listener goes with the Agent Plus it was given to');
});

test('the tracker: a conversation started here is marked from the start, and Agent Plus registering it ends the wait', async () => {
  const core = fakeCore();
  const { t, timers, run } = tracker();
  t.attach(core);
  t.starting(ID);
  assert.equal(t.is(ID), true, 'marked before Agent Plus has heard of it');
  assert.equal(t.registered(ID), false);
  t.answered(ID);
  assert.equal(timers.length, 1);
  core.ids.add(ID);
  core.fire();
  assert.equal(timers[0].cleared, true, 'registered from the answer: no need to register it here');
  await run();
  assert.deepEqual(core.added, []);
  core.ids.delete(ID);
  core.fire();
  assert.equal(t.is(ID), false, 'Keep takes the mark off');
});

test('the tracker: when Agent Plus has not registered it after the answer, this window does, and the mark goes if that is refused', async () => {
  const core = fakeCore();
  const { t, timers, run } = tracker({ confirmMs: 1234 });
  t.attach(core);
  t.starting(ID);
  t.answered(ID);
  assert.equal(timers[0].ms, 1234);
  await run();
  assert.deepEqual(core.added, [[SOURCE, ID, { by: 'source' }]]);
  assert.equal(t.registered(ID), true);
  assert.equal(t.is(ID), true);

  const refusing = fakeCore({ addAnswer: { ok: false, reason: 'only a new conversation can be made temporary this way' } });
  const logged = [];
  const second = tracker({ log: (l) => logged.push(l) });
  second.t.attach(refusing);
  second.t.answered(OTHER);
  assert.equal(second.t.is(OTHER), true, 'answered with no start seen still marks it until Agent Plus has answered');
  await second.run();
  assert.equal(second.t.is(OTHER), false);
  assert.ok(logged.some((l) => /did not take .* as temporary: only a new conversation/.test(l)), logged.join('\n'));
});

/* session-source with fakes; `rec` are OpenCode's records. */
function sessions({ core = null, records = [], here = {}, holders = {}, places = {}, active = [], tabs = [], create = async () => ID } = {}) {
  const calls = [];
  const t = temporary.createTemporary({ sourceId: SOURCE });
  if (core) t.attach(core);
  const source = createSessionSource({
    index: { list: async () => records, all: async () => records, stamp: async () => 's', invalidate: () => calls.push(['invalidate']) },
    elsewhere: { scan: async () => ({ at: 1, procs: [], tabs: new Map(), active: new Set(active) }), placesOf: (r) => places[r.id] || [], kindOf: () => 'user', noteRuns: () => ({}) },
    manager: { has: (id) => id in here, snapshot: (id) => here[id] || null },
    platform: 'linux', ours: () => false, holder: (id) => holders[id] || null,
    open: async () => true,
    create: async (where, opts) => { calls.push(['create', where, opts]); return create(); },
    canRename: () => true, rename: async () => {}, canFork: () => false, fork: async () => {},
    remove: async (id) => calls.push(['remove', id]),
    temporary: t,
    removeTemporary: async (id, opts) => calls.push(['removeTemporary', id, opts]),
    tabbed: (id) => tabs.includes(id),
    setInterval: () => 0, clearInterval: () => {},
  });
  return { source, calls, t };
}
const rec = (id, extra = {}) => ({ id, title: id, cwd: '/w/p', parentId: '', createdAt: 1, lastActiveAt: 2, lastReplyAt: 2, busy: false, ...extra });

test('features: \'temporary\' is listed while the Agent Plus attached has it, with the session list\'s and in the source Agent Plus registers', () => {
  const plain = ['sessions', 'sessionImport', 'sessionSeen', 'sessionsNotice', 'accountInfo'];
  const core = fakeCore();
  const { source, t } = sessions();
  assert.deepEqual(source.features, plain, 'before Agent Plus is attached');
  t.attach(fakeCore({ features: ['deliver'] }));
  assert.deepEqual(source.features, plain, 'an Agent Plus without temporary conversations');
  t.attach(core);
  assert.deepEqual(source.features, [...plain, 'temporary']);
  const manager = { list: () => [], has: () => false, panelOf: () => null, snapshot: () => null };
  const link = createAgentPlusSource({ manager, planDir: () => '/p', sessions: source, reveal: async () => false, openHere: async () => false });
  assert.ok(link.source.features.includes('temporary'), 'the source registered with Agent Plus lists it');
  assert.equal(link.source.features.filter((f) => f === 'temporary').length, 1);
  t.attach(null);
  assert.ok(!link.source.features.includes('temporary'), 'and drops it once there is no such Agent Plus');
  link.dispose();
  const bare = createSessionSource({ index: {}, elsewhere: {}, manager: {}, holder: () => null, canRename: () => false, create: async () => '' });
  assert.deepEqual(bare.features, plain, 'a source with no tracker never lists it');
});

test('create with temporary: started as temporary, answered with the id, and refused by a window that keeps none', async () => {
  const core = fakeCore();
  const { source, calls, t } = sessions({ core });
  const r = await source.runSessionAction('create', [], { where: 'tab', temporary: true });
  assert.deepEqual(r.results, [{ sessionId: ID, outcome: 'done' }], 'the id, for Agent Plus to register');
  assert.deepEqual(calls[0], ['create', 'tab', { temporary: true }]);
  assert.equal(t.is(ID), true, 'marked until Agent Plus registers it');
  const plainCreate = await source.runSessionAction('create', [], { where: 'tab' });
  assert.deepEqual(plainCreate.results, [{ sessionId: ID, outcome: 'done' }]);
  assert.deepEqual(calls.find((c) => c[0] === 'create' && !c[2].temporary), ['create', 'tab', {}], 'an ordinary one is started as before');

  const off = sessions();
  const refused = await off.source.runSessionAction('create', [], { where: 'tab', temporary: true });
  assert.equal(refused.results[0].outcome, 'refused');
  assert.equal(refused.results[0].sessionId, '');
  assert.deepEqual(off.calls.filter((c) => c[0] === 'create'), [], 'nothing is started');
});

test('delete with temporary: refused unless Agent Plus has it as temporary and nothing has it open or running; then only its own things', async () => {
  const core = fakeCore();
  const records = [rec(ID), rec(KID, { parentId: ID }), rec(GRANDKID, { parentId: KID }), rec(OTHER)];
  const del = async (opts) => {
    const s = sessions({ core, records, ...opts });
    const r = await s.source.runSessionAction('delete', [ID], { temporary: true });
    return { result: r.results[0], calls: s.calls };
  };
  const removals = (calls) => calls.filter((c) => c[0] === 'remove' || c[0] === 'removeTemporary');

  let r = await del({});
  assert.equal(r.result.outcome, 'refused');
  assert.match(r.result.reason, /not a temporary conversation/);
  assert.deepEqual(removals(r.calls), []);

  core.ids.add(ID);
  for (const [why, opts, reason] of [
    ['open in this window', { here: { [ID]: { activity: 'stopped' } } }, /open in this window/],
    ['open in another window', { holders: { [ID]: 4242 } }, /open in another VS Code window/],
    ['a tab here', { tabs: [ID] }, /has a tab in this window/],
    ['in the terminal interface', { places: { [ID]: [{ kind: 'tui', label: 'the terminal interface', running: false }] } }, /in use elsewhere \(the terminal interface\)/],
  ]) {
    r = await del(opts);
    assert.equal(r.result.outcome, 'refused', why);
    assert.match(r.result.reason, reason, why);
    assert.deepEqual(removals(r.calls), [], `${why}: nothing is removed`);
  }
  const running = sessions({ core, records: [rec(ID, { busy: true }), ...records.slice(1)], active: [ID] });
  const busy = (await running.source.runSessionAction('delete', [ID], { temporary: true })).results[0];
  assert.equal(busy.outcome, 'refused');
  assert.match(busy.reason, /running a turn/);
  assert.deepEqual(removals(running.calls), []);

  r = await del({});
  assert.deepEqual(r.result, { sessionId: ID, outcome: 'done' });
  assert.deepEqual(removals(r.calls), [['removeTemporary', ID, { children: [KID, GRANDKID], gone: false }]], 'its subagents\' things go too, nothing of another conversation');
  assert.ok(r.calls.some((c) => c[0] === 'invalidate'));

  const gone = await (async () => { const s = sessions({ core, records: [rec(OTHER)] }); return { r: (await s.source.runSessionAction('delete', [ID], { temporary: true })).results[0], calls: s.calls }; })();
  assert.equal(gone.r.outcome, 'done', 'OpenCode no longer has it: its own files still go');
  assert.deepEqual(removals(gone.calls), [['removeTemporary', ID, { children: [], gone: true }]]);

  const plainDelete = sessions({ core, records });
  assert.deepEqual((await plainDelete.source.runSessionAction('delete', [ID], {})).results, [{ sessionId: ID, outcome: 'done' }]);
  assert.deepEqual(removals(plainDelete.calls), [['remove', ID]], 'a delete without temporary takes the usual way');
});

test('the remover deletes OpenCode\'s session and, for it and its subagents, the plan files, the scratch folder and a lock no one holds; nothing else', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'na-temp-'));
  const plans = path.join(home, 'plans'), scratch = path.join(home, 'scratch'), locks = path.join(home, 'locks'), repo = path.join(home, 'repo');
  for (const d of [plans, path.join(plans, 'closed'), path.join(plans, 'stewards-told'), locks, repo]) fs.mkdirSync(d, { recursive: true });
  const own = (id) => [`${id}.json`, `${id}.turn`, `${id}.injected`, `${id}.reply.json`, `${id}.steward.json`, `${id}.handoff-abcdef0123456789.json`,
    path.join('closed', `${id}.json`), path.join('stewards-told', `${id}.json`)];
  for (const id of [ID, KID, OTHER]) {
    for (const n of own(id)) fs.writeFileSync(path.join(plans, n), '{}');
    fs.mkdirSync(path.join(scratch, id, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(scratch, id, 'sub', 'chart.png'), 'png');
    fs.writeFileSync(path.join(locks, `${id}.lock`), JSON.stringify({ pid: 999999 }));
  }
  fs.writeFileSync(path.join(repo, 'notes.md'), 'kept');
  const deleted = [], forgot = [];
  const remove = temporary.remover({
    deleteSession: async (id) => deleted.push(id),
    removePlan: (id) => workplan.removePlan(id, plans),
    removeScratch: (id) => workplan.removeScratch(id, home),
    lockFile: (id) => path.join(locks, `${id}.lock`),
    held: (id) => id === KID,
    forget: (id) => forgot.push(id),
  });
  const removed = await remove(ID, { children: [KID] });
  assert.deepEqual(deleted, [ID], 'OpenCode deletes the subagents\' sessions with it');
  assert.deepEqual(forgot, [ID]);
  for (const id of [ID, KID]) {
    for (const n of own(id)) assert.ok(!fs.existsSync(path.join(plans, n)), `${n} is removed`);
    assert.ok(!fs.existsSync(path.join(scratch, id)), `the scratch folder of ${id} is removed`);
  }
  assert.ok(!fs.existsSync(path.join(locks, `${ID}.lock`)), 'its leftover lock is removed');
  assert.ok(fs.existsSync(path.join(locks, `${KID}.lock`)), 'a lock a live process holds stays');
  for (const n of own(OTHER)) assert.ok(fs.existsSync(path.join(plans, n)), `another conversation's ${n} stays`);
  assert.ok(fs.existsSync(path.join(scratch, OTHER, 'sub', 'chart.png')));
  assert.ok(fs.existsSync(path.join(locks, `${OTHER}.lock`)));
  assert.equal(fs.readFileSync(path.join(repo, 'notes.md'), 'utf8'), 'kept', 'files outside this extension\'s folder are not touched');
  assert.ok(removed.includes(`${ID}.reply.json`) && removed.includes(path.join('scratch', ID)), removed.join(', '));

  const again = [];
  await temporary.remover({ deleteSession: async (id) => again.push(id), removePlan: () => [], removeScratch: () => false })(OTHER, { gone: true });
  assert.deepEqual(again, [], 'OpenCode is not asked to delete a session it no longer has');
});
