// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/* The plan bar: a page follows Agent Plus's summary of its conversation's plan while open, and the bar's clicks go to
   Agent Plus, those on what a row waits for included. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createPlanBar, SOURCE } = require('../../src/host/plan-bar');
const { ChatPanel } = require('../../src/ui/chat-panel');
const { createFakeVscode, createFakePanel, Uri } = require('../ui/fake-vscode');
const { createFakeConversation } = require('../ui/fake-conversation');
const hostFake = require('./fake-vscode');

hostFake.install(hostFake.create().vscode);
const { ID } = require('../../src/host/agentplus-source');

const ROOT = path.join(__dirname, '..', '..');
const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const SUMMARY = { total: 3, done: 1, counts: { doing: 1, todo: 1, done: 1 }, current: { number: '2', title: 'Write the tests', state: 'doing', dim: false }, allDone: false, questions: 0, open: [] };

function fakeCore({ features = ['allConversations', 'waitingFor', 'planSummary'] } = {}) {
  const listeners = new Set();
  const summaries = new Map();
  const asked = [];
  return {
    features,
    asked,
    summaries,
    planSummary(sourceId, sessionId) { asked.push([sourceId, sessionId]); return summaries.get(`${sourceId}\n${sessionId}`) || null; },
    onDidChangePlanSummary(fn) { listeners.add(fn); return { dispose: () => listeners.delete(fn) }; },
    fire(e) { for (const fn of [...listeners]) fn(e); },
    listeners: () => listeners.size,
  };
}

test('the plan bar uses the source id this extension registers', () => {
  assert.equal(SOURCE, ID);
});

test("a page follows its conversation's summary while open, and ignores other conversations and other sources", () => {
  let on = true;
  const ran = [];
  const bar = createPlanBar({ on: () => on, run: async (c, a) => ran.push([c, a]) });
  const core = fakeCore();
  assert.equal(bar.summaryOf('ses_a'), null, 'nothing before Agent Plus took the source');
  const got = [];
  const follow = bar.follow('ses_a', (s) => got.push(s));
  assert.equal(core.listeners(), 0);
  bar.attach(core);
  assert.equal(core.listeners(), 1, 'listens once a page follows and Agent Plus has planSummary');
  assert.deepEqual(got, [null], 'told at once, with no plan yet');
  core.summaries.set(`${SOURCE}\nses_a`, SUMMARY);
  core.fire({ sourceId: SOURCE, sessionId: 'ses_a' });
  assert.deepEqual(got.at(-1), SUMMARY);
  core.fire({ sourceId: SOURCE, sessionId: 'ses_b' });
  core.fire({ sourceId: 'codex', sessionId: 'ses_a' });
  assert.equal(got.length, 2, 'another conversation or another source changes nothing here');
  assert.deepEqual(core.asked.at(-1), [SOURCE, 'ses_a']);
  on = false;
  bar.settingChanged();
  assert.equal(got.at(-1), null, 'switched off, the page draws no bar');
  assert.equal(core.listeners(), 0, 'and Agent Plus is not listened to');
  on = true;
  bar.settingChanged();
  assert.deepEqual(got.at(-1), SUMMARY);
  follow.dispose();
  assert.equal(core.listeners(), 0, 'no page left, nothing listened to');
  assert.deepEqual(bar.following(), []);
});

test('clicks go to Agent Plus\'s two commands with this source and conversation; an Agent Plus without planSummary gets none', async () => {
  const ran = [];
  const bar = createPlanBar({ on: () => true, run: async (c, a) => ran.push([c, a]) });
  bar.attach(fakeCore());
  assert.equal(await bar.open('ses_a', 'plan'), true);
  assert.equal(await bar.open('ses_a', 'answer'), true);
  assert.deepEqual(ran, [
    ['agentPlus.showWorkPlanOf', { sourceId: SOURCE, sessionId: 'ses_a' }],
    ['agentPlus.answerQuestionOf', { sourceId: SOURCE, sessionId: 'ses_a' }],
  ]);
  const old = fakeCore({ features: ['allConversations', 'waitingFor'] });
  bar.attach(old);
  bar.follow('ses_a', () => {});
  assert.equal(old.listeners(), 0);
  assert.equal(bar.summaryOf('ses_a'), null);
  assert.equal(await bar.open('ses_a', 'plan'), false);
  assert.equal(ran.length, 2);
});

test('a click on what a row waits for: a row opens the plan at that row, a conversation opens with agentPlus.openConversation', async () => {
  const ran = [];
  const bar = createPlanBar({ on: () => true, run: async (c, a) => ran.push([c, a]) });
  bar.attach(fakeCore());
  assert.equal(await bar.open('ses_a', 'plan', '2.1'), true);
  assert.equal(await bar.open('ses_a', 'plan', '0'), true, 'not a row number: the plan opens without one');
  assert.equal(await bar.open('ses_a', 'answer', '2'), true, 'the question part takes no row');
  assert.equal(await bar.openConversation({ sourceId: 'claude-code', sessionId: '3f2b6c1e-0000-4000-8000-00000000000a', title: 'Keeps a brief' }), true);
  assert.equal(await bar.openConversation({ sourceId: SOURCE, sessionId: 'ses_b', title: 'x'.repeat(300) }), true);
  assert.deepEqual(ran, [
    ['agentPlus.showWorkPlanOf', { sourceId: SOURCE, sessionId: 'ses_a', row: '2.1' }],
    ['agentPlus.showWorkPlanOf', { sourceId: SOURCE, sessionId: 'ses_a' }],
    ['agentPlus.answerQuestionOf', { sourceId: SOURCE, sessionId: 'ses_a' }],
    ['agentPlus.openConversation', { sourceId: 'claude-code', sessionId: '3f2b6c1e-0000-4000-8000-00000000000a', title: 'Keeps a brief' }],
    ['agentPlus.openConversation', { sourceId: SOURCE, sessionId: 'ses_b', title: 'x'.repeat(200) }],
  ]);
  for (const bad of [null, {}, { sourceId: '../x', sessionId: 'ses_b' }, { sourceId: 'codex', sessionId: '' }, { sourceId: 'codex', sessionId: 'y'.repeat(201) }]) {
    assert.equal(await bar.openConversation(bad), false, JSON.stringify(bad));
  }
  bar.attach(fakeCore({ features: ['allConversations'] }));
  assert.equal(await bar.openConversation({ sourceId: 'codex', sessionId: 'thr_1', title: 'T' }), false, 'no planSummary, no bar to click');
  assert.equal(ran.length, 5);
});

test('the chat page gets the summary when it loads and when it changes, and its clicks reach the bar', async () => {
  const vscode = createFakeVscode();
  const panel = createFakePanel();
  const conversation = createFakeConversation({ turns: [] });
  let summary = null;
  let tell = null;
  const opened = [];
  const chat = new ChatPanel({
    vscode, panel, extensionUri: Uri.file(ROOT), conversation, listModels: async () => [], respond: () => {},
    planBar: {
      summary: () => summary,
      onDidChange: (fn) => { tell = fn; return { dispose: () => { tell = null; } }; },
      open: (part, row) => opened.push(row === undefined ? part : [part, row]),
      openConversation: (t) => opened.push(['conversation', t]),
    },
  });
  panel.fromPage({ type: 'ready' });
  await settle();
  assert.deepEqual(panel.posted.filter((m) => m.type === 'planBar').map((m) => m.summary), [null]);
  summary = SUMMARY;
  tell(SUMMARY);
  await settle();
  assert.deepEqual(panel.posted.filter((m) => m.type === 'planBar').at(-1).summary, SUMMARY);
  panel.fromPage({ type: 'planBarOpen', part: 'plan' });
  panel.fromPage({ type: 'planBarOpen', part: 'answer' });
  panel.fromPage({ type: 'planBarOpen', part: 'something else' });
  await settle();
  assert.deepEqual(opened, ['plan', 'answer', 'plan']);
  opened.length = 0;
  panel.fromPage({ type: 'planBarOpen', part: 'plan', row: '2.1' });
  panel.fromPage({ type: 'planBarOpen', part: 'plan', row: '2.x' });
  panel.fromPage({ type: 'planBarOpen', part: 'answer', row: '3' });
  panel.fromPage({ type: 'planBarConversation', sourceId: 'codex', sessionId: 'thr_1', title: 'Keeps a brief' });
  panel.fromPage({ type: 'planBarConversation', sourceId: '../x', sessionId: 'thr_1', title: 'T' });
  panel.fromPage({ type: 'planBarConversation', sourceId: 'codex', sessionId: '', title: 'T' });
  await settle();
  assert.deepEqual(opened, [['plan', '2.1'], 'plan', 'answer', ['conversation', { sourceId: 'codex', sessionId: 'thr_1', title: 'Keeps a brief' }]],
    'a row number goes with the plan, a malformed one is left out, and only a conversation with a source id and a session id opens');
  chat.dispose();
  assert.equal(tell, null, 'the page stops following when it goes');
});

test('the page script finds Agent Plus\'s fragment under the name it exports', () => {
  const fragment = require('../../media/plan-bar.js');
  assert.equal(typeof fragment.create, 'function');
  assert.deepEqual(fragment.model(SUMMARY, 600, false).bubbles, [{ state: 'doing', n: 1 }, { state: 'todo', n: 1 }]);
  assert.equal(fragment.model(null, 600, false), null);
});

test('the fragment lists what a waiting row waits for, in English and in Chinese, with the link a click follows', () => {
  const fragment = require('../../media/plan-bar.js');
  /* Agent Plus gives a row's state only once that row is done or dropped, and null when the plan has no such row. */
  const summary = { total: 5, done: 1, counts: { doing: 1, waiting: 3, done: 1 }, current: { number: '1', title: 'Build', state: 'doing', dim: false }, allDone: false, questions: 0,
    open: [
      { number: '1', title: 'Build', state: 'doing', depth: 1 },
      { number: '2', title: 'Ship', state: 'waiting', depth: 1, awaits: { kind: 'row', number: '1', title: 'Build', state: '' } },
      { number: '3', title: 'Merge', state: 'waiting', depth: 1, awaits: { kind: 'session', sourceId: 'codex', sessionId: 'thr_1', title: 'Keeps a brief', doing: 'Reviewing' } },
      { number: '4', title: 'Tag', state: 'waiting', depth: 1, awaits: { kind: 'row', number: '5', title: 'Notes', state: 'done' } },
    ] };
  const rows = (lang) => fragment.model(summary, 600, false, lang).lists.waiting.rows.map((r) => [r.text, r.wait, r.link]);
  assert.deepEqual(rows('en'), [
    ['2 Ship', 'waiting for row 1 "Build"', { kind: 'row', row: '1' }],
    ['3 Merge', 'waiting for "Keeps a brief"', { kind: 'session', sourceId: 'codex', sessionId: 'thr_1', title: 'Keeps a brief', doing: 'It is doing: Reviewing' }],
    ['4 Tag', 'waiting for row 5 "Notes" (done)', { kind: 'row', row: '5' }],
  ]);
  assert.deepEqual(rows('zh').map((r) => r[1]), ['\u5728\u7b49\u7b2c 1 \u884c\u300cBuild\u300d', '\u5728\u7b49\u300cKeeps a brief\u300d',
    '\u5728\u7b49\u7b2c 5 \u884c\u300cNotes\u300d\uff08\u5df2\u5b8c\u6210\uff09']);
});

test('the page posts a message for each of the bar\'s clicks, the supervisor label\'s as the badge does, and the bar starts in the plan bar\'s language', () => {
  const page = require('fs').readFileSync(path.join(ROOT, 'media', 'chat.js'), 'utf8');
  assert.match(page, /planBar = PB\.create\(document, \{ \.\.\.P\.planBarCalls\(\(m\) => api\.postMessage\(m\)\), lang: planLang\(\) \}\);/,
    'the bar gets the page\'s callbacks and starts in the plan bar\'s language (planLanguage)');
  const posted = [];
  const calls = require('../../media/chat.js').planBarCalls((m) => posted.push(m));
  calls.onOpen();
  calls.onOpen({ row: '2.1' });
  calls.onAnswer();
  calls.onSupervisor({ sourceId: 'claude-code', sessionId: 'a1b2c3d4', title: 'Lead' });
  calls.onConversation({ sourceId: 'codex', sessionId: 'thr_1', title: 'Keeps a brief' });
  assert.deepEqual(posted, [
    { type: 'planBarOpen', part: 'plan' },
    { type: 'planBarOpen', part: 'plan', row: '2.1' },
    { type: 'planBarOpen', part: 'answer' },
    { type: 'openSupervisor', sourceId: 'claude-code', sessionId: 'a1b2c3d4', title: 'Lead' },
    { type: 'planBarConversation', sourceId: 'codex', sessionId: 'thr_1', title: 'Keeps a brief' },
  ]);
  assert.match(page, /paintSupervisors\(\);\n\s*if \(planBar && typeof planBar\.language === 'function'\) planBar\.language\(planLang\(\)\);/,
    'and changes with the badge setting, when the fragment has language()');
});
