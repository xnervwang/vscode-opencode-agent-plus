// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The chat page's side of the message box and the editor: the helpers in media/composer.js (references in the text,
 * Enter and Ctrl+Enter, a draft after the text, the permission modes, what goes with a message from the editor, the background
 * pill) and the messages src/ui/chat-panel.js exchanges with the page for them.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { ChatPanel } = require('../../src/ui/chat-panel');
const C = require('../../media/composer');
const { createFakeVscode, createFakePanel, Uri } = require('./fake-vscode');

const ROOT = path.join(__dirname, '..', '..');
const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));

function conversation(more = {}) {
  const listeners = new Set();
  const c = {
    id: 'ses_gaphost', sent: [], options: () => c.opts, opts: [], set: [],
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    fire(ev) { for (const fn of [...listeners]) fn(ev); },
    send(...a) { c.sent.push(a); }, abort() {}, setModel: async () => {},
    setOption: async (id, v) => { c.set.push([id, v]); const o = c.opts.find((x) => x.id === id); if (o) o.value = v; },
    attachments: () => ({ images: true, files: true, selection: true }),
    dispose() {},
    ...more,
  };
  return c;
}
function panelFor(conv, extra = {}) {
  const vscode = createFakeVscode();
  const panel = createFakePanel();
  const chat = new ChatPanel({ vscode, panel, extensionUri: Uri.file(ROOT), conversation: conv, listModels: async () => [], respond() {}, ...extra });
  return { vscode, panel, chat };
}
const posted = (panel, type) => panel.posted.filter((m) => m.type === type);
const tracker = (ctx, current = null) => ({ describe: () => (ctx.selection ? { label: ctx.selection.label } : null), current: () => current, context: () => ctx,
  onDidChange: () => ({ dispose() {} }) });

test('references in the text: a file as @<rel>, lines as @<rel>#L…, each once and only as a word of its own', () => {
  const file = { path: '/ws/src/sum.js', rel: 'src/sum.js', name: 'sum.js', token: '@src/sum.js' };
  const lines = { path: '/ws/src/sum.js', rel: 'src/sum.js', name: 'sum.js', token: '@src/sum.js#L3-5', startLine: 3, endLine: 5 };
  assert.deepEqual(C.filesInText('look at @src/sum.js#L3-5 and @src/sum.js.', [file, lines, file]), [file, lines]);
  assert.deepEqual(C.filesInText('only @src/sum.js#L3-5', [file, lines]), [lines], 'the file is not named by the lines alone');
  assert.deepEqual(C.filesInText('@src/sum.js#L3-50 is another range', [lines]), []);
  assert.deepEqual(C.filesInText('picked with @: @src/sum.js', [{ path: '/ws/src/sum.js', rel: 'src/sum.js', name: 'sum.js' }]).length, 1, 'one picked with @ has no token');
});

test('references go in at the caret, set off by spaces; a draft is appended after the text already in the box', () => {
  assert.deepEqual(C.insertRefs('see', 3, [{ token: '@a.js' }]), { text: 'see @a.js ', caret: 10 });
  assert.deepEqual(C.insertRefs('see  now', 4, [{ token: '@a.js' }, { token: '@b.js#L2' }]), { text: 'see @a.js @b.js#L2 now', caret: 18 }, 'a space after the caret is not doubled');
  assert.deepEqual(C.insertRefs('', undefined, [{ token: '@a.js' }]), { text: '@a.js ', caret: 6 });
  assert.equal(C.appendDraft('', 'Fix this'), 'Fix this');
  assert.equal(C.appendDraft('I was typing  \n', 'Fix this'), 'I was typing\n\nFix this', 'what was typed stays');
  assert.equal(C.appendDraft('keep', ''), 'keep');
});

test('Enter sends; with useCtrlEnterToSend on, Enter makes a new line and Ctrl+Enter or Cmd+Enter sends', () => {
  assert.equal(C.enterAction({ key: 'Enter' }), 'send');
  assert.equal(C.enterAction({ key: 'Enter', shiftKey: true }), null);
  assert.equal(C.enterAction({ key: 'Enter', composing: true }), null, 'an IME choosing a word');
  assert.equal(C.enterAction({ key: 'Enter', ctrlEnter: true }), null);
  assert.equal(C.enterAction({ key: 'Enter', ctrlEnter: true, ctrlKey: true }), 'send');
  assert.equal(C.enterAction({ key: 'Enter', ctrlEnter: true, metaKey: true }), 'send');
  assert.equal(C.enterAction({ key: 'Enter', menu: true }), 'accept');
  assert.equal(C.enterAction({ key: 'Tab', menu: true }), 'accept');
  assert.equal(C.enterAction({ key: 'Enter', menu: true, ctrlEnter: true, ctrlKey: true }), 'send', 'Ctrl+Enter sends past an open list');
  assert.equal(C.enterAction({ key: 'a' }), null);
});

test('the permission modes: build twice (asking, and editing automatically), then plan and the others', () => {
  const mode = { id: 'mode', value: 'build', values: [{ value: 'build', name: 'Build' }, { value: 'plan', name: 'Plan', description: 'Plans only' }, { value: 'review', name: 'Review' }] };
  const r = C.permissionModes(mode, false);
  /* The entries keep OpenCode's own values, so picking 'build' or 'plan' does what it did before. */
  assert.deepEqual(r.entries.map((e) => [e.value, e.name]), [['build', 'Ask before edits'], ['build:auto', 'Edit automatically'], ['plan', 'Plan'], ['review', 'Review']]);
  assert.equal(r.value, 'build');
  assert.equal(C.permissionModes(mode, true).value, 'build:auto');
  assert.equal(C.permissionModes({ ...mode, value: 'plan' }, true).value, 'plan', 'in plan, edits do not happen at all');
  assert.deepEqual(C.permissionModes(null, true).entries.map((e) => e.value), ['build', 'build:auto'], 'an agent with no modes still gets the two');
  /* Under OpenCode's own permission rules, Ask before edits and Edit automatically do not apply, so build is offered
     once, as Bypass permissions. */
  const own = C.permissionModes(mode, true, true);
  assert.deepEqual(own.entries.map((e) => [e.value, e.name]), [['build:bypass', 'Bypass permissions'], ['plan', 'Plan'], ['review', 'Review']]);
  assert.equal(own.value, 'build:bypass');
  assert.equal(C.permissionModes({ ...mode, value: 'plan' }, false, true).value, 'plan');
});

test('what goes along from the editor: the selection, else the open file, unless removed or added already', () => {
  const ctx = { selection: { key: '/w/a.js:2-3', label: 'a.js:2-3', path: '/w/a.js' }, file: { key: '/w/a.js', label: 'a.js', path: '/w/a.js' } };
  const all = { selection: true, file: true };
  assert.equal(C.autoContext(ctx, all).kind, 'selection');
  assert.equal(C.autoContext(ctx, { selection: false, file: true }).kind, 'file', 'with attachSelection off, the file');
  assert.equal(C.autoContext({ file: ctx.file }, { selection: true, file: false }), null, 'with attachOpenFile off, a file only with a selection');
  assert.equal(C.autoContext(ctx, all, new Set(['/w/a.js:2-3'])), null, 'removed for this message');
  assert.equal(C.autoContext(ctx, all, new Set(), new Set(['/w/a.js:2-3'])), null, 'the same lines were added with the button');
  assert.equal(C.autoContext({}, all), null);
  /* The pill shows the item either way: lit while it goes with the message, plain once removed or added, or when it is
     only offered. */
  assert.deepEqual(C.contextPill(ctx, all), { item: { kind: 'selection', ...ctx.selection }, goes: true });
  assert.deepEqual(C.contextPill(ctx, all, new Set(['/w/a.js:2-3'])), { item: { kind: 'selection', ...ctx.selection }, goes: false });
  assert.deepEqual(C.contextPill(ctx, all, new Set(), new Set(['/w/a.js:2-3'])), { item: { kind: 'selection', ...ctx.selection }, goes: false, pinned: true });
  assert.deepEqual(C.contextPill(ctx, { selection: false, file: false }), { item: { kind: 'selection', ...ctx.selection }, goes: false }, 'a selection is still offered to add');
  assert.equal(C.contextPill({ file: ctx.file }, { selection: true, file: false }), null);
});

test('the background pill counts what the agent map lists, its cards shorten a program\'s path, and only OpenCode\'s free models count as "free only"', () => {
  const map = (o) => ({ shown: true, background: [], detached: [], runs: [], subagents: [], ...o });
  assert.equal(C.mapSummary(map({})), '');
  assert.equal(C.mapSummary({ ...map({ detached: [{}] }), shown: false }), '', 'nothing while the map is not shown');
  assert.equal(C.mapSummary(map({ detached: [{}] })), '1 detached');
  assert.equal(C.mapSummary(map({ background: [{}], detached: [{}] })), '1 detached · 1 command');
  assert.equal(C.mapSummary(map({ runs: [{}] })), '1 opencode run');
  assert.equal(C.mapSummary(map({ subagents: [{}], detached: [{}], runs: [{}, {}] })), '1 subagent · 1 detached · 2 opencode runs',
    'in the order Codex Plus counts: subagents, detached commands, the rest');
  assert.equal(C.mapSummary(map({ subagents: [{}, {}], background: [{}, {}], detached: [{}, {}] })), '2 subagents · 2 detached · 2 commands');
  assert.equal(C.commandTitle('/usr/bin/sleep 287'), 'sleep 287');
  assert.equal(C.commandTitle('~/.opencode/bin/opencode run go'), 'opencode run go');
  assert.equal(C.commandTitle('bash -c "/usr/bin/x"'), 'bash -c "/usr/bin/x"', 'only the program itself');
  assert.equal(C.commandTitle(''), '');
  assert.equal(C.onlyFreeModels([{ id: 'opencode/big-pickle' }]), true);
  assert.equal(C.onlyFreeModels([{ id: 'opencode/big-pickle' }, { id: 'amazon-bedrock/x' }]), false);
  assert.equal(C.onlyFreeModels([]), false);
});

test('the panel sends the page the composer settings, what the editor offers and the permission mode, and sends them again on settingsChanged()', async () => {
  const conv = conversation();
  let settings = { ctrlEnter: false, attachFile: true, attachSelection: true };
  let auto = false;
  const ctx = { selection: { path: '/w/a.js', name: 'a.js', label: 'a.js:2', key: '/w/a.js:2-2', startLine: 2, endLine: 2 }, file: { path: '/w/a.js', name: 'a.js', label: 'a.js', key: '/w/a.js' } };
  const { panel, chat } = panelFor(conv, { composer: () => settings, selection: tracker(ctx), permissionMode: { get: () => auto, set: (on) => { auto = on; }, onDidChange: () => ({ dispose() {} }) } });
  panel.fromPage({ type: 'ready' });
  await settle();
  assert.deepEqual(posted(panel, 'composer').map(({ now, ...m }) => m), [{ type: 'composer', ctrlEnter: false, attachFile: true, attachSelection: true }]);
  assert.deepEqual(posted(panel, 'selection').pop().context, { selection: { path: '/w/a.js', name: 'a.js', label: 'a.js:2', key: '/w/a.js:2-2' }, file: { path: '/w/a.js', name: 'a.js', label: 'a.js', key: '/w/a.js' } });
  assert.deepEqual(posted(panel, 'permissionMode').map(({ now, ...m }) => m), [{ type: 'permissionMode', shown: true, auto: false, bypass: false }]);
  settings = { ctrlEnter: true, attachFile: false, attachSelection: true };
  chat.settingsChanged();
  assert.equal(posted(panel, 'composer').pop().ctrlEnter, true);
  chat.dispose();
});

test('a message includes what the page showed from the editor and the lines its references name', async () => {
  const conv = conversation();
  const ctx = { selection: { path: '/w/a.js', name: 'a.js', label: 'a.js:2', key: '/w/a.js:2-2', startLine: 2, endLine: 2 }, file: { path: '/w/b.js', name: 'b.js', label: 'b.js', key: '/w/b.js' } };
  const current = { path: '/w/a.js', name: 'a.js', startLine: 2, endLine: 2, text: 'line two', label: 'a.js:2' };
  const read = [];
  const { panel, chat } = panelFor(conv, { selection: tracker(ctx, current), readRange: (p, a, b) => { read.push([p, a, b]); return p === '/w/gone.js' ? null : `lines ${a}-${b}`; } });
  panel.fromPage({ type: 'ready' });
  await settle();
  panel.fromPage({ type: 'send', text: 'one', context: { kind: 'selection', key: '/w/a.js:2-2' } });
  panel.fromPage({ type: 'send', text: 'two', context: { kind: 'file', key: '/w/b.js' } });
  panel.fromPage({ type: 'send', text: 'three', context: { kind: 'selection', key: '/w/a.js:9-9' } });
  panel.fromPage({ type: 'send', text: 'four', ranges: [{ path: '/w/c.js', name: 'c.js', startLine: 3, endLine: 5 }, { path: '/w/gone.js', name: 'gone.js', startLine: 1, endLine: 1 }, { path: 'rel.js', startLine: 1 }] });
  await settle();
  assert.deepEqual(conv.sent[0], ['one', { files: [{ path: '/w/a.js', name: 'a.js', text: 'line two', startLine: 2, endLine: 2 }] }]);
  assert.deepEqual(conv.sent[1], ['two', { files: [{ path: '/w/b.js', name: 'b.js' }] }]);
  assert.deepEqual(conv.sent[2], ['three'], 'the editor moved on: what the page showed is not there any more');
  assert.deepEqual(conv.sent[3], ['four', { files: [{ path: '/w/c.js', name: 'c.js', text: 'lines 3-5', startLine: 3, endLine: 5 }, { path: '/w/gone.js', name: 'gone.js' }] }],
    'lines that cannot be read are sent as the whole file, and a relative path is not sent');
  assert.deepEqual(read, [['/w/c.js', 3, 5], ['/w/gone.js', 1, 1]]);
  chat.dispose();
});

test('compose() and focusInput() wait for the page, then go in order after the whole view', async () => {
  const conv = conversation();
  const { panel, chat } = panelFor(conv);
  chat.compose({ refs: [{ token: '@a.js#L1-2', path: '/w/a.js', name: 'a.js', rel: 'a.js', startLine: 1, endLine: 2 }, { token: '@x', path: 'relative' }], draft: '' });
  chat.focusInput();
  assert.equal(posted(panel, 'compose').length, 0, 'nothing before the page has loaded');
  panel.fromPage({ type: 'ready' });
  await settle();
  const types = panel.posted.map((m) => m.type);
  assert.ok(types.indexOf('compose') > types.indexOf('reset'));
  assert.ok(types.indexOf('focus') > types.indexOf('compose'));
  assert.deepEqual(posted(panel, 'compose')[0].refs, [{ token: '@a.js#L1-2', path: '/w/a.js', name: 'a.js', rel: 'a.js', startLine: 1, endLine: 2 }], 'a reference to a relative path is dropped');
  chat.compose({ draft: 'Fix this' });
  assert.equal(posted(panel, 'compose').pop().draft, 'Fix this');
  chat.dispose();
});

test('the permission mode: Edit automatically and Ask before edits switch to build, and Plan switches to plan mode, where edits ask first', async () => {
  const conv = conversation();
  conv.opts = [{ id: 'mode', name: 'Mode', value: 'plan', values: [{ value: 'build', name: 'Build' }, { value: 'plan', name: 'Plan' }] }];
  let auto = false;
  const { panel, chat } = panelFor(conv, { permissionMode: { get: () => auto, set: (on) => { auto = on; }, onDidChange: () => ({ dispose() {} }) } });
  panel.fromPage({ type: 'ready' });
  await settle();
  panel.fromPage({ type: 'setPermissionMode', mode: 'build:auto' });
  await settle();
  assert.equal(auto, true);
  assert.deepEqual(conv.set, [['mode', 'build']]);
  assert.equal(posted(panel, 'permissionMode').pop().auto, true);
  panel.fromPage({ type: 'setPermissionMode', mode: 'build' });
  await settle();
  assert.equal(auto, false);
  assert.deepEqual(conv.set, [['mode', 'build']], 'already in build mode: only whether edits ask changes');
  panel.fromPage({ type: 'setPermissionMode', mode: 'build:auto' });
  panel.fromPage({ type: 'setPermissionMode', mode: 'plan' });
  await settle();
  assert.equal(auto, false, 'plan asks');
  assert.deepEqual(conv.set.pop(), ['mode', 'plan']);
  panel.fromPage({ type: 'setPermissionMode', mode: 'nonsense' });
  panel.fromPage({ type: 'setPermissionMode', mode: 'mode:plan' });
  await settle();
  assert.equal(conv.set.length, 1);
  chat.dispose();
});

test('the permission mode: the page is told whether OpenCode\'s own permission rules apply when it loads and whenever the setting changes, and Bypass permissions switches to build', async () => {
  const conv = conversation();
  conv.opts = [{ id: 'mode', name: 'Mode', value: 'plan', values: [{ value: 'build', name: 'Build' }, { value: 'plan', name: 'Plan' }] }];
  let auto = true;
  let bypassed = false;
  const changes = new Set();
  const permissionMode = { get: () => auto, set: (on) => { auto = on; }, bypassed: () => bypassed,
    onDidChange: (fn) => { changes.add(fn); return { dispose: () => changes.delete(fn) }; } };
  const { panel, chat } = panelFor(conv, { permissionMode });
  panel.fromPage({ type: 'ready' });
  await settle();
  assert.equal(posted(panel, 'permissionMode').pop().bypass, false);
  bypassed = true;
  for (const fn of changes) fn();
  assert.equal(posted(panel, 'permissionMode').pop().bypass, true);
  panel.fromPage({ type: 'setPermissionMode', mode: 'build:bypass' });
  await settle();
  assert.deepEqual(conv.set, [['mode', 'build']]);
  assert.equal(auto, false, 'Edit automatically is off once Bypass permissions is picked');
  chat.dispose();
});

test('Fork from here passes on the message it was picked at while idle; Connect a provider and listing the models again reach the extension', async () => {
  const conv = conversation();
  const forks = [];
  let connects = 0;
  let lists = 0;
  const { panel, chat } = panelFor(conv, { forkFrom: (t) => { forks.push(t); }, connectProvider: () => { connects++; }, listModels: async () => { lists++; return [{ id: 'opencode/big-pickle', name: 'Big Pickle' }]; } });
  conv.fire({ type: 'turnStart', turnId: 't1' });
  conv.fire({ type: 'userMessage', text: 'first' });
  conv.fire({ type: 'turnEnd', turnId: 't1', reason: 'endTurn' });
  panel.fromPage({ type: 'ready' });
  await settle();
  assert.equal(posted(panel, 'caps').pop().forkFrom, true);
  assert.equal(posted(panel, 'caps').pop().connect, true);
  const user = chat.state.items.find((i) => i.kind === 'user');
  panel.fromPage({ type: 'forkFrom', itemId: user.id });
  panel.fromPage({ type: 'forkFrom', itemId: 'nope' });
  await settle();
  assert.deepEqual(forks, [{ itemId: user.id, messageId: '', text: 'first', ordinal: 0 }]);
  panel.fromPage({ type: 'connectProvider' });
  await settle();
  assert.equal(connects, 1);
  const before = lists;
  chat.reloadModels();
  await settle();
  assert.equal(lists, before + 1);
  assert.deepEqual(posted(panel, 'models').pop().models.map((m) => m.id), ['opencode/big-pickle']);
  chat.dispose();
});

test('detached commands are looked for when the page loads, a turn ends and the agent map opens', async () => {
  const conv = conversation();
  let asked = 0;
  const { panel, chat } = panelFor(conv, { detached: () => { asked++; return [{ pid: 777, command: 'sleep 287', startedAt: 5 }, { pid: 0, command: 'bad' }]; } });
  panel.fromPage({ type: 'ready' });
  await settle(40);
  assert.equal(asked, 1);
  assert.deepEqual(posted(panel, 'agentMap').pop().detached,
    [{ key: 'detached:777:', kind: 'detached', id: '', pid: 777, command: 'sleep 287', title: '', startMs: 5, stop: '' }]);
  panel.fromPage({ type: 'background' });
  await settle(40);
  assert.equal(asked, 2);
  conv.fire({ type: 'turnStart', turnId: 't2' });
  conv.fire({ type: 'turnEnd', turnId: 't2', reason: 'endTurn' });
  await settle(700);
  assert.equal(asked, 3, 'once for the start and end close together');
  assert.equal(posted(panel, 'caps').pop().detached, true);
  chat.dispose();
});

test('while detached commands run, the panel looks for them every 30 seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const flush = () => new Promise((r) => setImmediate(r));
  const conv = conversation();
  const answers = [[{ pid: 777, command: 'sleep 287', startedAt: 5 }], [{ pid: 777, command: 'sleep 287', startedAt: 5 }], []];
  let asked = 0;
  const counts = [];
  const { panel, chat } = panelFor(conv, { detached: () => answers[Math.min(asked++, answers.length - 1)], onDetached: (n) => counts.push(n) });
  panel.fromPage({ type: 'ready' });
  t.mock.timers.tick(0);
  await flush();
  assert.equal(asked, 1);
  assert.deepEqual(counts, [1]);
  t.mock.timers.tick(29000);
  await flush();
  assert.equal(asked, 1, 'not before 30 seconds');
  t.mock.timers.tick(1000);
  await flush();
  assert.deepEqual(counts, [1, 1]);
  t.mock.timers.tick(30000);
  await flush();
  assert.deepEqual(counts, [1, 1, 0], 'the command ended');
  assert.deepEqual(posted(panel, 'agentMap').map((m) => m.shown), [false, true, false]);
  t.mock.timers.tick(120000);
  await flush();
  assert.equal(asked, 3, 'nothing left to look for');
  chat.dispose();
});

test('with recheck false the panel leaves looking again to the host', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const flush = () => new Promise((r) => setImmediate(r));
  const conv = conversation();
  let asked = 0;
  const counts = [];
  const { panel, chat } = panelFor(conv, { recheck: false, detached: () => { asked++; return [{ pid: 777, command: 'sleep 287', startedAt: 5 }]; }, onDetached: (n) => counts.push(n) });
  panel.fromPage({ type: 'ready' });
  t.mock.timers.tick(0);
  await flush();
  assert.deepEqual(counts, [1]);
  t.mock.timers.tick(120000);
  await flush();
  assert.equal(asked, 1);
  chat.lookForDetached(0);
  t.mock.timers.tick(0);
  await flush();
  assert.equal(asked, 2, 'it looks when the host asks');
  chat.dispose();
});

test('the conversation\'s opencode runs reach the page with their sessions and are counted with the detached commands', async () => {
  const conv = conversation();
  const counts = [];
  const run = { pid: 800, command: 'opencode run summarize the logs', startedAt: 9, sessionId: 'ses_new', title: 'Summarize the logs', folder: '/w' };
  const { panel, chat } = panelFor(conv, { detached: () => ({ detached: [{ pid: 777, command: 'sleep 287', startedAt: 5 }], runs: [run, { pid: 0 }] }), onDetached: (n) => counts.push(n) });
  panel.fromPage({ type: 'ready' });
  await settle(40);
  const m = posted(panel, 'agentMap').pop();
  assert.deepEqual(m.detached.map((d) => [d.pid, d.command, d.startMs]), [[777, 'sleep 287', 5]]);
  assert.deepEqual(m.runs, [{ key: 'run:800:', kind: 'run', id: '', pid: 800, command: 'opencode run summarize the logs', title: 'Summarize the logs', startMs: 9, stop: '',
    sessionId: 'ses_new' }]);
  assert.deepEqual(counts, [2]);
  chat.dispose();
});

test("an opencode run's card in the agent map does not open its session; its hover text says to open it from the Conversations list once the run is over", () => {
  const PAGE = require('fs').readFileSync(path.join(ROOT, 'media', 'chat.js'), 'utf8');
  assert.match(PAGE, /Session \$\{e\.sessionId\}\. Once the run is over, open it from the Conversations list\./);
  assert.match(PAGE, /if \(e\.kind === 'run' && !e\.sessionId\) c\.classList\.add\('bg-unknown'\);/);
  assert.doesNotMatch(PAGE, /c\.dataset\.session = e\.sessionId/, 'a card with data-session opens that conversation when clicked');
});

test('the agent map takes the background commands and subagents from the session snapshot and goes to the page only when it changes', async () => {
  const conv = conversation();
  let snap = { sessionId: 'ses_gaphost', title: 'Fix the build', activity: 'background', background: [
    { kind: 'command', id: 'call_1', title: 'npm test', pid: 4321, since: 100 },
    { kind: 'subagent', id: 'ses_child', title: 'Look for the bug', pid: 0, since: 90 },
  ] };
  const { panel, chat } = panelFor(conv, { snapshot: () => snap, stop: async () => ({ ok: true }) });
  panel.fromPage({ type: 'ready' });
  await settle();
  const m = posted(panel, 'agentMap').pop();
  assert.equal(m.shown, true);
  assert.deepEqual(m.me, { title: 'Fix the build', dot: 'background' });
  assert.deepEqual(m.background.map((e) => [e.key, e.stop]), [['command:4321:call_1', 'signal']]);
  assert.deepEqual(m.subagents.map((e) => [e.key, e.stop]), [['subagent:0:ses_child', '']]);
  const sent = posted(panel, 'agentMap').length;
  conv.fire({ type: 'text', text: 'more' });
  await settle();
  assert.equal(posted(panel, 'agentMap').length, sent, 'unchanged, it is not sent again');
  snap = { ...snap, background: [] };
  conv.fire({ type: 'text', text: 'more' });
  await settle();
  assert.equal(posted(panel, 'agentMap').pop().shown, false, 'once nothing runs');
  snap = null;
  panel.fromPage({ type: 'ready' });
  await settle();
  assert.equal(posted(panel, 'agentMap').pop().shown, false, 'nor for a conversation the window no longer has');
  chat.dispose();
});

test('Stop acts only on an entry of the last map sent that can be stopped, then checks again what still runs', async () => {
  let checks = 0;
  const conv = conversation({ checkBackground() { checks++; } });
  const snap = { sessionId: 'ses_gaphost', title: 'T', activity: 'background', background: [
    { kind: 'command', id: 'call_1', title: 'npm test', pid: 4321, since: 100 },
    { kind: 'subagent', id: 'ses_child', title: 'Look', pid: 0, since: 90 },
  ] };
  const stopped = [];
  let answer = { ok: true };
  let scans = 0;
  const { vscode, panel, chat } = panelFor(conv, { snapshot: () => snap, stop: async (e) => { stopped.push(e.key); return answer; },
    detached: () => { scans++; return { detached: [{ pid: 777, command: 'sleep 287', startedAt: 5 }], runs: [] }; } });
  panel.fromPage({ type: 'ready' });
  await settle(40);
  const before = scans;
  panel.fromPage({ type: 'stopWork', key: 'detached:777:' });
  await settle(40);
  assert.deepEqual(stopped, ['detached:777:']);
  assert.deepEqual(posted(panel, 'stopWork').map(({ now, ...x }) => x), [{ type: 'stopWork', key: 'detached:777:', ok: true }]);
  assert.equal(checks, 1, 'OpenCode is asked which background commands still run');
  assert.ok(scans > before, 'and /proc is looked at again');
  panel.fromPage({ type: 'stopWork', key: 'command:4321:call_1' });
  await settle(40);
  assert.deepEqual(stopped, ['detached:777:', 'command:4321:call_1']);
  panel.fromPage({ type: 'stopWork', key: 'subagent:0:ses_child' });
  panel.fromPage({ type: 'stopWork', key: 'detached:1:' });
  panel.fromPage({ type: 'stopWork' });
  await settle(40);
  assert.equal(stopped.length, 2, 'nothing is stopped for a subagent, for an entry missing from the map, or without a key');
  assert.deepEqual(posted(panel, 'stopWork').slice(-3).map((x) => x.ok), [false, false, false]);
  answer = { ok: false, said: 'It has already ended.' };
  panel.fromPage({ type: 'stopWork', key: 'detached:777:' });
  await settle(40);
  assert.equal(posted(panel, 'stopWork').pop().ok, false);
  assert.ok(vscode.rec.errors.some((e) => /already ended/.test(e)), 'the user is told why');
  chat.dispose();
});

test('without a way to stop processes, no entry offers Stop and the page\'s Stop does nothing', async () => {
  const conv = conversation();
  const snap = { title: 'T', activity: 'stopped', background: [{ kind: 'command', id: 'call_1', title: 'npm test', pid: 4321, since: 100 }] };
  const { panel, chat } = panelFor(conv, { snapshot: () => snap });
  panel.fromPage({ type: 'ready' });
  await settle();
  assert.equal(posted(panel, 'agentMap').pop().background[0].stop, '');
  panel.fromPage({ type: 'stopWork', key: 'command:4321:call_1' });
  await settle();
  assert.equal(posted(panel, 'stopWork').pop().ok, false);
  chat.dispose();
});

test('a message without text is sent when it has images or a selection added with its button, but not with only what the editor offers', async () => {
  const conv = conversation();
  const ctx = { selection: null, file: { path: '/w/b.js', name: 'b.js', label: 'b.js', key: '/w/b.js' } };
  const { panel, chat } = panelFor(conv, { selection: tracker(ctx) });
  panel.fromPage({ type: 'ready' });
  await settle();
  panel.fromPage({ type: 'send', text: '  ', images: [{ mediaType: 'image/png', data: 'iVBORw0KGgo=', name: 'square.png' }] });
  panel.fromPage({ type: 'send', text: '', selections: [{ path: '/w/a.js', name: 'a.js', text: 'two', startLine: 2, endLine: 2 }] });
  panel.fromPage({ type: 'send', text: '', context: { kind: 'file', key: '/w/b.js' } });
  panel.fromPage({ type: 'send', text: '' });
  await settle();
  assert.equal(conv.sent.length, 2);
  assert.deepEqual(conv.sent[0][1].images.map((i) => i.name), ['square.png']);
  assert.deepEqual(conv.sent[1][1].files.map((f) => f.name), ['a.js']);
  chat.dispose();
});

test('a queued message without text is shown as a count of its images and selections', () => {
  assert.equal(C.queuedText({ text: 'next one', images: 1 }), 'next one');
  assert.equal(C.queuedText({ text: '', images: 1 }), '1 image');
  assert.equal(C.queuedText({ text: ' ', images: 2, selections: 1 }), '2 images and 1 selection');
  assert.equal(C.queuedText({ text: '', selections: 3 }), '3 selections');
});

test('a message without text sent during a turn is queued with what it carries', () => {
  const sent = [];
  const conversation = { state: () => ({ status: 'working' }), send: async (text, extra) => { sent.push([text, extra]); }, on() { return { dispose() {} }; } };
  const p = Object.create(ChatPanel.prototype);
  p.disposed = false;
  p.state = { status: 'working' };
  p.conversation = conversation;
  const dispatched = [];
  p.dispatch = (ev) => dispatched.push(ev);
  p.extraOf = () => ({ images: [{ mediaType: 'image/png', data: 'AAAA', name: 'a.png' }] });
  p.showError = () => {};
  p.onMessage({ type: 'send', text: '', images: [{ mediaType: 'image/png', data: 'AAAA' }] });
  assert.deepEqual(dispatched, [{ type: 'ui.queued', text: '', images: 1, selections: 0 }]);
});
