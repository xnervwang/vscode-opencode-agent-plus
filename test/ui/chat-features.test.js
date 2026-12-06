// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The chat page's slash commands, @ files, images and selection, compaction divider, question forms and subagent
 * progress: what the view model draws, what the panel sends both ways, and the page's own helpers.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { ChatPanel, MAX_IMAGE_BYTES } = require('../../src/ui/chat-panel');
const vm = require('../../src/ui/view-model');
const composer = require('../../media/composer');
const { rank, excludeGlob, createFileSearch } = require('../../src/host/file-search');
const { createSelectionTracker } = require('../../src/host/selection');
const { createSessionManager } = require('../../src/host/session-manager');
const { createFakeVscode, createFakePanel, Uri } = require('./fake-vscode');

const ROOT = path.join(__dirname, '..', '..');
const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
/* The form OpenCode 2.4.1's question tool sent when asked two questions (test/opencode/fixtures/v2-question.jsonl). */
const SCHEMA = {
  type: 'object',
  properties: {
    q0: { type: 'string', title: 'Color', description: 'Do you prefer red or blue?', oneOf: [{ const: 'Red', title: 'Red', description: 'Prefer red' }, { const: 'Blue', title: 'Blue', description: 'Prefer blue' }] },
    q0_custom: { type: 'string', title: 'Color (other)', description: 'Type your own answer' },
    q1: { type: 'array', title: 'Fruit', description: 'Which do you like?', items: { anyOf: [{ const: 'Apple', title: 'Apple' }, { const: 'Pear', title: 'Pear' }, { const: 'Plum', title: 'Plum' }] } },
    q1_custom: { type: 'string', title: 'Fruit (other)', description: 'Add your own answer' },
  },
  required: [],
};
const begin = (s) => vm.reduceAll([{ type: 'turnStart', turnId: 't1', at: 10 }, { type: 'userMessage', text: 'go', at: 10 }], s || vm.initialState(), 10);

function conversation(more = {}) {
  const listeners = new Set();
  const c = {
    sent: [], answers: [],
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    fire(ev) { for (const fn of [...listeners]) fn(ev); },
    send(...a) { c.sent.push(a); }, abort() {}, setModel: async () => {},
    commands: () => [{ name: 'compact', description: 'Compact the session' }, { name: 'review', description: 'review changes' }],
    attachments: () => ({ images: true, files: true, selection: true }),
    respondQuestion(id, answer) { c.answers.push([id, answer]); return true; },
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

test('a message names the images and files that went with it', () => {
  const s = vm.reduceAll([{ type: 'turnStart', turnId: 't1', at: 1 },
    { type: 'userMessage', text: 'look', at: 1, attachments: [{ kind: 'image', name: 'shot.png' }, { kind: 'file', name: 'notes.txt', path: '/w/notes.txt' }, { kind: 'bogus' }, null] }]);
  assert.deepEqual(s.items.find((it) => it.kind === 'user').attachments,
    [{ kind: 'image', name: 'shot.png' }, { kind: 'file', name: 'notes.txt' }, { kind: 'bogus', name: 'bogus' }]);
});

test('compacting shows as one divider: in progress, then done with its summary; a failure says so', () => {
  let s = begin();
  s = vm.reduce(s, { type: 'compaction', status: 'running', id: 'c1' }, 20);
  const id = s.items[s.items.length - 1].id;
  assert.equal(s.items[s.items.length - 1].status, 'running');
  s = vm.reduce(s, { type: 'compaction', status: 'running', id: 'c1' }, 21);
  s = vm.reduce(s, { type: 'compaction', status: 'completed', id: 'c1', summary: '## Objective\n- remember OSPREY' }, 30);
  const items = s.items.filter((it) => it.kind === 'compaction');
  assert.equal(items.length, 1, 'the same divider, now done');
  assert.equal(items[0].id, id);
  assert.equal(items[0].status, 'completed');
  assert.match(items[0].summary, /OSPREY/);
  s = vm.reduce(s, { type: 'turnEnd', turnId: 't1', reason: 'endTurn', at: 40 });
  s = vm.reduce(s, { type: 'compaction', status: 'completed', summary: 'replayed' }, 50);
  assert.equal(s.items[s.items.length - 1].turn, null, 'a replayed one between turns has no turn');
  s = vm.reduce(s, { type: 'compaction', status: 'failed', error: 'Compaction failed' }, 60);
  assert.deepEqual([s.items[s.items.length - 1].status, s.items[s.items.length - 1].error], ['failed', 'Compaction failed']);
  assert.equal(vm.reduce(s, { type: 'compaction', status: 'weird' }), s);
});

test("a question becomes a form: a single-choice and a multiple-choice field, each with a box for the user's own answer", () => {
  const fields = vm.formFields(SCHEMA);
  assert.deepEqual(fields.map((f) => [f.key, f.type, f.otherKey]), [['q0', 'choice', 'q0_custom'], ['q1', 'multi', 'q1_custom']]);
  assert.deepEqual(fields[0].options.map((o) => o.value), ['Red', 'Blue']);
  assert.equal(fields[0].otherLabel, 'Type your own answer');
  const more = vm.formFields({
    properties: {
      name: { type: 'string', title: 'Name', maxLength: 5 },
      sure: { type: 'boolean', title: 'Sure' },
      n: { type: 'integer', title: 'Count', minimum: 1, maximum: 3 },
      x: { type: 'number' },
      size: { type: 'string', enum: ['s', 'm'], enumNames: ['Small', 'Medium'] },
    },
    required: ['name', 'n'],
  });
  assert.deepEqual(more.map((f) => [f.key, f.type, f.required]), [['name', 'text', true], ['sure', 'boolean', false], ['n', 'integer', true], ['x', 'number', false], ['size', 'choice', false]]);
  assert.deepEqual(more[4].options.map((o) => o.label), ['Small', 'Medium']);
  assert.deepEqual(vm.formFields(null), []);

  assert.deepEqual(vm.formContent(fields, { q0: 'Blue', q1: ['Apple', 'Plum', 'Grape'], q0_custom: '', q1_custom: ' fig ' }),
    { content: { q0: 'Blue', q1: ['Apple', 'Plum'], q1_custom: 'fig' }, errors: [] });
  assert.deepEqual(vm.formContent(fields, {}).content, {}, 'nothing filled in: nothing sent');
  const bad = vm.formContent(more, { name: 'toolong', n: '2.5', x: 'abc' });
  assert.deepEqual(bad.errors, ['Name: at most 5 characters.', 'Count: enter a whole number.', 'x: enter a number.']);
  assert.deepEqual(vm.formContent(more, { name: 'Ann', n: '3', sure: true, size: 'm' }).content, { name: 'Ann', sure: true, n: 3, size: 'm' });
  assert.deepEqual(vm.formContent(more, { name: '', n: '9' }).errors, ['Name: needs an answer.', 'Count: at most 3.']);
});

test("the question tool's card is summed up by its questions", () => {
  assert.equal(vm.summarizeInput('question', { questions: [{ question: 'Do you prefer red or blue?', header: 'Colour' }, { header: 'Fruit' }] }), 'Do you prefer red or blue? · Fruit');
  assert.equal(vm.summarizeInput('question', { questions: [] }), '{"questions":[]}');
});

test('a question waits for the user, settles once answered, and is cancelled when the turn ends', () => {
  let s = begin();
  s = vm.reduce(s, { type: 'question', requestId: 'q1', message: 'Questions', schema: SCHEMA, toolId: 'call_1' }, 20);
  const q = s.items[s.items.length - 1];
  assert.equal(q.kind, 'question');
  assert.equal(q.fields.length, 2);
  assert.equal(s.status, 'waiting');
  assert.equal(vm.head(s).waitingFor, 'question');
  s = vm.reduce(s, { type: 'questionSettled', requestId: 'q1', action: 'accept' }, 30);
  assert.equal(s.items[s.items.length - 1].decision, 'answered');
  assert.equal(s.status, 'working');
  s = vm.reduce(s, { type: 'question', requestId: 'q2', message: 'Questions', schema: SCHEMA }, 40);
  s = vm.reduce(s, { type: 'turnEnd', turnId: 't1', reason: 'aborted', at: 50 });
  assert.equal(s.items.find((it) => it.requestId === 'q2').decision, 'cancelled');
  assert.equal(s.status, 'idle');
  const p = vm.reduce(begin(), { type: 'permission', requestId: 'p1', request: { kind: 'command', tool: 'shell', summary: 'Run echo' } }, 20);
  assert.equal(vm.head(p).waitingFor, 'permission');
});

test("a subagent's progress is drawn on the call that started it; a permission request from it names the subagent", () => {
  let s = begin();
  s = vm.reduce(s, { type: 'toolCall', id: 'call_sub', name: 'subagent', input: { description: 'List files' }, at: 11 });
  const sub = (extra) => ({ type: 'subagent', childId: 'ses_c', title: 'List files', status: 'running', toolId: 'call_sub', ...extra });
  s = vm.reduceAll([
    sub(),
    sub({ event: { type: 'reasoning', delta: 'Listing ' } }),
    sub({ event: { type: 'reasoning', delta: 'files.' } }),
    sub({ event: { type: 'toolCall', id: 'ses_c:call_g', name: 'glob', input: { pattern: '*' } } }),
    sub({ event: { type: 'toolResult', id: 'ses_c:call_g', content: '/w/notes.txt', isError: false } }),
    sub({ event: { type: 'text', delta: 'The code word\nis KIWI-93' } }),
  ], s, 12);
  const tool = s.items.find((it) => it.kind === 'tool' && it.toolId === 'call_sub');
  assert.deepEqual(tool.child.entries.map((e) => e.kind), ['reasoning', 'tool', 'text']);
  assert.equal(tool.child.entries[0].text, 'Listing files.');
  assert.deepEqual([tool.child.entries[1].name, tool.child.entries[1].summary, tool.child.entries[1].state], ['glob', '*', 'done']);
  assert.equal(tool.child.last, 'is KIWI-93');
  assert.ok(!s.items.some((it) => it.kind === 'subagent'), 'no card of its own');
  s = vm.reduce(s, sub({ status: 'done' }), 13);
  assert.equal(s.items.find((it) => it.toolId === 'call_sub').child.status, 'done');
  s = vm.reduce(s, { type: 'permission', requestId: 'p1', request: { kind: 'command', tool: 'shell', summary: 'Run echo' }, subagent: { childId: 'ses_c', title: 'List files' } }, 14);
  assert.deepEqual(s.items[s.items.length - 1].subagent, { childId: 'ses_c', title: 'List files' });

  let t = begin();
  t = vm.reduce(t, { type: 'subagent', childId: 'ses_x', title: 'Alone', status: 'running' }, 20);
  assert.equal(t.items[t.items.length - 1].kind, 'subagent', 'no call known: a card of its own');
  t = vm.reduce(t, { type: 'subagent', childId: 'ses_x', title: 'Alone', status: 'done' }, 21);
  assert.equal(t.items.filter((it) => it.kind === 'subagent').length, 1);
  assert.equal(t.items[t.items.length - 1].status, 'done');

  let u = begin();
  u = vm.reduceAll([{ type: 'toolCall', id: 'a', name: 'subagent', input: {}, at: 1 }, { type: 'toolCall', id: 'b', name: 'subagent', input: {}, at: 1 }], u, 1);
  u = vm.reduce(u, { type: 'subagent', childId: 'ses_y', title: 'Y', status: 'running', toolId: 'a' }, 2);
  u = vm.reduce(u, { type: 'subagent', childId: 'ses_y', title: 'Y', status: 'running', toolId: 'b' }, 3);
  assert.equal(u.items.find((it) => it.toolId === 'a').child, null, 'moved off the call guessed first');
  assert.equal(u.items.find((it) => it.toolId === 'b').child.childId, 'ses_y');
});

test("a subagent that has ended under its call", () => {
  const P = require('../../media/chat.js');
  const fs = require('fs');
  const path = require('path');
  const PAGE = fs.readFileSync(path.join(__dirname, '..', '..', 'media', 'chat.js'), 'utf8');
  const CSS = fs.readFileSync(path.join(__dirname, '..', '..', 'media', 'chat.css'), 'utf8');
  let s = vm.reduce(begin(), { type: 'toolCall', id: 'call_sub', name: 'task', input: { description: 'Look', prompt: 'Look around' }, at: 11 });
  s = vm.reduce(s, { type: 'subagent', childId: 'ses_c', title: 'Look', status: 'running', toolId: 'call_sub' }, 12);
  s = vm.reduce(s, { type: 'subagent', childId: 'ses_c', status: 'running', event: { type: 'text', delta: 'Found it.' } }, 15);
  let child = s.items.find((it) => it.toolId === 'call_sub').child;
  assert.deepEqual([child.since, child.ended], [12, 0], 'while it runs: when it was first heard of, and no end');
  s = vm.reduce(s, { type: 'subagent', childId: 'ses_c', status: 'done' }, 19);
  s = vm.reduce(s, { type: 'subagent', childId: 'ses_c', status: 'done' }, 25);
  child = s.items.find((it) => it.toolId === 'call_sub').child;
  assert.deepEqual([child.since, child.ended], [12, 19], 'ended when it first stopped running');
  assert.equal(P.childEnded(child, true), true);
  assert.equal(P.childEnded(child, false), false, 'a box of its own keeps its title line');
  assert.equal(P.childEnded({ ...child, status: 'running' }, true), false);
  assert.equal(P.childEnded({ ...child, status: 'failed' }, true), true);
  assert.equal(P.childEnded(null, true), false);
  assert.match(PAGE, /const CHILD_STATE_WORDS = \{ running: 'Running…', done: 'Finished',/, "the word Claude Code writes");
  assert.match(PAGE, /if \(ended\) \{ c\.end\.append\(c\.details\); c\.box\.replaceChildren\(c\.time, c\.end, c\.last, c\.list\); \}/, 'times, then how it ended with Its steps, then the list');
  assert.match(PAGE, /fillChild\(entry\.childC, item\.child, result, true\);/, 'under the call that started it');
  assert.match(PAGE, /c\.end\.title = child\.title \? `Subagent: \$\{child\.title\}` : '';/, 'its title on hover');
  assert.match(CSS, /\.child-end \{[^}]*font-size: var\(--small\);\s*color: var\(--faint\);/, 'small and a step lighter');
  assert.match(CSS, /\.child-time \{\s*font-family: var\(--mono\);/);
  assert.match(CSS, /\.child\.ended:has\(\.child-steps\[open\]\) \.child-last \{\s*display: none;/, 'the opened list ends with the last step, so that step is not shown twice');
});

test('only the last steps of a long-running subagent are kept', () => {
  let s = vm.reduce(begin(), { type: 'toolCall', id: 'call_sub', name: 'subagent', input: {}, at: 11 });
  for (let i = 0; i < 70; i++) {
    s = vm.reduce(s, { type: 'subagent', childId: 'c', title: 'T', status: 'running', toolId: 'call_sub', event: { type: 'toolCall', id: `t${i}`, name: 'read', input: { path: `/f${i}` } } }, 12);
  }
  const child = s.items.find((it) => it.toolId === 'call_sub').child;
  assert.equal(child.entries.length, 60);
  assert.equal(child.dropped, 10);
  assert.equal(child.entries[0].summary, '/f10');
});

test('a question from the question tool is drawn once', () => {
  let s = vm.reduce(begin(), { type: 'toolCall', id: 'call_q', name: 'question', input: { questions: [{ question: 'Do you prefer red or blue?', header: 'Color' }] }, at: 11 });
  const before = s;
  s = vm.reduce(s, { type: 'question', requestId: 'q1', message: 'Questions', schema: SCHEMA, toolId: 'call_q' }, 12);
  const call = s.items.find((it) => it.kind === 'tool' && it.toolId === 'call_q');
  const q = s.items.find((it) => it.kind === 'question');
  assert.equal(call.questionItem, q.id);
  assert.deepEqual([q.toolId, q.summary], ['call_q', 'Do you prefer red or blue?']);
  assert.deepEqual(vm.changedItems(before, s).map((it) => it.id), [call.id, q.id], 'the page gets both, so it hides the call');
  s = vm.reduce(s, { type: 'questionSettled', requestId: 'q1', action: 'accept' }, 14);
  s = vm.reduce(s, { type: 'toolResult', id: 'call_q', content: 'User has answered your questions', isError: false }, 15);
  assert.equal(s.items.find((it) => it.kind === 'question').doneAt, 15, "the question's row ends when its call does");
  assert.equal(s.items.find((it) => it.kind === 'tool').state, 'done');

  let t = vm.reduce(begin(), { type: 'toolCall', id: 'call_q', name: 'question', input: { questions: [] }, at: 11 });
  t = vm.reduce(t, { type: 'question', requestId: 'q2', message: 'Which?', schema: SCHEMA }, 12);
  t = vm.reduce(t, { type: 'question', requestId: 'q3', message: 'Which?', schema: SCHEMA, toolId: 'ses_child:call_x', subagent: { childId: 'ses_child', title: 'Helper' } }, 13);
  assert.ok(!t.items.some((it) => it.questionItem), 'a question with no call, or with a call of a subagent, leaves the calls in view');
  assert.deepEqual(t.items.filter((it) => it.kind === 'question').map((it) => it.summary || ''), ['', '']);
});

/* A saved conversation as OpenCode's replay brings it: a question tool call with its question settled between the call
   and its result (src/opencode/mapper.js settledQuestion). */
const REPLAYED = [
  { type: 'turnStart', turnId: 'replay-1', at: 10 },
  { type: 'userMessage', text: 'Ask me two questions.', at: 10 },
  { type: 'toolCall', id: 'call_q', name: 'question', input: { questions: [{ question: 'Do you prefer red or blue?', header: 'Color' }, { question: 'Which do you like?', header: 'Fruit' }] }, at: 11 },
  { type: 'question', requestId: 'history:call_q', toolId: 'call_q', message: 'Questions', schema: SCHEMA, settled: 'accept', answer: { q0: 'Blue', q1: ['Apple', 'Plum'] }, at: 11 },
  { type: 'toolResult', id: 'call_q', content: 'User has answered your questions: …', isError: false, at: 25 },
  { type: 'text', delta: 'Blue, Apple, Plum', at: 26 },
  { type: 'turnEnd', turnId: 'replay-1', reason: 'endTurn', at: 30 },
];

test("a question from a replay is drawn as answered, with the recorded answer, in its call's place, and is not pending", () => {
  const s = vm.reduceAll(REPLAYED, vm.initialState(), 10);
  const call = s.items.find((it) => it.kind === 'tool');
  const q = s.items.find((it) => it.kind === 'question');
  assert.equal(call.questionItem, q.id, 'the call is hidden behind the card');
  assert.equal(q.decision, 'answered');
  assert.deepEqual(q.answer, { q0: 'Blue', q1: ['Apple', 'Plum'] });
  assert.deepEqual(q.fields.map((f) => [f.key, f.type, f.otherKey]), [['q0', 'choice', 'q0_custom'], ['q1', 'multi', 'q1_custom']], 'the same form as when it was asked');
  assert.deepEqual([q.summary, q.at, q.doneAt], ['Do you prefer red or blue? · Which do you like?', 11, 25]);
  assert.deepEqual(s.pending, {});
  assert.equal(s.status, 'idle');
  assert.ok(!s.items.some((it) => it.decision === 'cancelled'), 'the turn ending does not cancel it');

  let t = vm.reduceAll(REPLAYED.slice(0, 3), vm.initialState(), 10);
  t = vm.reduce(t, { type: 'question', requestId: 'history:call_q', toolId: 'call_q', message: 'Questions', schema: SCHEMA, settled: 'cancel', answer: { q0: 'Red' } }, 12);
  const gone = t.items.find((it) => it.kind === 'question');
  assert.equal(gone.decision, 'dismissed');
  assert.equal('answer' in gone, false, 'only an accepted form has an answer');
  assert.equal(t.status, 'working', 'a turn in progress is not waiting on it');
  assert.notEqual(vm.head(t).waitingFor, 'question');
});

test('a panel drawn from a replay sends the page the answered card', () => {
  const { panel, chat } = panelFor(conversation());
  chat.replaceHistory(REPLAYED);
  panel.fromPage({ type: 'ready' });
  const reset = posted(panel, 'reset').pop();
  const q = reset.items.find((it) => it.kind === 'question');
  assert.deepEqual([q.decision, q.answer], ['answered', { q0: 'Blue', q1: ['Apple', 'Plum'] }]);
  assert.equal(reset.head.pending, 0);
  chat.dispose();
});

test('a call that starts a subagent carries the prompt it gave, both live and in a saved conversation', () => {
  const input = { description: 'Look through the notes', prompt: 'Look through notes.txt\nfor the retry delay.', subagent_type: 'general' };
  const s = vm.reduceAll([{ type: 'toolCall', id: 'c1', name: 'task', input, at: 11 }, { type: 'toolCall', id: 'c2', name: 'subagent', input: { prompt: 'Count files' }, at: 12 },
    { type: 'toolCall', id: 'c3', name: 'webfetch', input: { url: 'https://example.com', prompt: 'Summarize' }, at: 13 }], begin(), 11);
  assert.deepEqual(s.items.filter((it) => it.kind === 'tool').map((it) => [it.name, it.summary, it.prompt]),
    [['task', 'Look through the notes', 'Look through notes.txt\nfor the retry delay.'], ['subagent', 'Count files', 'Count files'], ['webfetch', 'https://example.com', undefined]]);
  const saved = vm.fromRecords([
    { kind: 'message', at: 1, message: { role: 'user', content: [{ type: 'text', text: 'go' }] } },
    { kind: 'message', at: 2, message: { role: 'assistant', content: [{ type: 'toolUse', id: 'c1', name: 'task', input }] } },
    { kind: 'message', at: 3, message: { role: 'user', content: [{ type: 'toolResult', toolUseId: 'c1', content: [{ type: 'text', text: 'No retry delay.' }] }] } },
  ]);
  const row = saved.items.find((it) => it.kind === 'tool');
  assert.deepEqual([row.prompt, row.result], [input.prompt, 'No retry delay.']);
});

test('the page lays out a permission request as Claude Code does', () => {
  const P = require('../../media/chat.js');
  const run = { kind: 'command', tool: 'bash', summary: 'Run npm test', command: 'npm test', detail: 'Run the test suite' };
  assert.deepEqual(P.requestLines(run, false), { label: 'Allow', tool: 'bash?', summary: '', what: 'npm test', mono: true, desc: 'Run the test suite', detail: '' });
  assert.deepEqual(P.requestLines(run, true), { label: 'Permission', tool: 'bash', summary: 'Run npm test', what: '', mono: false, desc: '', detail: 'npm test' });
  assert.deepEqual(P.requestLines({ tool: 'bash', summary: 'ls', command: 'ls' }, false), { label: 'Allow', tool: 'bash?', summary: '', what: 'ls', mono: true, desc: '', detail: '' });
  assert.equal(P.requestLines({ tool: 'bash', summary: 'ls', command: 'ls' }, true).detail, '', 'nothing repeats the title');
  assert.deepEqual(P.requestLines({ kind: 'edit', tool: 'edit_file', summary: 'Edit sum.js', path: 'sum.js' }, false),
    { label: 'Allow', tool: 'edit_file?', summary: '', what: 'Edit sum.js', mono: false, desc: '', detail: '' });
  assert.deepEqual(P.requestLines({ kind: 'other', tool: 'mcp_x', summary: 'Call x', detail: '{"a":1}' }, false),
    { label: 'Allow', tool: 'mcp_x?', summary: '', what: 'Call x', mono: false, desc: '', detail: '{"a":1}' });
  assert.deepEqual(P.requestLines(null, false), { label: 'Allow', tool: 'this?', summary: '', what: '', mono: false, desc: '', detail: '' });
});

test("folding a permission request to its title row", () => {
  const P = require('../../media/chat.js');
  const fs = require('fs');
  const path = require('path');
  const PAGE = fs.readFileSync(path.join(__dirname, '..', '..', 'media', 'chat.js'), 'utf8');
  const CSS = fs.readFileSync(path.join(__dirname, '..', '..', 'media', 'chat.css'), 'utf8');
  assert.deepEqual(P.foldedRequests(['a', 'b'], 'c', true), ['a', 'b', 'c']);
  assert.deepEqual(P.foldedRequests(['a', 'b'], 'a', true), ['b', 'a'], 'folded again, it moves to the end');
  assert.deepEqual(P.foldedRequests(['a', 'b'], 'a', false), ['b']);
  assert.deepEqual(P.foldedRequests(undefined, '', false), [], 'nothing kept yet');
  assert.deepEqual(P.foldedRequests(['a', 3, null, ''], '', false), ['a'], 'only ids from what the page kept');
  const many = Array.from({ length: P.FOLDS_KEPT + 5 }, (_, i) => `p${i}`);
  assert.deepEqual(P.foldedRequests(many, 'x', true), [...many.slice(-(P.FOLDS_KEPT - 1)), 'x'], 'only the latest are kept');
  assert.match(PAGE, /let foldedAsks = P\.foldedRequests\(kept\.foldedRequests, '', false\);/, "read back from the page's saved state");
  assert.match(PAGE, /keep\(\{ foldedRequests: foldedAsks \}\);/);
  assert.match(PAGE, /if \(decided && foldedAsks\.includes\(item\.requestId\)\) setFolded\(item\.requestId, false\);/, 'an answered request leaves the list');
  assert.match(PAGE, /entry\.el\.className = `permission\$\{decided \? ` settled tl decision-\$\{item\.decision\}` : ''\}\$\{folded \? ' folded' : ''\}`;/);
  assert.match(PAGE, /e\.item\.kind === 'permission' && !e\.item\.decision && !e\.sent && !e\.el\.hidden\) return e;/, 'the keys answer a folded request, which is not hidden');
  assert.match(CSS, /\.permission\.folded:not\(\.settled\) > :not\(\.perm-title\) \{\s*display: none;/, 'folded, only the title row shows');
  assert.match(CSS, /\.perm-fold \{[^}]*margin-left: auto;/, 'the arrow at the right end of the title');
});

test('once the last request or question waiting for an answer has one, the message box takes the focus back, and the number keys answer from it when nothing is being typed, as in Claude Code', () => {
  const P = require('../../media/chat.js');
  const fs = require('fs');
  const path = require('path');
  const PAGE = fs.readFileSync(path.join(__dirname, '..', '..', 'media', 'chat.js'), 'utf8');
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) assert.equal(P.inTextField({ tagName }), true, tagName);
  assert.equal(P.inTextField({ tagName: 'DIV', isContentEditable: true }), true, 'an editable element');
  for (const el of [{ tagName: 'BUTTON' }, { tagName: 'BODY' }, { tagName: 'DIV', isContentEditable: false }, null, undefined]) assert.equal(P.inTextField(el), false, String(el && el.tagName));
  const box = { tagName: 'TEXTAREA' };
  assert.equal(P.keysAnswer({ tagName: 'BUTTON' }, box, 0, false), true, 'out of every text field the number keys answer');
  assert.equal(P.keysAnswer(box, box, P.TYPING_MS, false), true, 'in the message box with no typing for a moment, as in Claude Code');
  assert.equal(P.keysAnswer(box, box, P.TYPING_MS - 1, false), false, 'while the user is typing there, the keys type');
  assert.equal(P.keysAnswer(box, box, Infinity, true), false, 'and with a / or @ list open');
  assert.equal(P.keysAnswer({ tagName: 'INPUT' }, box, Infinity, false), false, 'another text field, such as the list filter, keeps them');
  assert.equal(P.TYPING_MS, 1500);
  assert.match(PAGE, /P\.keysAnswer\(document\.activeElement, input, performance\.now\(\) - typedAt, !!menu\)\) \{\n\s*const entry = openPermission\(\);/, 'the number keys');
  assert.match(PAGE, /input\.addEventListener\('input', \(\) => \{\n\s*saveDraftSoon\(\);\n\s*typedAt = performance\.now\(\);/, 'typing is what the user changes in the box');
  const note = /function noteAsks\(\) \{([\s\S]*?)\n  \}\n/.exec(PAGE)[1];
  assert.match(note, /\(e\.item\.kind === 'permission' \|\| e\.item\.kind === 'question'\) && !e\.item\.decision && !e\.sent\) asksWaiting\+\+;/, 'counted: undecided and not answered here yet');
  assert.match(note, /if \(!was \|\| asksWaiting\) return;/, 'only when the count falls to none');
  assert.match(note, /setTimeout\(\(\) => \{[\s\S]*?if \(asksWaiting \|\| menu \|\| bgEl\.open \|\| !infoBox\.hidden \|\| !document\.hasFocus\(\) \|\| P\.inTextField\(document\.activeElement\)\) return;\n\s*input\.focus\(\);\n\s*\}, 100\);/,
    'a moment later, and not out of another text field, an open list or box, or a page without the focus');
  assert.match(PAGE, /api\.postMessage\(\{ type: 'permission', requestId: entry\.item\.requestId, decision \}\);\n\s*noteAsks\(\);/, 'a click or a number key');
  assert.match(PAGE, /action: accepting \? 'accept' : 'cancel', values \}\);\n\s*entry\.sent = true;\n\s*noteAsks\(\);/, 'Submit or Cancel of a question');
  assert.match(PAGE, /entry\.cancel\.disabled = false;\n\s*entry\.sent = false;\n\s*\}\n\s*noteAsks\(\);/, 'a question sent back with errors waits again');
  assert.match(PAGE, /if \(m\.head\) applyHead\(m\.head\);\n\s*noteAsks\(\);\n\s*stick = true;/, 'a page drawn again from scratch');
  assert.match(PAGE, /if \(\(m\.items \|\| \[\]\)\.some\(\(it\) => it && \(it\.kind === 'permission' \|\| it\.kind === 'question'\)\)\) noteAsks\(\);/, 'an update that brings a request or question, such as one answered elsewhere');
});

test("a subagent's last step is shown while it runs, and after it ends only if its call's result does not already hold it", () => {
  const P = require('../../media/chat.js');
  const child = (status, last) => ({ status, last });
  assert.equal(P.childLastShown(child('running', 'sleep 8'), ''), true);
  assert.equal(P.childLastShown(child('running', 'The notes do not name a retry delay.'), 'The notes do not name a retry delay.'), true, 'still running');
  assert.equal(P.childLastShown(child('done', 'The notes do not name a retry delay.'), 'task_id: ses_x\n\nThe notes do not name a retry delay.'), false);
  assert.equal(P.childLastShown(child('done', `${'word '.repeat(31).trim()}…`), `${'word '.repeat(40)}`), false, 'a last line cut short still matches');
  assert.equal(P.childLastShown(child('done', 'finished'), 'Started the subagent ses_x in the background.'), true, 'a result without the step');
  assert.equal(P.childLastShown(child('done', ''), 'anything'), false);
  assert.equal(P.childLastShown(null, 'x'), false);
});

test('the page gets the commands and what a message may carry; files and selection need the host', async () => {
  const conv = conversation();
  const { panel, chat } = panelFor(conv);
  panel.fromPage({ type: 'ready' });
  await settle();
  assert.deepEqual(posted(panel, 'commands')[0].commands.map((c) => c.name), ['compact', 'review']);
  assert.deepEqual(posted(panel, 'caps').pop(), { type: 'caps', images: true, files: false, selection: false, rewind: false, info: false, replyImages: false,
    connect: false, forkFrom: false, detached: false, now: posted(panel, 'caps').pop().now });
  conv.fire({ type: 'commands', commands: [{ name: 'init', description: '' }] });
  assert.deepEqual(posted(panel, 'commands').pop().commands, [{ name: 'init', description: '' }]);
  assert.equal(chat.state.items.length, 0, 'a commands event draws nothing in the log');
  chat.dispose();

  const bare = panelFor(conversation({ commands: undefined, attachments: undefined }), { findFiles: async () => [], selection: { describe: () => null, current: () => null, onDidChange: () => ({ dispose() {} }) } });
  bare.panel.fromPage({ type: 'ready' });
  await settle();
  assert.deepEqual(posted(bare.panel, 'commands').pop().commands, []);
  const caps = posted(bare.panel, 'caps').pop();
  assert.deepEqual([caps.images, caps.files, caps.selection], [false, false, false], 'an agent that says nothing gets nothing');
  bare.chat.dispose();
});

test('a message goes with its images, @ files and selections; what does not fit is left out', async () => {
  const conv = conversation();
  const { panel, chat } = panelFor(conv, { findFiles: async () => [] });
  panel.fromPage({ type: 'ready' });
  await settle();
  const big = 'A'.repeat(Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 8);
  panel.fromPage({
    type: 'send', text: 'what is in these?',
    images: [{ mediaType: 'image/png', data: 'iVBORw0KGgo=', name: 'shot.png' }, { mediaType: 'text/html', data: 'PGI+' }, { mediaType: 'image/png', data: big }],
    files: [{ path: '/w/notes.txt', name: 'notes.txt' }, { path: 'relative.txt' }, { path: '/w/notes.txt' }],
    selections: [{ path: '/w/a.js', name: 'a.js', text: 'x = 1', startLine: 3, endLine: 4 }],
  });
  panel.fromPage({ type: 'send', text: 'plain' });
  await settle();
  assert.deepEqual(conv.sent[0], ['what is in these?', {
    images: [{ mediaType: 'image/png', data: 'iVBORw0KGgo=', name: 'shot.png' }],
    files: [{ path: '/w/notes.txt', name: 'notes.txt' }, { path: '/w/a.js', name: 'a.js', text: 'x = 1', startLine: 3, endLine: 4 }],
  }]);
  assert.deepEqual(conv.sent[1], ['plain'], 'a message with nothing attached is sent with its text alone');
  chat.dispose();
});

test('@ asks the host for files and gets them back under the same number; the selection is fetched when added', async () => {
  const asked = [];
  let label = 'a.js:3-4';
  let changed = null;
  const selection = {
    describe: () => (label ? { label } : null),
    current: () => (label ? { path: '/w/a.js', name: 'a.js', startLine: 3, endLine: 4, text: 'x = 1', label } : null),
    onDidChange: (fn) => { changed = fn; return { dispose() { changed = null; } }; },
  };
  const { panel, chat } = panelFor(conversation(), { findFiles: async (q) => { asked.push(q); return [{ path: '/w/notes.txt', rel: 'notes.txt', name: 'notes.txt' }]; }, selection });
  panel.fromPage({ type: 'ready' });
  await settle();
  assert.equal(posted(panel, 'caps').pop().files, true);
  assert.equal(posted(panel, 'selection').pop().label, 'a.js:3-4');
  panel.fromPage({ type: 'findFiles', query: 'not', seq: 7 });
  await settle();
  assert.deepEqual(asked, ['not']);
  const files = posted(panel, 'files').pop();
  assert.equal(files.seq, 7);
  assert.equal(files.items[0].rel, 'notes.txt');
  panel.fromPage({ type: 'addSelection' });
  assert.equal(posted(panel, 'selectionAdded').pop().item.text, 'x = 1');
  label = '';
  changed();
  assert.equal(posted(panel, 'selection').pop().label, '');
  panel.fromPage({ type: 'addSelection' });
  assert.equal(posted(panel, 'selectionAdded').length, 1, 'nothing to add without a selection');
  chat.dispose();
  assert.equal(changed, null, 'stops listening with the panel');
});

test("a form's answer is checked, then sent to the conversation; Cancel sends a cancel", async () => {
  const conv = conversation();
  const { panel, chat } = panelFor(conv);
  panel.fromPage({ type: 'ready' });
  chat.dispatch({ type: 'turnStart', turnId: 't1', at: 1 });
  chat.dispatch({ type: 'question', requestId: 'q1', message: 'Questions', schema: { properties: { n: { type: 'integer', title: 'Count' } }, required: ['n'] } });
  panel.fromPage({ type: 'question', requestId: 'q1', action: 'accept', values: { n: 'x' } });
  await settle();
  assert.deepEqual(posted(panel, 'questionErrors').pop().errors, ['Count: enter a whole number.']);
  assert.equal(conv.answers.length, 0);
  panel.fromPage({ type: 'question', requestId: 'q1', action: 'accept', values: { n: '4' } });
  await settle();
  assert.deepEqual(conv.answers, [['q1', { action: 'accept', content: { n: 4 } }]]);
  chat.dispatch({ type: 'questionSettled', requestId: 'q1', action: 'accept' });
  panel.fromPage({ type: 'question', requestId: 'q1', action: 'accept', values: { n: '5' } });
  chat.dispatch({ type: 'question', requestId: 'q2', message: 'Questions', schema: SCHEMA });
  panel.fromPage({ type: 'question', requestId: 'q2', action: 'cancel' });
  panel.fromPage({ type: 'question', requestId: 'nope', action: 'cancel' });
  await settle();
  assert.deepEqual(conv.answers.slice(1), [['q2', { action: 'cancel' }]], 'an answered request and an unknown one send nothing');
  chat.dispose();
});

test('the page finds the word typed after / or @, and replaces it with the item picked', () => {
  assert.deepEqual(composer.slashToken('/comp', 5), { start: 0, end: 5, query: 'comp' });
  assert.equal(composer.slashToken('/compact now', 12), null, 'past the command name');
  assert.equal(composer.slashToken('say /compact', 12), null, 'only at the start');
  const cmds = [{ name: 'init', description: 'guided AGENTS.md setup' }, { name: 'review', description: 'review changes' }, { name: 'compact', description: 'Compact the session' }];
  assert.deepEqual(composer.filterCommands(cmds, '').map((c) => c.name), ['init', 'review', 'compact']);
  assert.deepEqual(composer.filterCommands(cmds, 'c').map((c) => c.name), ['compact', 'review'], 'review by its description');
  assert.deepEqual(composer.filterCommands(cmds, 'session').map((c) => c.name), ['compact']);
  assert.deepEqual(composer.atToken('look at @src/ma', 15), { start: 8, end: 15, query: 'src/ma' });
  assert.deepEqual(composer.atToken('@', 1), { start: 0, end: 1, query: '' });
  assert.equal(composer.atToken('mail me@host', 12), null, 'not inside a word');
  assert.deepEqual(composer.insertToken('look at @src/ma please', { start: 8, end: 15 }, '@src/main.js'), { text: 'look at @src/main.js please', caret: 20 });
  assert.deepEqual(composer.insertToken('/comp', { start: 0, end: 5 }, '/compact'), { text: '/compact ', caret: 9 });
  const picked = [{ path: '/w/a.js', rel: 'a.js' }, { path: '/w/b.js', rel: 'b.js' }, { path: '/w/a.js', rel: 'a.js' }, { path: '/w/a.json', rel: 'a.json' }];
  assert.deepEqual(composer.filesInText('see @a.js, not b', picked).map((f) => f.path), ['/w/a.js'], 'one removed from the text is not sent');
  assert.deepEqual(composer.imageOfDataUrl('data:image/png;base64,AAAA'), { mediaType: 'image/png', data: 'AAAA', bytes: 3 });
  assert.equal(composer.imageOfDataUrl('data:text/plain;base64,AAAA'), null);
});

test('files for @ are ranked by name, then path, then letters in order; excludes come from the settings', async () => {
  const files = ['src/main.js', 'src/util/maintain.js', 'test/main.test.js', 'docs/a.md', 'm/a/i/n.md'].map((rel) => ({ rel, path: `/w/${rel}` }));
  assert.deepEqual(rank(files, 'main').map((f) => f.rel), ['src/main.js', 'test/main.test.js', 'src/util/maintain.js', 'm/a/i/n.md']);
  assert.deepEqual(rank(files, 'MAIN.T').map((f) => f.rel), ['test/main.test.js']);
  assert.deepEqual(rank(files, 'srcmn').map((f) => f.rel), ['src/main.js', 'src/util/maintain.js']);
  assert.equal(rank(files, '', 2).length, 2);
  assert.equal(excludeGlob((k) => (k === 'files.exclude' ? { '**/.DS_Store': true, '**/x': false, '**/*.{a,b}': true } : { '**/dist': true })),
    '{**/node_modules/**,**/.git/**,**/.DS_Store,**/dist}');
  let calls = 0;
  let t = 1000;
  const vscode = {
    workspace: {
      getConfiguration: () => ({ get: () => ({}) }),
      findFiles: async (inc, exc, max) => { calls += 1; assert.equal(max, 5000); return [Uri.file('/w/src/main.js'), Uri.from({ scheme: 'untitled', path: 'x' })]; },
      asRelativePath: (u, withFolder) => { assert.equal(withFolder, undefined, "VS Code names the folder only when there are several"); return u.path.replace('/w/', ''); },
    },
  };
  const search = createFileSearch({ vscode, now: () => t });
  assert.deepEqual(await search.search('main'), [{ path: '/w/src/main.js', rel: 'src/main.js', name: 'main.js' }]);
  await search.search('ma');
  assert.equal(calls, 1, 'listed once while @ is typed');
  t += 31000;
  await search.search('ma');
  assert.equal(calls, 2);
});

test("the selection is the last one made in a file editor still shown; the tracker listens to VS Code only while it has listeners of its own", async () => {
  const sel = (a, b, c, d) => ({ start: { line: a, character: b }, end: { line: c, character: d }, isEmpty: a === c && b === d });
  const doc = { uri: { scheme: 'file', fsPath: '/w/src/a.js' }, getText: () => 'line three\nline four\n' };
  const editor = { document: doc, selection: sel(2, 0, 4, 0) };
  let onSel = null;
  let hooked = 0;
  const vscode = {
    window: {
      visibleTextEditors: [editor],
      onDidChangeTextEditorSelection: (fn) => { onSel = fn; hooked += 1; return { dispose() { onSel = null; } }; },
      onDidChangeVisibleTextEditors: () => ({ dispose() {} }),
    },
  };
  const tracker = createSelectionTracker({ vscode, settleMs: 1 });
  assert.equal(tracker.describe(), null, 'nothing before a panel listens');
  let heard = 0;
  const sub = tracker.onDidChange(() => { heard += 1; });
  assert.equal(hooked, 1);
  assert.deepEqual(tracker.describe(), { label: 'a.js:3-4' }, 'a selection ending at a line start leaves that line out');
  assert.deepEqual(tracker.current(), { path: '/w/src/a.js', name: 'a.js', startLine: 3, endLine: 4, text: 'line three\nline four\n', label: 'a.js:3-4' });
  editor.selection = sel(2, 0, 2, 0);
  onSel({ textEditor: editor });
  await settle(10);
  assert.equal(heard, 1);
  assert.equal(tracker.current(), null);
  sub.dispose();
  assert.equal(onSel, null, 'let go with the last listener');
});

test('a conversation waiting on a question says so to the session list and Agent Plus', () => {
  const listeners = new Set();
  const conv = { id: 'ses_a', on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, status: 'idle', dispose() {} };
  const manager = createSessionManager({ makeConversation: () => conv });
  return manager.open('ses_a').then(() => {
    const fire = (ev) => { for (const fn of listeners) fn(ev); };
    fire({ type: 'turnStart', turnId: 't', at: 1 });
    fire({ type: 'question', requestId: 'q1', message: 'Questions', schema: SCHEMA });
    assert.deepEqual(manager.snapshot('ses_a').waitingFor, { kind: 'question' });
    fire({ type: 'permission', requestId: 'p2', request: { tool: 'shell' } });
    assert.deepEqual(manager.snapshot('ses_a').waitingFor, { kind: 'permission', tool: 'shell' });
    fire({ type: 'permissionSettled', requestId: 'p2', decision: 'allowOnce' });
    assert.deepEqual(manager.snapshot('ses_a').waitingFor, { kind: 'question' }, 'back to the question still open');
    fire({ type: 'questionSettled', requestId: 'q1', action: 'accept' });
    assert.equal(manager.snapshot('ses_a').activity, 'working');
    fire({ type: 'question', requestId: 'history:c1', message: 'Questions', schema: SCHEMA, settled: 'accept', answer: { q0: 'Red' } });
    assert.equal(manager.snapshot('ses_a').activity, 'working', 'a question that comes settled does not make the conversation wait');
    const before = manager.snapshot('ses_a').lastActiveAt;
    fire({ type: 'commands', commands: [] });
    assert.equal(manager.snapshot('ses_a').lastActiveAt, before, 'a command list is no activity');
  });
});

test('while a reply streams, the code block it is still writing stays plain until the block is closed or the turn ends', () => {
  const P = require('../../media/chat.js');
  const fs = require('fs');
  assert.equal(P.openFence('text\n```js\nlet a'), true);
  assert.equal(P.openFence('```js\nlet a\n```'), false);
  assert.equal(P.openFence('```js\nlet a\n```\nmore\n~~~\nx'), true, 'a second block, fenced with tildes');
  assert.equal(P.openFence('````\n```\nstill code'), true, 'a shorter fence does not close a longer one');
  assert.equal(P.openFence('~~~\n```\n~~~'), false, 'a fence of backticks does not close one of tildes');
  assert.equal(P.openFence('```js\nx\n``` not a close'), true, 'a closing fence has nothing after it');
  assert.equal(P.openFence('inline ```code``` here'), false);
  assert.equal(P.openFence('    ```\nindented code'), false, 'four spaces make an indented block, not a fence');
  assert.equal(P.openFence('``` a`b\nnot a fence'), false, 'a backtick fence has no backtick after its mark');
  const HLJS = path.join(ROOT, 'node_modules', '@highlightjs', 'cdn-assets', 'highlight.min.js');
  if (fs.existsSync(HLJS)) {
    const hljs = require(HLJS);
    const md = require(path.join(ROOT, 'node_modules', 'markdown-it'))({ html: false, highlight: (s, l) => P.highlightCode(hljs, s, l) });
    const open = '```js\nlet a = 1;\n```\n\n```js\nlet b = 2;';
    const streaming = P.markdownHtml(md, open, true);
    assert.equal((streaming.match(/hljs-keyword/g) || []).length, 1, 'the closed block is coloured, the open one is not');
    assert.match(streaming, /<pre><code>let b = 2;\n?<\/code><\/pre>/);
    assert.equal((P.markdownHtml(md, open, false).match(/hljs-keyword/g) || []).length, 2, 'drawn after the turn, both blocks are coloured');
    assert.equal(P.markdownHtml(md, `${open}\n\`\`\``, true), md.render(`${open}\n\`\`\``), 'once closed it is drawn as before');
  }
  const PAGE = fs.readFileSync(path.join(ROOT, 'media', 'chat.js'), 'utf8');
  assert.match(PAGE, /if \(streaming\(entry\)\) pace\.schedule\(entry\);\n\s*else scheduleRender\(entry\);/, 'only the reply being written is paced');
  assert.match(PAGE, /if \(h\.status === 'idle'\) turnEnded\(\);/);
});

test('a streaming reply is redrawn with its latest text, less often the longer a drawing takes, and at once when the turn ends', () => {
  const P = require('../../media/chat.js');
  let now = 0;
  let cost = 10;
  const drawn = [];
  const timers = new Map();
  let seq = 0;
  const pace = P.pacer({
    draw: (k) => { drawn.push(`${now}:${k.text}`); now += cost; },
    now: () => now,
    setTimeout: (fn, ms) => { timers.set(++seq, { fn, at: now + ms }); return seq; },
    clearTimeout: (id) => { timers.delete(id); },
  });
  /* Runs the timers due by `to` in order, moving the clock to each. */
  const until = (to) => {
    const next = () => [...timers].sort((a, b) => a[1].at - b[1].at)[0];
    for (let n = next(); n && n[1].at <= to; n = next()) {
      timers.delete(n[0]);
      now = Math.max(now, n[1].at);
      n[1].fn();
    }
    now = Math.max(now, to);
  };
  const reply = { text: 'a' };
  pace.schedule(reply);
  until(0);
  assert.deepEqual(drawn, ['0:a'], 'the first text at once');
  for (const t of [12, 20, 30, 40]) { until(t); reply.text += 'b'; pace.schedule(reply); }
  until(49);
  assert.deepEqual(drawn, ['0:a'], 'a drawing that took 10 ms is not done again until 40 ms after it ended');
  until(50);
  assert.deepEqual(drawn, ['0:a', '50:abbbb'], 'then once, with the text it has by then');
  until(65);
  reply.text += 'c';
  pace.schedule(reply);
  assert.equal(pace.waiting, 1);
  pace.flush();
  assert.deepEqual(drawn.slice(2), ['65:abbbbc'], 'flush() at the end of the turn draws the waiting text at once');
  until(1000);
  assert.deepEqual([drawn.length, pace.waiting], [3, 0], 'and nothing after it');
  cost = 1;
  const quick = { text: 'q' };
  pace.schedule(quick);
  until(1000);
  until(1002);
  quick.text = 'qq';
  pace.schedule(quick);
  until(1016);
  assert.deepEqual(drawn.slice(3), ['1000:q'], 'even after a cheap drawing, the next comes no sooner than 16 ms later');
  until(1017);
  assert.deepEqual(drawn.slice(3), ['1000:q', '1017:qq']);
  quick.text = 'qqq';
  pace.schedule(quick);
  pace.clear();
  until(5000);
  assert.equal(drawn.length, 5, 'clear() drops the drawing that was waiting');
});

test("a subagent's steps that an event does not touch stay the same objects, and the page keeps their rows", () => {
  const P = require('../../media/chat.js');
  let s = begin();
  s = vm.reduce(s, { type: 'toolCall', id: 'call_sub', name: 'subagent', input: {}, at: 11 });
  const sub = (event) => ({ type: 'subagent', childId: 'ses_c', title: 'Look', status: 'running', toolId: 'call_sub', event });
  const steps = () => s.items.find((i) => i.kind === 'tool').child.entries;
  s = vm.reduce(s, sub({ type: 'toolCall', id: 'k1', name: 'read', input: { path: 'a' } }), 12);
  s = vm.reduce(s, sub({ type: 'text', delta: 'Found' }), 13);
  const before = steps();
  s = vm.reduce(s, sub({ type: 'text', delta: ' it.' }), 14);
  const after = steps();
  assert.equal(after[0], before[0], 'the tool call stays the same object after text is added');
  assert.notEqual(after[1], before[1]);
  s = vm.reduce(s, sub({ type: 'toolResult', id: 'k1', content: 'x' }), 15);
  const done = steps();
  assert.deepEqual([done[1] === after[1], done[0].state], [true, 'done']);
  /* The page receives the state as copies, so keptSteps compares steps by their contents. */
  const was = JSON.parse(JSON.stringify({ dropped: 0, entries: after }));
  assert.deepEqual(P.keptSteps(was, JSON.parse(JSON.stringify({ dropped: 0, entries: done }))), [-1, 1]);
  assert.deepEqual(P.keptSteps(was, { dropped: 0, entries: was.entries.map((e) => ({ ...e })) }), [0, 1]);
  assert.deepEqual(P.keptSteps(was, { dropped: 1, entries: [{ ...was.entries[1] }, { kind: 'text', text: 'new' }] }), [1, -1], 'a step that fell off the front moves the rest up');
  assert.deepEqual(P.keptSteps(null, { entries: done }), [-1, -1]);
  assert.deepEqual(P.keptSteps(was, { dropped: 0, entries: [{ kind: 'reasoning', text: was.entries[0].text }] }), [-1], 'another kind is another step');
});
