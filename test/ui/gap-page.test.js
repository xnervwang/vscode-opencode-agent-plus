// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Tests for the chat page's coloured code blocks, an edit's change and a todo list in their tool rows, links to the files a reply
 * names, Focus view and the pinned prompt: the logic that runs without the page (media/chat.js's ChatPage), the view
 * model, and what the panel checks and opens, and the messages it sends the page.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('../../src/ui/view-model');
const P = require('../../media/chat.js');
const { ChatPanel } = require('../../src/ui/chat-panel');
const { PAGE_ONLY } = require('../../build/pack-vsix');
const { createFakeVscode, createFakePanel, Uri } = require('./fake-vscode');
const { createFakeConversation } = require('./fake-conversation');

const ROOT = path.join(__dirname, '..', '..');
const PAGE = fs.readFileSync(path.join(ROOT, 'media', 'chat.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'media', 'chat.css'), 'utf8');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const HLJS = path.join(ROOT, 'node_modules', '@highlightjs', 'cdn-assets', 'highlight.min.js');
const NO_MODULES = !fs.existsSync(HLJS) ? 'no node_modules' : false;
const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms));

/* A panel over a fake conversation, with `opts.view`, workspace folders `opts.folders` and VS Code's Range and ViewColumn. */
function setup(opts = {}) {
  const vscode = createFakeVscode();
  vscode.workspace.workspaceFolders = (opts.folders || []).map((f) => ({ uri: Uri.file(f) }));
  vscode.Range = class { constructor(a, b, c, d) { Object.assign(this, { startLine: a, startCharacter: b, endLine: c, endCharacter: d }); } };
  vscode.ViewColumn = { Active: -1, Beside: -2 };
  const panel = createFakePanel();
  const conversation = createFakeConversation({ turns: [] });
  if (opts.cwd) conversation.cwd = opts.cwd;
  const chat = new ChatPanel({ vscode, panel, extensionUri: Uri.file(ROOT), conversation, listModels: async () => [], respond: () => {}, view: opts.view,
    foldLines: opts.foldLines });
  return { vscode, panel, chat, conversation };
}

test('a code block that names a language is coloured with highlight.js; one without, or in a language it does not know, stays plain', { skip: NO_MODULES }, () => {
  const hljs = require(HLJS);
  const js = P.highlightCode(hljs, 'const x = 1; // one\nfunction f(a) { return "s" + a; }', 'js');
  assert.match(js, /<span class="hljs-keyword">const<\/span>/);
  assert.match(js, /<span class="hljs-comment">\/\/ one<\/span>/);
  assert.match(js, /<span class="hljs-string">&quot;s&quot;<\/span>/);
  assert.match(P.highlightCode(hljs, 'def f(x):\n    return x + 1\n', 'Python'), /<span class="hljs-keyword">def<\/span>/, 'the language name in any case');
  assert.match(P.highlightCode(hljs, 'ls -la', 'sh title="x"'), /hljs-built_in|hljs-keyword|ls/, 'an alias, and the info string after the first word ignored');
  for (const lang of ['', undefined, 'no-such-language']) assert.equal(P.highlightCode(hljs, 'x = 1', lang), '', String(lang));
  assert.equal(P.highlightCode(hljs, 'x'.repeat(P.HIGHLIGHT_MAX + 1), 'js'), '', 'a block that long stays plain');
  assert.equal(P.highlightCode(null, 'x = 1', 'js'), '', 'without the library');
  assert.equal(P.highlightCode(hljs, '<b>&', 'js').includes('<b>'), false, 'HTML in the code is escaped');
  /* With the page's highlight option, markdown-it puts the coloured HTML inside its usual pre and code. */
  const md = require(path.join(ROOT, 'node_modules', 'markdown-it'))({ html: false, highlight: (s, l) => P.highlightCode(hljs, s, l) });
  const html = md.render('```js\nlet a = 2;\n```\n\n```\nlet a = 2;\n```\n');
  assert.match(html, /<pre><code class="language-js"><span class="hljs-keyword">let<\/span> a = <span class="hljs-number">2<\/span>;/);
  assert.match(html, /<pre><code>let a = 2;\n<\/code><\/pre>/, 'no language, no colour');
});

test('the page loads highlight.js before its own script, and colours its classes with the theme\'s variables', () => {
  const { panel, chat } = setup();
  try {
    assert.match(panel.webview.html, /cdn-assets\/highlight\.min\.js"><\/script>\n<script src="[^"]*media\/kit\.js/);
    assert.match(PAGE, /window\.markdownit\(\{ html: false, linkify: true, breaks: true, highlight: codeHtml \}\)/);
    for (const [cls, v] of [['keyword', 'debugTokenExpression-boolean'], ['string', 'debugTokenExpression-string'], ['number', 'debugTokenExpression-number'],
      ['title', 'symbolIcon-functionForeground'], ['type', 'symbolIcon-classForeground'], ['variable', 'symbolIcon-variableForeground'], ['comment', 'charts-green']]) {
      assert.match(CSS, new RegExp(`\\.hljs-${cls}\\b[^{]*\\{[^}]*--vscode-${v}`), cls);
    }
  } finally { panel.dispose(); }
  assert.deepEqual(PAGE_ONLY['@highlightjs/cdn-assets'], ['package.json', 'LICENSE', 'highlight.min.js'], 'only the browser build and its licence are packed');
  assert.equal(PKG.dependencies['@highlightjs/cdn-assets'], '11.12.0');
  const notices = fs.readFileSync(path.join(ROOT, 'ThirdPartyNotices.txt'), 'utf8');
  assert.match(notices, /highlight\.js 11\.12\.0[\s\S]*BSD 3-Clause/);
});

test('the caches of coloured code and of images drop their oldest entries when they hold too many entries or too many characters, but never the newest one', () => {
  const c = P.boundedCache(3, 20, (v) => v.length);
  c.set('a', '12345').set('b', '12345');
  assert.deepEqual([c.size, c.chars], [2, 12]);
  c.set('c', '1234567890');
  assert.deepEqual([c.has('a'), c.has('b'), c.has('c'), c.chars], [false, true, true, 17], 'the oldest goes once the characters pass the limit');
  c.set('d', 'x').set('e', 'y');
  assert.deepEqual([c.has('b'), c.size], [false, 3]);
  c.set('big', 'z'.repeat(50));
  assert.deepEqual([c.size, c.get('big').length], [1, 50], 'one entry over the limit on its own is kept');
  c.set('big', 'small');
  assert.equal(c.chars, 8, 'setting a key again counts only its new value');
  assert.match(PAGE, /const codeCache = P\.boundedCache\(120, /);
  assert.match(PAGE, /const imageCache = P\.boundedCache\(80, /);
});

test("a closed tool row gets its input and output once it is opened; a subagent's call shows them while closed", () => {
  assert.match(PAGE, /if \(item\.state === 'error' && \(!prev \|\| prev\.state !== 'error'\)\) setOpen\(entry, true\);[\s\S]{0,200}if \(entry\.open \|\| prompt != null\) \{\n\s*setText\(entry, 'inShown', entry\.inPre, prompt != null \? prompt : shownInput\(entry, item\.input\)\);\n\s*setText\(entry, 'outShown', entry\.outPre, result\);/,
    'after a failed call has opened its row');
  assert.match(PAGE, /if \(entry && entry\.head === toolHead && !entry\.el\.classList\.contains\('asking'\)\) \{ setOpen\(entry, !entry\.open\); fill\(entry, entry\.item\); \}/, 'opening a row draws it again');
  assert.match(CSS, /\.tool\.open > \.tool-body \{/, 'a closed row hides its body');
});

test('a page drawn again from scratch folds its long messages after one layout, measuring them all before folding any; the figures find their row by turn', () => {
  assert.match(PAGE, /if \(!resetting\) paintFold\(entry\);/, 'not one message at a time while the log is drawn');
  assert.match(PAGE, /resetting = true;\n\s*try \{ for \(const item of m\.items \|\| \[\]\) upsert\(item\); \} finally \{ resetting = false; \}/);
  assert.match(PAGE, /new ResizeObserver\(\(list\) => paintFolds\(list\.map\(\(r\) => foldOf\.get\(r\.target\)\)\.filter\(Boolean\)\)\)/, 'once laid out');
  assert.match(PAGE, /const sizes = entries\.map\(measureFold\);\n\s*entries\.forEach\(\(e, i\) => \{ if \(sizes\[i\]\) applyFold\(e, sizes\[i\]\); \}\);/);
  assert.match(PAGE, /paintFolds\(ordered\.filter\(\(e\) => e\.clip\)\);/, 'a change of the setting folds them the same way');
  assert.match(PAGE, /const last = turnLast\.get\(item\.turn\);/);
});

test('a conversation drawn again from scratch is scrolled to its end once, then the rows above are added one slice per frame', () => {
  const reset = /if \(m\.type === 'reset'\) \{([\s\S]*?)\} else if \(m\.type === 'update'\)/.exec(PAGE)[1];
  assert.equal((reset.match(/scrollEnd\(\)/g) || []).length, 1, 'one scroll while the message is handled');
  assert.match(reset, /stick = true;\n\s*showStaged\(performance\.now\(\) \+ SLICE_MS\);\n\s*scrollEnd\(\);\n\s*$/, 'after the first slice');
  assert.match(reset, /log\.replaceChildren\(\);\n\s*staged\.replaceChildren\(\);/);
  assert.match(PAGE, /if \(item\.kind !== 'figures'\) \(resetting \? staged : log\)\.appendChild\(entry\.el\);/, 'the rows are kept in staged, outside the page');
  assert.match(PAGE, /if \(!entry\.row\.parentElement\) \(resetting \? staged : log\)\.appendChild\(entry\.row\);/, 'and so are the rows of figures');
  const show = /function showStaged\(until, through\) \{([\s\S]*?)\n  \}/.exec(PAGE)[1];
  assert.doesNotMatch(show, /scrollEnd/, 'the caller scrolls');
  assert.match(show, /do \{\n\s*row = staged\.lastChild;\n\s*slice\.prepend\(row\);[\s\S]*?\} while \(row !== through && staged\.lastChild && \(until === undefined \|\| performance\.now\(\) < until\)\);/,
    "the latest first, stopping when the frame's time is up, at the row asked for, or when none are left");
  assert.match(show, /if \(e && toRender\.has\(e\)\) \{ drawEntry\(e\); toRender\.delete\(e\); \}/, "a row's reply is drawn before it is laid out");
  assert.match(show, /log\.prepend\(slice\);/, 'the slice goes in at once');
  assert.match(show, /if \(e && e\.clip\) folds\.push\(e\);[\s\S]*?log\.prepend\(slice\);[\s\S]*?paintFolds\(folds\);/,
    'its messages folded before the frame lays the log out, not by foldWatch after it');
  assert.match(show, /if \(!frame && \(staged\.lastChild \|\| toRender\.size\)\) frame = requestAnimationFrame\(drawFrame\);/, 'the rest the next frame');
  assert.match(PAGE, /function jumpTo\(entry\) \{\n\s*if \(!entry\) return;\n\s*if \(staged\.contains\(entry\.el\)\) \{\n\s*let row = entry\.el;\n\s*while \(row\.parentNode !== staged\) row = row\.parentNode;\n\s*showStaged\(undefined, row\);\n\s*\}\n\s*scrollLogTo\(entry\.el, false\);/,
    'a jump to a staged row moves the rows in only as far as that one, and a jump to a row in the log moves none');
  const step = /function stepTo\(dir\) \{([\s\S]*?)\n  \}/.exec(PAGE)[1];
  assert.doesNotMatch(step, /showStaged/, 'the previous or next message moves no rows of its own');
  assert.match(step, /e\.item\.kind === 'user' && !e\.el\.hidden && !staged\.contains\(e\.el\)\)/, 'it looks among the messages in the log');
  assert.match(step, /users\.filter\(\(e\) => off\(e\) < -4\)\.pop\(\) \|\| lastStagedUser\(\) \|\| users\[0\]/, 'a step back from the first of them goes to the last staged message');
  assert.match(PAGE, /function lastStagedUser\(\) \{\n\s*for \(let row = staged\.lastChild; row; row = row\.previousElementSibling\) \{/);
  assert.match(CSS, /#log \{[^}]*padding: 12px /, 'the log\'s top padding and a message\'s margin keep a jump to its first row off the top');
  assert.match(CSS, /\.msg\.user \{[^}]*margin: 18px /);
  assert.match(PAGE, /\$\('railTop'\)\.addEventListener\('click', \(\) => \{ showStaged\(\); log\.scrollTop = 0; \}\);/);
  const onScroll = /log\.addEventListener\('scroll', \(\) => \{\n\s*if \(stick && log\.scrollTop === endTop\) return;([\s\S]*?)\n  \}\);/.exec(PAGE)[1];
  assert.match(onScroll, /if \(log\.scrollTop === 0 && staged\.lastChild\) \{ showStaged\(\); log\.scrollTop = 0; \}/,
    'a log scrolled to its top while rows are staged shows them all and stays at the first message');
});

test('a frame spends SLICE_MS on the waiting replies in the log, the last first, then on staged rows, and scrolls once', () => {
  assert.match(PAGE, /function scheduleRender\(entry\) \{\n\s*toRender\.add\(entry\);\n\s*if \(!frame\) frame = requestAnimationFrame\(drawFrame\);\n\s*\}/);
  const draw = /function drawFrame\(\) \{([\s\S]*?)\n  \}/.exec(PAGE)[1];
  assert.match(draw, /const until = performance\.now\(\) \+ SLICE_MS;/, 'one budget for the frame');
  assert.match(draw, /let i = waiting\.length - 1;\n\s*for \(; i >= 0 && performance\.now\(\) < until; i--\) \{/, 'the last reply first');
  assert.match(draw, /if \(staged\.contains\(e\.el\)\) continue;/, "one in a staged row, a subagent's too, waits for its row");
  assert.match(draw, /if \(i < 0 && showStaged\(until\)\) drew = true;/, 'staged rows only once the shown replies are drawn');
  assert.equal((draw.match(/scrollEnd\(\)/g) || []).length, 1);
  assert.match(draw, /if \(drew && stick\) scrollEnd\(\);/, 'no scroll for a frame that drew nothing');
  assert.match(draw, /if \(!frame && \(staged\.lastChild \|\| toRender\.size\)\) frame = requestAnimationFrame\(drawFrame\);/);
});

test('an update lays the page out once: the log is scrolled back to its end a frame later, and the buttons of your messages and the times are written only when they change', () => {
  assert.match(PAGE, /m\.type === 'update'\) \{\n\s*const wasAtBottom = stick;\n\s*for \(const item of m\.items \|\| \[\]\) upsert\(item\);\n\s*if \(m\.head\) applyHead\(m\.head\);\n\s*if \(wasAtBottom\) scheduleEnd\(\);/);
  assert.match(PAGE, /endFrame = requestAnimationFrame\(\(\) => \{ endFrame = 0; if \(stick\) scrollEnd\(\); \}\);/, 'unless the user has scrolled away meanwhile');
  assert.match(PAGE, /if \(key === rewindKey\) return;\n\s*rewindKey = key;\n\s*for \(const entry of userEntries\) showRewind\(entry\);/);
  assert.doesNotMatch(PAGE, /for \(const entry of nodes\.values\(\)\) showRewind\(entry\);/);
  assert.match(PAGE, /put\(target, shown \|\| stamp\(item\.at\)\);/);
  assert.match(PAGE, /stampIn\(entry\.time, item, item\.doneAt \? `\$\{stamp\(item\.at\)\}→\$\{clock\(item\.doneAt\)\}` : ''\);/, "a call's start and end times in one write");
});

test('a path that turns out to be a file is linked without drawing the reply again; the reply is redrawn only to remove the link to a file that is gone', () => {
  assert.equal(P.fileTurn(undefined, true), 'linked', 'the first answer says it is a file');
  assert.equal(P.fileTurn({ ok: false }, true), 'linked', 'a file written since');
  assert.equal(P.fileTurn({ ok: true }, false), 'unlinked', 'a file deleted since');
  assert.equal(P.fileTurn(undefined, false), '', 'never linked, nothing to take away');
  assert.equal(P.fileTurn({ ok: false }, false), '');
  assert.equal(P.fileTurn({ ok: true }, true), '');
  assert.match(PAGE, /else if \(gone\) scheduleRender\(e\);\n[^\n]*\n\s*else if \(e\.rendered === e\.text\) \{ filesSeen = e\.paths; linkFiles\(e\.body\); filesSeen = null; \}/);
});

test('the message box grows with its text by its style alone; a key saves the draft a moment later, and hiding the page saves it at once', () => {
  assert.match(CSS, /#input \{[^}]*field-sizing: content;\s*min-height: 40px;\s*max-height: 200px;/);
  assert.doesNotMatch(PAGE, /autosize|input\.style\.height/, 'no measuring of the box on every key');
  assert.match(PAGE, /input\.addEventListener\('input', \(\) => \{\n\s*saveDraftSoon\(\);/);
  assert.match(PAGE, /draftTimer = setTimeout\(saveDraft, 300\);/);
  assert.match(PAGE, /addEventListener\('visibilitychange', \(\) => \{ if \(document\.hidden\) draftNow\(\); \}\);/);
  assert.match(PAGE, /function submit\(\) \{[\s\S]*?input\.value = '';[\s\S]*?saveDraft\(\);/, 'sending clears the kept draft at once');
  assert.ok(Number(PKG.engines.vscode.replace(/^\D+/, '').split('.')[1]) >= 96, 'field-sizing needs Chromium 123, which VS Code has had since before 1.96');
});

test("an edit's change: its old and new strings line by line, unchanged runs folded, in snake_case and camelCase", () => {
  const before = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'].join('\n');
  const after = ['a', 'B', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'K', 'l'].join('\n');
  const c = vm.changeOf('edit', { filePath: '/w/a.js', oldString: before, newString: after });
  assert.equal(c.kind, 'edit');
  assert.equal(c.path, '/w/a.js');
  assert.deepEqual([c.added, c.removed, c.more], [3, 2, 0]);
  assert.deepEqual(c.rows.map((r) => (r.k === '~' ? `~${r.count}` : `${r.k}${r.t}`)), [' a', '-b', '+B', ' c', ' d', ' e', '~2', ' h', ' i', ' j', '-k', '+K', '+l']);
  assert.ok(c.rows.every((r) => r.o === undefined && r.n === undefined), 'a snippet has no line numbers of the file');
  const snake = vm.changeOf('edit_file', { path: 'sum.js', old_string: 'a - b', new_string: 'a + b' });
  assert.deepEqual(snake.rows, [{ k: '-', t: 'a - b' }, { k: '+', t: 'a + b' }]);
  const multi = vm.changeOf('multiedit', { filePath: 'm.js', edits: [{ oldString: 'x', newString: 'y' }, { old_string: 'p', new_string: 'q' }] });
  assert.deepEqual(multi.rows.map((r) => r.k), ['-', '+', '@', '-', '+']);
  assert.equal(vm.changeOf('bash', { command: 'ls' }), null);
  assert.equal(vm.changeOf('read', { filePath: 'x', content: 'y' }), null, 'content alone makes a change only for a write');
});

test("a write's content as added lines, and a patch's rows in both OpenCode's own format and unified diff form", () => {
  const w = vm.changeOf('write', { path: 'src/export.js', content: 'one\ntwo\n' });
  assert.deepEqual([w.kind, w.added, w.removed, w.rows.map((r) => r.k + r.t)], ['write', 2, 0, ['+one', '+two']]);
  const p = vm.changeOf('apply_patch', { patchText: '*** Begin Patch\n*** Update File: src/a.js\n@@ function f\n-old\n+new\n same\n*** End Patch' });
  let s = vm.reduce(vm.initialState(), { type: 'turnStart', turnId: 't' }, 1);
  s = vm.reduce(s, { type: 'toolCall', id: 'p', name: 'apply_patch', input: { patchText: '*** Begin Patch\n*** Update File: src/a.js\n-x\n+y\n*** End Patch' } }, 2);
  assert.deepEqual([s.items[0].summary, s.items[0].file], ['src/a.js', { path: 'src/a.js' }], "a patch's row names its file, not its first line");
  assert.equal(p.path, 'src/a.js');
  assert.deepEqual(p.rows.map((r) => r.k + r.t), ['fUpdate src/a.js', '@@@ function f', '-old', '+new', ' same']);
  const u = vm.changeOf('patch', { patch: 'diff --git a/x.sql b/x.sql\nindex 1..2\n--- a/x.sql\n+++ b/x.sql\n@@ -1,2 +1,2 @@\n--- a comment removed\n+-- a comment added\n select 1;\n\\ No newline at end of file' });
  assert.equal(u.path, 'x.sql');
  assert.deepEqual(u.rows.map((r) => r.k + r.t), ['fx.sql', '@@@ -1,2 +1,2 @@', '--- a comment removed', '+-- a comment added', ' select 1;'],
    'a removed line that starts with -- is not taken for a file header');
});

test('a long change shows its first rows and counts the rest; a long line is clipped', () => {
  const lines = Array.from({ length: 500 }, (_, i) => `line ${i}`).join('\n');
  const c = vm.changeOf('write', { path: 'big.txt', content: lines });
  assert.equal(c.added, 500, 'counted over the whole change');
  assert.equal(c.rows.length + c.more, 500);
  assert.ok(c.more > 300 && c.rows.length <= 200, `${c.rows.length} shown, ${c.more} more`);
  const wide = vm.changeOf('write', { path: 'w.txt', content: 'x'.repeat(5000) });
  assert.ok(wide.rows[0].t.length < 500 && wide.rows[0].t.endsWith('…'));
  /* Too many line pairs to compare: removed, then added, still counted right. */
  const a = Array.from({ length: 1000 }, (_, i) => `a${i}`).join('\n');
  const b = Array.from({ length: 1000 }, (_, i) => `b${i}`).join('\n');
  const big = vm.changeOf('edit', { filePath: 'x', oldString: a, newString: b });
  assert.deepEqual([big.added, big.removed], [1000, 1000]);
});

test("a permission request's whole file replaces its call's change, with line numbers and folded runs", () => {
  let s = vm.initialState();
  s = vm.reduce(s, { type: 'turnStart', turnId: 't1' }, 1);
  s = vm.reduce(s, { type: 'toolCall', id: 'c1', name: 'edit', input: { filePath: '/w/s.js', oldString: 'old', newString: 'new' } }, 2);
  const fromInput = s.items[0].change;
  assert.deepEqual(fromInput.rows, [{ k: '-', t: 'old' }, { k: '+', t: 'new' }]);
  const file = (mid) => `${'x\n'.repeat(20)}${mid}\n${'y\n'.repeat(20)}`;
  s = vm.reduce(s, { type: 'permission', requestId: 'p1', request: { kind: 'edit', tool: 'edit', path: '/w/s.js', diff: { path: '/w/s.js', before: file('old'), after: file('new') } } }, 3);
  const c = s.items[0].change;
  assert.notEqual(c, fromInput);
  assert.deepEqual(c.rows.map((r) => (r.k === '~' ? `~${r.count}` : `${r.k}${r.o || ''}/${r.n || ''}`)), ['~17', ' 18/18', ' 19/19', ' 20/20', '-21/', '+/21', ' 22/22', ' 23/23', ' 24/24', '~17']);
  assert.ok(s.items[1].request.hasDiff, 'the request keeps its View diff');
  assert.equal(s.diffs.p1.before, file('old'));
  /* A request for another tool, or one that comes after the call is done, leaves the row as it is. */
  let t = vm.reduce(vm.initialState(), { type: 'turnStart', turnId: 't' }, 1);
  t = vm.reduce(t, { type: 'toolCall', id: 'c', name: 'read', input: { filePath: 'r' } }, 2);
  t = vm.reduce(t, { type: 'permission', requestId: 'p', request: { tool: 'edit', path: 'r', diff: { path: 'r', before: 'a', after: 'b' } } }, 3);
  assert.equal(t.items[0].change, undefined);
});

test("a todowrite call carries its list for the row, a short summary, and the file of a read, edit or write call", () => {
  let s = vm.reduce(vm.initialState(), { type: 'turnStart', turnId: 't' }, 1);
  s = vm.reduce(s, { type: 'toolCall', id: 'td', name: 'todowrite', input: { todos: [
    { content: 'Read the exporter', status: 'completed' }, { content: 'Write the CSV export', status: 'in_progress' },
    { content: 'Run the tests', status: 'pending' }, { content: 'Ask about Excel', status: 'cancelled' }, { content: 'Odd', status: 'whatever' }, { content: '  ' }, null] } }, 2);
  const it = s.items[0];
  assert.deepEqual(it.todos, [{ content: 'Read the exporter', status: 'completed' }, { content: 'Write the CSV export', status: 'in_progress' },
    { content: 'Run the tests', status: 'pending' }, { content: 'Ask about Excel', status: 'cancelled' }, { content: 'Odd', status: 'pending' }]);
  assert.equal(it.summary, '5 items · 1 done');
  assert.equal(vm.todosOf('todoread', { todos: [{ content: 'x', status: 'pending' }] }), null);
  assert.equal(vm.todosOf('todowrite', { todos: [] }), null);
  assert.deepEqual(vm.fileOf({ filePath: '/w/a.js', offset: 40, limit: 10 }), { path: '/w/a.js', line: 40 });
  assert.deepEqual(vm.fileOf({ path: 'src/x.js' }), { path: 'src/x.js' });
  assert.deepEqual(vm.fileOf({ patchText: '' }, { path: 'p.js' }), { path: 'p.js' }, "a patch's first file");
  assert.equal(vm.fileOf({ command: 'ls' }), null);
  assert.equal(vm.fileOf({ path: 'a\nb' }), null);
});

test('the paths a reply names: relative, with a line or a line and column, absolute on either system; the full stop ending a sentence is not part of a path', () => {
  const t = 'See src/ui/view-model.js:120 and README.md. Then C:\\work\\a.ts:3:4, ./b.json#L9, /abs/dir/file.txt and lib/x.js:5-9.';
  assert.deepEqual(P.pathRefs(t).map((r) => [r.path, r.line || 0, r.col || 0, t.slice(r.index, r.index + r.length)]), [
    ['src/ui/view-model.js', 120, 0, 'src/ui/view-model.js:120'], ['README.md', 0, 0, 'README.md'], ['C:\\work\\a.ts', 3, 4, 'C:\\work\\a.ts:3:4'],
    ['./b.json', 9, 0, './b.json#L9'], ['/abs/dir/file.txt', 0, 0, '/abs/dir/file.txt'], ['lib/x.js', 5, 0, 'lib/x.js:5-9']]);
  for (const no of ['version 1.5', 'a web address https://example.com/a.js', 'just words here', '2026/11', 'x:12']) {
    assert.deepEqual(P.pathRefs(no).filter((r) => !/example\.com/.test(r.path)).map((r) => r.path).filter((p) => p !== 'example.com/a.js'), [], no);
  }
  assert.deepEqual(P.codePathRef(' src/sum.js:1 '), { index: 0, length: 12, path: 'src/sum.js', line: 1 });
  assert.equal(P.codePathRef('npm test'), null);
  assert.equal(P.codePathRef('see src/a.js'), null, 'inline code that is more than a path');
});

test('the panel says which paths are files: relative to a workspace folder or the conversation\'s folder, or absolute; never a folder or a relative path that climbs out with ..', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-files-'));
  const ws = path.join(root, 'ws');
  const own = path.join(root, 'own');
  fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
  fs.mkdirSync(own);
  fs.writeFileSync(path.join(ws, 'src', 'sum.js'), 'x\n');
  fs.writeFileSync(path.join(own, 'notes.txt'), 'n\n');
  fs.writeFileSync(path.join(root, 'outside.txt'), 'o\n');
  const { panel, chat } = setup({ folders: [ws], cwd: own });
  try {
    panel.fromPage({ type: 'ready' });
    panel.fromPage({ type: 'checkPaths', paths: ['src/sum.js', 'notes.txt', path.join(root, 'outside.txt'), '../outside.txt', 'src', 'missing.js', 'src/sum.js', 'a\nb', 7] });
    await settle(80);
    const got = panel.posted.filter((m) => m.type === 'paths').pop();
    assert.deepEqual(got.results, [{ path: 'src/sum.js', ok: true }, { path: 'notes.txt', ok: true }, { path: path.join(root, 'outside.txt'), ok: true },
      { path: '../outside.txt', ok: false }, { path: 'src', ok: false }, { path: 'missing.js', ok: false }], 'each once, bad ones dropped');
    panel.fromPage({ type: 'checkPaths', paths: Array.from({ length: 500 }, (_, i) => `f${i}.js`) });
    await settle(120);
    assert.equal(panel.posted.filter((m) => m.type === 'paths').pop().results.length, 200, 'at most 200 at a time');
    /* A file written just after it was found missing: the cached answer holds until the page asks with the path in
       `fresh`. */
    fs.writeFileSync(path.join(ws, 'missing.js'), 'now here\n');
    panel.fromPage({ type: 'checkPaths', paths: ['missing.js'] });
    await settle(60);
    assert.deepEqual(panel.posted.filter((m) => m.type === 'paths').pop().results, [{ path: 'missing.js', ok: false }], 'cached for a moment');
    panel.fromPage({ type: 'checkPaths', paths: ['missing.js'], fresh: ['missing.js'] });
    await settle(60);
    assert.deepEqual(panel.posted.filter((m) => m.type === 'paths').pop().results, [{ path: 'missing.js', ok: true }], 'fresh skips the cache');
  } finally { panel.dispose(); fs.rmSync(root, { recursive: true, force: true }); }
  void chat;
});

test('a click on a file link opens the file beside the chat at its line, after checking it again', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-open-'));
  fs.writeFileSync(path.join(root, 'a.js'), 'one\ntwo\n');
  const { panel, vscode } = setup({ folders: [root] });
  try {
    panel.fromPage({ type: 'ready' });
    panel.fromPage({ type: 'openFile', path: 'a.js', line: 2, col: 3 });
    await settle(60);
    const open = vscode.rec.commands.find((c) => c[0] === 'vscode.open');
    assert.ok(open, 'vscode.open was called');
    assert.equal(open[1].fsPath, path.join(root, 'a.js'));
    assert.deepEqual({ ...open[2], selection: { ...open[2].selection } }, { preview: true, viewColumn: -2, selection: { startLine: 1, startCharacter: 2, endLine: 1, endCharacter: 2 } });
    fs.rmSync(path.join(root, 'a.js'));
    panel.fromPage({ type: 'openFile', path: 'a.js', line: 1 });
    await settle(60);
    assert.equal(vscode.rec.commands.filter((c) => c[0] === 'vscode.open').length, 1, 'a file that no longer exists is not opened');
    assert.match(vscode.rec.errors.pop(), /a\.js is not there any more/);
    assert.deepEqual(panel.posted.filter((m) => m.type === 'paths').pop().results, [{ path: 'a.js', ok: false }], 'and the page drops its link');
  } finally { panel.dispose(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('the page links files only once the extension says so, asks in batches, and opens one on a click', () => {
  assert.match(PAGE, /setTimeout\(askFiles, 120\)/, 'paths are batched for a moment, then checked together');
  assert.match(PAGE, /linkConversations\(target\);\n\s*linkFiles\(target\);/, 'every rendered reply');
  assert.match(PAGE, /closest\('a, pre, code'\)/, 'code blocks and links stay as they are');
  assert.match(PAGE, /closest\('\.file-link'\)[\s\S]{0,200}type: 'openFile', path: file\.dataset\.path/);
  assert.match(PAGE, /getAttribute\('href'\) !== `http:\/\/\$\{text\}`/, 'a file name that markdown-it turned into a web link is handled as a file');
  assert.match(PAGE, /paintToolFile\(entry, !!prev && prev\.state === 'running' && item\.state !== 'running'\)/, 'the file of a call that has just ended is checked again');
  assert.match(PAGE, /type: 'checkPaths', paths, \.\.\.\(fresh\.length \? \{ fresh \} : \{\}\)/);
});

test('Focus view and the pinned prompt: their settings, the command and its key, and what the panel sends the page', async () => {
  const props = PKG.contributes.configuration.properties;
  assert.deepEqual([props['opencodeAgentPlus.focusView'].default, props['opencodeAgentPlus.pinPrompt'].default, props['opencodeAgentPlus.todoList'].default], [false, true, true]);
  assert.ok(PKG.contributes.commands.some((c) => c.command === 'opencodeAgentPlus.toggleFocusView'));
  const key = PKG.contributes.keybindings.find((k) => k.command === 'opencodeAgentPlus.toggleFocusView');
  assert.deepEqual(key, { command: 'opencodeAgentPlus.toggleFocusView', key: 'ctrl+alt+f', when: "activeCustomEditorId == 'opencodeAgentPlus.chat'" });
  const ext = fs.readFileSync(path.join(ROOT, 'extension.js'), 'utf8');
  assert.match(ext, /registerCommand\(`\$\{brand\.prefix\}\.toggleFocusView`/);
  assert.match(ext, /affectsConfiguration\(`\$\{brand\.prefix\}\.focusView`\)[\s\S]{0,120}for \(const c of chats\) c\.postView\(\)/);
  let focus = false;
  const set = [];
  const { panel } = setup({ view: { focus: () => focus, pin: () => false, setFocus: (on) => { set.push(on); focus = on; } } });
  try {
    panel.fromPage({ type: 'ready' });
    assert.deepEqual(panel.posted.filter((m) => m.type === 'view').map(({ now, ...m }) => m), [{ type: 'view', focus: false, pin: false, toggle: true }]);
    panel.fromPage({ type: 'setFocusView', on: true });
    await settle();
    assert.deepEqual(set, [true]);
  } finally { panel.dispose(); }
  const bare = setup();
  try {
    bare.panel.fromPage({ type: 'ready' });
    assert.deepEqual(bare.panel.posted.filter((m) => m.type === 'view').map(({ now, ...m }) => m), [{ type: 'view', focus: false, pin: true, toggle: false }], 'without the option: off, pinned, no button');
  } finally { bare.panel.dispose(); }
});

test('Focus view keeps your messages, the last text of each turn and what waits for you; it hides the rest', () => {
  const items = [
    { id: 'i1', kind: 'user', turn: 't1' }, { id: 'i2', kind: 'reasoning', turn: 't1' }, { id: 'i3', kind: 'text', turn: 't1' },
    { id: 'i4', kind: 'tool', turn: 't1' }, { id: 'i5', kind: 'permission', turn: 't1', decision: 'allowOnce' }, { id: 'i6', kind: 'text', turn: 't1' },
    { id: 'i7', kind: 'figures', turn: 't1' }, { id: 'i8', kind: 'user', turn: 't2' }, { id: 'i9', kind: 'subagent', turn: 't2' },
    { id: 'i10', kind: 'permission', turn: 't2', decision: null }, { id: 'i11', kind: 'question', turn: 't2', decision: null },
    { id: 'i12', kind: 'notice', level: 'info', turn: 't2' }, { id: 'i13', kind: 'notice', level: 'error', turn: 't2' }, { id: 'i14', kind: 'compaction' },
  ];
  assert.deepEqual([...P.focusHidden(items)], ['i2', 'i3', 'i4', 'i5', 'i9', 'i12']);
  assert.deepEqual([...P.focusHidden([])], []);
  assert.match(CSS, /body\.focus-view \.focus-out \{\s*display: none !important;/);
});

test('the pinned prompt is the last of your messages scrolled out above, until the next one reaches the top', () => {
  assert.equal(P.pinIndex([{ top: -100, bottom: -60 }, { top: 200, bottom: 230 }], 40), 0);
  assert.equal(P.pinIndex([{ top: -300, bottom: -260 }, { top: -100, bottom: -60 }, { top: 500, bottom: 530 }], 40), 1);
  assert.equal(P.pinIndex([{ top: -100, bottom: -60 }, { top: 20, bottom: 50 }], 40), -1, 'the next one is coming in under the pin');
  assert.equal(P.pinIndex([{ top: -10, bottom: 20 }], 40), -1, 'still partly in sight');
  assert.equal(P.pinIndex([{ top: -30, bottom: 1 }], 40), -1, 'a pixel of it still in sight');
  assert.equal(P.pinIndex([{ top: -30, bottom: 0.046875 }, { top: 300, bottom: 330 }], 40), 0, 'a fraction of a pixel is out of sight');
  assert.equal(P.pinIndex([{ top: -100, bottom: -60 }], 40), 0, 'the last message of the conversation');
  assert.equal(P.pinIndex([], 40), -1);
  const asked = [];
  const tall = (i) => { asked.push(i); return 60; };
  assert.equal(P.pinIndex([{ top: -100, bottom: -60 }, { top: 50, bottom: 80 }], tall), -1,
    "a two-line pin for that message would cover the next one");
  assert.deepEqual(asked, [0], 'pinIndex() asks for the height of the message the pin would show');
  assert.equal(P.pinIndex([{ top: -100, bottom: -60 }, { top: 70, bottom: 100 }], tall), 0);
  assert.equal(P.pinIndex([{ top: -100, bottom: -60, end: 30 }, { top: 63, bottom: 93 }], 40), -1,
    'the next message is out of the way, but the turn ends inside the room the pin needs');
  assert.equal(P.pinIndex([{ top: -100, bottom: -60, end: 45 }, { top: 78, bottom: 108 }], 40), 0);
  assert.equal(P.pinIndex([{ top: -100, bottom: -60, end: 20 }], 40), -1, 'the last message, with its whole turn scrolled out too');
  assert.equal(P.pinIndex([{ top: -100, bottom: -60, end: 300 }], 40), 0);
});

test('the pinned prompt reads only the boxes it needs: a binary search finds the last message scrolled out, skipping hidden ones, and only that turn\'s end is asked for', () => {
  const boxes = Array.from({ length: 1000 }, (_, i) => ({ top: 100 * i - 59950, bottom: 100 * i - 59920 }));
  const read = [];
  const ends = [];
  const lazy = (hidden = new Set()) => ({ length: boxes.length, at: (i) => { read.push(i); return hidden.has(i) ? null : boxes[i]; }, end: (i) => { ends.push(i); return undefined; } });
  assert.equal(P.pinIndex(lazy(), 40), 599);
  assert.equal(P.pinIndex(boxes, 40), 599, 'as with the list of every box');
  assert.ok(read.length <= 24, `${read.length} boxes read of 1000`);
  assert.deepEqual(ends, [599]);
  assert.equal(P.pinIndex(lazy(new Set([598, 599])), 40), 597, 'messages not shown are stepped over');
  assert.equal(P.pinIndex(lazy(new Set(boxes.map((_, i) => i))), 40), -1);
  const oneByOne = (rects, room) => {
    let at = -1;
    for (let i = 0; i < rects.length && rects[i].bottom < 1; i++) at = i;
    if (at < 0) return -1;
    const { end } = rects[at];
    const next = rects[at + 1];
    if (typeof end !== 'number' && !next) return at;
    return (typeof end === 'number' ? end : next.top) < room ? -1 : at;
  };
  let seed = 7;
  const rand = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let run = 0; run < 200; run++) {
    const n = Math.floor(rand() * 12);
    let y = -400 + rand() * 300;
    const all = [];
    for (let i = 0; i < n; i++) { const h = 20 + rand() * 60; all.push({ top: y, bottom: y + h, end: rand() < 0.5 ? y + h + rand() * 200 : undefined, hidden: rand() < 0.25 }); y += h + rand() * 120; }
    const shown = all.filter((b) => !b.hidden);
    const old = oneByOne(shown, 40);
    const got = P.pinIndex({ length: all.length, at: (i) => (all[i].hidden ? null : all[i]), end: (i) => all[i].end }, 40);
    assert.equal(got < 0 ? -1 : shown.indexOf(all[got]), old, JSON.stringify(all));
  }
});

test('a long message of yours or a supervisor\'s folds at opencodeAgentPlus.foldedMessageLines lines, and the page gets the setting again whenever it changes', async () => {
  const props = PKG.contributes.configuration.properties;
  const prop = props['opencodeAgentPlus.foldedMessageLines'];
  assert.deepEqual([prop.type, prop.default, prop.minimum, prop.maximum], ['integer', 8, 2, 50]);
  assert.equal(Object.keys(props).some((k) => /longSupervisorMessages/.test(k)), false, 'no setting folds a supervisor\'s message apart from the user\'s');
  assert.deepEqual([8, 3.4, 1, 0, 99, null, undefined, '', '12', 'x'].map((n) => P.foldLines(n)), [8, 3, 2, 2, 50, 8, 8, 8, 12, 8]);
  assert.equal(P.folds(156, 19.5, 8), false, 'eight lines of 19.5 px are shown whole');
  assert.equal(P.folds(157, 19.5, 8), false, 'and a pixel more, for rounding');
  assert.equal(P.folds(175.5, 19.5, 8), true, 'nine lines fold');
  assert.equal(P.folds(58.5, 19.5, 2), true, 'three lines fold at two');
  assert.match(CSS, /\.pinned-text \{[^}]*-webkit-line-clamp: var\(--fold-lines, 8\)/, 'the pinned copy shows as many lines as a folded message');
  assert.match(PAGE, /m\.type === 'fold'\) \{\s*setFold\(m\.lines\)/);
  const ext = fs.readFileSync(path.join(ROOT, 'extension.js'), 'utf8');
  assert.match(ext, /affectsConfiguration\(`\$\{brand\.prefix\}\.foldedMessageLines`\)\) for \(const c of chats\) c\.postFold\(\)/);
  let n = 12;
  const { panel, chat } = setup({ foldLines: () => n });
  try {
    panel.fromPage({ type: 'ready' });
    await settle(5);
    n = 1;
    chat.postFold();
    n = '30';
    chat.postFold();
    n = undefined;
    chat.postFold();
    assert.deepEqual(panel.posted.filter((m) => m.type === 'fold').map((m) => m.lines), [12, 2, 30, 8]);
  } finally { chat.dispose(); }
  const bare = setup();
  try {
    bare.panel.fromPage({ type: 'ready' });
    await settle(5);
    assert.deepEqual(bare.panel.posted.filter((m) => m.type === 'fold').map((m) => m.lines), [8], 'without the setting the page folds at 8 lines');
  } finally { bare.chat.dispose(); }
});

test('the page: thinking starts folded, a todo list starts open, an edit row opens to its change, Submit looks idle until answered', () => {
  assert.match(PAGE, /entry\.el = el\('details', 'reasoning tl'\);/, 'thinking is a closed details element');
  assert.doesNotMatch(PAGE, /reasoning[^\n]*\.open = true/);
  assert.match(PAGE, /if \(todos && !entry\.shownOnce\) \{ entry\.shownOnce = true; setOpen\(entry, true\); \}/);
  assert.match(PAGE, /entry\.inBox\.hidden = prompt != null \? !prompt : !item\.input \|\| item\.input === '\{\}' \|\| !!change \|\| !!todos;/, 'the change takes the place of IN');
  assert.match(PAGE, /entry\.submit\.classList\.toggle\('idle', !answered\(\)\)/);
  assert.match(PAGE, /box\.replaceChildren\(list\);\n\s*if \(change\.more\) box\.appendChild\(el\('div', 'diff-more'/, 'the count of rows left out comes after the scrolling list, not inside it');
  assert.match(CSS, /\.diff-rows \{\s*max-height: 360px;\s*overflow: auto;/);
  assert.match(CSS, /button\.q-submit\.idle \{\s*background: var\(--vscode-button-secondaryBackground, var\(--pill\)\);[^}]*opacity: 0\.6;/, 'idle, Submit is a faded secondary button');
  assert.match(CSS, /\.question \.perm-actions button\.q-submit \{\s*width: auto;/, 'a button beside Cancel, not a row as wide as the own-answer box');
  assert.match(CSS, /\nbutton\.secondary \{\s*border: 1px solid var\(--vscode-button-border, transparent\);/, "a secondary button such as Copy all has the theme's button border");
  for (const sel of ['.diff-row.d-add', '.diff-row.d-del', '.todo-completed .todo-text', '.todo-cancelled', '#pinned']) assert.ok(CSS.includes(sel), sel);
});

test("while a question waits its call is a Question row in the log, and once answered the question's card takes its place", () => {
  const call = { id: 'i2', kind: 'tool', name: 'question', questionItem: 'i3' };
  const open = { id: 'i3', kind: 'question', decision: null };
  assert.equal(P.questionAsking(call, open), true, 'waiting: the call shows as the Question row');
  assert.equal(P.questionAsking(call, { ...open, decision: 'answered' }), false, 'answered: the card shows instead');
  assert.equal(P.questionAsking(call, { ...open, decision: 'cancelled' }), false, 'ended with the turn');
  assert.equal(P.questionAsking(call, null), false, 'the question not drawn yet');
  assert.equal(P.questionAsking(call, { ...open, id: 'i9' }), false, 'another question');
  assert.equal(P.questionAsking({ ...call, questionItem: undefined }, open), false, 'a call without a question');
  assert.match(PAGE, /entry\.el\.hidden = !!item\.questionItem && !asking;/, 'otherwise the call of a question is left out');
  assert.match(PAGE, /entry\.name\.textContent = asking \? 'Question' : item\.name;/);
  assert.match(PAGE, /if \(e\.item && e\.item\.kind === 'tool' && e\.item\.questionItem === item\.id\) fill\(e, e\.item\);/, 'drawing or answering a question redraws its call');
  assert.match(CSS, /\.tool\.asking::before \{\s*background: var\(--muted\);\s*animation: none;/, 'a grey dot, not the running one');
  assert.match(CSS, /\.tool\.asking \.tool-summary, \.tool\.asking \.tool-state, \.tool\.asking \.chev, \.tool\.asking > \.tool-body \{\s*display: none;/);
  assert.match(CSS, /\.question:not\(\.settled\) \.q-option \{\s*padding-top: 4px;\s*padding-bottom: 4px;/, "an open question's choices as far apart as Claude Code's");
  assert.match(CSS, /\.question:not\(\.settled\) \.q-ask \{\s*font-size: 1\.05em;/);
});

test("the page draws a question once in its call's place and keeps a subagent call's folded prompt and its result in view", () => {
  assert.match(PAGE, /entry\.el\.append\(meta, entry\.heading, entry\.result, entry\.form,/, 'answered, how it ended comes under its title, above the form');
  assert.match(CSS, /\.question\.settled > \.meta \{\s*float: none;\s*display: block;/, 'its time on a line of its own');
  assert.match(CSS, /\.permission\.settled > \.meta \{[^}]*flex-basis: 100%;/, "an answered request's time on a line of its own");
  assert.match(PAGE, /if \(decided\) stampIn\(entry\.time, item\);\n\s*else entry\.time\.textContent = stamp\(item\.at\);/,
    "an answered request's time is followed by how long after your message it came, as an answered question's is");
  assert.match(CSS, /\.tool\.has-prompt > \.tool-body \{\s*display: block;/);
  assert.match(CSS, /\.tool\.has-prompt > \.tool-head \.tool-summary \{\s*font-family: var\(--mono\);\s*font-size: 0\.92em;/, "a subagent call's task in a monospaced font, as Claude Code's Agent row");
  assert.match(CSS, /\.tool\.has-prompt:not\(\.open\) > \.tool-body > \.tool-in pre \{\s*white-space: nowrap;\s*overflow: hidden;\s*text-overflow: ellipsis;/);
  assert.match(PAGE, /target\.closest\('\.tool\.has-prompt:not\(\.open\) > \.tool-body > \.tool-in'\)/, 'a click on the folded prompt opens it');
});

test('in a light theme the times are lighter; an open request has a paler frame; the rail is one strip against the right edge', () => {
  assert.match(CSS, /body\.vscode-light \{\s*--faint: color-mix\(/, 'in a light theme the times and figures are lighter');
  assert.doesNotMatch(CSS, /body\.vscode-light \{\s*--muted:/, 'other grey text keeps the theme\'s colour');
  assert.match(CSS, /\.time, \.figures \{[^}]*color: var\(--faint\);/);
  assert.match(CSS, /\n\.permission:not\(\.settled\), \.question:not\(\.settled\) \{\s*border-color: color-mix\(/);
  assert.match(CSS, /#log \{\s*scrollbar-color: auto;/, "VS Code's scrollbar-color would turn the log's own thin bar off");
  assert.match(CSS, /\.tool\.state-running \.tool-state \{\s*color: var\(--vscode-foreground\);/);
  assert.match(CSS, /#rail \{\s*position: absolute;\s*right: 0;/, 'the rail touches the right edge, as Claude Code Plus draws it');
  assert.match(CSS, /\.rail-btn \{[^}]*border-right: none;\s*border-radius: 3px 0 0 3px;/, 'each button is flat on the edge side');
  assert.match(CSS, /container-type: inline-size;/);
  assert.match(CSS, /@container \(max-width: 600px\) \{\s*\.tl > \.meta, \.msg\.user \.meta \{\s*float: none;\s*display: block;/, 'in a narrow log the time takes a line of its own');
  assert.match(CSS, /\.perm-actions button\.diff \{\s*justify-content: flex-start;\s*border-color: transparent;/, 'View diff has no separate frame beside the highlighted answer');
});

test('in high contrast the context ring and a supervisor\'s marked sentences stay readable; a nearly full ring keeps its gap; the send button starts dimmed', () => {
  const PANEL = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'chat-panel.js'), 'utf8');
  assert.match(CSS, /body\.vscode-high-contrast \.ring \.track \{\s*stroke: color-mix\(in srgb, var\(--vscode-foreground\) 25%, var\(--page-bg\)\);/,
    'the track is a faint mix, not the bright contrast border');
  assert.match(CSS, /body\.vscode-high-contrast \.ring:not\(\.high\) \.fill \{\s*stroke: var\(--vscode-foreground\);/, 'the arc is the text colour');
  assert.match(PAGE, /const RING_CAPS = 2\.5;/);
  assert.match(PAGE, /ringFill\.setAttribute\('stroke-dasharray', `\$\{pct \? Math\.max\(0, \(pct \/ 100\) \* RING - RING_CAPS\) : 0\} \$\{RING\}`\);/,
    "the dash is shorter than the share by its round caps");
  assert.match(PAGE, /ringFill\.style\.visibility = pct \? '' : 'hidden';/, 'with nothing used the caps would draw a dot');
  assert.match(CSS, /body\.vscode-high-contrast \.msg\.user\.supervisor \.sup-own \{\s*padding: 0;/, 'with no fill there is no padding to set the sentence off');
  assert.match(PANEL, /<button id="send" class="send-btn empty" type="submit"/, 'dimmed before the page script has run');
  assert.match(PAGE, /sendBtn\.classList\.toggle\('empty', !typed\);/);
  assert.match(CSS, /#send\.empty \{\s*opacity: 0\.4;/);
  assert.match(PANEL, /<span class="send-group"><label class="mode-pick">/, 'the mode pill and the send button stay together');
  assert.match(CSS, /#tools \.send-group \{[^}]*margin-left: auto;/, 'at the right end of the row, also when it wraps');
  assert.match(CSS, /#tools \.send-group \{[^}]*justify-content: flex-end;/, 'with a short mode name the send button keeps to the end of its group');
  assert.match(PANEL, /<button id="sound"[^>]*><\/button>\s*<button id="subBtn"/, 'the Subagents filter comes after the chime button');
});

test('a failed call, the / and @ lists, an open request, a reply\'s rows and, in a light theme, the effort and thinking look as in Claude Code', () => {
  assert.match(PAGE, /const TOOL_STATE_WORDS = \{ running: 'Running…', done: '', error: '', aborted: 'Stopped' \};/, 'no Error word');
  assert.match(PAGE, /if \(item\.state === 'error' \|\| waiting\) entry\.state\.textContent = '';/, 'neither a failed call nor one waiting on a permission request shows a count or change');
  assert.match(CSS, /\.tl\.state-running\.waiting::before \{\s*background: var\(--muted\);\s*animation: none;/, 'a call waiting on a permission request has a still grey dot');
  assert.match(CSS, /\.tool\.state-error \.tool-out pre \{\s*background: transparent;/, 'its output is not on a fill');
  assert.doesNotMatch(CSS, /\.tool\.state-error \.tool-state \{/, 'its row keeps the usual colour');
  assert.match(CSS, /#menu \{[^}]*margin-bottom: 7px;/);
  assert.doesNotMatch(CSS.match(/#menu \{[^}]*\}/)[0], /box-shadow/, 'the / and @ lists have no shadow');
  assert.match(CSS, /#menu \.menu-item \{\s*line-height: 18px;/, 'rows 28px high');
  assert.match(CSS, /\.permission:not\(\.settled\) \.perm-title \{\s*font-size: 1\.15em;/);
  assert.match(CSS, /\.permission:not\(\.settled\) \.perm-actions \{\s*gap: 8px;/);
  assert.match(CSS, /\n\.tl \{[^}]*padding: 13px 0 13px 30px;/, "a reply's rows stand as far apart as Claude Code's");
  assert.match(CSS, /\.msg\.reply\.tl \{\s*padding-top: 21px;/);
  assert.match(CSS, /\ndetails\.reasoning \{\s*color: var\(--faint\);/, 'a thinking row a step lighter');
  assert.match(CSS, /\.model-pill #effort \{\s*color: var\(--faint\);/, 'the effort a step lighter than the model');
});

test('a drag carries files from the system, or files VS Code drags from the Explorer or an editor tab', () => {
  assert.deepEqual(P.dragKinds(['Files']), { files: true, resources: false });
  assert.deepEqual(P.dragKinds(['text/uri-list', 'application/vnd.code.uri-list']), { files: false, resources: true });
  assert.deepEqual(P.dragKinds(['ResourceURLs', 'CodeFiles']), { files: false, resources: true }, 'in any case');
  assert.deepEqual(P.dragKinds(['codeeditors']), { files: false, resources: true }, 'an editor tab');
  assert.deepEqual(P.dragKinds(['text/plain', 'text/html']), { files: false, resources: false }, 'text dragged in the page');
  assert.deepEqual(P.dragKinds(undefined), { files: false, resources: false });
});

test('dropPaths reads the paths of the files VS Code drags from its URI list or its JSON lists, local or remote', () => {
  const data = (d) => (t) => d[t] || '';
  assert.deepEqual(P.dropPaths(data({ 'application/vnd.code.uri-list': 'file:///w/a%20b.js\r\nfile:///w/c.js?x#y\nfile:///w/a%20b.js\nuntitled:Untitled-1' })),
    ['/w/a b.js', '/w/c.js'], 'decoded, without a query or fragment, once each; other schemes left out');
  assert.deepEqual(P.dropPaths(data({ 'application/vnd.code.uri-list': 'vscode-remote://ssh-remote%2Bhost/home/u/x.txt' })), ['/home/u/x.txt'], 'a remote file by its path on the remote machine');
  assert.deepEqual(P.dropPaths(data({ resourceurls: JSON.stringify(['file:///c%3A/Work/a.ts']) })), ['c:/Work/a.ts'], 'a Windows path with its drive in lower case');
  assert.deepEqual(P.dropPaths(data({ codeeditors: JSON.stringify([{ resource: { external: 'file:///w/tab.js' } }, { resource: { scheme: 'vscode-remote', path: '/srv/r.js' } }, { resource: { scheme: 'untitled', path: 'Untitled-1' } }]) })),
    ['/w/tab.js', '/srv/r.js'], 'editor tabs');
  assert.deepEqual(P.dropPaths(data({ 'application/vnd.code.uri-list': 'file://server/share/f.txt' })), ['//server/share/f.txt'], 'a file on a network share');
  assert.deepEqual(P.dropPaths(data({ resourceurls: 'not json', 'application/vnd.code.uri-list': '' })), []);
  assert.deepEqual(P.dropPaths(() => { throw new Error('protected'); }), [], 'data that cannot be read');
  assert.equal(P.uriPath('file:///w/%E0%A4%A'), null, 'a URI that does not decode');
  assert.equal(P.uriPath('vscode-remote://ssh-remote%2Bhost'), null, 'a remote with no path');
});

test('a note names the dropped files that are not images, and points to @ where the page offers it', () => {
  assert.equal(P.dropRefused(['a.txt'], true), 'Could not attach a.txt. Only images can be attached; use @ for a file in this project.');
  assert.equal(P.dropRefused(['a', 'b', 'c', 'd', 'e'], false), 'Could not attach a, b, c and 2 more. Only images can be attached.');
  assert.equal(P.dropRefused([], true), '');
});

test('files dropped anywhere on the page go with the message, and a cover shows while VS Code lets the page have the drag', () => {
  const PANEL = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'chat-panel.js'), 'utf8');
  assert.doesNotMatch(PAGE, /overBar|onBar/, 'not only on the bottom bar');
  assert.match(PAGE, /document\.addEventListener\('dragover', \(e\) => \{\n\s*if \(takesDrag\(e\.dataTransfer\)\) e\.preventDefault\(\);/, 'a drag of files the page accepts can be dropped anywhere');
  assert.match(PAGE, /document\.addEventListener\('drop', \(e\) => \{\n\s*const dt = e\.dataTransfer;/, 'the document takes the drop wherever it lands');
  assert.match(PAGE, /return \(k\.files && caps\.images\) \|\| \(k\.resources && caps\.files\);/, 'files from the system where it takes images, VS Code\'s files where it takes @ files');
  assert.match(PAGE, /api\.postMessage\(\{ type: 'dropFiles', paths \}\);/, 'VS Code\'s files go to the extension, which makes their @ references');
  assert.match(PAGE, /files\.filter\(isImage\)\.forEach\(addImageFile\);/);
  assert.match(PAGE, /if \(others\.length\) showNote\(P\.dropRefused\(others\.map\(\(f\) => f\.name\), caps\.files\)\);/);
  /* VS Code gives a page in an editor tab the drag only while Shift is held. */
  assert.match(PAGE, /const dragMoves = \(e\) => \{ if \(takesDrag\(e\.dataTransfer\)\) setCover\(e\.shiftKey === true\); \};/);
  assert.match(PAGE, /document\.addEventListener\('dragenter', dragMoves, true\);\n\s*document\.addEventListener\('dragover', dragMoves, true\);/);
  assert.match(PAGE, /document\.addEventListener\('dragleave', \(e\) => \{ if \(e\.relatedTarget === null\) setCover\(false\); \}, true\);/, 'gone when the drag leaves the window');
  assert.match(PAGE, /for \(const type of \['drop', 'dragend', 'mousemove'\]\) document\.addEventListener\(type, \(\) => setCover\(false\), true\);/,
    'gone once dropped or ended, and at the first move of the pointer after a drag cancelled');
  assert.match(PANEL, /<\/footer>\n<div id="dropCover" hidden><span>Drop to attach as context<\/span><\/div>/, 'the Claude Code panel\'s words, hidden until a drag');
  const cover = CSS.match(/\n#dropCover \{[^}]*\}/)[0];
  assert.match(cover, /position: fixed;\s*inset: 0;\s*z-index: 100;/, 'over the whole page, the bar and its menus too');
  assert.match(cover, /pointer-events: none;/, 'it never takes the wheel or a click');
  assert.match(cover, /background: color-mix\(in srgb, var\(--vscode-focusBorder\) 15%, transparent\);\s*border: 2px dashed var\(--vscode-focusBorder\);/, 'the focus colour where Claude Code has its orange');
  assert.match(CSS, /#dropCover\[hidden\] \{\s*display: none;/);
  assert.match(CSS, /#dropCover span \{\s*padding: 8px 16px;\s*border-radius: 6px;\s*background: var\(--page-bg\);\s*color: var\(--vscode-foreground\);\s*font-weight: 500;/);
  for (const z of CSS.matchAll(/z-index: (\d+);/g)) assert.ok(Number(z[1]) <= 100, `z-index ${z[1]} under the cover`);
});

test('files dropped from the Explorer or an editor tab: the extension makes their @ references and puts them in the box, or says why there are none', async () => {
  const vscode = createFakeVscode();
  const panel = createFakePanel();
  const asked = [];
  let answer = { refs: [{ token: '@src/a.js', path: '/w/src/a.js', name: 'a.js', rel: 'src/a.js' }], note: '' };
  const chat = new ChatPanel({ vscode, panel, extensionUri: Uri.file(ROOT), conversation: createFakeConversation({ turns: [] }), listModels: async () => [], respond: () => {},
    addFiles: async (paths) => { asked.push(paths); return answer; } });
  panel.fromPage({ type: 'ready' });
  await settle();
  panel.fromPage({ type: 'dropFiles', paths: ['/w/src/a.js', '/w/src/a.js', 'relative.js', 'x\ny', 7] });
  await settle();
  assert.deepEqual(asked, [['/w/src/a.js']], 'absolute paths only, once each');
  const compose = panel.posted.filter((m) => m.type === 'compose').pop();
  assert.deepEqual(compose.refs, [{ token: '@src/a.js', path: '/w/src/a.js', name: 'a.js', rel: 'src/a.js' }]);
  answer = { refs: [], folders: 1, note: 'A folder cannot be added to a conversation; add the files in it.' };
  panel.fromPage({ type: 'dropFiles', paths: ['/w/src'] });
  await settle();
  assert.equal(panel.posted.filter((m) => m.type === 'compose').length, 1, 'no references, nothing put in the box');
  assert.equal(panel.posted.filter((m) => m.type === 'note').pop().text, 'A folder cannot be added to a conversation; add the files in it.');
  panel.fromPage({ type: 'dropFiles', paths: ['relative.js'] });
  await settle();
  assert.equal(asked.length, 2, 'nothing asked for paths that are not absolute');
  chat.dispose();
});
