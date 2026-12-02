// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * In the chat page: answering a request from its diff's title bar, rewinding, the info box, the chimes and their mute
 * button, images in replies, the Background line, Esc and the ring's outline, with the logic that runs without the page
 * (media/composer.js) and what the view model keeps for them.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ChatPanel, OPEN_DIFFS_KEY, answerFromDiff } = require('../../src/ui/chat-panel');
const vm = require('../../src/ui/view-model');
const C = require('../../media/composer.js');
const { createFakeVscode, createFakePanel, Uri } = require('./fake-vscode');
const { createFakeConversation, demoTurns } = require('./fake-conversation');

const ROOT = path.join(__dirname, '..', '..');
const MODEL = { id: 'us.xai.grok-4.7', name: 'Grok 4.7', vendor: 'xAI', contextWindow: 200000 };
const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const posted = (panel, type) => panel.posted.filter((m) => m.type === type);

function setup(extra = {}, turns = demoTurns()) {
  const vscode = createFakeVscode();
  const panel = createFakePanel();
  const conversation = createFakeConversation({ turns });
  const responses = [];
  const chat = new ChatPanel({
    vscode, panel, extensionUri: Uri.file(ROOT), conversation, listModels: async () => [MODEL], model: MODEL,
    respond: (id, decision) => { responses.push([id, decision]); conversation.respond(id, decision); },
    ...extra,
  });
  return { vscode, panel, conversation, chat, responses };
}

test('a diff opened while its request is open gets the title bar buttons, and their answer reaches the request once', async () => {
  const { vscode, panel, chat, responses } = setup();
  panel.fromPage({ type: 'ready' });
  panel.fromPage({ type: 'send', text: 'go' });
  await settle(80);
  assert.equal(chat.state.status, 'waiting');
  panel.fromPage({ type: 'viewDiff', requestId: 'perm-1' });
  await settle(5);
  const right = vscode.rec.commands.find((c) => c[0] === 'vscode.diff')[2];
  assert.deepEqual(vscode.rec.commands.filter((c) => c[0] === 'setContext').pop(), ['setContext', OPEN_DIFFS_KEY, [right.path]]);
  assert.equal(answerFromDiff(right, 'maybe'), false, 'only the three decisions');
  assert.equal(answerFromDiff(right, 'allowSession'), true);
  await settle(5);
  assert.deepEqual(responses, [['perm-1', 'allowSession']]);
  assert.deepEqual(vscode.rec.commands.filter((c) => c[0] === 'setContext').pop(), ['setContext', OPEN_DIFFS_KEY, []]);
  assert.equal(answerFromDiff(right, 'deny'), false, 'answered already');
  chat.dispose();
});

test('a request answered in the page, or a turn that ends, takes its diff off the list', async () => {
  const { vscode, panel, chat } = setup();
  panel.fromPage({ type: 'ready' });
  panel.fromPage({ type: 'send', text: 'go' });
  await settle(80);
  panel.fromPage({ type: 'viewDiff', requestId: 'perm-1' });
  await settle(5);
  panel.fromPage({ type: 'permission', requestId: 'perm-1', decision: 'allowOnce' });
  await settle(40);
  assert.deepEqual(vscode.rec.commands.filter((c) => c[0] === 'setContext').pop()[2], []);
  /* A diff of a request no longer open is shown without the buttons. */
  vscode.rec.commands.length = 0;
  panel.fromPage({ type: 'viewDiff', requestId: 'perm-1' });
  await settle(5);
  assert.equal(vscode.rec.commands.filter((c) => c[0] === 'setContext').length, 0);
  chat.dispose();
});

test('the title bar buttons are in package.json for those diffs only, and Fork shows where OpenCode can fork', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const title = pkg.contributes.menus['editor/title'];
  const buttons = title.filter((m) => /^opencodeAgentPlus\.diff/.test(m.command));
  assert.deepEqual(buttons.map((b) => b.command), ['opencodeAgentPlus.diffAllowOnce', 'opencodeAgentPlus.diffAllowInProject', 'opencodeAgentPlus.diffDeny']);
  for (const b of buttons) {
    assert.equal(b.when, 'resourceScheme =~ /^opencodeagentplus-diff$/i && resourcePath in opencodeAgentPlus.openDiffs');
    assert.match(b.group, /^navigation@/);
  }
  const titles = Object.fromEntries(pkg.contributes.commands.map((c) => [c.command, c.title]));
  assert.deepEqual(buttons.map((b) => titles[b.command]), ['Allow Once', 'Allow in This Project', 'Deny']);
  const fork = Object.entries(pkg.contributes.menus).flatMap(([where, list]) => list.filter((m) => m.command === 'opencodeAgentPlus.forkConversation').map((m) => [where, m.when]));
  assert.deepEqual(fork.map((f) => f[0]).sort(), ['commandPalette', 'editor/title', 'editor/title/context', 'webview/context'], 'and in Agent Plus\'s list, as the source\'s own action');
  for (const [, when] of fork) assert.match(when, /opencodeAgentPlus\.canFork/);
  assert.ok(pkg.contributes.commands.some((c) => c.command === 'opencodeAgentPlus.showMcpServers' && c.title === 'Show MCP Servers'));
});

test('rewinding: offered when a rewinder is given, it passes on the message and its position, and is refused while a turn runs', async () => {
  const asked = [];
  const { panel, chat, conversation, vscode } = setup({ rewind: (t) => { asked.push(t); } }, []);
  panel.fromPage({ type: 'ready' });
  await settle();
  assert.equal(posted(panel, 'caps').pop().rewind, true);
  conversation.emit({ type: 'turnStart', turnId: 'replay-1', at: 10 });
  conversation.emit({ type: 'userMessage', text: 'first', at: 10, messageId: 'msg_20dacb8aa001b0TY7agRN2JAFo' });
  conversation.emit({ type: 'turnEnd', turnId: 'replay-1', reason: 'endTurn', at: 20 });
  conversation.emit({ type: 'turnStart', turnId: 't2', at: 30 });
  conversation.emit({ type: 'userMessage', text: 'second', at: 30 });
  const second = chat.state.items.filter((i) => i.kind === 'user')[1];
  panel.fromPage({ type: 'rewind', itemId: second.id });
  await settle(5);
  assert.deepEqual(asked, [], 'not while the turn runs');
  assert.match(vscode.rec.errors.pop(), /wait for it to end before rewinding/);
  conversation.emit({ type: 'turnEnd', turnId: 't2', reason: 'endTurn', at: 40 });
  const first = chat.state.items.find((i) => i.kind === 'user');
  assert.equal(first.messageId, 'msg_20dacb8aa001b0TY7agRN2JAFo');
  panel.fromPage({ type: 'rewind', itemId: first.id });
  panel.fromPage({ type: 'rewind', itemId: second.id });
  panel.fromPage({ type: 'rewind', itemId: 'i999' });
  await settle(5);
  assert.deepEqual(asked, [
    { itemId: first.id, messageId: 'msg_20dacb8aa001b0TY7agRN2JAFo', text: 'first', ordinal: 0 },
    { itemId: second.id, messageId: '', text: 'second', ordinal: 1 },
  ]);
  chat.dispose();
  const none = setup({}, []);
  none.panel.fromPage({ type: 'ready' });
  await settle();
  assert.equal(posted(none.panel, 'caps').pop().rewind, false, 'no rewinder, no rewinding');
  none.chat.dispose();
});

test('a new history redraws the page whole, keeps the model, and puts the rewound message back in the box', async () => {
  const { panel, chat, conversation } = setup({ rewind: () => {} }, []);
  panel.fromPage({ type: 'ready' });
  await settle();
  conversation.emit({ type: 'turnStart', turnId: 't1', at: 10 });
  conversation.emit({ type: 'userMessage', text: 'keep', at: 10 });
  conversation.emit({ type: 'turnEnd', turnId: 't1', reason: 'endTurn', at: 20 });
  conversation.emit({ type: 'turnStart', turnId: 't2', at: 30 });
  conversation.emit({ type: 'userMessage', text: 'drop', at: 30 });
  conversation.emit({ type: 'turnEnd', turnId: 't2', reason: 'endTurn', at: 40 });
  panel.posted.length = 0;
  chat.replaceHistory([{ type: 'turnStart', turnId: 'replay-1', at: 10 }, { type: 'userMessage', text: 'keep', at: 10, messageId: 'msg_aaaaaaaaaaaa' }, { type: 'turnEnd', turnId: 'replay-1', reason: 'endTurn', at: 20 }], 'drop');
  const reset = posted(panel, 'reset').pop();
  assert.deepEqual(reset.items.filter((i) => i.kind === 'user').map((i) => [i.text, i.at, i.messageId]), [['keep', 10, 'msg_aaaaaaaaaaaa']]);
  assert.equal(reset.head.model.id, MODEL.id);
  assert.deepEqual(posted(panel, 'draft').pop().text, 'drop');
  chat.dispose();
});

test('a rewind keeps the rows before the message it goes back to', async () => {
  const { panel, chat, conversation } = setup({ rewind: () => {} }, []);
  panel.fromPage({ type: 'ready' });
  await settle();
  conversation.emit({ type: 'turnStart', turnId: 't1', at: 10 });
  conversation.emit({ type: 'userMessage', text: 'keep', at: 10 });
  conversation.emit({ type: 'permission', requestId: 'p-1', request: { kind: 'execute', tool: 'bash', summary: 'ls' }, at: 11 });
  conversation.emit({ type: 'permissionSettled', requestId: 'p-1', decision: 'allowOnce', at: 12 });
  conversation.emit({ type: 'question', requestId: 'q-1', message: 'Red or blue?', schema: { type: 'object', properties: { colour: { type: 'string', enum: ['Red', 'Blue'] } } }, at: 13 });
  conversation.emit({ type: 'questionSettled', requestId: 'q-1', action: 'accept', content: { colour: 'Blue' }, at: 14 });
  conversation.emit({ type: 'turnEnd', turnId: 't1', reason: 'endTurn', at: 20 });
  conversation.emit({ type: 'turnStart', turnId: 't2', at: 30 });
  conversation.emit({ type: 'userMessage', text: 'drop', at: 30 });
  conversation.emit({ type: 'turnEnd', turnId: 't2', reason: 'endTurn', at: 40 });
  await settle();
  const drop = chat.state.items.find((i) => i.kind === 'user' && i.text === 'drop');
  panel.posted.length = 0;
  chat.rewindView(drop.id, [{ type: 'turnStart', turnId: 'replay-1', at: 10 }, { type: 'userMessage', text: 'keep', at: 10 }, { type: 'turnEnd', turnId: 'replay-1', reason: 'endTurn', at: 20 }], 'drop');
  const reset = posted(panel, 'reset').pop();
  assert.deepEqual(reset.items.filter((i) => i.kind === 'user').map((i) => i.text), ['keep']);
  assert.deepEqual(reset.items.filter((i) => i.kind === 'permission' || i.kind === 'question').map((i) => [i.kind, i.decision != null]), [['permission', true], ['question', true]]);
  assert.equal(chat.state.status, 'idle');
  assert.equal(posted(panel, 'draft').pop().text, 'drop');
  conversation.emit({ type: 'turnStart', turnId: 't3', at: 50 });
  conversation.emit({ type: 'userMessage', text: 'again', at: 50 });
  conversation.emit({ type: 'text', delta: 'Here is ', at: 51 });
  conversation.emit({ type: 'text', delta: 'the rest', at: 52 });
  conversation.emit({ type: 'turnEnd', turnId: 't3', reason: 'endTurn', at: 53 });
  await settle();
  assert.equal(chat.state.items.filter((i) => i.kind === 'text').pop().text, 'Here is the rest', "a reply after the rewind gets every piece of its text");
  panel.posted.length = 0;
  chat.rewindView('i999', [{ type: 'turnStart', turnId: 'replay-2', at: 10 }, { type: 'userMessage', text: 'from history', at: 10 }, { type: 'turnEnd', turnId: 'replay-2', reason: 'endTurn', at: 20 }], '');
  assert.deepEqual(posted(panel, 'reset').pop().items.filter((i) => i.kind === 'user').map((i) => i.text), ['from history'], 'a message no longer shown: the history is drawn instead');
  chat.dispose();
});

test('after a rewind the context in use and the cost so far are those of the last turn kept', async () => {
  const { panel, chat, conversation } = setup({ rewind: () => {} }, []);
  panel.fromPage({ type: 'ready' });
  await settle();
  conversation.emit({ type: 'turnStart', turnId: 't1', at: 10 });
  conversation.emit({ type: 'userMessage', text: 'keep', at: 10 });
  conversation.emit({ type: 'usage', input: 1000, output: 200, contextUsed: 1200, costUsd: 0.01, at: 15 });
  conversation.emit({ type: 'turnEnd', turnId: 't1', reason: 'endTurn', at: 20 });
  conversation.emit({ type: 'turnStart', turnId: 't2', at: 30 });
  conversation.emit({ type: 'userMessage', text: 'drop', at: 30 });
  conversation.emit({ type: 'usage', input: 3000, output: 400, contextUsed: 3400, costUsd: 0.02, at: 35 });
  conversation.emit({ type: 'turnEnd', turnId: 't2', reason: 'endTurn', at: 40 });
  await settle();
  const drop = chat.state.items.find((i) => i.kind === 'user' && i.text === 'drop');
  panel.posted.length = 0;
  chat.rewindView(drop.id, [], 'drop');
  const reset = posted(panel, 'reset').pop();
  assert.equal(reset.head.contextUsed, 1200);
  assert.equal(reset.head.costUsd, 0.01);
  conversation.emit({ type: 'turnStart', turnId: 't3', at: 50 });
  conversation.emit({ type: 'userMessage', text: 'again', at: 50 });
  conversation.emit({ type: 'usage', input: 1300, output: 100, contextUsed: 1400, costUsd: 0.005, at: 55 });
  conversation.emit({ type: 'turnEnd', turnId: 't3', reason: 'endTurn', at: 60 });
  await settle();
  assert.equal(chat.state.items.filter((i) => i.kind === 'figures').pop().costUsd, 0.015, 'the next turn adds its cost to what the kept turns cost');
  chat.dispose();
});

test('a question answered in the page keeps its answer', async () => {
  const { panel, chat, conversation } = setup({ rewind: () => {} }, []);
  panel.fromPage({ type: 'ready' });
  await settle();
  conversation.script([{ type: 'question', requestId: 'q-1', message: 'Red or blue?', schema: { type: 'object', properties: { colour: { type: 'string', enum: ['Red', 'Blue'] } } } }]);
  panel.fromPage({ type: 'send', text: 'keep' });
  await settle(80);
  assert.equal(chat.state.status, 'waiting');
  panel.fromPage({ type: 'question', requestId: 'q-1', action: 'accept', values: { colour: 'Blue', extra: 'not a field' } });
  await settle(80);
  assert.deepEqual(chat.state.items.find((i) => i.kind === 'question').answer, { colour: 'Blue' }, 'only the form\'s fields are kept');
  panel.fromPage({ type: 'send', text: 'drop' });
  await settle(80);
  const drop = chat.state.items.find((i) => i.kind === 'user' && i.text === 'drop');
  panel.posted.length = 0;
  chat.rewindView(drop.id, [], 'drop');
  const kept = posted(panel, 'reset').pop().items.find((i) => i.kind === 'question');
  assert.deepEqual([kept.decision, kept.answer], ['answered', { colour: 'Blue' }]);
  chat.dispose();
});

test('the info box shows the rows the host sends, or the error when getting them fails', async () => {
  let fail = false;
  const { panel, chat } = setup({ info: async () => { if (fail) throw new Error('OpenCode is not running'); return [{ label: 'Session', value: 'ses_x' }, { label: 'Folder', value: '/w' }, { value: 'no label' }]; } }, []);
  panel.fromPage({ type: 'ready' });
  await settle();
  assert.equal(posted(panel, 'caps').pop().info, true);
  panel.fromPage({ type: 'info' });
  await settle(5);
  assert.deepEqual(posted(panel, 'info').pop().rows, [{ label: 'Session', value: 'ses_x' }, { label: 'Folder', value: '/w' }]);
  fail = true;
  panel.fromPage({ type: 'info' });
  await settle(5);
  assert.deepEqual([posted(panel, 'info').pop().rows, posted(panel, 'info').pop().error], [[], 'OpenCode is not running']);
  chat.dispose();
});

test('the mute button shows what the host keeps, and a change made in the page reaches the host', async () => {
  let on = true;
  const sets = [];
  const sound = { on: () => on, set: (v) => { sets.push(v); on = v; } };
  const { panel, chat } = setup({ sound }, []);
  panel.fromPage({ type: 'ready' });
  await settle();
  assert.deepEqual(posted(panel, 'sound').pop(), { type: 'sound', shown: true, on: true, now: posted(panel, 'sound').pop().now });
  panel.fromPage({ type: 'setSound', on: false });
  await settle(5);
  assert.deepEqual(sets, [false]);
  chat.postSound();
  assert.equal(posted(panel, 'sound').pop().on, false);
  chat.dispose();
  const none = setup({}, []);
  none.panel.fromPage({ type: 'ready' });
  await settle();
  assert.equal(posted(none.panel, 'sound').pop().shown, false);
  none.chat.dispose();
});

test('a local image in a reply goes to the host and comes back as a data: URL or with the reason it is not shown', async () => {
  const asked = [];
  const { panel, chat } = setup({ loadImage: async (src) => { asked.push(src); return src.endsWith('.png') ? { ok: true, dataUrl: 'data:image/png;base64,AAAA' } : { ok: false, reason: 'There is no such file.' }; } }, []);
  panel.fromPage({ type: 'ready' });
  await settle();
  assert.equal(posted(panel, 'caps').pop().replyImages, true);
  panel.fromPage({ type: 'image', id: 'img1', src: '/tmp/chart.png' });
  panel.fromPage({ type: 'image', id: 'img2', src: '/tmp/gone.jpg' });
  await settle(5);
  const answers = posted(panel, 'image');
  assert.deepEqual(answers.map((a) => [a.id, a.ok, a.dataUrl || a.reason]), [['img1', true, 'data:image/png;base64,AAAA'], ['img2', false, 'There is no such file.']]);
  assert.deepEqual(asked, ['/tmp/chart.png', '/tmp/gone.jpg']);
  chat.dispose();
});

test('opening the Background line asks the conversation to look at its background work again', async () => {
  const { panel, chat, conversation } = setup({}, []);
  let looked = 0;
  conversation.checkBackground = () => { looked++; };
  panel.fromPage({ type: 'ready' });
  panel.fromPage({ type: 'background' });
  await settle(5);
  assert.equal(looked, 1);
  chat.dispose();
});

test('the view model keeps what runs in the background: subagents not done and commands left running', () => {
  let s = vm.initialState();
  s = vm.reduce(s, { type: 'turnStart', turnId: 't1', at: 100 });
  s = vm.reduce(s, { type: 'toolCall', id: 'call_1', name: 'shell', input: { command: 'sleep 20', background: true }, at: 110 });
  s = vm.reduce(s, { type: 'toolResult', id: 'call_1', content: 'Command moved to the background', isError: false, at: 111 });
  s = vm.reduce(s, { type: 'background', id: 'call_1', kind: 'shell', title: 'sleep 20', status: 'running', pid: 42, at: 112 });
  s = vm.reduce(s, { type: 'subagent', childId: 'ses_child', title: 'List files', status: 'running', at: 113 });
  s = vm.reduce(s, { type: 'turnEnd', turnId: 't1', reason: 'endTurn', at: 120 });
  const tool = s.items.find((i) => i.kind === 'tool');
  assert.deepEqual(vm.head(s).background.map((b) => [b.kind, b.title, b.since, b.itemId, b.detail]), [
    ['shell', 'sleep 20', 112, tool.id, 'process 42'],
    ['subagent', 'List files', 113, s.items.find((i) => i.kind === 'subagent').id, ''],
  ]);
  s = vm.reduce(s, { type: 'background', id: 'call_1', kind: 'shell', title: 'sleep 20', status: 'done', at: 130 });
  s = vm.reduce(s, { type: 'subagent', childId: 'ses_child', title: 'List files', status: 'done', at: 131 });
  assert.deepEqual(vm.head(s).background, []);
  assert.equal(vm.reduce(s, { type: 'background', id: '', status: 'running' }), s, 'a nameless one is ignored');
});

test('replayed times reach the items: a user message and its reply are dated by their events', () => {
  let s = vm.initialState();
  for (const ev of [
    { type: 'turnStart', turnId: 'replay-1', at: 1000 },
    { type: 'userMessage', text: 'q', at: 1000, messageId: 'msg_1' },
    { type: 'text', delta: 'a', at: 2000 },
    { type: 'turnEnd', turnId: 'replay-1', reason: 'endTurn', at: 5000 },
  ]) s = vm.reduce(s, ev, 9e12);
  assert.deepEqual(s.items.map((i) => [i.kind, i.at]), [['user', 1000], ['text', 2000], ['figures', 5000]]);
  assert.equal(s.items.find((i) => i.kind === 'figures').durationMs, 4000);
});

test('a drive path in a link or an image keeps its backslashes as forward slashes; code and plain text stay', () => {
  assert.equal(C.driveSlashes('![red square](D:\\a\\_temp\\ws\\red-square.png)'), '![red square](D:/a/_temp/ws/red-square.png)');
  assert.equal(C.driveSlashes('see [notes](<C:\\x\\_y.txt>)'), 'see [notes](<C:/x/_y.txt>)');
  assert.equal(C.driveSlashes('`![](C:\\keep\\_me.png)` and plain C:\\stays\\_too'), '`![](C:\\keep\\_me.png)` and plain C:\\stays\\_too');
  assert.equal(C.driveSlashes('```\n![](C:\\in\\_block.png)\n```'), '```\n![](C:\\in\\_block.png)\n```');
  assert.equal(C.driveSlashes('![](/tmp/a.png)'), '![](/tmp/a.png)');
  assert.equal(C.imageKind('D:/a/_temp/ws/red-square.png', true), 'local');
});

test('media/composer.js without a page: Esc, the chimes, the ring\'s outline, images and the agent map\'s pill', () => {
  assert.equal(C.escapeAction({ box: true, menu: true, status: 'working' }), 'closeBox');
  assert.equal(C.escapeAction({ menu: true, status: 'working' }), 'closeMenu');
  assert.equal(C.escapeAction({ status: 'working' }), 'abort');
  assert.equal(C.escapeAction({ status: 'waiting' }), 'abort');
  assert.equal(C.escapeAction({ status: 'idle' }), null);
  const head = (status, pending = 0, waitingFor = 'permission') => ({ status, pending, waitingFor });
  assert.equal(C.chimeKind(null, head('idle')), null, 'nothing for the first view');
  assert.equal(C.chimeKind(head('working'), head('waiting', 1)), 'permission');
  assert.equal(C.chimeKind(head('working'), head('waiting', 1, 'question')), 'question');
  assert.equal(C.chimeKind(head('waiting', 1), head('working', 0)), null, 'answering is not a chime');
  assert.equal(C.chimeKind(head('working'), head('idle')), 'done');
  assert.equal(C.chimeKind(head('idle'), head('idle')), null);
  assert.deepEqual([84, 85, 86, 100, null, undefined].map(C.ringLow), [false, true, true, true, false, false]);
  assert.equal(C.imageKind('data:image/png;base64,AAA', true), 'data');
  assert.equal(C.imageKind('data:image/svg+xml;base64,AAA', false), 'data');
  assert.equal(C.imageKind('/tmp/a.png', true), 'local');
  assert.equal(C.imageKind('file:///tmp/a.png', true), 'local');
  assert.equal(C.imageKind('C:\\\\Users\\\\a.png', true), 'local');
  assert.equal(C.imageKind('/tmp/a.png', false), 'link', 'without the host nothing is read');
  assert.equal(C.imageKind('https://example.com/a.png', true), 'link', 'the web is never fetched');
  assert.equal(C.imageKind('chart.png', true), 'link', 'a relative path names no folder');
  assert.equal(C.mapSummary(null), '');
  assert.equal(C.mapSummary({ shown: true, subagents: [{}] }), '1 subagent');
  assert.equal(C.mapSummary({ shown: true, subagents: [{}], background: [{}, {}] }), '1 subagent · 2 commands');
});

test("the page loads Agent Plus's kit for the chimes before its own script, and the kit has the tones and chime() the page uses", () => {
  const { panel, chat } = setup({}, []);
  assert.match(panel.webview.html, /media\/kit\.js"><\/script>\n<script src="[^"]*media\/composer\.js/);
  chat.dispose();
  const kit = require('../../media/kit.js');
  assert.deepEqual(Object.keys(kit.TONES).sort(), ['approval', 'done', 'permission', 'question']);
  assert.equal(typeof kit.chime, 'function');
  const page = fs.readFileSync(path.join(ROOT, 'media', 'chat.js'), 'utf8');
  assert.match(page, /addEventListener\('keydown'[\s\S]{0,200}Escape/, 'Esc is listened for on the page');
});
