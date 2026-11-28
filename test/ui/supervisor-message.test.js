// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A message a supervisor conversation sent for the user: the view model reads the supervisor from its first line, the
 * page cuts the supervisor's own sentences out of its words and picks the badge's language, and the chat panel shows a
 * delivered message queued while a turn runs and opens the supervisor a badge names.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const vm = require('../../src/ui/view-model');
const P = require('../../media/chat.js');
const C = require('../../media/composer.js');
const { ChatPanel } = require('../../src/ui/chat-panel');
const { createFakeVscode, createFakePanel, Uri } = require('./fake-vscode');
const { createFakeConversation, streamText } = require('./fake-conversation');

const ROOT = path.join(__dirname, '..', '..');
const SUP = '5b1f0c2e-7d3a-4e8b-9c41-2a6d8e0f1b73';
const LINE = `Sent by the supervisor "Fleet lead" (${SUP}) for the user:`;
const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms));

function run(events) {
  let s = vm.initialState();
  let t = 1000;
  for (const ev of events) { t += 1000; s = vm.reduce(s, ev, t); }
  return s;
}

test('supervisorOf reads the supervisor and the words after the first line, in the current and the old wording', () => {
  assert.deepEqual(vm.supervisorOf(`${LINE}\nThe build is green.\nRun the tests.`), { sessionId: SUP, title: 'Fleet lead', body: 'The build is green.\nRun the tests.' });
  assert.deepEqual(vm.supervisorOf(`  Sent by the steward (${SUP}) for the user:\r\nhi`), { sessionId: SUP, title: '', body: 'hi' });
  assert.deepEqual(vm.supervisorOf(`Sent by the supervisor "Has "quotes" in it" (${SUP}) for the user:`), { sessionId: SUP, title: 'Has "quotes" in it', body: '' });
  assert.equal(vm.supervisorOf(`Hello\n${LINE}\nhi`), null, 'only a first line counts');
  assert.equal(vm.supervisorOf(`Sent by the supervisor "x" (${SUP}) for you:\nhi`), null);
  assert.equal(vm.supervisorOf('Sent by the supervisor "x" (../etc) for the user:\nhi'), null, 'an id of the session id form only');
  assert.equal(vm.supervisorOf(''), null);
});

test("a supervisor's message is a user item with the supervisor and without the first line; the user's own words stay as they are", () => {
  const s = run([
    { type: 'turnStart', turnId: 't1' },
    { type: 'userMessage', text: `${LINE}\nThe build is green.`, messageId: 'm1' },
    { type: 'turnEnd', turnId: 't1', reason: 'endTurn' },
    { type: 'turnStart', turnId: 't2' },
    { type: 'userMessage', text: 'Sent by me, not a supervisor' },
  ]);
  const users = s.items.filter((i) => i.kind === 'user');
  assert.deepEqual(users[0].supervisor, { sessionId: SUP, title: 'Fleet lead' });
  assert.equal(users[0].text, 'The build is green.');
  assert.equal(users[0].messageId, 'm1');
  assert.equal(users[1].supervisor, undefined);
  assert.equal(users[1].text, 'Sent by me, not a supervisor');
});

test("a saved conversation's supervisor message is drawn the same way once the window opens it again", () => {
  const s = vm.fromRecords([
    { kind: 'message', at: 10, message: { role: 'user', content: [{ type: 'text', text: `${LINE}\nRun the tests.` }] } },
    { kind: 'message', at: 11, message: { role: 'assistant', content: [{ type: 'text', text: 'Running them.' }] } },
  ]);
  const user = s.items.find((i) => i.kind === 'user');
  assert.deepEqual(user.supervisor, { sessionId: SUP, title: 'Fleet lead' });
  assert.equal(user.text, 'Run the tests.');
});

test("a supervisor's message queued during a turn shows its words and supervisor, and leaves the queue when its userMessage comes", () => {
  let s = run([{ type: 'turnStart', turnId: 't1' }, { type: 'userMessage', text: 'go' }]);
  s = vm.reduce(s, { type: 'ui.queued', text: `${LINE}\nNext, the docs.` }, 9000);
  assert.deepEqual(s.queued.map((q) => [q.text, q.supervisor]), [['Next, the docs.', { sessionId: SUP, title: 'Fleet lead' }]]);
  assert.deepEqual(vm.head(s).queued, s.queued);
  s = vm.reduce(s, { type: 'turnEnd', turnId: 't1', reason: 'endTurn' }, 9100);
  s = vm.reduce(s, { type: 'turnStart', turnId: 't2' }, 9200);
  s = vm.reduce(s, { type: 'userMessage', text: `${LINE}\nNext, the docs.` }, 9300);
  assert.deepEqual(s.queued, []);
  assert.equal(C.queuedText({ text: 'Next, the docs.' }), 'Next, the docs.');
});

test('ownLanguage follows most of the last five messages the user wrote, leaving out the supervisor\'s', () => {
  assert.equal(vm.languageOf('继续'), 'zh');
  assert.equal(vm.languageOf('看一下 run.js 的 test'), 'zh', 'a few English words in a Chinese sentence');
  assert.equal(vm.languageOf('please fix the 模块 test'), 'en');
  assert.equal(vm.languageOf('[2 images]'), '', 'the note for images is not the user\'s');
  assert.equal(vm.languageOf('42 !'), '');
  assert.equal(vm.ownLanguage([]), '');
  assert.equal(vm.ownLanguage(['zh', 'en']), 'en', 'a tie goes to the latest');
  assert.equal(vm.ownLanguage(['en', 'en', 'zh']), 'en');
  const msg = (text) => [{ type: 'turnStart', turnId: text }, { type: 'userMessage', text }, { type: 'turnEnd', turnId: text, reason: 'endTurn' }];
  let s = run([...msg('Fix the build'), ...msg('Run it again')]);
  assert.equal(vm.head(s).ownLanguage, 'en');
  s = run([...msg('Fix the build'), ...msg(`${LINE}\n先看一下日志。`), ...msg(`${LINE}\n再跑一遍。`)]);
  assert.equal(vm.head(s).ownLanguage, 'en', "a supervisor's Chinese does not count as the user's");
  s = run(['a', 'b', 'c', 'd'].flatMap((x) => msg(`English ${x}`)).concat(...['好的', '继续', '先别动', '再看看', '就这样'].map(msg)));
  assert.equal(s.own.length, vm.OWN_LANGUAGES);
  assert.equal(vm.head(s).ownLanguage, 'zh', 'only the last five count');
  assert.equal(vm.head(vm.initialState()).ownLanguage, '');
});

test("supervisorParts cuts out each sentence the supervisor marked as its own, in Chinese and in English", () => {
  const zh = P.supervisorParts('夜里的构建挂了一次，测试没跑完。先看日志找出原因，再重跑一遍。（主管的安排）遇到审批我来点。');
  assert.deepEqual(zh, [
    { text: '夜里的构建挂了一次，测试没跑完。', own: false },
    { text: '先看日志找出原因，再重跑一遍。（主管的安排）', own: true },
    { text: '遇到审批我来点。', own: false },
  ]);
  assert.deepEqual(P.supervisorParts("The build is green. Run the tests next. (the supervisor's arrangement) Then stop."), [
    { text: 'The build is green. ', own: false },
    { text: "Run the tests next. (the supervisor's arrangement)", own: true },
    { text: ' Then stop.', own: false },
  ]);
  assert.deepEqual(P.supervisorParts('第一行\n日志里有三次超时。(主管查到的)\n第三行'), [
    { text: '第一行\n', own: false },
    { text: '日志里有三次超时。(主管查到的)', own: true },
    { text: '\n第三行', own: false },
  ]);
  assert.deepEqual(P.supervisorParts('Two of mine. First one (supervisor’s finding). Second one (what the supervisor found)').filter((p) => p.own).map((p) => p.text),
    ['First one (supervisor’s finding)', 'Second one (what the supervisor found)']);
  assert.deepEqual(P.supervisorParts('No marks here.'), [{ text: 'No marks here.', own: false }]);
  assert.deepEqual(P.supervisorParts(''), [{ text: '', own: false }]);
  const joined = '先查日志。（主管的安排）再改代码。（主管的安排）';
  assert.equal(P.supervisorParts(joined).map((p) => p.text).join(''), joined, 'nothing is lost or repeated');
});

test("the badge's language: the setting, else the user's own messages, else VS Code's display language", () => {
  assert.equal(P.badgeLanguage('chinese', 'en', 'en'), 'zh');
  assert.equal(P.badgeLanguage('english', 'zh', 'zh-cn'), 'en');
  assert.equal(P.badgeLanguage('auto', 'zh', 'en'), 'zh');
  assert.equal(P.badgeLanguage('auto', 'en', 'zh-cn'), 'en');
  assert.equal(P.badgeLanguage('auto', '', 'zh-cn'), 'zh');
  assert.equal(P.badgeLanguage('auto', '', 'zh-tw'), 'zh');
  assert.equal(P.badgeLanguage('auto', '', 'en-us'), 'en');
  assert.equal(P.badgeLanguage(undefined, '', ''), 'en');
});

test("the badge's words name the supervisor by its title as it is, and say a supervisor sent it when it has none", () => {
  assert.deepEqual(P.badgeWords('zh', '构建主管'), { full: '主管「构建主管」代你发送', short: '构建主管', open: '打开主管对话 ↗',
    tip: '主管「构建主管」替你发了这条消息，点击打开主管对话' });
  const en = P.badgeWords('en', 'Fleet lead');
  assert.equal(en.full, 'Sent for you by the supervisor "Fleet lead"');
  assert.equal(en.short, 'Fleet lead');
  assert.equal(en.open, "Open the supervisor's conversation ↗");
  assert.equal(P.badgeWords('zh', '').full, '主管代你发送');
  assert.equal(P.badgeWords('zh', '').short, '主管');
  assert.equal(P.badgeWords('en', '').short, 'Supervisor');
});

test("the outline marks a supervisor's message with its compass", () => {
  const rows = C.outlineRows([{ id: 'i1', kind: 'user', text: 'Mine', at: 1 }, { id: 'i2', kind: 'user', text: 'Run the tests.', at: 2, supervisor: { sessionId: SUP, title: 'Fleet lead' } }]);
  assert.deepEqual(rows.map((r) => r.label), ['Mine', '\u{1F9ED} Run the tests.']);
});

function setup(opts = {}) {
  const vscode = createFakeVscode();
  vscode.env.language = opts.language || 'en';
  const panel = createFakePanel();
  const conversation = createFakeConversation({ turns: opts.turns || [[{ wait: 150 }, ...streamText('done', 8)]] });
  conversation.id = 'ses_target0001';
  const opened = [];
  const supervisor = {
    badge: () => ({ mode: opts.mode || 'auto' }),
    open: async (...a) => { opened.push(a); return opts.openResult || 'agentPlus'; },
  };
  const chat = new ChatPanel({ vscode, panel, extensionUri: Uri.file(ROOT), conversation, listModels: async () => [], respond: () => {}, supervisor });
  return { vscode, panel, conversation, chat, opened };
}

test("the page gets the badge's setting and VS Code's display language when it loads, and again when the setting changes", async () => {
  const { panel, chat } = setup({ mode: 'chinese', language: 'zh-cn' });
  try {
    panel.fromPage({ type: 'ready' });
    await settle(5);
    const sent = panel.posted.filter((m) => m.type === 'supervisorBadge');
    assert.deepEqual(sent.map((m) => [m.mode, m.ui]), [['chinese', 'zh-cn']]);
    chat.postSupervisorBadge();
    assert.equal(panel.posted.filter((m) => m.type === 'supervisorBadge').length, 2);
  } finally { chat.dispose(); }
});

test('a delivered message during a turn is shown queued, as one sent from the box, and nothing goes to the message box', async () => {
  const { panel, conversation, chat } = setup();
  try {
    panel.fromPage({ type: 'ready' });
    panel.fromPage({ type: 'send', text: 'start' });
    await settle(20);
    assert.equal(chat.state.status, 'working');
    const text = `${LINE}\nNext, the docs.`;
    chat.delivered(text);
    conversation.send(text);
    assert.deepEqual(chat.state.queued.map((q) => [q.text, q.supervisor && q.supervisor.title]), [['Next, the docs.', 'Fleet lead']]);
    await conversation.idle();
    await settle(30);
    assert.deepEqual(chat.state.queued, []);
    const users = chat.state.items.filter((i) => i.kind === 'user');
    assert.deepEqual(users.map((u) => [u.text, !!u.supervisor]), [['start', false], ['Next, the docs.', true]]);
    assert.deepEqual(conversation.sent, ['start', text], 'the model gets the first line too');
    assert.ok(!panel.posted.some((m) => ['compose', 'prefill', 'draft'].includes(m.type)), 'the message box is left alone');
    chat.delivered(`${LINE}\nWhile idle.`);
    assert.deepEqual(chat.state.queued, [], 'nothing is queued while no turn runs');
  } finally { chat.dispose(); }
});

test("a click on the badge opens the supervisor it names, from this conversation; one found nowhere is reported", async () => {
  const shown = setup();
  try {
    shown.panel.fromPage({ type: 'openSupervisor', sessionId: SUP, title: 'Fleet lead' });
    await settle(5);
    assert.deepEqual(shown.opened, [[SUP, 'Fleet lead', 'ses_target0001']]);
    shown.panel.fromPage({ type: 'openSupervisor', sessionId: '' });
    await settle(5);
    assert.equal(shown.opened.length, 1);
  } finally { shown.chat.dispose(); }
  const lost = setup({ openResult: 'nowhere' });
  try {
    lost.panel.fromPage({ type: 'openSupervisor', sessionId: SUP, title: 'Fleet lead' });
    await settle(10);
    const said = lost.vscode.rec.errors.join('\n');
    assert.match(said, /supervisor's conversation "Fleet lead" \(5b1f0c2e-7d3a-4e8b-9c41-2a6d8e0f1b73\) was not found/);
  } finally { lost.chat.dispose(); }
});
