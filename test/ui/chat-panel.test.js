// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { ChatPanel, DIFF_SCHEME, OPEN_DIFFS_KEY } = require('../../src/ui/chat-panel');
const { createFakeVscode, createFakePanel, Uri } = require('./fake-vscode');
const { createFakeConversation, demoTurns } = require('./fake-conversation');

const ROOT = path.join(__dirname, '..', '..');
const MODELS = [
  { id: 'us.xai.grok-4.7', name: 'Grok 4.7', vendor: 'xAI', contextWindow: 200000 },
  { id: 'deepseek.v3.2', name: 'DeepSeek V3.2', vendor: 'DeepSeek', contextWindow: 128000 },
];
const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms));
async function until(ok, ms = 5000, what = 'the expected state') {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`gave up waiting for ${what}`);
    await settle(5);
  }
}

function setup(opts = {}) {
  const vscode = createFakeVscode(opts.answers);
  const panel = createFakePanel();
  const conversation = createFakeConversation({ turns: opts.turns || demoTurns() });
  const responses = [];
  const chat = new ChatPanel({
    vscode,
    panel,
    extensionUri: Uri.file(ROOT),
    conversation,
    listModels: opts.listModels || (async () => MODELS),
    respond: (id, decision) => {
      responses.push([id, decision]);
      conversation.respond(id, decision);
    },
    model: MODELS[0],
    history: opts.history,
    beforeSend: opts.beforeSend,
  });
  return { vscode, panel, conversation, chat, responses };
}

test('sets the webview up with the extension\'s scripts and one inline script with a nonce, and allows inline styles for the plan bar fragment', () => {
  const { panel, chat } = setup();
  /* Every panel shares one diff provider; a panel left open here would keep it registered with this test's vscode. */
  try {
    const { options, html } = panel.webview;
    assert.equal(options.enableScripts, true);
    assert.equal(options.retainContextWhenHidden, undefined);
    const roots = options.localResourceRoots.map((u) => u.path);
    /* Uri.joinPath uses '/' on every system. */
    assert.deepEqual(roots, [path.posix.join(ROOT, 'media'), path.posix.join(ROOT, 'node_modules/markdown-it/dist/browser'),
      path.posix.join(ROOT, 'node_modules/@vscode/codicons/dist'), path.posix.join(ROOT, 'node_modules/@highlightjs/cdn-assets')]);
    assert.match(html, /codicons\/dist\/codicon\.css">\n<link rel="stylesheet" href="[^"]*media\/chat\.css/, 'the icon font loads before the page style');
    /* Drawn before chat.css applies, an svg without its own size fills the page and a shape without its own fill is black. */
    const svgs = html.match(/<svg[^>]*>/g) || [];
    assert.ok(svgs.length >= 2, 'the ring and the empty page\'s mark');
    for (const t of svgs) assert.match(t, /\swidth="\d+" height="\d+"/, t);
    for (const t of html.match(/<(circle|path|rect)\b[^>]*>/g) || []) assert.match(t, /\sfill="/, t);
    const csp = /Content-Security-Policy" content="default-src 'none'; img-src https:\/\/fake\.webview data:; style-src https:\/\/fake\.webview 'unsafe-inline'; font-src https:\/\/fake\.webview; script-src https:\/\/fake\.webview 'nonce-([A-Za-z0-9+/=]{24})';"/.exec(html);
    assert.ok(csp, 'scripts from the extension, and an inline one only with the nonce');
    assert.match(html, /media\/plan-bar\.js"><\/script>\n<script src="[^"]*media\/chat\.js/, 'the fragment loads before the page script');
    assert.match(html, /markdown-it\.umd\.min\.js/, 'the markdown library is installed and loaded');
    assert.match(html, /media\/chat\.js/);
    const inline = html.match(/<script(?! src=)[^>]*>/g) || [];
    assert.deepEqual(inline, [`<script nonce="${csp[1]}">`], 'one inline script, the one that watches for scripts that do not arrive');
    assert.ok(html.indexOf(inline[0]) < html.indexOf('<link rel="stylesheet"'), 'it is in place before anything else loads');
    assert.doesNotMatch(html, /style="/, 'no inline style');
  } finally { chat.dispose(); }
});

test('the page gets the whole view when it loads, then only what changed', async () => {
  const { panel, conversation, chat } = setup();
  panel.fromPage({ type: 'ready' });
  await settle();
  const reset = panel.posted.find((m) => m.type === 'reset');
  assert.deepEqual(reset.items, []);
  assert.equal(reset.head.model.id, 'us.xai.grok-4.7');
  assert.equal(typeof reset.now, 'number');
  const models = panel.posted.find((m) => m.type === 'models');
  assert.deepEqual(models.models.map((m) => m.id), MODELS.map((m) => m.id));
  assert.equal(models.current, 'us.xai.grok-4.7');

  try {
    panel.posted.length = 0;
    panel.fromPage({ type: 'send', text: 'fix the test' });
    const lastUpdate = () => panel.posted.filter((m) => m.type === 'update').pop();
    await until(() => { const u = lastUpdate(); return u && u.head.status === 'waiting'; }, 5000, 'an update that says the turn stopped at its permission request');
    assert.deepEqual(conversation.sent, ['fix the test']);
    const updates = panel.posted.filter((m) => m.type === 'update');
    assert.ok(updates.length < conversation.events.length, 'events are coalesced into fewer posts');
    const ids = updates.flatMap((u) => u.items.map((i) => i.id));
    assert.ok(ids.includes('i1'));
    assert.equal(lastUpdate().head.status, 'waiting', 'the demo turn stops at its permission request');
  } finally { chat.dispose(); }
});

test('permission answers, diffs, queueing and stop reach the right place', async () => {
  const { vscode, panel, conversation, chat, responses } = setup();
  /* Dispose of the panel even when a check fails, or the shared diff provider stays with this test's vscode. */
  try {
    panel.fromPage({ type: 'ready' });
    panel.fromPage({ type: 'send', text: 'go' });
    await until(() => chat.state.status === 'waiting', 5000, 'the turn to reach its permission request');

    panel.fromPage({ type: 'viewDiff', requestId: 'perm-1' });
    await until(() => vscode.rec.commands.some((c) => c[0] === 'vscode.diff'), 5000, 'the diff to open');
    const [cmd, left, right, title] = vscode.rec.commands.find((c) => c[0] === 'vscode.diff');
    assert.equal(cmd, 'vscode.diff');
    /* The request is open, so its diff's title bar gets the buttons: the diff's right-hand path goes into the context key that shows them. */
    assert.deepEqual(vscode.rec.commands.filter((c) => c[0] === 'setContext').pop(), ['setContext', OPEN_DIFFS_KEY, ['/perm-1/after/sum.js']]);
    assert.equal(left.scheme, DIFF_SCHEME);
    assert.equal(left.path, '/perm-1/before/sum.js');
    assert.equal(right.path, '/perm-1/after/sum.js');
    assert.equal(title, 'sum.js (proposed change)');
    const provider = vscode.rec.providers.get(DIFF_SCHEME);
    assert.equal(provider.provideTextDocumentContent(left), 'module.exports = (a, b) => a - b;\n');
    assert.equal(provider.provideTextDocumentContent(right), 'module.exports = (a, b) => a + b;\n');

    panel.fromPage({ type: 'send', text: 'and add a test' });
    await until(() => chat.state.queued.length > 0, 5000, 'the message to be queued');
    assert.deepEqual(chat.state.queued.map((q) => q.text), ['and add a test']);

    panel.fromPage({ type: 'permission', requestId: 'perm-1', decision: 'bogus' });
    panel.fromPage({ type: 'permission', requestId: 'perm-1', decision: 'allowOnce' });
    await until(() => responses.length > 0, 5000, 'the conversation to get the permission answer');
    assert.deepEqual(responses, [['perm-1', 'allowOnce']]);
    await conversation.idle();
    await until(() => chat.state.status === 'idle', 5000, 'the panel to show the turn ended');
    assert.deepEqual(chat.state.queued, [], 'the queued message left the queue when its turn began');
    assert.equal(conversation.sent.length, 2);

    conversation.send('one more');
    panel.fromPage({ type: 'abort' });
    await conversation.idle();
    assert.equal(conversation.aborts, 1);
  } finally { chat.dispose(); }
});

test('model choice, copy and links', async () => {
  const { vscode, panel, conversation, chat } = setup();
  panel.fromPage({ type: 'ready' });
  await settle();
  panel.fromPage({ type: 'setModel', id: 'deepseek.v3.2' });
  panel.fromPage({ type: 'setModel', id: 'not.listed' });
  await settle();
  assert.deepEqual(conversation.models.map((m) => m.id), ['deepseek.v3.2']);
  assert.equal(chat.state.model.contextWindow, 128000);

  panel.fromPage({ type: 'copy', text: 'npm test' });
  panel.fromPage({ type: 'openLink', href: 'https://example.com/a' });
  panel.fromPage({ type: 'openLink', href: 'command:workbench.action.reloadWindow' });
  await settle(5);
  assert.equal(vscode.rec.clipboard, 'npm test');
  assert.deepEqual(vscode.rec.opened, ['https://example.com/a']);
  chat.dispose();
});

test('a failed model list shows its error and can be retried', async () => {
  let calls = 0;
  const { panel, chat } = setup({
    listModels: async () => {
      calls++;
      if (calls === 1) throw new Error('AccessDeniedException: bedrock:ListFoundationModels');
      return MODELS;
    },
  });
  panel.fromPage({ type: 'ready' });
  await settle();
  const first = panel.posted.filter((m) => m.type === 'models').pop();
  assert.match(first.error, /AccessDenied/);
  panel.fromPage({ type: 'reloadModels' });
  await settle();
  const second = panel.posted.filter((m) => m.type === 'models').pop();
  assert.equal(second.error, '');
  assert.equal(second.models.length, 2);
  chat.dispose();
});

test('a hidden tab gets no updates until it is shown, then only what changed; a page that loads gets the whole view', async () => {
  const { panel, conversation, chat } = setup({ turns: [[{ type: 'text', delta: 'hello' }]] });
  panel.fromPage({ type: 'ready' });
  await settle();
  panel.hide();
  panel.posted.length = 0;
  conversation.send('hi');
  await conversation.idle();
  await settle();
  assert.deepEqual(panel.posted, []);
  panel.show();
  await settle();
  assert.equal(panel.posted.some((m) => m.type === 'reset'), false, 'the page is not sent the whole view again');
  const shown = panel.posted.filter((m) => m.type === 'update').flatMap((m) => m.items.map((i) => i.kind));
  assert.deepEqual(shown, ['user', 'text', 'figures']);
  panel.posted.length = 0;
  panel.fromPage({ type: 'ready' });
  await settle();
  const reset = panel.posted.find((m) => m.type === 'reset');
  assert.deepEqual(reset.items.map((i) => i.kind), ['user', 'text', 'figures']);
  chat.dispose();
});

test('beforeSend runs before the message is sent, and an error in it does not stop the message', async () => {
  const order = [];
  let fail = false;
  const { panel, conversation, chat } = setup({ turns: [[{ type: 'text', delta: 'one' }], [{ type: 'text', delta: 'two' }]],
    beforeSend: async () => { order.push('saved'); if (fail) throw new Error('read-only'); } });
  const send = conversation.send.bind(conversation);
  conversation.send = (...a) => { order.push('sent'); return send(...a); };
  panel.fromPage({ type: 'send', text: 'first' });
  await conversation.idle();
  await settle();
  fail = true;
  panel.fromPage({ type: 'send', text: 'second' });
  await conversation.idle();
  await settle();
  assert.deepStrictEqual(order, ['saved', 'sent', 'saved', 'sent']);
  chat.dispose();
});

test('the ring is 16 by 16 with unfilled circles before chat.css applies', () => {
  const { panel, chat } = setup();
  try {
    const ring = /<span id="ring"[^>]*>([\s\S]*?)<\/span>/.exec(panel.webview.html)[1];
    assert.match(ring, /<svg [^>]*width="16" height="16"/);
    const circles = ring.match(/<circle [^>]*>/g);
    assert.equal(circles.length, 2);
    for (const c of circles) assert.match(c, /fill="none"/);
  } finally { chat.dispose(); }
});

test('history loads into the first view; disposing releases the diff provider and the listener', async () => {
  const history = [
    { kind: 'meta', format: 1, id: 's', cwd: '/w', createdAt: 1, providerId: 'bedrock', modelId: 'deepseek.v3.2' },
    { kind: 'message', at: 10, message: { role: 'user', content: [{ type: 'text', text: 'earlier' }] } },
    { kind: 'message', at: 20, message: { role: 'assistant', content: [{ type: 'text', text: 'reply' }] } },
  ];
  const { vscode, panel, conversation, chat } = setup({ history });
  assert.deepEqual(chat.state.items.map((i) => i.kind), ['user', 'text', 'figures']);
  assert.equal(chat.state.model.id, 'us.xai.grok-4.7', 'the model passed in wins over the one in the file');
  const second = new ChatPanel({
    vscode, panel: createFakePanel(), extensionUri: Uri.file(ROOT), conversation: createFakeConversation(),
    listModels: async () => [], respond: () => {},
  });
  assert.equal(vscode.rec.providers.size, 1, 'one provider serves every panel');
  panel.dispose();
  assert.equal(vscode.rec.providers.size, 1);
  second.dispose();
  assert.equal(vscode.rec.providers.size, 0);
  conversation.emit({ type: 'text', delta: 'late' });
  assert.equal(chat.state.items.length, 3, 'a disposed panel ignores events');
});

test('onDidChangeState hears status and title changes, not every delta', async () => {
  const vscode = createFakeVscode();
  const conversation = createFakeConversation({ turns: [[{ type: 'title', title: 'Greeting' }, ...'hello'.split('').map((d) => ({ type: 'text', delta: d }))]] });
  const heard = [];
  const chat = new ChatPanel({
    vscode, panel: createFakePanel(), extensionUri: Uri.file(ROOT), conversation,
    listModels: async () => [], respond: () => {}, onDidChangeState: (h) => heard.push(`${h.status}:${h.title}`),
  });
  await conversation.send('hi');
  await conversation.idle();
  assert.deepEqual(heard, ['working:', 'working:Greeting', 'idle:Greeting']);
  chat.dispose();
});

test("a subagent's progress alone is posted at most every 200 ms, with its last change; any other change goes within a frame", (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const vscode = createFakeVscode();
  const panel = createFakePanel();
  const listeners = new Set();
  const conversation = { id: 'ses_paced', on(fn) { listeners.add(fn); return () => listeners.delete(fn); }, send() {}, abort() {}, setModel: async () => {}, setOption: async () => {} };
  const fire = (ev) => { for (const fn of [...listeners]) fn(ev); };
  const chat = new ChatPanel({ vscode, panel, extensionUri: Uri.file(ROOT), conversation, listModels: async () => MODELS, respond() {}, model: MODELS[0] });
  t.after(() => chat.dispose());
  panel.fromPage({ type: 'ready' });
  const updates = () => panel.posted.filter((m) => m.type === 'update');
  fire({ type: 'turnStart', turnId: 't1', at: 1 });
  fire({ type: 'toolCall', id: 'call_sub', name: 'task', input: { prompt: 'look' }, at: 2 });
  t.mock.timers.tick(16);
  const n = updates().length;
  assert.ok(n >= 1, 'the call goes within a frame');
  const step = (k) => fire({ type: 'subagent', childId: 'ses_c', title: 'Look', status: 'running', toolId: 'call_sub', event: { type: 'text', delta: String(k) } });
  for (let k = 0; k < 10; k++) { step(k); t.mock.timers.tick(15); }
  assert.equal(updates().length, n, 'not within 200 ms of the first step');
  t.mock.timers.tick(50);
  assert.equal(updates().length, n + 1, 'then once');
  assert.equal(updates().pop().items.find((i) => i.kind === 'tool').child.last, '0123456789', 'with every step so far');
  step(10);
  t.mock.timers.tick(10);
  fire({ type: 'text', delta: 'Still looking.' });
  t.mock.timers.tick(16);
  assert.equal(updates().length, n + 2, 'a reply goes within a frame, and takes the waiting step with it');
  assert.deepEqual(updates().pop().items.map((i) => i.kind).sort(), ['text', 'tool']);
  t.mock.timers.tick(1000);
  assert.equal(updates().length, n + 2, 'and nothing waits after it');
});
