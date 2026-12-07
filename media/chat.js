// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The chat page. It draws the items and head that src/ui/chat-panel.js posts (shapes in src/ui/view-model.js) and
 * sends back what the user does. It keeps no conversation state of its own beyond the draft in the input, which
 * survives the page being unloaded while hidden, and the attachments waiting for the next message (images,
 * selections, files picked with @), which do not.
 *
 * Messages in:  reset { items, head }, update { items, head }, models { models, current, error },
 *               options { options: [{ id, name, value, values: [{ value, name, description? }] }] },
 *               commands { commands: [{ name, description }] },
 *               caps { images, files, selection, rewind, info, replyImages, connect, forkFrom, detached },
 *               selection { label, context: { selection, file } }, selectionAdded { item }, files { seq, query, items },
 *               questionErrors { requestId, errors }, planBar { summary }, sound { shown, on }, info { rows, error? },
 *               image { id, ok, dataUrl | reason }, draft { text }, conversations { rev, list, self }, composer
 *               { ctrlEnter, attachFile, attachSelection }, permissionMode { shown, auto, bypass }, compose { refs, draft },
 *               prefill { id, text }, draftMessage { id, text }, focus, agentMap { shown, me, background, detached, runs,
 *               subagents }, stopWork { key, ok }, view { focus, pin, toggle }, paths { results: [{ path, ok }] },
 *               supervisorBadge { mode, ui }, supervisors { keys }, note { text }; each carries the extension host's `now`.
 * Messages out: ready { tz }, send { text, images?, files?, ranges?, selections?, context? }, abort, permission, question
 *               { requestId, action, values }, viewDiff, setModel, setOption, reloadModels, connectProvider, copy,
 *               openLink, findFiles { query, seq }, addSelection, planBarOpen { part: 'plan' | 'answer', row? }, rewind
 *               { itemId }, forkFrom { itemId }, info, setSound { on }, image { id, src }, background, stopWork { key },
 *               openConversation { sourceId, sessionId }, setPermissionMode { mode }, checkPaths { paths },
 *               openFile { path, line, col }, setFocusView { on }, prefilled { id, ok }, messageDrafted { id, ok, busy },
 *               openSupervisor { sourceId, sessionId, title }, planBarConversation { sourceId, sessionId, title }, held { on },
 *               dropFiles { paths }.
 *
 * With each message the page sends the editor's selection, or else the file open in the editor (the composer settings
 * say which), shown lit on the pill under the box; the pill's × leaves it out of this message, and a click on a selection
 * adds it to the message as it is now. The editor's Alt+K, Add to Conversation and Fix with OpenCode put @ references or
 * a draft after the text already in the box. Files dropped anywhere on the page go with the message, as on the Claude
 * Code panel: one from the Explorer or an editor tab as an @ reference, an image from the system as an attachment.
 *
 * The layout is the Claude Code panel's: each row of a reply hangs on a line down the left side with a dot that shows
 * its state, a tool call is one row that opens to its input and result, and the message box carries its buttons in a
 * row under the text. An open permission request or question sits right above the message box until it is answered;
 * 1, 2 and 3 answer a permission request while the focus is in no text field, or in the message box with nothing typed
 * in it for a moment.
 *
 * Esc stops the turn when no list or box is open. A chime (Agent Plus's kit.js, the same three as Claude Code Plus)
 * sounds when a turn ends and when a permission request or a question arrives, unless the footer's button has muted
 * the chimes. A local image in a reply is read by the extension and comes back as a data: URL; one from the web is
 * shown as a link and never fetched, so an image URL in a reply cannot send data anywhere.
 *
 * Replies link the other conversations they mention by title or id (agentPlusKit's mentions); a click opens one.
 * When the list of conversations changes, a reply is drawn again only if it names or links a conversation that changed.
 * A supervisor's message has a purple bar and background, and the sentences the supervisor added of its own are a
 * shade lighter. A message another conversation sent through Agent Plus is a row of its own on a grey fill, with a
 * coloured bar and a label naming the sender, whose title opens that conversation.
 * The rail on the right edge moves between the user's messages, and its middle button opens a list of them and of the
 * compaction points; a click scrolls to one. The Subagents button hides what subagents did and folds their progress,
 * but a subagent's request that still waits for the user stays. Both choices live in the page's state.
 *
 * Code blocks that name a language are coloured by highlight.js with the theme's colours; one without a language stays
 * plain, as guessing goes wrong on logs and output. A reply that is streaming is drawn again at a pace its drawing cost
 * sets, and the block it is still writing is coloured once it is closed or the turn ends. The paths a reply names, and
 * the file of a read, edit or write row, become links once the extension has checked that they are files. An edit's row
 * opens to show its change as red and green lines, and a todowrite row opens to show its list. Focus view hides all but
 * your messages and the last reply of each turn; the message whose reply is being read stays pinned at the top of the
 * log.
 */

/* The page's logic that needs no DOM, for the tests (require) and the page (window.ChatPage). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ChatPage = api;
}(typeof self !== 'undefined' ? self : this, () => {
  /* Longer code blocks are left plain. */
  const HIGHLIGHT_MAX = 100000;

  /* highlight.js's HTML for `code` in `lang` (the first word after the fence), or '' to leave it plain: no language, one
     highlight.js does not know, or a block over HIGHLIGHT_MAX. */
  function highlightCode(hl, code, lang) {
    const name = String(lang || '').trim().split(/\s+/)[0].toLowerCase();
    if (!hl || !name || typeof code !== 'string' || code.length > HIGHLIGHT_MAX || typeof hl.getLanguage !== 'function' || !hl.getLanguage(name)) return '';
    try { return hl.highlight(code, { language: name, ignoreIllegals: true }).value; } catch (_) { return ''; }
  }

  /* Whether `text` ends inside a fenced code block: a line of three or more backticks or tildes, indented less than
     four spaces, opens one, and a line of the same mark at least as long with nothing after it closes it. A fence in
     a list or a quote is not seen. */
  function openFence(text) {
    let open = '';
    for (const line of String(text || '').split('\n')) {
      const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (!m) continue;
      if (!open) { if (m[1][0] === '~' || !m[2].includes('`')) open = m[1]; }
      else if (m[1][0] === open[0] && m[1].length >= open.length && !m[2].trim()) open = '';
    }
    return !!open;
  }

  /* markdown-it's HTML for `src`. With `plainOpen`, the code block still open at the end of `src` is drawn without
     its language and so left plain. */
  function markdownHtml(md, src, plainOpen) {
    if (!plainOpen || !openFence(src)) return md.render(src);
    const env = {};
    const tokens = md.parse(src, env);
    for (let i = tokens.length - 1; i >= 0; i--) if (tokens[i].type === 'fence') { tokens[i].info = ''; break; }
    return md.renderer.render(tokens, md.options, env);
  }

  /* Paces the drawing of a reply that is still streaming. A key is drawn again no sooner than max(16 ms, four times
     what its last drawing took), with the text it has by then, so the last change is always drawn; flush() draws
     what waits at once. */
  function pacer({ draw, now, setTimeout: later, clearTimeout: cancel }) {
    const waiting = new Map();
    const last = new WeakMap();
    const run = (key) => {
      waiting.delete(key);
      const from = now();
      draw(key);
      const to = now();
      last.set(key, { at: to, cost: to - from });
    };
    return {
      schedule(key) {
        if (waiting.has(key)) return;
        const l = last.get(key);
        const wait = l ? Math.max(0, l.at + Math.max(16, l.cost * 4) - now()) : 0;
        waiting.set(key, later(() => run(key), wait));
      },
      flush() { for (const [key, timer] of [...waiting]) { cancel(timer); run(key); } },
      clear() { for (const timer of waiting.values()) cancel(timer); waiting.clear(); },
      get waiting() { return waiting.size; },
    };
  }

  /* A path: an optional drive, ./, ../ or root, folders, and a name; then :line, :line:column or #Lline. */
  const SEG = '[A-Za-z0-9_@+\\-][A-Za-z0-9_@+.\\-]*';
  const PATH = new RegExp(`(?<![\\w@+.\\-/\\\\:])((?:[A-Za-z]:[\\\\/]|\\.{1,2}[\\\\/]|[\\\\/])?(?:${SEG}[\\\\/])*${SEG})(?::(\\d{1,7})(?::(\\d{1,5}))?(?:-\\d{1,7})?|#L(\\d{1,7}))?(?![\\w/\\\\])`, 'g');
  /* A name counts only with a folder in front or an extension that has a letter: README.md, src/x, not 1.5 or "and". */
  function looksLikePath(p) {
    if (!p || p.length > 1024) return false;
    const name = p.split(/[\\/]/).pop();
    if (!/[A-Za-z]/.test(name)) return false;
    return /[\\/]/.test(p) || /\.[A-Za-z][A-Za-z0-9]{0,9}$/.test(name);
  }
  /* The paths in `text`: [{ index, length, path, line?, col? }], where index and length cover the path and its line part. */
  function pathRefs(text) {
    const out = [];
    const t = String(text || '');
    PATH.lastIndex = 0;
    for (let m = PATH.exec(t); m && out.length < 200; m = PATH.exec(t)) {
      let p = m[1];
      let length = m[0].length;
      /* A sentence's full stop is not part of the name. */
      if (!m[2] && !m[4]) { while (p.endsWith('.')) { p = p.slice(0, -1); length--; } }
      if (!looksLikePath(p)) continue;
      const ref = { index: m.index, length, path: p };
      const line = Number(m[2] || m[4]) || 0;
      if (line) ref.line = line;
      if (m[3]) ref.col = Number(m[3]);
      out.push(ref);
    }
    return out;
  }
  /* How a drawn reply changes when the extension answers `ok` about a path (`was` is its earlier answer, if any):
     'linked' when the path is now known to be a file, 'unlinked' when a file it linked is gone, '' otherwise. */
  function fileTurn(was, ok) {
    if (ok) return was && was.ok ? '' : 'linked';
    return was && was.ok ? 'unlinked' : '';
  }
  /* `text` as a path when all of it is one, as an inline code span may be; else null. */
  function codePathRef(text) {
    const t = String(text || '').trim();
    const r = pathRefs(t);
    return r.length === 1 && r[0].index === 0 && r[0].length === t.length ? r[0] : null;
  }

  /* The ids Focus view hides: everything but your messages, the last text of each turn, the figures, compaction lines,
     error notices, and the permission requests and questions still waiting. */
  function focusHidden(items) {
    const last = new Map();
    for (const it of items || []) if (it && it.kind === 'text') last.set(it.turn != null ? it.turn : `@${it.id}`, it.id);
    const kept = new Set(last.values());
    const out = new Set();
    for (const it of items || []) {
      if (!it || ['user', 'figures', 'compaction'].includes(it.kind)) continue;
      if (it.kind === 'text' && kept.has(it.id)) continue;
      if ((it.kind === 'permission' || it.kind === 'question') && !it.decision) continue;
      if (it.kind === 'notice' && it.level === 'error') continue;
      out.add(it.id);
    }
    return out;
  }

  /* Whether drawing `item` over `prev` (null for a new row) can change the rail, the list of your messages, the count
     of what subagents did or what Focus view hides. A reply that grows changes none of them. */
  const SIDE_KINDS = new Set(['user', 'compaction', 'permission', 'question']);
  function sideChanged(prev, item, wasShare, share) {
    if (!prev || !item || SIDE_KINDS.has(item.kind)) return true;
    return wasShare !== share || (prev.hidden === true) !== (item.hidden === true);
  }

  /* The index of the user message to pin at the top of the log: the last one scrolled out of sight above, unless the
     last line of its turn is within `height` of the top; -1 for none. `rects` are the { top, bottom, end } of the
     message boxes, in order, from the top of the log; `end`, the bottom of the last line of the message's turn, is
     left out for a turn with nothing shown yet. `height` may be a function of that index, for a pin whose height
     depends on the message it would show.
     `rects` may instead be { length, at(i), end(i) }, read only where needed: at(i) gives message i's { top, bottom },
     or null while it is not shown, and end(i) its turn's `end`. Since the boxes go down the log in order, the last
     one scrolled out is found by binary search, and end(i) is called only for it. */
  function pinIndex(rects, height) {
    const list = Array.isArray(rects) ? { length: rects.length, at: (i) => rects[i], end: (i) => rects[i].end } : rects;
    const n = list && list.length > 0 ? list.length : 0;
    /* The first box shown from i towards `stop`, as [index, rect], or null. */
    const shown = (i, dir, stop) => {
      for (; dir > 0 ? i <= stop : i >= stop; i += dir) { const r = list.at(i); if (r) return [i, r]; }
      return null;
    };
    /* A box with less than a pixel showing counts as scrolled out. With half-pixel line heights, the last box can
       stop a fraction of a pixel below the top of the log. */
    let at = -1;
    let lo = 0, hi = n - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const ahead = shown(mid, 1, hi);
      if (ahead) {
        if (ahead[1].bottom < 1) { at = ahead[0]; lo = ahead[0] + 1; } else hi = mid - 1;
        continue;
      }
      const back = shown(mid - 1, -1, lo);
      if (!back) break;
      if (back[1].bottom < 1) { at = back[0]; break; }
      hi = back[0] - 1;
    }
    if (at < 0) return -1;
    const end = list.end(at);
    const next = shown(at + 1, 1, n - 1);
    if (typeof end !== 'number' && !next) return at;
    const room = typeof height === 'function' ? height(at) : height;
    return (typeof end === 'number' ? end : next[1].top) < room ? -1 : at;
  }

  /* The note a supervisor puts after each sentence it adds itself, such as "(the supervisor's arrangement)", in
     English or Chinese. */
  const OWN_MARK = /[（(][ \t]*(?:主管的安排|主管查到的|(?:the )?supervisor['’]s (?:arrangement|finding)s?|what the supervisor found|found by the supervisor)[ \t]*[）)]/gi;
  /* Whether the text ends a sentence at index `i`: a line break, an end mark (a semicolon counts), or a space after an
     English full stop, question mark or exclamation mark. */
  const endsAt = (t, i) => /[\n。！？；!?;]/.test(t[i]) || (/[ \t]/.test(t[i]) && i > 0 && /[.!?]/.test(t[i - 1]));
  /* Splits a supervisor's message into [{ text, own }] in order. `own` marks a sentence the supervisor added, which
     runs from the end of the sentence before it, or an earlier mark, through its mark. */
  function supervisorParts(text) {
    const t = String(text || '');
    const out = [];
    let from = 0;
    OWN_MARK.lastIndex = 0;
    for (let m = OWN_MARK.exec(t); m; m = OWN_MARK.exec(t)) {
      let k = m.index;
      while (k > from && /[ \t]/.test(t[k - 1])) k--;
      if (k > from && /[。！？；.!?;…]/.test(t[k - 1])) k--;
      while (k > from && !endsAt(t, k - 1)) k--;
      while (k < m.index && /\s/.test(t[k])) k++;
      if (k > from) out.push({ text: t.slice(from, k), own: false });
      out.push({ text: t.slice(k, m.index + m[0].length), own: true });
      from = m.index + m[0].length;
    }
    if (from < t.length || !out.length) out.push({ text: t.slice(from), own: false });
    return out;
  }

  /* 'zh' or 'en' for the badge on a supervisor's message: `mode` is the setting (auto, chinese, english), `ui` VS
     Code's display language, which auto follows. */
  function badgeLanguage(mode, ui) {
    if (mode === 'chinese') return 'zh';
    if (mode === 'english') return 'en';
    return /^zh\b/i.test(String(ui || '')) ? 'zh' : 'en';
  }

  /* The plan bar's language: VS Code's display language as it is when that is Chinese, which tells the bar Traditional
     from Simplified, and otherwise 'zh' when the setting asks for Chinese. */
  function planLanguage(mode, ui) {
    if (badgeLanguage(mode, ui) === 'en') return 'en';
    return /^zh\b/i.test(String(ui || '')) ? String(ui) : 'zh';
  }

  /* The badge's text in `lang`: `full`, and `short` for a narrow log; `open` for the link to the supervisor's
     conversation. The badge reads as an instruction the supervisor gave this conversation, and the title is shown as
     it is. */
  function badgeWords(lang, title) {
    const name = String(title || '').trim();
    if (lang === 'zh') {
      return { full: name ? `主管「${name}」的指示` : '主管的指示', short: name || '主管', open: '打开主管 ↗',
        tip: `${name ? `主管「${name}」` : '主管'}给这个对话的指示，点击打开主管对话` };
    }
    return { full: name ? `Instruction from supervisor ${name}` : 'Instruction from a supervisor', short: name || 'Supervisor',
      open: 'Open the supervisor ↗', tip: `An instruction from ${name ? `supervisor ${name}` : 'a supervisor'} to this conversation. Click to open the supervisor's conversation.` };
  }

  /* The changes between the conversation lists `before` and `after` that matter to the links in replies. `keys`
     holds the `<sourceId>:<sessionId>` of each conversation added, removed, or changed in its title, agent, folder or
     last activity; `words` holds the lower-case strings that may now make or unmake a link in a reply's text: the
     first 8 characters of their ids and their titles before and after. A title shorter than 2 characters is never
     linked. */
  function conversationChanges(before, after, titleOf) {
    const byKey = (list) => {
      const m = new Map();
      for (const c of Array.isArray(list) ? list : []) if (c && typeof c.sessionId === 'string' && c.sessionId) m.set(`${String(c.sourceId || '')}:${c.sessionId}`, c);
      return m;
    };
    const was = byKey(before), now = byKey(after);
    const keys = new Set(), words = new Set();
    const note = (c) => {
      words.add(c.sessionId.toLowerCase().slice(0, 8));
      const t = String(titleOf(c.title) || '').toLowerCase();
      if (t.length >= 2) words.add(t);
    };
    const same = (a, b) => a.title === b.title && a.label === b.label && a.cwd === b.cwd && a.lastActiveAt === b.lastActiveAt;
    for (const [k, c] of now) {
      const old = was.get(k);
      if (old && same(old, c)) continue;
      keys.add(k);
      note(c);
      if (old) note(old);
    }
    for (const [k, c] of was) if (!now.has(k)) { keys.add(k); note(c); }
    return { keys, words: [...words] };
  }
  function touchedBy(text, linked, change) {
    if (linked) for (const k of linked) if (change.keys.has(k)) return true;
    if (!change.words.length) return false;
    const t = String(text || '').toLowerCase();
    return change.words.some((w) => t.includes(w));
  }

  /* The title colours Agent Plus's list may give a conversation. */
  const SENDER_COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan'];
  /* The label on a message from another conversation, in `lang` (chosen as for the supervisor's badge): `pre` and
     `post` go on either side of `name`, the sender's title; `full` is the whole label. With `supervisor` set, the
     label says the message is not the user's. */
  function senderWords(lang, title, supervisor) {
    const name = String(title || '').trim() || '?';
    const words = lang === 'zh'
      ? (supervisor ? { pre: '主管 ', post: ' 发来的消息 · 不是你的话', tip: '点击打开主管的对话' } : { pre: '来自 ', post: ' 的消息', tip: '点击打开发送方的对话' })
      : (supervisor ? { pre: 'Message from supervisor ', post: ' · not from you', tip: "Click to open the supervisor's conversation." }
        : { pre: 'Message from ', post: '', tip: "Click to open the sender's conversation." });
    return { ...words, name, full: `${words.pre}${name}${words.post}` };
  }

  /* The lines of a permission request, as Claude Code lays one out: the question naming the tool, the call on a line
     of its own (a command in monospace), the command's description, and any other detail. An answered request is one
     row whose title says what was asked. */
  function requestLines(req, decided) {
    const r = req && typeof req === 'object' ? req : {};
    const text = (v) => (typeof v === 'string' ? v : '');
    const command = text(r.command);
    const summary = text(r.summary);
    const detail = text(r.detail);
    if (decided) {
      const shown = command || detail;
      return { label: 'Permission', tool: text(r.tool), summary, what: '', mono: false, desc: '', detail: shown && shown !== summary ? shown : '' };
    }
    return { label: 'Allow', tool: `${text(r.tool) || 'this'}?`, summary: '', what: command || summary, mono: !!command,
      desc: command && detail !== command ? detail : '', detail: !command && detail !== summary ? detail : '' };
  }

  /* True while `question` waits: the call is then drawn as the row Claude Code keeps in the log, its time and
     "Question". Once the question is answered or ends, its card takes the call's place and the call's row is left
     out. */
  function questionAsking(call, question) {
    return !!(call && call.questionItem && question && question.id === call.questionItem && !question.decision);
  }

  const FOLDS_KEPT = 20;
  function foldedRequests(list, id, on) {
    const out = (Array.isArray(list) ? list : []).filter((x) => typeof x === 'string' && x && x !== id);
    if (on && typeof id === 'string' && id) out.push(id);
    return out.slice(-FOLDS_KEPT);
  }

  /* True once the subagent has stopped running and its box sits under the call that started it (`inCall`): the box is
     then drawn as Claude Code ends one under its Agent row. A box of its own keeps its title line, since no row above
     names it. */
  function childEnded(child, inCall) {
    return !!inCall && !!child && typeof child.status === 'string' && !!child.status && child.status !== 'running';
  }

  /* For each step of `child`, the index of the same step among `was.entries`, the steps last drawn when `was.dropped`
     had fallen off the front, or -1 for a step that is new or changed since. */
  function keptSteps(was, child) {
    const before = (was && was.entries) || [];
    const shift = ((child && child.dropped) || 0) - ((was && was.dropped) || 0);
    return ((child && child.entries) || []).map((e, i) => {
      const j = i + shift;
      const b = j >= 0 ? before[j] : null;
      const same = !!b && !!e && b.kind === e.kind && (e.kind === 'tool'
        ? b.id === e.id && b.name === e.name && b.summary === e.summary && b.state === e.state && b.result === e.result
        : b.text === e.text);
      return same ? j : -1;
    });
  }

  function childLastShown(child, result) {
    const last = String((child && child.last) || '');
    if (!last) return false;
    if (child.status === 'running') return true;
    return !String(result || '').includes(last.replace(/…$/, ''));
  }

  const FOLD_LINES = 8, FOLD_MIN = 2, FOLD_MAX = 50;
  function foldLines(n) {
    const v = typeof n === 'number' || (typeof n === 'string' && n.trim()) ? Math.round(Number(n)) : NaN;
    return Number.isFinite(v) ? Math.min(FOLD_MAX, Math.max(FOLD_MIN, v)) : FOLD_LINES;
  }
  /* A message folds only when it is more than a pixel taller than `lines` lines, so that rounding never folds one of
     exactly that many lines. */
  function folds(height, lineHeight, lines) {
    return height > lines * lineHeight + 1;
  }

  /* Whether the focused element `el` takes typed text. Answering a request does not take the focus away from one. */
  function inTextField(el) {
    if (!el) return false;
    return /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || '') || el.isContentEditable === true;
  }
  /* Whether 1, 2 and 3 answer a request rather than type: with the focus out of every text field, or, as in Claude
     Code's panel, in the message box `box` when its text has not changed for TYPING_MS and none of its
     lists is open. */
  const TYPING_MS = 1500;
  function keysAnswer(active, box, sinceTyped, listOpen) {
    if (!inTextField(active)) return true;
    return !!box && active === box && !listOpen && sinceTyped >= TYPING_MS;
  }

  /* A map that holds at most `count` entries and `chars` characters of keys and values together, `sizeOf` giving a
     value's. Setting an entry forgets the oldest ones past either limit, never the one just set. */
  function boundedCache(count, chars, sizeOf) {
    const map = new Map();
    let total = 0;
    const weight = (k, v) => String(k).length + (sizeOf(v) || 0);
    return {
      get: (k) => map.get(k),
      has: (k) => map.has(k),
      get size() { return map.size; },
      get chars() { return total; },
      set(k, v) {
        if (map.has(k)) total -= weight(k, map.get(k));
        map.set(k, v);
        total += weight(k, v);
        for (const [old, was] of map) {
          if (map.size <= count && total <= chars) break;
          if (old === k) continue;
          map.delete(old);
          total -= weight(old, was);
        }
        return this;
      },
    };
  }

  /* The types VS Code gives a drag of files from the Explorer or of editor tabs: a list of URIs, or JSON lists of them. */
  const URI_LIST = 'application/vnd.code.uri-list';
  const RESOURCE_URLS = 'resourceurls';
  const CODE_EDITORS = 'codeeditors';

  /* Whether a drag carries files from the system (`files`) and files VS Code itself drags (`resources`), read from its
     dataTransfer's `types`. */
  function dragKinds(types) {
    const list = types ? [...types].map((t) => String(t)) : [];
    const lower = list.map((t) => t.toLowerCase());
    return {
      files: list.includes('Files'),
      resources: [URI_LIST, RESOURCE_URLS, CODE_EDITORS].some((t) => lower.includes(t)),
    };
  }

  /* `/c:/x` as `c:/x`, the drive in lower case, as the Claude Code panel writes a Windows path. */
  const drivePath = (p) => (/^\/[A-Za-z]:\//.test(p) ? p.charAt(1).toLowerCase() + p.slice(2) : p);

  /* The path of a file: or vscode-remote: URI, the remote one's path on the machine the extension runs on; null for
     any other URI. */
  function uriPath(uri) {
    const u = String(uri || '').trim().replace(/[?#][\s\S]*$/, '');
    let p;
    if (u.startsWith('file://')) {
      p = u.slice('file://'.length);
      if (p && !p.startsWith('/')) p = `//${p}`;
    } else if (u.startsWith('vscode-remote://')) {
      const i = u.indexOf('/', 'vscode-remote://'.length);
      if (i < 0) return null;
      p = u.slice(i);
    } else return null;
    try { p = decodeURIComponent(p); } catch (_) { return null; }
    return p ? drivePath(p) : null;
  }

  /* The paths a drop of VS Code's own files carries, once each. The list of URIs comes first, else the two JSON lists,
     whose items are URIs or { resource } with a URI or a remote path. */
  function dropPaths(get) {
    const read = (t) => { try { return String(get(t) || ''); } catch (_) { return ''; } };
    const json = (t) => { try { const v = JSON.parse(read(t)); return Array.isArray(v) ? v : []; } catch (_) { return []; } };
    const list = read(URI_LIST);
    const items = list ? list.split(/\r?\n/) : [...json(RESOURCE_URLS), ...json(CODE_EDITORS)];
    const out = [];
    for (const it of items) {
      let p = null;
      if (typeof it === 'string') p = uriPath(it);
      else if (it && typeof it === 'object' && it.resource && typeof it.resource === 'object') {
        const r = it.resource;
        if (typeof r.external === 'string' && r.external) p = uriPath(r.external);
        else if (r.scheme === 'vscode-remote' && typeof r.path === 'string' && r.path) p = drivePath(r.path);
      }
      if (p && !out.includes(p)) out.push(p);
    }
    return out;
  }

  /* The note shown for dropped files the page cannot attach. It names at most three and counts the rest. */
  function dropRefused(names, atFiles) {
    const list = (Array.isArray(names) ? names : []).map((n) => String(n || 'a file'));
    if (!list.length) return '';
    const shown = list.length > 3 ? `${list.slice(0, 3).join(', ')} and ${list.length - 3} more` : list.join(', ');
    return `Could not attach ${shown}. Only images can be attached${atFiles ? '; use @ for a file in this project' : ''}.`;
  }

  /* What the plan bar (Agent Plus's media/plan-bar.js) calls on its clicks, each posting a message to the extension with
     `post`: the bar, or a row that another row waits for, opens the plan (at that row); "to decide" opens the question;
     the supervisor label opens the lead, as the badge does; a conversation that a row waits for opens that
     conversation. */
  function planBarCalls(post) {
    return {
      onOpen: (at) => post(at && at.row ? { type: 'planBarOpen', part: 'plan', row: String(at.row) } : { type: 'planBarOpen', part: 'plan' }),
      onAnswer: () => post({ type: 'planBarOpen', part: 'answer' }),
      onSupervisor: (t) => post({ type: 'openSupervisor', sourceId: t.sourceId, sessionId: t.sessionId, title: t.title }),
      onConversation: (t) => post({ type: 'planBarConversation', sourceId: t.sourceId, sessionId: t.sessionId, title: t.title }),
    };
  }

  return { highlightCode, openFence, markdownHtml, pacer, pathRefs, fileTurn, codePathRef, focusHidden, sideChanged, pinIndex, supervisorParts, badgeLanguage, planLanguage, planBarCalls, badgeWords, conversationChanges, touchedBy, senderWords, SENDER_COLORS, requestLines, questionAsking, foldedRequests, childEnded, keptSteps, childLastShown, foldLines, folds, inTextField, keysAnswer, TYPING_MS, boundedCache, dragKinds, uriPath, dropPaths, dropRefused, HIGHLIGHT_MAX, FOLDS_KEPT };
}));

(function () {
  /* The page's inline script may already hold the VS Code API, which a page can acquire only once
     (src/ui/page-rebuild.js). */
  const shared = typeof window === 'object' && window && typeof window.ChatVsCodeApi === 'function' ? window.ChatVsCodeApi : null;
  if (!shared && typeof acquireVsCodeApi !== 'function') return;
  const api = shared ? shared() : acquireVsCodeApi();
  const C = window.ChatComposer;
  const P = window.ChatPage;
  const HL = window.hljs && typeof window.hljs.highlight === 'function' ? window.hljs : null;
  /* The coloured HTML of the latest code blocks, since a reply that is still streaming is drawn again as it grows; the
     block it is still writing stays plain until it is closed (drawEntry). */
  const codeCache = P.boundedCache(120, 4e6, (html) => html.length);
  function codeHtml(str, lang) {
    if (!HL || !lang) return '';
    const key = `${lang}\n${str}`;
    let html = codeCache.get(key);
    if (html === undefined) {
      html = P.highlightCode(HL, str, lang);
      codeCache.set(key, html);
    }
    return html;
  }
  const md = typeof window.markdownit === 'function'
    ? window.markdownit({ html: false, linkify: true, breaks: true, highlight: codeHtml })
    : null;
  /* markdown-it drops file: addresses; an image link may name a local file by one. Scripts stay out. */
  if (md) md.validateLink = (url) => !/^\s*(javascript|vbscript):/i.test(url) && (!/^\s*data:/i.test(url) || /^\s*data:image\/(gif|png|jpeg|webp);/i.test(url));
  const KIT = window.agentPlusKit || null;

  const $ = (id) => document.getElementById(id);
  const log = $('log');
  const input = $('input');
  const form = $('composer');
  const bottom = $('bottom');
  const dock = $('dock');
  const stopBtn = $('stop');
  const sendBtn = $('send');
  const statusEl = $('status');
  const queuedEl = $('queued');
  const menuEl = $('menu');
  const attachEl = $('attachments');
  const noteEl = $('note');
  const selBtn = $('addSelection');
  const ctxPill = $('ctxPill');
  const ctxDrop = $('ctxDrop');
  const dropCover = $('dropCover');
  const attachBtn = $('attach');
  const attachFile = $('attachFile');
  const slashBtn = $('slashBtn');
  const modelSel = $('model');
  const infoBtn = $('infoBtn');
  const infoBox = $('infoBox');
  const bgEl = $('background');
  const bgSum = bgEl.querySelector('summary');
  const bgList = bgEl.querySelector('.bg-list');
  const soundBtn = $('sound');
  const navBtn = $('navBtn');
  const subBtn = $('subBtn');
  const rail = $('rail');
  const outlineEl = $('outline');
  const outlineList = outlineEl.querySelector('.outline-list');
  const outlineFilter = outlineEl.querySelector('.outline-filter');
  /* The settings shown next to the model, by the id the conversation's options() gives them. */
  const optionSels = { mode: $('mode'), effort: $('effort') };
  const ring = $('ring');
  const ringFill = ring.querySelector('.fill');
  const ringLabel = el('span', 'ring-label');
  ring.appendChild(ringLabel);
  const RING = 2 * Math.PI * 6;
  /* The fill's round caps reach half its 2.5px stroke past each end of the dash. */
  const RING_CAPS = 2.5;
  const MAX_IMAGES = 8;
  const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
  const BASE_PLACEHOLDER = 'Ask OpenCode…';
  const BUSY_PLACEHOLDER = 'Queue another message…';

  const nodes = new Map();
  /* The entries of `nodes` in the log's order, for walking it from the end. */
  const ordered = [];
  /* For each turn, the latest row that is neither the user's message nor the figures; the figures are drawn on it. */
  const turnLast = new Map();
  const userEntries = [];
  /* True while a 'reset' draws the whole log. */
  let resetting = false;
  /* Rows of a reset that are not in the log yet, kept in order outside the page. drawFrame moves them into the log
     a slice at a time, so that no frame lays out or draws all of a long conversation. */
  const staged = document.createElement('div');
  const SLICE_MS = 25;
  function lastEntry(ok) {
    for (let i = ordered.length - 1; i >= 0; i--) if (ok(ordered[i])) return ordered[i];
    return null;
  }
  const toRender = new Set();
  let head = null;
  let skew = 0;
  let supBadge = { mode: 'auto', ui: '' };
  const supLang = () => P.badgeLanguage(supBadge.mode, supBadge.ui);
  const planLang = () => P.planLanguage(supBadge.mode, supBadge.ui);
  let ticker = null;
  let frame = 0;
  let stick = true;
  /* Where scrollEnd last put the log. */
  let endTop = -1;

  /* Page features the extension turned on (caps). */
  let caps = { images: false, files: false, selection: false, rewind: false, info: false, replyImages: false, connect: false, forkFrom: false, detached: false };
  let lastModels = null;
  let composerSet = { ctrlEnter: false, attachFile: true, attachSelection: true };
  /* What the editor offers ({ selection, file }), and the keys of what the user removed from this message. */
  let editorCtx = { selection: null, file: null };
  const dropped = new Set();
  let perm = { shown: false, auto: false, bypass: false };
  let lastOptions = [];
  let sound = { shown: false, on: false };
  /* The last head's status and pending count, which the chimes compare against; null until the first reset. */
  let heard = null;
  let commands = [];
  let selectionLabel = '';
  const images = [];
  const selections = [];
  let picked = [];
  let attSeq = 0;
  /* The open list under the input: { kind: 'slash' | 'at', items, index, token, loading? }. */
  let menu = null;
  let fileSeq = 0;
  let fileTimer = 0;
  let noteTimer = 0;
  /* agentPlusKit's mention index, or null. */
  let convIx = null;
  let convRev = -1;
  let convSelf = null;
  let convList = [];
  /* Each listed conversation's title colour, keyed by `<sourceId>:<sessionId>` in lower case. */
  let colorBy = new Map();
  /* The supervisors of this conversation, as lower-case `<sourceId>:<sessionId>` keys ('supervisors'). */
  let supKeys = new Set();
  /* The list of the user's messages and the subagent filter, as the user last left them in this page. */
  const kept = api.getState() || {};
  let outlineOpen = kept.outline === true;
  let hideSubs = kept.hideSubagents === true;
  /* Ids of the folded permission requests; the page's saved state keeps them across a reload. */
  let foldedAsks = P.foldedRequests(kept.foldedRequests, '', false);
  let sideFrame = 0;
  /* Focus view and the pinned prompt, as the extension's settings have them; `toggle` shows the Focus button. */
  let view = { focus: false, pin: true, toggle: false };
  /* How many lines a folded message shows ('fold' { lines }). */
  let foldAt = P.foldLines(null);

  const DECISION_WORDS = {
    allowOnce: 'Allowed once',
    allowSession: 'Allowed in this project',
    deny: 'Denied',
    cancelled: 'The turn ended before an answer',
    answered: 'Answered',
    dismissed: 'Dismissed',
  };
  const TOOL_STATE_WORDS = { running: 'Running…', done: '', error: '', aborted: 'Stopped' };
  const CHILD_STATE_WORDS = { running: 'Running…', done: 'Finished', stopped: 'Stopped', failed: 'Failed' };
  const KEYS = { allowOnce: '1', allowSession: '2', deny: '3' };

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function icon(name) {
    const i = el('i', `codicon codicon-${name}`);
    i.setAttribute('aria-hidden', 'true');
    return i;
  }
  /* The supervisor's mark, a compass in the colour of the text around it. It is drawn because an emoji shows as an
     empty box on a machine without an emoji font. */
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function compass() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'sup-compass');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    const ring = document.createElementNS(SVG_NS, 'circle');
    ring.setAttribute('cx', '8');
    ring.setAttribute('cy', '8');
    ring.setAttribute('r', '6.5');
    const needle = document.createElementNS(SVG_NS, 'path');
    needle.setAttribute('d', 'M10.9 5.1 9.1 9.1 5.1 10.9 6.9 6.9Z');
    svg.append(ring, needle);
    return svg;
  }
  const p2 = (n) => String(n).padStart(2, '0');
  /* HH:MM:SS, with MM/DD in front for a day other than today, as Claude Code Plus writes its times (agentPlusKit). */
  function stamp(ms) {
    if (!ms) return '';
    if (KIT) return KIT.stamp(ms);
    const d = new Date(ms);
    return `${p2(d.getMonth() + 1)}/${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
  }
  function clock(ms) {
    const d = new Date(ms);
    return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
  }
  function seconds(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    return m < 60 ? `${m}m${p2(s % 60)}s` : `${Math.floor(m / 60)}h${p2(m % 60)}m`;
  }
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dayOf(ms) {
    const d = new Date(ms);
    return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
  }
  const hostNow = () => Date.now() + skew;

  /* ---------- files a reply names ---------- */

  /* path -> { ok, at }, the extension's latest answer; a missing file is checked again after FILE_RETRY_MS. */
  const fileState = new Map();
  const fileAsk = new Set();
  const fileAsked = new Set();
  /* Paths to check past the extension's cache: the file of a call that has just ended may have just been written. */
  const fileFresh = new Set();
  let fileAskTimer = 0;
  const FILE_RETRY_MS = 4000;
  /* The paths each linkFiles call found, so that an answer redraws only the entries that name them. */
  let filesSeen = null;
  function askFiles() {
    fileAskTimer = 0;
    const paths = [...fileAsk].slice(0, 200);
    for (const p of paths) { fileAsk.delete(p); fileAsked.add(p); }
    const fresh = paths.filter((p) => fileFresh.delete(p));
    if (paths.length) api.postMessage({ type: 'checkPaths', paths, ...(fresh.length ? { fresh } : {}) });
    if (fileAsk.size) fileAskTimer = setTimeout(askFiles, 120);
  }
  /* Whether `p` is known to be a file; with no answer yet, it asks the extension. */
  function fileOk(p) {
    if (filesSeen) filesSeen.add(p);
    const got = fileState.get(p);
    if (got && (got.ok || Date.now() - got.at < FILE_RETRY_MS)) return got.ok;
    if (!fileAsked.has(p) && !fileAsk.has(p)) {
      fileAsk.add(p);
      if (!fileAskTimer) fileAskTimer = setTimeout(askFiles, 120);
    }
    return false;
  }
  function fileLink(ref, text) {
    const a = el('a', 'file-link', text);
    a.setAttribute('href', '#');
    a.dataset.path = ref.path;
    if (ref.line) a.dataset.line = String(ref.line);
    if (ref.col) a.dataset.col = String(ref.col);
    a.title = `Open ${ref.path}${ref.line ? ` at line ${ref.line}` : ''}`;
    return a;
  }
  /* Links the paths in `target` that are files: inline code that is just a path, a web link markdown-it guessed from a
     file name (README.md), and paths in the text. Code blocks and other links stay as they are. */
  function linkFiles(target) {
    if (!P) return;
    for (const code of [...target.querySelectorAll('code')]) {
      if (code.closest('pre, a')) continue;
      const ref = P.codePathRef(code.textContent);
      if (!ref || !fileOk(ref.path)) continue;
      const a = fileLink(ref);
      code.replaceWith(a);
      a.appendChild(code);
    }
    for (const a of [...target.querySelectorAll('a[href]')]) {
      const text = a.textContent;
      if (a.classList.contains('conv-link') || a.getAttribute('href') !== `http://${text}`) continue;
      const ref = P.codePathRef(text);
      if (ref && fileOk(ref.path)) a.replaceWith(fileLink(ref, text));
    }
    const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT,
      { acceptNode: (n) => (n.parentElement && n.parentElement.closest('a, pre, code') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const texts = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n);
    for (const node of texts) {
      const value = node.nodeValue;
      const refs = P.pathRefs(value).filter((r) => fileOk(r.path));
      if (!refs.length) continue;
      const frag = document.createDocumentFragment();
      let at = 0;
      for (const r of refs) {
        if (r.index > at) frag.appendChild(document.createTextNode(value.slice(at, r.index)));
        frag.appendChild(fileLink(r, value.slice(r.index, r.index + r.length)));
        at = r.index + r.length;
      }
      if (at < value.length) frag.appendChild(document.createTextNode(value.slice(at)));
      node.replaceWith(frag);
    }
  }
  /* The file of a read, edit or write row; the summary links it once the panel confirms the file exists. */
  function paintToolFile(entry, ended) {
    const f = entry.item && entry.item.file;
    if (f && ended && !(fileState.get(f.path) || {}).ok) { fileState.delete(f.path); fileAsked.delete(f.path); fileFresh.add(f.path); }
    filesSeen = entry.paths = new Set();
    const ok = !!f && fileOk(f.path);
    filesSeen = null;
    entry.summary.classList.toggle('file-link', ok);
    if (ok) {
      entry.summary.dataset.path = f.path;
      if (f.line) entry.summary.dataset.line = String(f.line); else delete entry.summary.dataset.line;
      entry.summary.title = `Open ${f.path}${f.line ? ` at line ${f.line}` : ''}`;
    } else {
      delete entry.summary.dataset.path;
      delete entry.summary.dataset.line;
    }
  }
  /* A path that turns out to be a file is linked where the reply is already drawn; a reply is drawn again only to
     remove the link to a file that is gone. */
  function filesAnswered(results) {
    const linked = new Set(), unlinked = new Set();
    for (const r of Array.isArray(results) ? results : []) {
      if (!r || typeof r.path !== 'string') continue;
      fileAsked.delete(r.path);
      const was = fileState.get(r.path);
      fileState.delete(r.path);
      fileState.set(r.path, { ok: r.ok === true, at: Date.now() });
      const turn = P.fileTurn(was, r.ok === true);
      if (turn === 'linked') linked.add(r.path);
      else if (turn === 'unlinked') unlinked.add(r.path);
    }
    while (fileState.size > 3000) fileState.delete(fileState.keys().next().value);
    if (!linked.size && !unlinked.size) return;
    const names = (e, set) => { for (const p of e.paths) if (set.has(p)) return true; return false; };
    for (const e of ordered) {
      if (!e.paths) continue;
      const gone = names(e, unlinked);
      if (!gone && !names(e, linked)) continue;
      if (e.item && e.item.kind === 'tool') paintToolFile(e);
      else if (!e.text) continue;
      else if (gone) scheduleRender(e);
      /* A newer text is waiting to be drawn, and drawing it links the file anyway. */
      else if (e.rendered === e.text) { filesSeen = e.paths; linkFiles(e.body); filesSeen = null; }
    }
  }

  /* ---------- markdown ---------- */

  function renderMarkdown(target, text, plainOpen) {
    if (!md) {
      target.textContent = text;
      target.classList.add('plain');
      return;
    }
    target.innerHTML = P.markdownHtml(md, C.driveSlashes(text), plainOpen);
    placeImages(target);
    linkConversations(target);
    linkFiles(target);
    for (const pre of target.querySelectorAll('pre')) {
      const wrap = el('div', 'code');
      pre.replaceWith(wrap);
      wrap.appendChild(pre);
      const btn = el('button', 'copy');
      btn.type = 'button';
      btn.title = 'Copy code';
      btn.setAttribute('aria-label', 'Copy code');
      btn.appendChild(icon('copy'));
      wrap.appendChild(btn);
    }
  }

  /* The reply the running turn is writing: the last entry, while the conversation is not idle. */
  const streaming = (entry) => !!head && head.status !== 'idle' && ordered[ordered.length - 1] === entry;
  /* Entries whose last, still open code block was drawn plain; they are drawn again once the turn ends. */
  const plainOpen = new Set();
  function drawEntry(e) {
    const open = streaming(e) && P.openFence(e.text);
    filesSeen = e.paths = new Set();
    linksSeen = e.links = new Set();
    renderMarkdown(e.body, e.text, open);
    filesSeen = null;
    linksSeen = null;
    e.rendered = e.text;
    if (open) plainOpen.add(e); else plainOpen.delete(e);
  }
  function scheduleRender(entry) {
    toRender.add(entry);
    if (!frame) frame = requestAnimationFrame(drawFrame);
  }
  function drawFrame() {
    frame = 0;
    const until = performance.now() + SLICE_MS;
    const waiting = [...toRender];
    let drew = false;
    let i = waiting.length - 1;
    for (; i >= 0 && performance.now() < until; i--) {
      const e = waiting[i];
      if (staged.contains(e.el)) continue;
      drawEntry(e);
      toRender.delete(e);
      drew = true;
    }
    if (i < 0 && showStaged(until)) drew = true;
    if (drew && stick) scrollEnd();
    if (!frame && (staged.lastChild || toRender.size)) frame = requestAnimationFrame(drawFrame);
  }
  /* The line down a reply runs between the dots of its first and last shown rows (chat.css .tl[data-line]).
     A row the subagent filter or Focus view hides, or a question's hidden call, neither ends a reply's rows nor joins
     them; anything else shown between rows ends them. Each shown entry also gets data-next for what follows it: "reply"
     before a reply's text, "row" before another row on the line, nothing before anything else. chat.css sets the gap
     under your message and under an open call's box from it. */
  function markLines() {
    const b = document.body.classList;
    const shown = (n) => !n.hidden && !(b.contains('hide-subagents') && n.classList.contains('sub-hide'))
      && !(b.contains('focus-view') && n.classList.contains('focus-out'));
    const next = (n, v) => {
      if (v) { if (n.dataset.next !== v) n.dataset.next = v; } else if (n.dataset.next !== undefined) delete n.dataset.next;
    };
    let run = [];
    let before = null;
    const close = () => {
      run.forEach((n, i) => {
        const v = [i === 0 ? 'first' : '', i === run.length - 1 ? 'last' : ''].filter(Boolean).join(' ');
        if (n.dataset.line !== v) n.dataset.line = v;
      });
      run = [];
    };
    for (let n = log.firstElementChild; n; n = n.nextElementSibling) {
      if (!shown(n)) continue;
      const row = n.classList.contains('tl');
      if (before) next(before, row ? (n.classList.contains('reply') ? 'reply' : 'row') : '');
      before = n;
      if (row) run.push(n);
      else close();
    }
    if (before) next(before, '');
    close();
  }
  function showStaged(until, through) {
    if (!staged.lastChild) return false;
    const slice = document.createDocumentFragment();
    const folds = [];
    let row;
    do {
      row = staged.lastChild;
      slice.prepend(row);
      const e = nodes.get(row.dataset.id);
      if (e && toRender.has(e)) { drawEntry(e); toRender.delete(e); }
      if (e && e.clip) folds.push(e);
    } while (row !== through && staged.lastChild && (until === undefined || performance.now() < until));
    log.prepend(slice);
    markLines();
    /* Fold them now, before the frame's layout. If foldWatch folded them after it, the whole log would be laid out
       and prepainted a second time. */
    paintFolds(folds);
    if (!frame && (staged.lastChild || toRender.size)) frame = requestAnimationFrame(drawFrame);
    schedulePin();
    return true;
  }
  /* A streaming reply is drawn at the pace P.pacer sets, so that a long one does not take every frame. */
  const pace = P.pacer({
    draw: (e) => { if (e.rendered === e.text) return; drawEntry(e); if (stick) scrollEnd(); },
    now: () => performance.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (t) => clearTimeout(t),
  });
  /* At the end of a turn, the entries in plainOpen are drawn again with their code coloured. */
  function turnEnded() {
    pace.flush();
    for (const e of plainOpen) scheduleRender(e);
    plainOpen.clear();
  }

  /* ---------- items ---------- */

  function metaRow(cls) {
    const meta = el('div', `meta${cls ? ` ${cls}` : ''}`);
    const time = el('span', 'time');
    meta.appendChild(time);
    return { meta, time };
  }

  /* The time each turn's message was sent, which each reply row's delay is measured from. */
  const turnSent = new Map();
  /* Sets a node's text only when it differs: writing the same text still makes the page lay it out again. */
  function put(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }
  /* A row's time, or `shown` in its place, then its delay after the turn's message. */
  function stampIn(target, item, shown) {
    put(target, shown || stamp(item.at));
    const sent = item.turn != null ? turnSent.get(item.turn) : 0;
    let after = target.nextElementSibling && target.nextElementSibling.classList.contains('elapsed') ? target.nextElementSibling : null;
    if (sent && item.at >= sent) {
      if (!after) { after = el('span', 'elapsed'); target.after(after); }
      put(after, seconds(item.at - sent));
    } else if (after) after.remove();
  }

  /* The tag on a request or tool that came from a subagent. */
  function fromSubagent(target, sub) {
    target.hidden = !sub;
    target.textContent = sub ? `from subagent ${sub.title || sub.childId}` : '';
    target.title = sub ? `Subagent session ${sub.childId}` : '';
  }

  /* A subagent's progress: its title and state, the last thing it did, and its steps on demand. Once it has ended under
     the call that started it, the title line is replaced by the two lines Claude Code writes under its Agent row: the
     start and end times, then how it ended followed by Its steps. */
  function childBox() {
    const c = { box: el('div', 'child'), ended: false };
    c.head = el('div', 'child-head');
    c.title = el('span', 'child-title');
    c.state = el('span', 'child-state');
    c.head.append(el('span', 'child-label', 'Subagent'), c.title, c.state);
    c.last = el('div', 'child-last');
    c.time = el('div', 'child-time');
    c.end = el('div', 'child-end');
    c.endState = el('span', 'child-end-state');
    c.end.append(c.endState);
    c.details = el('details', 'child-steps');
    c.sum = el('summary');
    c.details.append(c.sum);
    c.list = el('div', 'child-list');
    c.list.hidden = true;
    c.details.addEventListener('toggle', () => { c.list.hidden = !c.details.open; if (c.details.open) childList(c); });
    c.box.append(c.head, c.last, c.details, c.list);
    return c;
  }
  function stepRow(e, open) {
    if (e.kind !== 'tool') return el('div', e.kind === 'reasoning' ? 'child-reasoning' : 'child-text', e.text);
    const d = el('details', `child-tool state-${e.state}`);
    const s = el('summary');
    s.append(el('span', 'tool-name', e.name), el('span', 'tool-summary', e.summary || ''), el('span', 'tool-state', TOOL_STATE_WORDS[e.state] || ''));
    d.append(s);
    if (e.result) d.append(el('pre', null, e.result));
    d.dataset.step = e.id || '';
    d.open = open.has(d.dataset.step);
    return d;
  }
  /* The steps' rows; a step unchanged since they were last drawn keeps its row, and a call's row that is drawn again
     stays open if it was. */
  function childList(c) {
    const child = c.child;
    if (!child) return;
    const was = c.drawn;
    const keep = P.keptSteps(was, child);
    const open = new Set(was ? was.rows.filter((r) => r.open && r.dataset.step).map((r) => r.dataset.step) : []);
    const rows = (child.entries || []).map((e, i) => (keep[i] >= 0 ? was.rows[keep[i]] : stepRow(e, open)));
    c.drawn = { dropped: child.dropped || 0, entries: child.entries || [], rows };
    if (child.dropped) {
      if (!c.more) c.more = el('div', 'child-more');
      c.more.textContent = `${child.dropped} earlier step${child.dropped === 1 ? '' : 's'} not shown`;
    }
    const all = child.dropped ? [c.more, ...rows] : rows;
    const shown = c.list.children;
    if (all.length !== shown.length || all.some((r, i) => shown[i] !== r)) c.list.replaceChildren(...all);
  }
  function fillChild(c, child, result, inCall) {
    c.child = child;
    const ended = P.childEnded(child, inCall);
    if (ended !== c.ended) {
      c.ended = ended;
      if (ended) { c.end.append(c.details); c.box.replaceChildren(c.time, c.end, c.last, c.list); }
      else { c.box.replaceChildren(c.head, c.last, c.details, c.list); }
    }
    c.box.className = `child state-${child.status}${ended ? ' ended' : ''}`;
    c.title.textContent = child.title || 'Subagent';
    const word = `${CHILD_STATE_WORDS[child.status] || ''}${child.error ? `: ${child.error}` : ''}`;
    c.state.textContent = word;
    c.endState.textContent = word;
    c.end.title = child.title ? `Subagent: ${child.title}` : '';
    c.time.textContent = child.since ? `${stamp(child.since)}${child.ended ? `→${clock(child.ended)}` : ''}` : '';
    c.time.hidden = !child.since;
    c.last.textContent = child.last || '';
    c.last.hidden = !P.childLastShown(child, result);
    const n = (child.entries || []).length + (child.dropped || 0);
    c.sum.textContent = `Its steps (${n})`;
    c.details.hidden = !n;
    c.list.hidden = !n || !c.details.open;
    if (c.details.open) childList(c);
  }

  /* The submitted values as one line for the settled card, such as "Color: Red; Notes: fine". */
  function answerText(item, values) {
    const parts = [];
    for (const f of (item && item.fields) || []) {
      const v = values[f.key];
      const label = (x) => ((f.options || []).find((o) => o.value === x) || { label: x }).label;
      let shown = Array.isArray(v) ? v.map(label) : f.type === 'boolean' ? [v ? 'Yes' : 'No'] : v ? [f.options ? label(v) : String(v)] : [];
      const other = f.otherKey && typeof values[f.otherKey] === 'string' ? values[f.otherKey].trim() : '';
      if (other) shown = f.type === 'multi' ? [...shown, other] : [other];
      if (shown.length) parts.push(`${f.title}: ${shown.join(', ')}`);
    }
    return parts.join('; ');
  }

  /* Builds a question's form, one fieldset per field; `values()` reads the answers back. */
  function questionForm(entry, item) {
    const inputs = [];
    const name = (k) => `${item.requestId}:${k}`;
    for (const f of item.fields || []) {
      const box = el('fieldset', 'q-field');
      box.append(el('legend', null, `${f.title}${f.required ? ' *' : ''}`));
      if (!inputs.length && item.message && item.message !== 'Questions') box.append(el('div', 'q-ask', item.message));
      if (f.description && f.description !== f.title && f.description !== item.message) box.append(el('div', 'q-desc', f.description));
      if (f.type === 'choice' || f.type === 'multi') {
        const defaults = Array.isArray(f.default) ? f.default.map(String) : f.default != null ? [String(f.default)] : [];
        for (const o of f.options) {
          const label = el('label', 'q-option');
          const i = el('input');
          i.type = f.type === 'choice' ? 'radio' : 'checkbox';
          i.name = name(f.key);
          i.value = o.value;
          i.checked = defaults.includes(o.value);
          label.append(i, el('span', null, o.label));
          if (o.description && o.description !== o.label) label.append(el('span', 'q-hint', o.description));
          box.append(label);
          inputs.push(i);
        }
        if (f.otherKey) {
          const other = el('input', 'q-other');
          other.type = 'text';
          other.name = name(f.otherKey);
          other.placeholder = f.otherLabel || 'Your own answer';
          box.append(other);
          inputs.push(other);
        }
      } else if (f.type === 'boolean') {
        const label = el('label', 'q-option');
        const i = el('input');
        i.type = 'checkbox';
        i.name = name(f.key);
        i.checked = f.default === true;
        i.dataset.bool = '1';
        label.append(i, el('span', null, 'Yes'));
        box.append(label);
        inputs.push(i);
      } else {
        const i = el('input', 'q-text');
        i.type = f.type === 'number' || f.type === 'integer' ? 'number' : 'text';
        if (f.type === 'integer') i.step = '1';
        if (f.type === 'number') i.step = 'any';
        if (typeof f.minimum === 'number') i.min = String(f.minimum);
        if (typeof f.maximum === 'number') i.max = String(f.maximum);
        if (f.maxLength) i.maxLength = f.maxLength;
        if (f.default != null) i.value = String(f.default);
        i.name = name(f.key);
        box.append(i);
        inputs.push(i);
      }
      entry.form.appendChild(box);
    }
    entry.inputs = inputs;
    /* Submit looks idle, as Claude Code draws it, until a choice is picked or a box has text; a yes-or-no counts as answered. */
    const answered = () => !inputs.length || inputs.some((i) => (i.dataset.bool ? true : i.type === 'radio' || i.type === 'checkbox' ? i.checked : !!i.value.trim()));
    const paint = () => entry.submit.classList.toggle('idle', !answered());
    entry.form.addEventListener('input', paint);
    entry.form.addEventListener('change', paint);
    paint();
    entry.values = () => {
      const out = {};
      for (const f of item.fields || []) {
        const own = inputs.filter((i) => i.name === name(f.key));
        if (f.type === 'choice') out[f.key] = (own.find((i) => i.checked) || {}).value || '';
        else if (f.type === 'multi') out[f.key] = own.filter((i) => i.checked).map((i) => i.value);
        else if (f.type === 'boolean') out[f.key] = !!(own[0] && own[0].checked);
        else out[f.key] = own[0] ? own[0].value : '';
        if (f.otherKey) {
          const o = inputs.find((i) => i.name === name(f.otherKey));
          out[f.otherKey] = o ? o.value : '';
        }
      }
      return out;
    };
  }

  function restoreAnswer(entry, item) {
    const prefix = `${item.requestId}:`;
    for (const i of entry.inputs || []) {
      const v = item.answer[i.name.slice(prefix.length)];
      if (i.type === 'radio' || i.type === 'checkbox') i.checked = i.dataset.bool ? v === true : Array.isArray(v) ? v.includes(i.value) : v === i.value;
      else i.value = v == null ? '' : String(v);
    }
  }

  /* A call's input: a command as typed, anything else as its JSON. */
  function inputShown(text) {
    const raw = String(text || '');
    try {
      const v = JSON.parse(raw);
      if (v && typeof v.command === 'string') return v.command;
    } catch (_) { /* clipped or not JSON */ }
    return raw;
  }
  /* inputShown(raw) for a tool row, cached on the entry until the raw input changes. */
  function shownInput(entry, raw) {
    if (entry.inputText === undefined || entry.inputRaw !== raw) { entry.inputRaw = raw; entry.inputText = inputShown(raw); }
    return entry.inputText;
  }
  /* Sets the text of `target` unless it is what was last set there through the entry's `key`, which spares
     comparing against or replacing a long text on every update. */
  function setText(entry, key, target, text) {
    if (entry[key] === text) return;
    entry[key] = text;
    target.textContent = text;
  }

  /* An edit's change: a row per line, red for removed and green for added, with line numbers when the whole file was
     compared; folded unchanged runs and the rows past the view model's limit are counted. */
  function drawChange(box, change) {
    if (!change) { box.replaceChildren(); return; }
    const rows = [];
    const numbered = change.rows.some((r) => r.o || r.n);
    for (const r of change.rows) {
      if (r.k === '~') { rows.push(el('div', 'diff-row d-gap', `${r.count} unchanged line${r.count === 1 ? '' : 's'}`)); continue; }
      if (r.k === 'f') { rows.push(el('div', 'diff-row d-file', r.t)); continue; }
      if (r.k === '@') { rows.push(el('div', 'diff-row d-hunk', r.t || '')); continue; }
      const row = el('div', `diff-row ${r.k === '+' ? 'd-add' : r.k === '-' ? 'd-del' : 'd-ctx'}`);
      if (numbered) row.append(el('span', 'diff-n', String((r.k === '-' ? r.o : r.n) || '')));
      row.append(el('span', 'diff-sign', r.k === ' ' ? '' : r.k), el('span', 'diff-text', r.t));
      rows.push(row);
    }
    /* Only the rows scroll, so that the count of those left out shows under them. */
    const list = el('div', 'diff-rows');
    list.replaceChildren(...rows);
    box.replaceChildren(list);
    if (change.more) box.appendChild(el('div', 'diff-more', `${change.more} more line${change.more === 1 ? '' : 's'} not shown`));
  }
  function changeLabel(target, change) {
    if (change.kind === 'write') { target.textContent = `${change.added} line${change.added === 1 ? '' : 's'}`; return; }
    const parts = [];
    if (change.added || !change.removed) parts.push(el('span', 'n-add', `+${change.added}`));
    if (change.removed) parts.push(el('span', 'n-del', `-${change.removed}`));
    target.replaceChildren(...parts.flatMap((p, i) => (i ? [document.createTextNode(' '), p] : [p])));
  }

  /* A todowrite call's list, a row per item. */
  const TODO_ICONS = { pending: 'circle-large-outline', in_progress: 'circle-large-filled', completed: 'pass-filled', cancelled: 'circle-slash' };
  const TODO_WORDS = { pending: 'To do', in_progress: 'In progress', completed: 'Done', cancelled: 'Cancelled' };
  function drawTodos(box, todos) {
    box.replaceChildren(...(todos || []).map((t) => {
      const row = el('div', `todo todo-${t.status}`);
      row.title = TODO_WORDS[t.status] || '';
      row.append(icon(TODO_ICONS[t.status] || TODO_ICONS.pending), el('span', 'todo-text', t.content));
      return row;
    }));
  }

  function toolRow(cls, label) {
    const row = el('div', `tool-row ${cls}`);
    const pre = el('pre');
    row.append(el('div', 'tool-row-label', label), pre);
    return { row, pre };
  }

  /* A long message from the user or a supervisor shows its first `foldAt` lines, the last of them fading out, as Claude
     Code's panel folds the user's messages. */
  const foldOf = new WeakMap();
  /* A message is folded once it is laid out; a page drawn again from scratch folds all of its messages here, after
     one layout. */
  const foldWatch = new ResizeObserver((list) => paintFolds(list.map((r) => foldOf.get(r.target)).filter(Boolean)));
  function foldButton(entry, cls, text) {
    const b = el('button', cls, text);
    b.type = 'button';
    b.hidden = true;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      entry.unfolded = cls === 'fold-more';
      paintFold(entry);
      (entry.unfolded ? entry.less : entry.more).focus({ preventScroll: true });
    });
    return b;
  }
  function measureFold(entry) {
    return entry.clip ? { line: parseFloat(getComputedStyle(entry.body).lineHeight) || 19.5, height: entry.clip.scrollHeight } : null;
  }
  function paintFold(entry) {
    const m = measureFold(entry);
    if (m) applyFold(entry, m);
  }
  /* Measures every message before folding any: measuring between folds would lay the page out once per message. */
  function paintFolds(entries) {
    const sizes = entries.map(measureFold);
    entries.forEach((e, i) => { if (sizes[i]) applyFold(e, sizes[i]); });
  }
  function applyFold(entry, { line, height }) {
    const long = P.folds(height, line, foldAt);
    const folded = long && !entry.unfolded;
    entry.clip.classList.toggle('folded', folded);
    const max = folded ? `${foldAt * line}px` : '';
    if (entry.clip.style.maxHeight !== max) entry.clip.style.maxHeight = max;
    entry.more.hidden = !folded;
    entry.less.hidden = !(long && entry.unfolded);
  }
  function setFold(lines) {
    foldAt = P.foldLines(lines);
    document.body.style.setProperty('--fold-lines', String(foldAt));
    paintFolds(ordered.filter((e) => e.clip));
    schedulePin();
  }

  function create(item) {
    const entry = { item: null, text: null, rendered: null };
    switch (item.kind) {
      case 'user': {
        entry.el = el('div', 'msg user');
        const { meta, time } = metaRow();
        entry.meta = meta;
        entry.time = time;
        entry.rewindBtn = el('button', 'rewind');
        entry.rewindBtn.type = 'button';
        entry.rewindBtn.append(icon('discard'), el('span', null, 'Rewind to here'));
        entry.rewindBtn.title = 'Experimental: in Git repositories, clicking immediately restores files changed after this '
          + 'message; Cancel undoes the restore.';
        entry.rewindBtn.hidden = true;
        entry.forkBtn = el('button', 'fork');
        entry.forkBtn.type = 'button';
        entry.forkBtn.append(icon('repo-forked'), el('span', null, 'Fork from here'));
        entry.forkBtn.title = 'Copy the conversation before this message into a new one, in a new tab';
        entry.forkBtn.hidden = true;
        const actions = el('div', 'user-actions');
        actions.append(entry.forkBtn, entry.rewindBtn);
        const box = el('div', 'user-box');
        entry.box = box;
        entry.body = el('div', 'bubble');
        entry.att = el('div', 'user-att');
        /* The time folds with the words, so that they still wrap under it. */
        entry.clip = el('div', 'fold-clip');
        entry.clip.append(meta, entry.body);
        entry.more = foldButton(entry, 'fold-more', 'Show more');
        entry.less = foldButton(entry, 'fold-less', 'Show less');
        const fold = el('div', 'fold');
        fold.append(entry.clip, entry.more);
        box.append(fold, entry.less, entry.att);
        entry.el.append(box, actions);
        foldOf.set(entry.body, entry);
        foldWatch.observe(entry.body);
        break;
      }
      case 'text': {
        entry.el = el('div', 'msg reply tl');
        const { meta, time } = metaRow();
        entry.meta = meta;
        entry.time = time;
        entry.body = el('div', 'md');
        entry.el.append(meta, entry.body);
        break;
      }
      case 'reasoning': {
        entry.el = el('details', 'reasoning tl');
        const summary = el('summary');
        entry.time = el('span', 'time');
        summary.append(entry.time, el('span', 'label', 'Thinking'));
        entry.body = el('div', 'md');
        entry.el.append(summary, entry.body);
        break;
      }
      case 'tool': {
        entry.el = el('div', 'tool tl');
        const { meta, time } = metaRow();
        entry.time = time;
        entry.head = el('div', 'tool-head');
        entry.head.setAttribute('role', 'button');
        entry.head.tabIndex = 0;
        entry.name = el('span', 'tool-name');
        entry.summary = el('span', 'tool-summary');
        entry.from = el('span', 'from-sub');
        entry.state = el('span', 'tool-state');
        entry.head.append(entry.name, entry.summary, entry.from, entry.state, el('span', 'chev'));
        entry.bodyBox = el('div', 'tool-body');
        const inRow = toolRow('tool-in', 'IN');
        const outRow = toolRow('tool-out', 'OUT');
        entry.inBox = inRow.row;
        entry.inPre = inRow.pre;
        entry.outBox = outRow.row;
        entry.outPre = outRow.pre;
        entry.todoBox = el('div', 'todo-list');
        entry.diffBox = el('div', 'tool-diff');
        entry.bodyBox.append(entry.todoBox, entry.diffBox, entry.inBox, entry.outBox);
        entry.el.append(meta, entry.head, entry.bodyBox);
        break;
      }
      case 'permission': {
        entry.el = el('div', 'permission');
        const { meta, time } = metaRow();
        entry.time = time;
        entry.heading = el('div', 'perm-title');
        entry.fold = el('button', 'perm-fold');
        entry.fold.type = 'button';
        entry.what = el('div', 'perm-what');
        entry.desc = el('div', 'perm-desc');
        entry.detail = el('pre', 'perm-detail');
        entry.path = el('div', 'perm-path');
        entry.actions = el('div', 'perm-actions');
        const button = (decision, label, cls) => {
          const b = el('button', cls, label);
          b.type = 'button';
          b.dataset.decision = decision;
          b.dataset.key = KEYS[decision];
          return b;
        };
        entry.decide = [
          button('allowOnce', 'Allow once', 'primary'),
          button('allowSession', 'Allow in this project', ''),
          button('deny', 'Deny', ''),
        ];
        entry.diffBtn = el('button', 'diff', 'View diff');
        entry.diffBtn.type = 'button';
        entry.actions.append(...entry.decide, entry.diffBtn);
        entry.hint = el('div', 'prompt-hint', 'Press 1, 2 or 3 to answer · Esc stops the turn');
        entry.result = el('div', 'perm-result');
        entry.el.append(meta, entry.heading, entry.what, entry.desc, entry.detail, entry.path, entry.actions, entry.hint, entry.result);
        break;
      }
      case 'question': {
        entry.el = el('div', 'question');
        const { meta, time } = metaRow();
        entry.time = time;
        entry.heading = el('div', 'perm-title');
        entry.form = el('form', 'q-form');
        entry.form.addEventListener('submit', (e) => e.preventDefault());
        entry.errors = el('div', 'q-errors');
        entry.actions = el('div', 'perm-actions');
        entry.submit = el('button', 'primary q-submit', 'Submit');
        entry.submit.type = 'button';
        entry.cancel = el('button', 'q-cancel', 'Cancel');
        entry.cancel.type = 'button';
        entry.cancel.title = 'Stops the turn without answering';
        entry.actions.append(entry.submit, entry.cancel);
        entry.hint = el('div', 'prompt-hint', 'Esc stops the turn');
        /* How it ended goes under the title and above the form, as on Claude Code's Question row. */
        entry.result = el('div', 'perm-result');
        entry.el.append(meta, entry.heading, entry.result, entry.form, entry.errors, entry.actions, entry.hint);
        break;
      }
      case 'compaction': {
        entry.el = el('div', 'compaction');
        entry.label = el('span', 'compaction-label');
        const line = el('div', 'compaction-line');
        line.append(entry.label);
        entry.details = el('details', 'compaction-summary');
        entry.body = el('div', 'md');
        entry.details.append(el('summary', null, 'Summary'), entry.body);
        entry.el.append(line, entry.details);
        break;
      }
      case 'subagent':
        entry.el = el('div', 'tool subagent tl');
        entry.childC = childBox();
        entry.el.appendChild(entry.childC.box);
        break;
      case 'figures':
        entry.el = el('span', 'figures');
        break;
      default:
        entry.el = el('div', 'notice');
        break;
    }
    entry.el.dataset.id = item.id;
    return entry;
  }

  /* The reply's last row of text in the same turn, which carries the turn's figures after its time; null when the turn
     ended with something else. */
  function figuresHost(item) {
    const last = turnLast.get(item.turn);
    return last && last.item && last.item.kind === 'text' && last.meta ? last : null;
  }
  function placeFigures(entry, item) {
    const host = figuresHost(item);
    if (host) {
      host.meta.classList.add('with-figures');
      if (entry.el.parentElement !== host.meta) host.meta.appendChild(entry.el);
      if (entry.row) { entry.row.remove(); entry.row = null; }
      return;
    }
    if (!entry.row) {
      entry.row = el('div', 'figures-row');
      entry.row.dataset.id = `${item.id}-row`;
    }
    if (entry.el.parentElement !== entry.row) entry.row.appendChild(entry.el);
    if (!entry.row.parentElement) (resetting ? staged : log).appendChild(entry.row);
  }

  /* A narrow log shows only the badge's compass and name, and a click on the badge opens the conversation. */
  function paintSupervisor(entry) {
    const sup = entry.item && entry.item.supervisor;
    if (!sup) return;
    if (!entry.sup) {
      const box = el('span', 'sup-from');
      const badge = el('button', 'sup-badge');
      badge.type = 'button';
      const full = el('span', 'sup-full'), short = el('span', 'sup-short');
      badge.append(compass(), full, short);
      const open = el('button', 'sup-open');
      open.type = 'button';
      box.append(badge, open);
      entry.meta.appendChild(box);
      entry.sup = { box, badge, full, short, open };
    }
    const lang = supLang();
    const w = P.badgeWords(lang, sup.title);
    const s = entry.sup;
    s.box.dataset.source = sup.sourceId || '';
    s.box.dataset.session = sup.sessionId;
    s.box.dataset.title = sup.title || '';
    s.box.lang = lang === 'zh' ? 'zh-CN' : 'en';
    s.full.textContent = w.full;
    s.short.textContent = w.short;
    s.open.textContent = w.open;
    s.badge.title = w.tip;
    s.open.title = w.tip;
    s.badge.setAttribute('aria-label', w.tip);
  }
  function paintSupervisors() {
    for (const entry of nodes.values()) if (entry.sup || (entry.item && entry.item.supervisor)) paintSupervisor(entry);
    paintSenders();
  }

  const supervises = (s) => !!s && supKeys.has(`${s.sourceId}:${String(s.sessionId || '').toLowerCase()}`);
  function colorOf(s) {
    const color = colorBy.get(`${s.sourceId}:${String((s && s.sessionId) || '').toLowerCase()}`);
    return P.SENDER_COLORS.includes(color) ? color : '';
  }
  /* The class and colour of a box that holds a message from `s`: its bar is purple for a supervisor, else in the
     sender's title colour, else grey. */
  function markSender(node, s) {
    const sup = supervises(s);
    node.classList.toggle('peer-sup', sup);
    const color = sup ? '' : colorOf(s);
    if (color) node.dataset.peerColor = color; else delete node.dataset.peerColor;
  }
  /* The label above a message another conversation sent: "Message from <title>", or a supervisor's own words, in the
     language of the supervisor's badge. */
  function paintSender(entry) {
    const s = entry.item && entry.item.sender;
    if (!s) return;
    if (!entry.peer) {
      const box = el('span', 'peer-from');
      const pre = el('span', 'peer-pre'), name = el('a', 'peer-name'), post = el('span', 'peer-post');
      name.href = '#';
      box.append(pre, name, post);
      entry.meta.appendChild(box);
      entry.peer = { box, pre, name, post };
    }
    const lang = supLang();
    const w = P.senderWords(lang, s.title, supervises(s));
    const p = entry.peer;
    p.box.lang = lang === 'zh' ? 'zh-CN' : 'en';
    p.pre.textContent = w.pre;
    p.name.textContent = w.name;
    p.post.textContent = w.post;
    p.name.dataset.source = s.sourceId;
    p.name.dataset.session = s.sessionId;
    p.name.title = w.tip;
    markSender(entry.el, s);
  }
  function paintSenders() {
    for (const entry of nodes.values()) if (entry.item && entry.item.sender) paintSender(entry);
    if (head) paintQueued(head);
    if (view.pin) schedulePin();
  }

  function setOpen(entry, open) {
    entry.open = open;
    entry.el.classList.toggle('open', open);
    entry.head.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function fill(entry, item) {
    const prev = entry.item;
    entry.item = item;
    switch (item.kind) {
      case 'user':
        entry.time.textContent = stamp(item.at);
        if (item.turn != null && item.at) turnSent.set(item.turn, item.at);
        showRewind(entry);
        entry.el.classList.toggle('supervisor', !!item.supervisor);
        entry.el.classList.toggle('peer', !!item.sender);
        if (item.supervisor) {
          paintSupervisor(entry);
          entry.body.replaceChildren(...P.supervisorParts(item.text).map((part) => (part.own ? el('span', 'sup-own', part.text) : document.createTextNode(part.text))));
        } else {
          if (entry.sup) { entry.sup.box.remove(); entry.sup = null; }
          entry.body.textContent = item.text;
        }
        if (item.sender) paintSender(entry);
        else if (entry.peer) {
          entry.peer.box.remove();
          entry.peer = null;
          entry.el.classList.remove('peer-sup');
          delete entry.el.dataset.peerColor;
        }
        entry.att.replaceChildren(...(item.attachments || []).map((a) => el('span', `att att-${a.kind}`, a.kind === 'image' ? 'Image' : a.kind === 'selection' ? `Selection ${a.name}` : a.name)));
        entry.att.hidden = !(item.attachments && item.attachments.length);
        if (!resetting) paintFold(entry);
        break;
      case 'text':
      case 'reasoning':
        stampIn(entry.time, item);
        if (item.text !== entry.text) {
          entry.text = item.text;
          if (streaming(entry)) pace.schedule(entry);
          else scheduleRender(entry);
        }
        break;
      case 'tool': {
        const prompt = typeof item.prompt === 'string' ? item.prompt : null;
        const asked = item.questionItem ? nodes.get(item.questionItem) : null;
        const asking = P.questionAsking(item, asked && asked.item);
        /* A call waiting on a permission request has a grey dot and no state word, as in Claude Code. */
        const waiting = item.state === 'running' && !!item.permissionItem;
        entry.el.className = `tool tl state-${item.state}${waiting ? ' waiting' : ''}${entry.open ? ' open' : ''}${prompt != null ? ' has-prompt' : ''}${asking ? ' asking' : ''}`;
        entry.el.hidden = !!item.questionItem && !asking;
        stampIn(entry.time, item, item.doneAt ? `${stamp(item.at)}→${clock(item.doneAt)}` : '');
        entry.name.textContent = asking ? 'Question' : item.name;
        put(entry.summary, item.summary || '');
        if (entry.summary.title !== (item.summary || '')) entry.summary.title = item.summary || '';
        fromSubagent(entry.from, item.subagent);
        paintToolFile(entry, !!prev && prev.state === 'running' && item.state !== 'running');
        const result = item.result || '';
        const lines = result ? result.split('\n').length : 0;
        const label = item.display && typeof item.display.summary === 'string' ? item.display.summary : '';
        const change = item.change || null;
        const todos = Array.isArray(item.todos) ? item.todos : null;
        /* As in Claude Code, nothing follows a failed call's name; its red dot and its output show the failure. */
        if (item.state === 'error' || waiting) entry.state.textContent = '';
        else if (TOOL_STATE_WORDS[item.state] || !change) entry.state.textContent = TOOL_STATE_WORDS[item.state] || (result && !todos ? label || `${lines} line${lines === 1 ? '' : 's'}` : '');
        else changeLabel(entry.state, change);
        if (entry.change !== change) { entry.change = change; drawChange(entry.diffBox, change); }
        entry.diffBox.hidden = !change;
        if (entry.todos !== todos) { entry.todos = todos; drawTodos(entry.todoBox, todos); }
        entry.todoBox.hidden = !todos;
        /* A list is read at once, so its row starts open. */
        if (todos && !entry.shownOnce) { entry.shownOnce = true; setOpen(entry, true); }
        entry.inBox.hidden = prompt != null ? !prompt : !item.input || item.input === '{}' || !!change || !!todos;
        entry.outBox.hidden = !result || (!!todos && item.state !== 'error');
        /* A subagent's call shows the prompt it gave, on one line until opened, and the result it got back. */
        if (prompt != null) entry.head.title = entry.open ? 'Fold the prompt' : 'Show the whole prompt';
        else entry.head.title = asking ? 'Answer it in the box above the message box' : entry.open ? 'Hide the input and result' : 'Show the input and result';
        if (item.state === 'error' && (!prev || prev.state !== 'error')) setOpen(entry, true);
        else entry.head.setAttribute('aria-expanded', entry.open ? 'true' : 'false');
        /* Any other closed row gets its input and output once it is opened. */
        if (entry.open || prompt != null) {
          setText(entry, 'inShown', entry.inPre, prompt != null ? prompt : shownInput(entry, item.input));
          setText(entry, 'outShown', entry.outPre, result);
        }
        if (item.child) {
          if (!entry.childC) { entry.childC = childBox(); entry.el.appendChild(entry.childC.box); }
          entry.childC.box.hidden = false;
          fillChild(entry.childC, item.child, result, true);
        } else if (entry.childC) {
          entry.childC.box.hidden = true;
        }
        break;
      }
      case 'subagent':
        entry.el.className = `tool subagent tl state-${item.status === 'running' ? 'running' : item.status === 'done' ? 'done' : 'error'}`;
        fillChild(entry.childC, item);
        break;
      case 'permission': {
        const req = item.request || {};
        const decided = !!item.decision;
        if (decided) stampIn(entry.time, item);
        else entry.time.textContent = stamp(item.at);
        const from = el('span', 'from-sub');
        fromSubagent(from, item.subagent);
        const lines = P.requestLines(req, decided);
        entry.heading.replaceChildren(el('span', 'perm-label', lines.label), el('span', 'tool-name', lines.tool), el('span', 'perm-summary', lines.summary), from, entry.fold);
        if (decided && foldedAsks.includes(item.requestId)) setFolded(item.requestId, false);
        const folded = !decided && foldedAsks.includes(item.requestId);
        entry.fold.hidden = decided;
        entry.fold.setAttribute('aria-expanded', folded ? 'false' : 'true');
        entry.fold.title = folded ? 'Show the whole request' : 'Fold the request to its title';
        entry.what.textContent = lines.what;
        entry.what.classList.toggle('mono', lines.mono);
        entry.what.hidden = !lines.what;
        entry.desc.textContent = lines.desc;
        entry.desc.hidden = !lines.desc;
        entry.detail.textContent = lines.detail;
        entry.detail.hidden = !lines.detail;
        entry.path.textContent = req.path || '';
        entry.path.hidden = !req.path || (req.summary || '').includes(req.path);
        for (const b of entry.decide) {
          b.hidden = decided;
          if (!decided && !entry.sent) b.disabled = false;
        }
        entry.diffBtn.hidden = !req.hasDiff;
        entry.diffBtn.dataset.request = item.requestId;
        for (const b of entry.decide) b.dataset.request = item.requestId;
        entry.result.textContent = decided ? DECISION_WORDS[item.decision] || item.decision : '';
        entry.result.className = `perm-result decision-${item.decision || 'none'}`;
        entry.el.className = `permission${decided ? ` settled tl decision-${item.decision}` : ''}${folded ? ' folded' : ''}`;
        break;
      }
      case 'question': {
        if (item.decision) stampIn(entry.time, item);
        else entry.time.textContent = stamp(item.at);
        if (item.decision && item.doneAt) entry.time.textContent = `${stamp(item.at)}→${clock(item.doneAt)}`;
        if (!entry.inputs) {
          const from = el('span', 'from-sub');
          fromSubagent(from, item.subagent);
          entry.heading.replaceChildren(el('span', 'perm-label', 'Question'), el('span', 'perm-summary', item.summary || (item.message && item.message !== 'Questions' ? item.message : 'OpenCode asks')), from);
          questionForm(entry, item);
          entry.submit.dataset.request = item.requestId;
          entry.cancel.dataset.request = item.requestId;
        }
        if (item.answer && !entry.answerText) {
          restoreAnswer(entry, item);
          entry.answerText = answerText(item, item.answer);
        }
        /* Inert rather than disabled: a disabled radio is drawn grey, checked or not. */
        const decided = !!item.decision;
        entry.form.inert = decided;
        entry.actions.hidden = decided;
        if (decided) entry.errors.textContent = '';
        const words = decided ? DECISION_WORDS[item.decision] || item.decision : '';
        entry.result.textContent = item.decision === 'answered' && entry.answerText ? `${words}: ${entry.answerText}` : words;
        entry.result.className = `perm-result decision-${item.decision || 'none'}`;
        entry.el.className = `question${decided ? ` settled tl decision-${item.decision}` : ''}`;
        for (const e of nodes.values()) if (e.item && e.item.kind === 'tool' && e.item.questionItem === item.id) fill(e, e.item);
        break;
      }
      case 'compaction': {
        entry.el.className = `compaction status-${item.status}`;
        entry.label.textContent = item.status === 'running' ? 'Compacting the conversation…'
          : item.status === 'completed' ? 'Conversation compacted'
            : item.status === 'failed' ? `Compacting failed${item.error ? `: ${item.error}` : ''}` : 'Compacting was cancelled';
        entry.details.hidden = !item.summary;
        if (item.summary && item.summary !== entry.text) {
          entry.text = item.summary;
          scheduleRender(entry);
        }
        break;
      }
      case 'figures': {
        entry.el.textContent = item.text || '';
        const parts = [];
        if (item.turnCostUsd != null) parts.push(`This turn: $${item.turnCostUsd.toFixed(item.turnCostUsd < 0.01 ? 3 : 2)}`);
        if (item.costUsd != null) parts.push(`Conversation so far: $${item.costUsd.toFixed(item.costUsd < 0.01 ? 3 : 2)}`);
        if (item.contextUsed) parts.push(`Context: ${item.contextUsed.toLocaleString('en-US')} tokens` +
          (item.contextWindow ? ` of ${item.contextWindow.toLocaleString('en-US')}` : ''));
        if (item.modelId) parts.push(`Model: ${item.modelId}`);
        if (item.effort) parts.push(`Effort: ${item.effort}`);
        entry.el.title = parts.join('\n');
        placeFigures(entry, item);
        break;
      }
      default:
        entry.el.className = `notice level-${item.level || 'info'}`;
        entry.el.textContent = item.text || '';
        break;
    }
    if (item.hidden === true) entry.el.hidden = true;
    const share = C.subagentShare(item);
    const side = P.sideChanged(prev, item, entry.share, share);
    entry.share = share;
    entry.el.classList.toggle('sub-hide', share === 'hide');
    entry.el.classList.toggle('sub-fold', share === 'fold');
    /* A row that grows can still move where a turn ends under the pinned prompt. */
    if (side) scheduleSide();
    else if (view.pin) schedulePin();
  }

  /* Shows Rewind and Fork from here on a user message only while the conversation is idle. */
  function showRewind(entry) {
    const idle = !!head && head.status === 'idle';
    if (entry.rewindBtn) entry.rewindBtn.hidden = !(caps.rewind && idle);
    if (entry.forkBtn) entry.forkBtn.hidden = !(caps.forkFrom && idle);
  }
  /* The idle state and caps the user messages' buttons were last set for. */
  let rewindKey = '';
  function showRewinds() {
    const key = `${!!head && head.status === 'idle'} ${caps.rewind} ${caps.forkFrom}`;
    if (key === rewindKey) return;
    rewindKey = key;
    for (const entry of userEntries) showRewind(entry);
  }

  /* ---------- images in replies ---------- */

  const IMG_DATA = /^data:image\/(?:png|jpeg|gif|webp|svg\+xml)[;,]/i;
  const IMG_WEB = /^https?:\/\//i;
  /* src -> { state: 'loading' | 'ok' | 'error', url?, reason? }, the newest kept: at most 80, and their data: URLs
     together no longer than a few of the largest images the extension sends. */
  const imageCache = P.boundedCache(80, 64e6, (v) => (v && v.url ? v.url.length : 0));
  const imageWaiting = new Map();
  let imageSeq = 0;
  function drawImage(img, src) {
    const got = imageCache.get(src);
    img.classList.toggle('loading', !got || got.state === 'loading');
    if (got && got.state === 'ok') { img.src = got.url; img.title = src; }
    if (got && got.state === 'error') {
      const box = el('span', 'image-missing', `${img.alt ? `${img.alt}: ` : ''}${got.reason} (${src})`);
      img.replaceWith(box);
    }
  }
  function placeImages(target) {
    for (const img of [...target.querySelectorAll('img')]) {
      const raw = img.getAttribute('src') || '';
      let src = raw;
      try { src = decodeURI(raw); } catch (_) { /* as written */ }
      /* Decoded first: markdown-it writes a Windows path's backslashes as %5C. */
      const kind = C.imageKind(src, caps.replyImages);
      if (kind === 'data') continue;
      if (kind === 'link') {
        const a = el('a', 'image-link', img.alt || raw);
        a.setAttribute('href', raw);
        a.title = IMG_WEB.test(raw) ? 'Web images are not loaded here. Click to open in the browser.' : raw;
        img.replaceWith(a);
        continue;
      }
      img.removeAttribute('src');
      img.classList.add('reply-image');
      img.dataset.src = src;
      if (!imageCache.has(src)) {
        const id = `img${++imageSeq}`;
        imageCache.set(src, { state: 'loading' });
        imageWaiting.set(id, src);
        api.postMessage({ type: 'image', id, src });
      }
      drawImage(img, src);
    }
  }

  function upsert(item) {
    let entry = nodes.get(item.id);
    if (!entry) {
      entry = create(item);
      nodes.set(item.id, entry);
      ordered.push(entry);
      if (item.kind === 'user') userEntries.push(entry);
      else if (item.kind !== 'figures') turnLast.set(item.turn, entry);
      if (item.kind !== 'figures') (resetting ? staged : log).appendChild(entry.el);
    }
    fill(entry, item);
  }

  /* ---------- links to other conversations ---------- */

  let linksSeen = null;
  function convLink(r, text) {
    if (linksSeen) linksSeen.add(`${r.sourceId}:${r.sessionId}`);
    const a = el('a', 'conv-link', text);
    a.setAttribute('href', '#');
    a.dataset.source = r.sourceId;
    a.dataset.session = r.sessionId;
    let tip = '';
    try { tip = KIT && typeof KIT.mentionTip === 'function' ? KIT.mentionTip(r, hostNow()) : ''; } catch (_) { tip = ''; }
    a.title = tip || r.title || r.sessionId;
    if (KIT && KIT.MENTION_ATTR) a.setAttribute(KIT.MENTION_ATTR, `${r.sourceId}:${r.sessionId}`);
    return a;
  }
  function linkConversations(target) {
    if (!convIx) return;
    if (KIT && typeof KIT.linkMentions === 'function') {
      try { KIT.linkMentions(target, convIx, (r, text) => convLink(r, text)); } catch (_) { /* the reply as written */ }
    }
  }
  function applyConversations(m) {
    const rev = Number(m.rev) || 0;
    const list = Array.isArray(m.list) ? m.list : [];
    const self = m.self && typeof m.self === 'object' ? m.self : {};
    const key = `${rev}\n${self.sessionId || ''}`;
    if (key === convRev) return;
    const selfChanged = convSelf !== (self.sessionId || '');
    convRev = key;
    convSelf = self.sessionId || '';
    const titleOf = (t) => (KIT && typeof KIT.withoutMarks === 'function' ? KIT.withoutMarks(t) : String(t || '')).replace(/\s+/g, ' ').trim();
    const change = P.conversationChanges(convList, list, titleOf);
    convList = list;
    colorBy = new Map();
    for (const c of list) {
      const k = c && typeof c.sessionId === 'string' ? `${c.sourceId}:${c.sessionId.toLowerCase()}` : '';
      if (k && !colorBy.has(k)) colorBy.set(k, c.color);
    }
    convIx = KIT && typeof KIT.mentionIndex === 'function' && list.length ? KIT.mentionIndex(list, { sourceId: self.sourceId, sessionId: self.sessionId, title: head ? head.title : '' }) : null;
    if (convIx && !convIx.size) convIx = null;
    /* Past a few dozen changes, as when the list first arrives, every reply is drawn again. */
    const all = selfChanged || change.keys.size > 40;
    for (const e of ordered) {
      if (!e.item || (e.item.kind !== 'text' && e.item.kind !== 'reasoning') || !e.text) continue;
      if (all || P.touchedBy(e.text, e.links, change)) scheduleRender(e);
    }
    paintSenders();
  }

  /* ---------- the rail, the list of your messages and the subagent filter ---------- */

  function keep(patch) { api.setState({ ...(api.getState() || {}), ...patch }); }
  /* Whether rows carry Focus view's focus-out mark. */
  let focusMarked = false;
  function scheduleSide() {
    if (sideFrame) return;
    sideFrame = requestAnimationFrame(() => { sideFrame = 0; renderSide(); });
  }
  /* The date line goes on the first message of each day: the date between two wavy lines, as Claude Code draws it. */
  function markDays(entries) {
    let last = '';
    for (const e of entries) {
      if (!e.item || e.item.kind !== 'user' || !e.item.at) continue;
      const day = dayOf(e.item.at);
      if (day !== last) {
        if (!e.day) {
          e.day = el('div', 'day-line');
          e.dayLabel = el('span', 'day-label');
          e.day.append(el('span', 'day-wave'), e.dayLabel, el('span', 'day-wave'));
        }
        if (e.dayLabel.textContent !== day) e.dayLabel.textContent = day;
        if (e.day.parentElement !== e.el) e.el.prepend(e.day);
      } else if (e.day) {
        e.day.remove();
        e.day = null;
      }
      last = day;
    }
  }
  function renderSide() {
    const entries = ordered;
    markDays(entries);
    const rows = C.outlineRows(entries.map((e) => e.item).filter(Boolean));
    const users = rows.filter((r) => r.kind === 'user').length;
    rail.hidden = !users;
    navBtn.hidden = !rows.length;
    navBtn.setAttribute('aria-pressed', outlineOpen ? 'true' : 'false');
    navBtn.title = outlineOpen ? 'Hide the list of your messages' : 'Show a list of your messages';
    outlineEl.hidden = !(outlineOpen && rows.length);
    /* The list is filled only while it is open. */
    if (outlineOpen) fillOutline(rows);
    const subs = entries.filter((e) => e.share).length;
    subBtn.hidden = !subs;
    subBtn.textContent = hideSubs ? `Subagents hidden (${subs})` : 'Subagents';
    subBtn.setAttribute('aria-pressed', hideSubs ? 'true' : 'false');
    subBtn.title = hideSubs ? 'Show what the subagents did' : 'Hide what the subagents did';
    document.body.classList.toggle('hide-subagents', hideSubs);
    /* The rows are marked only while Focus view is on, and cleared once when it goes off. */
    if (view.focus || focusMarked) {
      const out = view.focus ? P.focusHidden(entries.map((e) => e.item)) : null;
      for (const e of entries) if (e.item) e.el.classList.toggle('focus-out', !!out && out.has(e.item.id));
      focusMarked = view.focus;
    }
    markLines();
    schedulePin();
  }
  function fillOutline(rows) {
    const q = outlineFilter.value.trim().toLowerCase();
    const shown = q ? rows.filter((r) => {
      const full = r.kind === 'user' ? (nodes.get(r.id) && nodes.get(r.id).item.text) || r.label : r.label;
      return String(full).toLowerCase().includes(q);
    }) : rows;
    outlineList.replaceChildren(...shown.map((r) => {
      const row = el('button', `outline-row outline-${r.kind}`);
      row.type = 'button';
      row.dataset.item = r.id;
      if (r.kind === 'user') {
        const text = el('span', 'outline-text', r.label);
        if (r.supervisor) text.prepend(compass(), ' ');
        if (r.sender) text.prepend(el('span', 'outline-from', `${r.sender}: `));
        row.append(el('span', 'outline-n', r.at ? stamp(r.at) : `${r.n}`), text);
      }
      else row.append(el('span', 'outline-text', r.label));
      row.title = `${r.at ? `${stamp(r.at)}  ` : ''}${r.kind === 'user' ? (nodes.get(r.id) && nodes.get(r.id).item.text) || r.label : r.label}`;
      return row;
    }));
    if (!shown.length && rows.length) outlineList.appendChild(el('div', 'outline-none', 'No message matches'));
  }

  /* ---------- Focus view and the pinned prompt ---------- */

  const focusBtn = el('button', 'tool-btn toggle');
  focusBtn.id = 'focusBtn';
  focusBtn.type = 'button';
  focusBtn.hidden = true;
  /* A line with two arrows: pointing at it in Focus view, pointing away when the whole log shows. */
  const foldGlyph = (folded) => {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', folded ? 'fold-in' : 'fold-out');
    const arrows = folded ? ['M5 3.2l3 2.7 3-2.7', 'M5 12.8l3-2.7 3 2.7'] : ['M5 5.8l3-2.7 3 2.7', 'M5 10.2l3 2.7 3-2.7'];
    for (const d of ['M2 8h12', ...arrows]) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '1.5');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.append(path);
    }
    return svg;
  };
  focusBtn.append(foldGlyph(true), foldGlyph(false));
  infoBtn.after(focusBtn);
  function paintFocus() {
    document.body.classList.toggle('focus-view', view.focus);
    focusBtn.hidden = !view.toggle;
    focusBtn.setAttribute('aria-pressed', view.focus ? 'true' : 'false');
    focusBtn.title = view.focus ? 'Focus view is on: it shows only your messages and the last reply of each turn. Click to show everything (Ctrl+Alt+F).'
      : 'Focus view: show only your messages and the last reply of each turn (Ctrl+Alt+F)';
  }
  focusBtn.addEventListener('click', () => {
    view = { ...view, focus: !view.focus };
    paintFocus();
    renderSide();
    renderStatus();
    api.postMessage({ type: 'setFocusView', on: view.focus });
  });

  /* Your message whose reply is being read, pinned over the top of the log; a click goes back to it. */
  const pinEl = el('div', 'pinned');
  pinEl.id = 'pinned';
  pinEl.hidden = true;
  pinEl.tabIndex = 0;
  pinEl.setAttribute('role', 'button');
  pinEl.title = 'Go to this message';
  const pinTime = el('span', 'time');
  const pinText = el('span', 'pinned-text');
  pinEl.append(pinTime, pinText);
  log.after(pinEl);
  let pinFrame = 0;
  let pinnedId = '';
  const PIN_TURN_ROOM = 24;
  function schedulePin() {
    if (pinFrame) return;
    pinFrame = requestAnimationFrame(() => { pinFrame = 0; updatePin(); });
  }
  function updatePin() {
    const users = view.pin ? userEntries : [];
    const top = log.getBoundingClientRect().top;
    const shownAt = (k) => users[k].el.getClientRects().length > 0;
    /* Message k's turn ends at the bottom of the last visible row before the next visible message, less its bottom
       padding, through which the line down the reply runs on below the text. */
    const endOf = (k) => {
      let j = k + 1;
      while (j < users.length && !shownAt(j)) j++;
      const stop = j < users.length ? users[j].el : null;
      let last = null;
      for (let n = users[k].el.nextElementSibling; n && n !== stop; n = n.nextElementSibling) if (n.getClientRects().length) last = n;
      if (!last) return undefined;
      return last.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(last).paddingBottom) || 0) - top;
    };
    const rects = {
      length: users.length,
      at: (k) => {
        if (!shownAt(k)) return null;
        const r = (users[k].box || users[k].el).getBoundingClientRect();
        return { top: r.top - top, bottom: r.bottom - top };
      },
      end: endOf,
    };
    const fill = (e) => {
      pinTime.textContent = stamp(e.item.at);
      if (pinText.textContent !== e.item.text) pinText.textContent = e.item.text;
      pinEl.classList.toggle('supervisor', !!e.item.supervisor);
      pinEl.classList.toggle('peer', !!e.item.sender);
      if (e.item.sender) markSender(pinEl, e.item.sender);
      else { pinEl.classList.remove('peer-sup'); delete pinEl.dataset.peerColor; }
    };
    /* The room the pin needs: its height with the message it would show (one line or two, so measured with that
       text in it), its 8px from the top, and a line of that message's turn below it; with less, only the line down
       the reply would show under the pin, as if the message had no reply. */
    const height = (k) => {
      fill(users[k]);
      pinEl.hidden = false;
      return pinEl.offsetHeight + 8 + PIN_TURN_ROOM;
    };
    const i = P.pinIndex(rects, height);
    if (i < 0) { pinEl.hidden = true; pinnedId = ''; return; }
    const e = users[i];
    pinnedId = e.item.id;
    fill(e);
    pinEl.dataset.item = e.item.id;
    pinEl.hidden = false;
  }
  log.addEventListener('scroll', schedulePin, { passive: true });
  pinEl.addEventListener('click', () => jumpTo(nodes.get(pinnedId)));
  pinEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); jumpTo(nodes.get(pinnedId)); } });
  /* Scrolls the log, and only the log, so that `el` is at its top (8px below it) or, with `center`, in the middle of
     the part above the bottom bar: scrollIntoView would also scroll the page by the few pixels it is taller than its
     frame. */
  function scrollLogTo(el, center) {
    const l = log.getBoundingClientRect(), r = el.getBoundingClientRect();
    log.scrollTop += center ? (r.top + r.height / 2) - (l.top + (l.height - bottom.offsetHeight) / 2) : r.top - l.top - 8;
  }
  /* A row still staged is moved into the log with the staged rows after it: in a long conversation that is
     still being drawn, a jump to a late row does not wait for all of it. The row then starts the log, below its top
     padding and the row's margin, so the log is not scrolled to 0, where the scroll listener moves in every row still
     staged. */
  function jumpTo(entry) {
    if (!entry) return;
    if (staged.contains(entry.el)) {
      let row = entry.el;
      while (row.parentNode !== staged) row = row.parentNode;
      showStaged(undefined, row);
    }
    scrollLogTo(entry.el, false);
    entry.el.classList.add('flash');
    setTimeout(() => entry.el.classList.remove('flash'), 1200);
  }
  /* The user's message before (`dir` -1) or after (1) the one at the top of the log; before the first is the first,
     after the last is the end. The staged rows all come before those in the log, so only a step back from the log's
     first message goes to one of them: the last of your messages that is still staged. */
  function stepTo(dir) {
    const top = log.getBoundingClientRect().top;
    const users = [...nodes.values()].filter((e) => e.item && e.item.kind === 'user' && !e.el.hidden && !staged.contains(e.el));
    const off = (e) => e.el.getBoundingClientRect().top - top - 8;
    const target = dir < 0 ? users.filter((e) => off(e) < -4).pop() || lastStagedUser() || users[0] : users.find((e) => off(e) > 4);
    if (target) jumpTo(target);
    else scrollEnd();
  }
  function lastStagedUser() {
    for (let row = staged.lastChild; row; row = row.previousElementSibling) {
      const e = nodes.get(row.dataset.id);
      if (e && e.item && e.item.kind === 'user' && !e.el.hidden) return e;
    }
    return null;
  }
  navBtn.addEventListener('click', () => { outlineOpen = !outlineOpen; keep({ outline: outlineOpen }); renderSide(); if (outlineOpen) outlineFilter.focus(); });
  $('railTop').addEventListener('click', () => { showStaged(); log.scrollTop = 0; });
  $('railBottom').addEventListener('click', () => { scrollEnd(); stick = true; });
  $('railPrev').addEventListener('click', () => stepTo(-1));
  $('railNext').addEventListener('click', () => stepTo(1));
  outlineFilter.addEventListener('input', () => renderSide());
  /* Hiding what the subagents did shortens the log, so the place in the whole log is kept and gone back to when they
     show again, at its new end if the log was at its end. */
  let wholeAt = null;
  subBtn.addEventListener('click', () => {
    if (!hideSubs) wholeAt = { top: log.scrollTop, end: stick };
    hideSubs = !hideSubs; keep({ hideSubagents: hideSubs }); renderSide();
    if (hideSubs || !wholeAt) return;
    const at = wholeAt;
    wholeAt = null;
    if (at.end) { scrollEnd(); stick = true; } else log.scrollTop = at.top;
    schedulePin();
  });
  outlineList.addEventListener('click', (e) => {
    const row = e.target.closest('.outline-row');
    if (row) jumpTo(nodes.get(row.dataset.item));
  });

  /* ---------- head ---------- */

  /* What the user attached to the message: images, and selections added with their button. */
  const attached = () => images.length > 0 || selections.length > 0;
  function paintSend() {
    const busy = !!head && head.status !== 'idle';
    const typed = !!input.value.trim() || attached();
    stopBtn.hidden = !busy;
    sendBtn.hidden = busy && !typed;
    sendBtn.classList.toggle('empty', !typed);
  }

  function paintQueued(h) {
    queuedEl.replaceChildren(...(h.queued || []).map((q) => {
      const row = el('div', q.supervisor ? 'chip chip-sup' : q.sender ? 'chip chip-peer' : 'chip');
      const words = C.queuedText(q);
      const text = el('span', 'chip-text', words);
      text.title = words;
      row.append(el('span', 'chip-label', 'Queued'));
      if (q.supervisor) {
        const w = P.badgeWords(supLang(), q.supervisor.title);
        const from = el('span', 'chip-from');
        from.append(compass(), document.createTextNode(` ${w.short}`));
        from.title = w.full;
        row.append(from);
      } else if (q.sender) {
        const w = P.senderWords(supLang(), q.sender.title, supervises(q.sender));
        const from = el('span', 'chip-from', w.name);
        from.title = w.full;
        row.append(from);
        markSender(row, q.sender);
      }
      row.append(text);
      return row;
    }));
  }

  function applyHead(h) {
    head = h;
    if (h.status === 'idle') turnEnded();
    document.title = h.title || 'New conversation';
    document.body.dataset.status = h.status;
    paintSend();
    placeholder();

    const pct = typeof h.contextPct === 'number' ? Math.max(0, Math.min(100, h.contextPct)) : null;
    /* RING_CAPS comes off the dash, or the caps would close the gap of a nearly full window. Even a dash of length 0
       draws its caps as a dot, hence the hidden fill while nothing is used. */
    ringFill.setAttribute('stroke-dasharray', `${pct ? Math.max(0, (pct / 100) * RING - RING_CAPS) : 0} ${RING}`);
    ringFill.style.visibility = pct ? '' : 'hidden';
    ring.classList.toggle('high', pct != null && pct >= 85);
    /* An outline once 15% of the window or less is left, as Claude Code Plus draws its meter. */
    ring.classList.toggle('low', C.ringLow(pct));
    ring.classList.toggle('empty', pct == null);
    ringLabel.textContent = pct == null ? '' : `${pct}%`;
    const costLine = h.costText ? `\nCost so far: ${h.costText}` : '';
    ring.title = pct != null
      ? `${pct}% of the context window used (${h.contextText})${costLine}`
      : `${h.contextText || 'Context usage shows after the first reply'}${costLine}`;

    if (h.model && modelSel.dataset.current !== h.model.id) {
      modelSel.dataset.current = h.model.id;
      paintModelBtn(false);
      if (!modelMenu.hidden) renderModelMenu();
    }

    paintQueued(h);

    showRewinds();
    renderBackground(h.background);
    chimeFor(h);
    renderStatus();
    if (h.status !== 'idle' && !ticker) ticker = setInterval(renderStatus, 1000);
    if (h.status === 'idle' && ticker) {
      clearInterval(ticker);
      ticker = null;
    }
  }

  /* ---------- chimes ---------- */

  function chimeFor(h) {
    const now = { status: h.status, pending: h.pending || 0, waitingFor: h.waitingFor, byMessage: h.byMessage === true };
    const was = heard;
    heard = now;
    const kind = C.chimeKind(was, now);
    if (!kind || !sound.on || !KIT || typeof KIT.chime !== 'function') return;
    try { KIT.chime(kind); } catch (_) { /* no audio here */ }
  }
  if (KIT && typeof KIT.unlockAudio === 'function') {
    document.addEventListener('pointerdown', KIT.unlockAudio, true);
    document.addEventListener('keydown', KIT.unlockAudio, true);
  }
  function paintSound() {
    soundBtn.hidden = !sound.shown;
    soundBtn.textContent = '♪';
    soundBtn.classList.toggle('muted', !sound.on);
    soundBtn.title = sound.on ? 'Chimes when a turn ends or OpenCode waits for you. Click to mute.'
      : 'Chimes are muted. Click to turn them on.';
    soundBtn.setAttribute('aria-pressed', sound.on ? 'true' : 'false');
  }
  soundBtn.addEventListener('click', () => {
    sound = { ...sound, on: !sound.on };
    paintSound();
    api.postMessage({ type: 'setSound', on: sound.on });
    if (sound.on && KIT && typeof KIT.chime === 'function') { try { KIT.chime('done'); } catch (_) { /* no audio */ } }
  });

  /* ---------- the agent map ---------- */

  /*
   * The background pill and the Agent map it opens, laid out like Codex Plus's; the extension sends the map
   * (src/host/agent-map.js) as 'agentMap' whenever it changes. The pill counts what still runs, and its dot is red while
   * the conversation waits for the user and green otherwise. The dialog covers the page: this conversation's own card,
   * then a section for its subagents and one for the work it left running. Each card has a dot, a title, and a line
   * with its kind, its pid and its start time. Under each running card is a Stop button, greyed out and saying why
   * where that entry cannot be stopped from here. A click on a subagent's or a background command's card shows it in
   * the conversation; a run's card is not a link.
   */
  const MAP_TICK_MS = 15000;
  const CMD_SHOWN = 120;
  const CMD_HOVER = 500;
  const MAP_WORDS = { detached: 'detached', command: 'background command', run: 'opencode run' };
  const ME_STATE = { working: 'running', background: 'work it started is still running', waiting: 'waiting for you', stopped: 'idle' };
  const PILL_TITLE = { waiting: 'This conversation is waiting for you · Click to open the agent map',
    working: 'Work this conversation started is still running · Click to open the agent map' };
  const SUBS_NOTE = 'The subagents this conversation runs. Click one to show it in the conversation.';
  const WORK_NOTE = 'Work this conversation started that is still running after its turn: commands OpenCode moved to the '
    + 'background, commands that left OpenCode, and opencode runs. A card\'s hover text is its command line, up to its first 300 characters.';
  const STOP_TIP = 'Sends SIGTERM to it and to what it started, then SIGKILL to any still running 3 seconds later.';
  const NO_STOP = {
    subagent: 'OpenCode cannot stop one subagent on its own; stopping the turn stops its subagents.',
    proc: 'Stopping it needs /proc, to check that the process is this conversation\'s, and this system has none.',
    pid: 'OpenCode did not say which process runs it.',
  };
  let agentMap = null;
  /* head().background, which knows the row in the log that each background command and subagent is drawn on. */
  let bgItems = [];
  let bgKey = '';
  /* The keys of the entries whose Stop was clicked, kept until the entry is gone or the stop failed. */
  const stopping = new Set();
  let mapTicker = null;
  const listOf = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  const cutTo = (text, n) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);
  const entriesOf = (m) => (m ? [...listOf(m.subagents), ...listOf(m.detached), ...listOf(m.background), ...listOf(m.runs)] : []);

  /* The line under a card's title. Each part after the first starts with its own " · " (chat.css .map-sep). */
  function metaParts(meta, parts) {
    meta.replaceChildren(...parts.filter(Boolean).map((p, i) => {
      const s = el('span', 'map-part');
      if (i) s.append(el('span', 'map-sep', ' · '));
      s.append(p);
      return s;
    }));
  }
  /* Its words are joined by no-break spaces, which keep it on one line when a narrow card wraps. */
  function startedText(ms) {
    if (!ms || !KIT) return '';
    const age = KIT.age(ms, hostNow());
    return `started ${KIT.stamp(ms, false)}${age === 'now' ? ', just now' : `, ${age} ago`}`.replace(/ /g, '\u00a0');
  }
  /* `lead` is what the entry is and its pid; tickMap() redoes the start time after it. */
  function fillMeta(meta) {
    metaParts(meta, [...(meta.lead || []), startedText(Number(meta.dataset.start) || 0)]);
    const c = meta.closest('.map-card');
    if (c) c.title = [c.dataset.note, meta.textContent].filter(Boolean).join('\n');
  }
  function tickMap() { for (const meta of bgList.querySelectorAll('.map-meta[data-lead]')) fillMeta(meta); }

  /* `dot` is working, background, waiting or stopped, as on the chat tab; `meta` goes under the title. */
  function mapCard(kind, dot, title, meta, note) {
    const c = el('div', `map-card bg-row bg-${kind}`);
    const line = el('span', 'map-line');
    line.append(el('span', `map-dot dot-${dot}`), el('span', 'map-name', title));
    c.dataset.note = note || '';
    c.append(line, meta);
    if (meta.dataset.lead !== undefined) fillMeta(meta);
    else c.title = [c.dataset.note, meta.textContent].filter(Boolean).join('\n');
    return c;
  }
  const timedMeta = (lead, startMs) => {
    const meta = el('span', 'map-meta');
    meta.lead = lead;
    meta.dataset.lead = lead.join(' · ');
    meta.dataset.start = String(startMs || 0);
    return meta;
  };
  /* The id of the entry's row in the log, or ''. */
  function rowOf(e) {
    const kind = e.kind === 'subagent' ? 'subagent' : 'shell';
    const b = bgItems.find((x) => x.kind === kind && x.id === e.id);
    return (b && b.itemId) || '';
  }
  function withStop(c, e) {
    const w = el('div', 'map-item');
    w.dataset.key = e.key;
    const b = el('button', 'map-act map-stop', 'Stop');
    b.type = 'button';
    b.dataset.key = e.key;
    const why = e.stop ? '' : e.kind === 'subagent' ? NO_STOP.subagent : e.pid ? NO_STOP.proc : NO_STOP.pid;
    if (why) {
      b.setAttribute('aria-disabled', 'true');
      b.classList.add('off');
      b.title = why;
    } else if (stopping.has(e.key)) {
      b.disabled = true;
      b.title = 'Stopping…';
    } else b.title = STOP_TIP;
    const acts = el('div', 'map-acts');
    acts.append(b);
    w.append(c, acts);
    return w;
  }
  function workItem(e) {
    const cmd = String(e.command || '');
    const named = e.kind === 'run' && !!e.title;
    const title = cutTo(named ? e.title : C.commandTitle(cmd), CMD_SHOWN) || '(command line not read)';
    const row = e.kind === 'command' ? rowOf(e) : '';
    const notes = [cutTo(cmd, CMD_HOVER)];
    if (e.kind === 'run') notes.push(e.sessionId ? `Session ${e.sessionId}. Once the run is over, open it from the Conversations list.` : 'Its session is not known yet.');
    if (row) notes.push('Click to show it in the conversation.');
    const c = mapCard(e.kind === 'command' ? 'shell' : e.kind, 'working', title,
      timedMeta([MAP_WORDS[e.kind] || e.kind, e.pid ? `pid ${e.pid}` : ''].filter(Boolean), e.startMs), notes.filter(Boolean).join('\n'));
    /* A run's card is not a link: the map lists a run only while it runs, and the session is the run's until it ends. */
    if (e.kind === 'run' && !e.sessionId) c.classList.add('bg-unknown');
    if (row) c.dataset.item = row;
    return withStop(c, e);
  }
  function subItem(e) {
    const row = rowOf(e);
    const c = mapCard('subagent', 'working', cutTo(e.title || 'Subagent', CMD_SHOWN), timedMeta([], e.startMs), row ? 'Click to show it in the conversation.' : '');
    if (row) c.dataset.item = row;
    return withStop(c, e);
  }
  /* The conversation's own card shows the model and the context in use, or its state when neither is known. */
  function meItem(m) {
    const me = m.me && typeof m.me === 'object' ? m.me : {};
    const bits = [];
    if (head && head.model) bits.push(head.model.short || head.model.name || head.model.id);
    if (head && head.contextUsed > 0 && KIT) bits.push(`${KIT.kfmt(head.contextUsed)} tokens in context`);
    const meta = el('span', 'map-meta');
    metaParts(meta, bits.length ? bits : [ME_STATE[me.dot] || '']);
    return mapCard('me', me.dot || 'stopped', me.title || 'This conversation', meta, '');
  }
  function mapSection(cls, label, count, note, items) {
    const s = el('div', `map-section ${cls}`);
    const hd = el('div', `map-head${count == null ? ' own' : ''}`);
    hd.append(el('span', 'map-label', label));
    if (count != null) hd.append(el('span', 'map-badge', String(count)));
    if (note) hd.title = note;
    s.append(hd, ...items);
    return s;
  }
  function mapDialog(m) {
    const dlg = el('div', 'map-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'Agent map');
    dlg.tabIndex = -1;
    const shut = el('button', 'map-close');
    shut.type = 'button';
    shut.title = 'Close';
    shut.setAttribute('aria-label', 'Close');
    shut.append(icon('close'));
    const top = el('div', 'map-top');
    top.append(el('h3', 'map-title', 'Agent map'), shut);
    const body = el('div', 'map-body');
    const subs = listOf(m.subagents);
    const work = [...listOf(m.detached), ...listOf(m.background), ...listOf(m.runs)];
    body.append(mapSection('map-me', 'This conversation', null, '', [meItem(m)]));
    if (subs.length) body.append(mapSection('map-agents', 'Subagents', subs.length, SUBS_NOTE, subs.map(subItem)));
    if (work.length) body.append(mapSection('map-work', 'Work left running', work.length, WORK_NOTE, work.map(workItem)));
    dlg.append(top, body);
    return dlg;
  }
  function drawMap() {
    const m = agentMap;
    bgEl.hidden = !m;
    if (!m) {
      bgEl.open = false;
      bgList.replaceChildren();
      return;
    }
    const dot = m.me && m.me.dot === 'waiting' ? 'waiting' : 'working';
    bgEl.dataset.dot = dot;
    bgSum.textContent = C.mapSummary(m);
    bgSum.title = PILL_TITLE[dot];
    const was = bgList.querySelector('.map-body');
    const scrolled = was ? was.scrollTop : 0;
    const focused = bgList.contains(document.activeElement);
    bgList.replaceChildren(mapDialog(m));
    const body = bgList.querySelector('.map-body');
    if (body) body.scrollTop = scrolled;
    if (focused) bgList.querySelector('.map-dialog').focus();
  }
  function renderBackground(list) {
    bgItems = listOf(list);
    const key = bgItems.map((b) => `${b.kind}:${b.id}:${b.itemId || ''}`).join('\n');
    if (key === bgKey) return;
    bgKey = key;
    if (agentMap) drawMap();
  }
  bgEl.addEventListener('toggle', () => {
    if (!bgEl.open) {
      if (mapTicker) clearInterval(mapTicker);
      mapTicker = null;
      return;
    }
    api.postMessage({ type: 'background' });
    tickMap();
    if (!mapTicker) mapTicker = setInterval(tickMap, MAP_TICK_MS);
    const dlg = bgList.querySelector('.map-dialog');
    if (dlg) dlg.focus();
  });
  bgList.addEventListener('click', (e) => {
    if (e.target === bgList || e.target.closest('.map-close')) { bgEl.open = false; return; }
    const stop = e.target.closest('.map-stop');
    if (stop) {
      const key = stop.dataset.key || '';
      if (!key || stop.disabled || stop.getAttribute('aria-disabled') === 'true' || stopping.has(key)) return;
      stopping.add(key);
      stop.disabled = true;
      stop.title = 'Stopping…';
      api.postMessage({ type: 'stopWork', key });
      return;
    }
    const row = e.target.closest('.map-card');
    const entry = row && row.dataset.item ? nodes.get(row.dataset.item) : null;
    if (!entry) return;
    if (hideSubs && entry.share) { hideSubs = false; keep({ hideSubagents: false }); renderSide(); }
    bgEl.open = false;
    scrollLogTo(entry.el, true);
    if (entry.childC && entry.childC.details) entry.childC.details.open = true;
    entry.el.classList.add('flash');
    setTimeout(() => entry.el.classList.remove('flash'), 1200);
  });

  /* ---------- the info box ---------- */

  function closeInfo() { infoBox.hidden = true; infoBox.replaceChildren(); }
  function showInfo(m) {
    const rows = Array.isArray(m.rows) ? m.rows : [];
    const box = [];
    if (m.error) box.push(el('div', 'info-error', m.error));
    for (const r of rows) {
      const row = el('button', 'info-row');
      row.type = 'button';
      row.title = 'Click to copy';
      row.dataset.copy = r.value;
      row.append(el('span', 'info-label', r.label), el('span', 'info-value', r.value || '-'));
      box.push(row);
    }
    const all = el('button', 'secondary info-all', 'Copy all');
    all.type = 'button';
    all.dataset.copy = rows.map((r) => `${r.label}: ${r.value}`).join('\n');
    box.push(all);
    infoBox.replaceChildren(...box);
    infoBox.hidden = false;
  }
  infoBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!infoBox.hidden) { closeInfo(); return; }
    api.postMessage({ type: 'info' });
  });
  infoBox.addEventListener('click', (e) => {
    e.stopPropagation();
    const b = e.target.closest('button[data-copy]');
    if (!b) return;
    api.postMessage({ type: 'copy', text: b.dataset.copy });
    const was = b.classList.contains('info-all') ? b.textContent : null;
    b.classList.add('copied');
    if (was) b.textContent = 'Copied';
    setTimeout(() => { b.classList.remove('copied'); if (was) b.textContent = was; }, 1200);
  });
  document.addEventListener('click', (e) => {
    if (!infoBox.hidden) closeInfo();
    if (bgEl.open && !bgEl.contains(e.target)) bgEl.open = false;
  });

  /* The open permission request the number keys answer: the oldest one still waiting, if any. */
  function openPermission() {
    for (const e of nodes.values()) {
      if (e.item && e.item.kind === 'permission' && !e.item.decision && !e.sent && !e.el.hidden) return e;
    }
    return null;
  }
  function setFolded(requestId, on) {
    foldedAsks = P.foldedRequests(foldedAsks, requestId, on);
    keep({ foldedRequests: foldedAsks });
  }
  function answer(entry, decision) {
    entry.sent = true;
    for (const b of entry.decide) b.disabled = true;
    api.postMessage({ type: 'permission', requestId: entry.item.requestId, decision });
    noteAsks();
  }
  /* As in Claude Code's panel, the message box takes the focus back 100 ms after no permission request or question is
     left waiting for an answer, answered here or elsewhere; not while the focus is in another text field, a list or
     box of the page is open, or the page does not have the focus. `sent` marks one this page has answered. */
  let asksWaiting = 0;
  let refocusTimer = 0;
  /* When the user last changed the message box's text, for P.keysAnswer. */
  let typedAt = -Infinity;
  function noteAsks() {
    const was = asksWaiting;
    asksWaiting = 0;
    for (const e of nodes.values()) {
      if (e.item && (e.item.kind === 'permission' || e.item.kind === 'question') && !e.item.decision && !e.sent) asksWaiting++;
    }
    if (!was || asksWaiting) return;
    clearTimeout(refocusTimer);
    refocusTimer = setTimeout(() => {
      refocusTimer = 0;
      if (asksWaiting || menu || bgEl.open || !infoBox.hidden || !document.hasFocus() || P.inTextField(document.activeElement)) return;
      input.focus();
    }, 100);
  }

  /* Esc closes the open box or list, and otherwise stops the turn; 1, 2 and 3 answer a permission request. */
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing) return;
    if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey) {
      const act = C.escapeAction({ box: !infoBox.hidden || bgEl.open, menu: !!menu, status: head ? head.status : 'idle' });
      if (act === 'closeBox') { e.preventDefault(); closeInfo(); bgEl.open = false; }
      else if (act === 'closeMenu') { e.preventDefault(); closeMenu(); }
      else if (act === 'abort') { e.preventDefault(); api.postMessage({ type: 'abort' }); }
      return;
    }
    /* The agent map covers the page, so the keys of what is under it do nothing while it is open. */
    if (bgEl.open) return;
    if (/^[123]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && P.keysAnswer(document.activeElement, input, performance.now() - typedAt, !!menu)) {
      const entry = openPermission();
      const decision = Object.keys(KEYS).find((k) => KEYS[k] === e.key);
      if (entry && decision) { e.preventDefault(); answer(entry, decision); }
    }
  });

  function renderStatus() {
    if (!head || head.status === 'idle') {
      statusEl.hidden = true;
      return;
    }
    const r = head.retry;
    statusEl.hidden = head.status === 'waiting' && !r;
    if (r) {
      const left = Math.ceil((r.at + r.waitMs - hostNow()) / 1000);
      statusEl.className = 'retry';
      statusEl.textContent = `Retrying, attempt ${r.attempt}${left > 0 ? ` in ${left}s` : ''} · ${r.error}`;
    } else if (head.status === 'waiting') {
      statusEl.className = 'waiting';
      statusEl.textContent = head.waitingFor === 'question' ? 'Waiting for your answer' : 'Waiting for you to allow or deny a request';
    } else {
      statusEl.className = 'working';
      let doing = '';
      if (view.focus) {
        const run = lastEntry((e) => e.item && e.item.kind === 'tool' && e.item.state === 'running');
        if (run) doing = ` · ${run.item.name}${run.item.summary ? ` ${run.item.summary}` : ''}`;
      }
      statusEl.textContent = `${head.turnStartedAt ? `Working · ${seconds(hostNow() - head.turnStartedAt)}` : 'Working'}${doing}`;
    }
  }

  /* ---------- models ---------- */

  function option(value, label) {
    const o = el('option', null, label);
    o.value = value;
    return o;
  }

  /*
   * The model picker. Connect a provider… and Reload the model list sit above the list of models so that a long list
   * never hides them. The variants of one model across Bedrock geographies share a row, which unfolds to list them.
   */
  const modelMenu = $('modelMenu');
  const modelFilter = modelMenu.querySelector('.model-filter');
  const modelActions = modelMenu.querySelector('.model-actions');
  const modelList = modelMenu.querySelector('.model-list');
  let models = { list: [], free: false, error: '' };
  const modelOpen = new Set();
  let modelIndex = 0;

  function paintModelBtn(loading) {
    const current = modelSel.dataset.current || '';
    const known = models.list.find((x) => x.id === current);
    modelSel.textContent = loading ? 'Loading models…' : current ? (known && known.name) || current : models.error ? "Couldn't list models" : 'Choose a model';
    modelSel.title = `${current ? `Model: ${current}` : 'Model'}${models.free ? "\nOnly OpenCode's free models are listed. Connect a provider for more." : ''}`;
  }

  function applyModels(m) {
    const list = Array.isArray(m.models) ? m.models : [];
    const free = C.onlyFreeModels(list);
    models = { list, free, error: m.error ? String(m.error) : '' };
    modelSel.dataset.current = (head && head.model && head.model.id) || m.current || '';
    modelSel.dataset.free = free ? 'true' : 'false';
    paintModelBtn(false);
    renderModelMenu();
  }

  function modelRow(cls, name, desc, data, current) {
    const row = el('div', `menu-item ${cls}${current ? ' current' : ''}`);
    row.setAttribute('role', 'option');
    Object.assign(row.dataset, data);
    row.append(el('span', 'menu-name', name), el('span', 'menu-desc', desc || ''));
    if (current) row.append(icon('check'));
    return row;
  }

  function familyEl(f, current, query) {
    const box = el('div', 'model-family');
    box.dataset.key = f.key;
    if (f.variants.length === 1) {
      const v = f.variants[0];
      box.append(modelRow('model-row', f.name, v.geo ? v.label : '', { modelId: v.id }, v.id === current));
      return box;
    }
    const open = !!query || modelOpen.has(f.key);
    const top = modelRow('model-row multi', f.name, f.variants.map((v) => v.label).join(' · '), { family: f.key }, false);
    if (f.variants.some((v) => v.id === current)) top.classList.add('current');
    top.prepend(icon(open ? 'chevron-down' : 'chevron-right'));
    top.setAttribute('aria-expanded', open ? 'true' : 'false');
    const variants = el('div', 'model-variants');
    variants.hidden = !open;
    variants.append(...f.variants.map((v) => modelRow('model-variant', v.label, v.id.slice(v.id.lastIndexOf('/') + 1), { modelId: v.id }, v.id === current)));
    box.append(top, variants);
    return box;
  }

  function renderModelMenu() {
    const current = modelSel.dataset.current || '';
    const query = modelFilter.value.trim();
    const actions = [];
    if (caps.connect) actions.push(modelRow('model-action', 'Connect a provider…', '', { action: 'connect' }, false));
    actions.push(modelRow('model-action', 'Reload the model list', '', { action: 'reload' }, false));
    modelActions.replaceChildren(...actions);
    const groupOf = (x) => (models.free ? "OpenCode's free models" : x.group || x.vendor || 'Other');
    const groups = C.filterModelFamilies(C.modelFamilies(models.list, groupOf), query);
    const out = [];
    if (models.error) out.push(el('div', 'menu-empty', `Couldn't list models: ${models.error}`));
    const section = (label, families) => {
      const g = el('div', 'model-group');
      g.dataset.label = label;
      g.append(el('div', 'model-group-label', label), ...families);
      return g;
    };
    if (current && !query && !models.list.some((x) => x.id === current)) {
      out.push(section('In use', [familyEl({ key: current, name: current, variants: [{ id: current, name: current, geo: '', label: '' }] }, current, '')]));
    }
    for (const g of groups) out.push(section(g.label, g.families.map((f) => familyEl(f, current, query))));
    if (query && !groups.length) out.push(el('div', 'menu-empty', 'No model matches'));
    modelList.replaceChildren(...out);
    markModel();
  }

  const modelRows = () => [...modelMenu.querySelectorAll('.model-action, .model-row, .model-variant')].filter((r) => !r.closest('[hidden]'));

  /* Only the list scrolls to the highlighted row: scrollIntoView would move the page too. */
  function markModel() {
    const rows = modelRows();
    modelIndex = Math.max(0, Math.min(modelIndex, rows.length - 1));
    rows.forEach((r, i) => r.classList.toggle('active', i === modelIndex));
    const a = rows[modelIndex];
    if (!a || !modelList.contains(a)) return;
    const top = a.offsetTop;
    const bottom = top + a.offsetHeight;
    if (top < modelList.scrollTop) modelList.scrollTop = top;
    else if (bottom > modelList.scrollTop + modelList.clientHeight) modelList.scrollTop = bottom - modelList.clientHeight;
  }

  function openModels() {
    closeMenu();
    modelFilter.value = '';
    const current = modelSel.dataset.current || '';
    if (current) modelOpen.add(C.modelVariant(current).base);
    modelMenu.hidden = false;
    modelSel.setAttribute('aria-expanded', 'true');
    renderModelMenu();
    const i = modelRows().findIndex((r) => r.dataset.modelId === current);
    modelIndex = i >= 0 ? i : 0;
    markModel();
    modelFilter.focus();
  }

  function closeModels(refocus) {
    if (modelMenu.hidden) return;
    modelMenu.hidden = true;
    modelSel.setAttribute('aria-expanded', 'false');
    if (refocus) input.focus();
  }

  function toggleFamily(key, open) {
    if (open === undefined ? !modelOpen.has(key) : open) modelOpen.add(key);
    else modelOpen.delete(key);
    renderModelMenu();
    const i = modelRows().findIndex((r) => r.dataset.family === key);
    if (i >= 0) { modelIndex = i; markModel(); }
  }

  function activateModelRow(row) {
    if (!row) return;
    if (row.dataset.family) { toggleFamily(row.dataset.family); return; }
    closeModels(true);
    if (row.dataset.action === 'reload') {
      paintModelBtn(true);
      api.postMessage({ type: 'reloadModels' });
    } else if (row.dataset.action === 'connect') {
      api.postMessage({ type: 'connectProvider' });
    } else if (row.dataset.modelId && row.dataset.modelId !== (modelSel.dataset.current || '')) {
      api.postMessage({ type: 'setModel', id: row.dataset.modelId });
    }
  }

  modelSel.addEventListener('click', () => (modelMenu.hidden ? openModels() : closeModels(true)));
  modelFilter.addEventListener('input', () => {
    renderModelMenu();
    const i = modelFilter.value.trim() ? modelRows().findIndex((r) => r.dataset.modelId) : 0;
    modelIndex = Math.max(0, i);
    markModel();
  });
  modelFilter.addEventListener('keydown', (e) => {
    const rows = modelRows();
    const row = rows[modelIndex];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (rows.length) { modelIndex = (modelIndex + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length; markModel(); }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      activateModelRow(row);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeModels(true);
    } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !modelFilter.value && row && row.dataset.family) {
      e.preventDefault();
      toggleFamily(row.dataset.family, e.key === 'ArrowRight');
    }
  });
  /* A click in the list keeps the focus in the filter, so the keys go on working. */
  modelMenu.addEventListener('mousedown', (e) => { if (e.target !== modelFilter) e.preventDefault(); });
  modelMenu.addEventListener('click', (e) => activateModelRow(e.target.closest('.menu-item')));
  document.addEventListener('mousedown', (e) => {
    if (!modelMenu.hidden && !modelMenu.contains(e.target) && !modelSel.contains(e.target)) closeModels(false);
  });

  /* ---------- mode and effort ---------- */

  /* The mode pill as permission modes (composer.js permissionModes): Ask before edits, Edit automatically, Plan, or
     Bypass permissions in place of the first two. */
  function applyMode() {
    if (!perm.shown) return false;
    const sel = optionSels.mode;
    const o = (lastOptions || []).find((x) => x && x.id === 'mode');
    const { entries, value } = C.permissionModes(o, perm.auto, perm.bypass);
    sel.hidden = false;
    sel.replaceChildren(...entries.map((v) => {
      const opt = option(v.value, v.name);
      if (v.description) opt.title = v.description;
      return opt;
    }));
    sel.value = value;
    sel.dataset.current = value;
    const shown = entries.find((v) => v.value === value);
    sel.title = `Permission mode: ${shown ? shown.name : value}${shown && shown.description ? `. ${shown.description}` : ''}`;
    if (sel.parentElement) sel.parentElement.classList.toggle('auto-edit', value === C.AUTO);
    return true;
  }

  function applyOptions(list) {
    lastOptions = Array.isArray(list) ? list : [];
    const byId = new Map((Array.isArray(list) ? list : []).map((o) => [o.id, o]));
    for (const [id, sel] of Object.entries(optionSels)) {
      if (id === 'mode' && applyMode()) continue;
      const o = byId.get(id);
      const values = o && Array.isArray(o.values) ? o.values : [];
      sel.hidden = !values.length;
      if (!values.length) { sel.replaceChildren(); continue; }
      sel.replaceChildren(...values.map((v) => {
        const opt = option(v.value, v.name || v.value);
        if (v.description) opt.title = v.description;
        return opt;
      }));
      sel.value = o.value;
      sel.dataset.current = o.value;
      const shown = values.find((v) => v.value === o.value);
      sel.title = `${o.name || id}: ${shown ? shown.name : o.value}`;
    }
  }

  for (const [id, sel] of Object.entries(optionSels)) {
    sel.addEventListener('change', () => {
      if (!sel.value || sel.value === sel.dataset.current) return;
      if (id === 'mode' && perm.shown) api.postMessage({ type: 'setPermissionMode', mode: sel.value });
      else api.postMessage({ type: 'setOption', id, value: sel.value });
    });
  }

  /* ---------- attachments ---------- */

  /* A narrow box cuts off a long placeholder, so the full list of hints goes in the tooltip. */
  function placeholder() {
    const hints = [];
    if (commands.length) hints.push('/ for commands');
    if (caps.files) hints.push('@ for files');
    const busy = !!head && head.status !== 'idle';
    input.placeholder = busy ? BUSY_PLACEHOLDER : hints.length ? `Ask OpenCode. ${hints.join(', ')}` : BASE_PLACEHOLDER;
    const more = [];
    if (commands.length) more.push('/ for commands');
    if (caps.files) more.push('@ for workspace files');
    if (caps.images) more.push('paste or drop images');
    const mac = /Mac/.test(navigator.platform || '');
    const sendKey = composerSet.ctrlEnter ? `${mac ? 'Cmd' : 'Ctrl'}+Enter to send, Enter for a new line` : 'Enter to send, Shift+Enter for a new line';
    input.title = [sendKey, ...more].join('; ');
    sendBtn.title = `Send (${composerSet.ctrlEnter ? `${mac ? 'Cmd' : 'Ctrl'}+Enter` : 'Enter'})`;
    attachBtn.hidden = !caps.images;
    slashBtn.hidden = !commands.length;
  }

  function showNote(text) {
    noteEl.textContent = text;
    noteEl.hidden = !text;
    clearTimeout(noteTimer);
    if (text) noteTimer = setTimeout(() => { noteEl.hidden = true; }, 8000);
  }

  /* The pill under the message box for what the editor offers (composer.js contextPill), or null. */
  function ctxNow() {
    if (!caps.selection && !caps.files) return null;
    const pinned = new Set(selections.map((x) => `${x.path}:${x.startLine}-${x.endLine}`));
    return C.contextPill(editorCtx, { selection: composerSet.attachSelection, file: composerSet.attachFile }, dropped, pinned);
  }
  /* The editor's selection or file that goes with the next message, or null. */
  function autoItem() {
    const p = ctxNow();
    return p && p.goes ? p.item : null;
  }
  /* The pill is lit while its item goes with the message; the × leaves the item out of this message. */
  function renderCtx() {
    const p = ctxNow();
    ctxPill.hidden = !p;
    selBtn.hidden = !p;
    if (!p) { ctxPill.className = 'pill ctx-pill'; selBtn.textContent = ''; return; }
    const { item, goes, pinned } = p;
    ctxPill.className = `pill ctx-pill ctx-${item.kind}${goes ? ' on' : ''}${dropped.has(item.key) ? ' dropped' : ''}`;
    ctxPill.title = item.path;
    selBtn.textContent = item.label;
    ctxDrop.hidden = !goes;
    const what = item.kind === 'file' ? 'the file open in the editor' : 'the lines selected in the editor';
    if (pinned) selBtn.title = `${item.label} is added to the message`;
    else if (item.kind === 'selection') selBtn.title = goes ? `${item.label} goes with your message (${what}). Click to keep it even after you select something else.` : `Add ${item.label} to the message`;
    else selBtn.title = goes ? `${item.label} goes with your message (${what}). Click to leave it out.` : `Send ${item.label} with the message`;
  }

  function renderAttachments() {
    const chips = [];
    for (const img of images) {
      const chip = el('span', 'att-chip att-image');
      const thumb = el('img');
      thumb.src = img.url;
      thumb.alt = img.name;
      const x = el('button', 'att-remove', '×');
      x.type = 'button';
      x.title = 'Remove this image';
      x.dataset.remove = `img:${img.id}`;
      chip.append(thumb, el('span', 'att-name', img.name), x);
      chips.push(chip);
    }
    for (const sel of selections) {
      const chip = el('span', 'att-chip att-selection');
      const x = el('button', 'att-remove', '×');
      x.type = 'button';
      x.title = 'Remove this selection';
      x.dataset.remove = `sel:${sel.id}`;
      chip.title = sel.path;
      chip.append(el('span', 'chip-label', 'Selection'), el('span', 'att-name', sel.label), x);
      chips.push(chip);
    }
    attachEl.replaceChildren(...chips);
    renderCtx();
    paintSend();
  }

  function addImageFile(file) {
    if (!caps.images) { showNote('This agent does not accept images.'); return; }
    if (images.length >= MAX_IMAGES) { showNote(`A message can have at most ${MAX_IMAGES} images.`); return; }
    if (file.size > MAX_IMAGE_BYTES) { showNote(`${file.name || 'The image'} is larger than 5 MB and was not added.`); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const img = C.imageOfDataUrl(reader.result);
      if (!img) { showNote(`${file.name || 'That file'} could not be read as an image.`); return; }
      images.push({ id: ++attSeq, mediaType: img.mediaType, data: img.data, name: file.name || 'image', url: reader.result });
      renderAttachments();
    };
    reader.readAsDataURL(file);
  }

  attachEl.addEventListener('click', (e) => {
    const x = e.target.closest('button[data-remove]');
    if (!x) return;
    const [kind, id] = x.dataset.remove.split(':');
    const list = kind === 'img' ? images : selections;
    const i = list.findIndex((a) => String(a.id) === id);
    if (i >= 0) list.splice(i, 1);
    renderAttachments();
    input.focus();
  });
  attachBtn.addEventListener('click', () => attachFile.click());
  attachFile.addEventListener('change', () => {
    [...(attachFile.files || [])].filter((f) => /^image\//.test(f.type)).forEach(addImageFile);
    attachFile.value = '';
    input.focus();
  });

  input.addEventListener('paste', (e) => {
    const items = [...((e.clipboardData && e.clipboardData.items) || [])];
    const files = items.filter((i) => i.kind === 'file' && /^image\//.test(i.type)).map((i) => i.getAsFile()).filter(Boolean);
    if (!files.length) return;
    if (!e.clipboardData.getData('text/plain')) e.preventDefault();
    files.forEach(addImageFile);
  });
  /* A drop anywhere on the page goes with the message, as on the Claude Code panel: files VS Code drags (from the
     Explorer or an editor tab) as @ references, which the extension makes, and image files from the system as attachments.
     VS Code hands a drag to a page in an editor tab only while Shift is held and keeps it until then, so #dropCover
     shows only while Shift is held. The cover never takes the pointer. It hides when the drag leaves the window, ends
     or is dropped, and at the pointer's next move after a cancelled drag. */
  const takesDrag = (dt) => {
    const k = P.dragKinds(dt && dt.types);
    return (k.files && caps.images) || (k.resources && caps.files);
  };
  const setCover = (on) => { if (dropCover.hidden === on) dropCover.hidden = !on; };
  const dragMoves = (e) => { if (takesDrag(e.dataTransfer)) setCover(e.shiftKey === true); };
  document.addEventListener('dragenter', dragMoves, true);
  document.addEventListener('dragover', dragMoves, true);
  document.addEventListener('dragleave', (e) => { if (e.relatedTarget === null) setCover(false); }, true);
  for (const type of ['drop', 'dragend', 'mousemove']) document.addEventListener(type, () => setCover(false), true);
  document.addEventListener('dragover', (e) => {
    if (takesDrag(e.dataTransfer)) e.preventDefault();
  });
  document.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    if (!dt) return;
    if (P.dragKinds(dt.types).resources && caps.files) {
      const paths = P.dropPaths((t) => dt.getData(t));
      if (paths.length) {
        e.preventDefault();
        api.postMessage({ type: 'dropFiles', paths });
        input.focus();
        return;
      }
    }
    const files = [...(dt.files || [])];
    if (!files.length) return;
    e.preventDefault();
    const isImage = (f) => /^image\//.test(f.type);
    files.filter(isImage).forEach(addImageFile);
    const others = files.filter((f) => !isImage(f));
    if (others.length) showNote(P.dropRefused(others.map((f) => f.name), caps.files));
    input.focus();
  });

  function applySelection(label, context) {
    if (context && typeof context === 'object') editorCtx = { selection: context.selection || null, file: context.file || null };
    selectionLabel = label || '';
    renderAttachments();
  }
  /* A selection is added to the message as it is now; the open file goes along or not. */
  selBtn.addEventListener('click', () => {
    const p = ctxNow();
    if (!p) return;
    if (p.item.kind === 'selection') { dropped.delete(p.item.key); api.postMessage({ type: 'addSelection' }); return; }
    if (dropped.has(p.item.key)) dropped.delete(p.item.key); else dropped.add(p.item.key);
    renderCtx();
  });
  ctxDrop.addEventListener('click', () => {
    const p = ctxNow();
    if (p) dropped.add(p.item.key);
    renderCtx();
    input.focus();
  });

  /* ---------- the / and @ lists ---------- */

  function closeMenu() {
    menu = null;
    clearTimeout(fileTimer);
    menuEl.hidden = true;
    menuEl.replaceChildren();
  }

  function renderMenu() {
    if (!menu) { closeMenu(); return; }
    const rows = menu.items.map((it, i) => {
      const row = el('div', `menu-item ${menu.kind}${i === menu.index ? ' active' : ''}`);
      row.dataset.index = String(i);
      row.setAttribute('role', 'option');
      if (menu.kind === 'slash') row.append(el('span', 'menu-name', `/${it.name}`), el('span', 'menu-desc', it.description || ''));
      else row.append(icon('file'), el('span', 'menu-name', it.name), el('span', 'menu-desc', it.rel === it.name ? '' : it.rel));
      return row;
    });
    if (!rows.length && menu.kind === 'at') rows.push(el('div', 'menu-empty', menu.loading ? 'Looking for files…' : 'No file matches'));
    if (!rows.length) { closeMenu(); return; }
    menuEl.hidden = false;
    menuEl.replaceChildren(...rows);
    /* Only the list scrolls: scrollIntoView would move the page too. */
    const active = menuEl.querySelector('.menu-item.active');
    if (active) {
      const top = active.offsetTop;
      const bottom = top + active.offsetHeight;
      if (top < menuEl.scrollTop) menuEl.scrollTop = top;
      else if (bottom > menuEl.scrollTop + menuEl.clientHeight) menuEl.scrollTop = bottom - menuEl.clientHeight;
    }
  }

  function updateMenu() {
    const caret = input.selectionStart;
    const text = input.value;
    const slash = commands.length ? C.slashToken(text, caret) : null;
    if (slash) {
      const items = C.filterCommands(commands, slash.query);
      if (!items.length) { closeMenu(); return; }
      const keep = menu && menu.kind === 'slash' && menu.items[menu.index];
      const index = keep ? Math.max(0, items.indexOf(items.find((x) => x.name === keep.name))) : 0;
      menu = { kind: 'slash', items, index, token: slash };
      renderMenu();
      return;
    }
    const at = caps.files ? C.atToken(text, caret) : null;
    if (at) {
      if (!menu || menu.kind !== 'at') menu = { kind: 'at', items: [], index: 0, token: at, loading: true };
      else { menu.token = at; menu.loading = true; }
      clearTimeout(fileTimer);
      const seq = ++fileSeq;
      fileTimer = setTimeout(() => api.postMessage({ type: 'findFiles', query: at.query, seq }), 120);
      renderMenu();
      return;
    }
    closeMenu();
  }

  function accept(i) {
    const it = menu && menu.items[i];
    if (!it) return;
    let r;
    if (menu.kind === 'slash') r = C.insertToken(input.value, menu.token, `/${it.name}`);
    else {
      r = C.insertToken(input.value, menu.token, `@${it.rel}`);
      if (!picked.some((p) => p.path === it.path)) picked.push({ path: it.path, rel: it.rel, name: it.name });
    }
    input.value = r.text;
    input.setSelectionRange(r.caret, r.caret);
    closeMenu();
    saveDraft();
    paintSend();
    input.focus();
  }

  menuEl.addEventListener('mousedown', (e) => {
    const row = e.target.closest('.menu-item');
    if (!row) return;
    e.preventDefault();
    accept(Number(row.dataset.index));
  });
  slashBtn.addEventListener('mousedown', (e) => e.preventDefault());
  slashBtn.addEventListener('click', () => {
    if (!input.value) input.value = '/';
    input.focus();
    if (input.value.startsWith('/')) input.setSelectionRange(input.value.length, input.value.length);
    saveDraft();
    paintSend();
    updateMenu();
  });

  /* ---------- composer ---------- */

  /* The box grows with its text by itself (field-sizing in chat.css). Typing saves the draft into the page's state
     a moment after the last key; any other change to it, and hiding the page, save it at once. */
  let draftTimer = 0;
  /* The first line of the message draftMessage put in the box, while the box still starts with it. The host hears
     'held' each time that changes, and once when the page loads holding one. */
  let heldLine = '';
  let heldSaid = false;
  function tellHeld() {
    if (heldLine && !input.value.startsWith(heldLine)) heldLine = '';
    if (!!heldLine === heldSaid) return;
    heldSaid = !!heldLine;
    api.postMessage({ type: 'held', on: heldSaid });
  }
  function saveDraft() {
    clearTimeout(draftTimer);
    draftTimer = 0;
    tellHeld();
    api.setState({ ...(api.getState() || {}), draft: input.value, heldLine });
  }
  function saveDraftSoon() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraft, 300);
  }
  const draftNow = () => { if (draftTimer) saveDraft(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) draftNow(); });
  window.addEventListener('pagehide', draftNow);

  function submit() {
    const text = input.value;
    if (!text.trim() && !attached()) return;
    const msg = { type: 'send', text };
    const named = C.filesInText(text, picked);
    const files = named.filter((f) => !f.startLine).map((f) => ({ path: f.path, name: f.name }));
    const ranges = named.filter((f) => f.startLine).map((f) => ({ path: f.path, name: f.name, startLine: f.startLine, endLine: f.endLine }));
    const auto = autoItem();
    if (images.length) msg.images = images.map((i) => ({ mediaType: i.mediaType, data: i.data, name: i.name }));
    if (files.length) msg.files = files;
    if (ranges.length) msg.ranges = ranges;
    if (auto) msg.context = { kind: auto.kind, key: auto.key };
    if (selections.length) msg.selections = selections.map((s) => ({ path: s.path, name: s.name, text: s.text, startLine: s.startLine, endLine: s.endLine }));
    api.postMessage(msg);
    input.value = '';
    images.length = 0;
    selections.length = 0;
    picked = [];
    dropped.clear();
    renderAttachments();
    closeMenu();
    saveDraft();
    paintSend();
    stick = true;
  }

  input.addEventListener('keydown', (e) => {
    const composing = e.isComposing || e.keyCode === 229;
    if (menu && menu.items.length && !composing) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = menu.items.length;
        menu.index = (menu.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
        renderMenu();
        return;
      }
    }
    const act = C.enterAction({ key: e.key, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, composing, menu: !!(menu && menu.items.length), ctrlEnter: composerSet.ctrlEnter });
    if (act === 'accept') {
      e.preventDefault();
      accept(menu.index);
      return;
    }
    if (menu && e.key === 'Escape' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      closeMenu();
      return;
    }
    if (act === 'send') {
      e.preventDefault();
      submit();
    }
  });
  input.addEventListener('input', () => {
    saveDraftSoon();
    typedAt = performance.now();
    paintSend();
    updateMenu();
  });
  input.addEventListener('keyup', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) updateMenu();
  });
  input.addEventListener('click', () => updateMenu());
  input.addEventListener('blur', () => closeMenu());
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submit();
  });
  stopBtn.addEventListener('click', () => api.postMessage({ type: 'abort' }));

  /* ---------- clicks in the log ---------- */

  log.addEventListener('click', (e) => {
    const target = e.target;
    const conv = target.closest('a.conv-link');
    if (conv) {
      e.preventDefault();
      api.postMessage({ type: 'openConversation', sourceId: conv.dataset.source || '', sessionId: conv.dataset.session || '' });
      return;
    }
    const peer = target.closest('a.peer-name');
    if (peer) {
      e.preventDefault();
      if (peer.dataset.session) api.postMessage({ type: 'openConversation', sourceId: peer.dataset.source || '', sessionId: peer.dataset.session });
      return;
    }
    const sup = target.closest('.sup-badge, .sup-open');
    const from = sup && sup.closest('.sup-from');
    if (from && from.dataset.session) {
      e.preventDefault();
      api.postMessage({ type: 'openSupervisor', sourceId: from.dataset.source || '', sessionId: from.dataset.session, title: from.dataset.title || '' });
      return;
    }
    const file = target.closest('.file-link');
    if (file && file.dataset.path) {
      e.preventDefault();
      api.postMessage({ type: 'openFile', path: file.dataset.path, line: Number(file.dataset.line) || 0, col: Number(file.dataset.col) || 0 });
      return;
    }
    const link = target.closest('a[href]');
    if (link) {
      e.preventDefault();
      api.postMessage({ type: 'openLink', href: link.getAttribute('href') });
      return;
    }
    const copy = target.closest('button.copy');
    if (copy) {
      const pre = copy.parentElement.querySelector('pre');
      api.postMessage({ type: 'copy', text: pre ? pre.textContent : '' });
      copy.classList.add('copied');
      copy.replaceChildren(icon('check'));
      copy.title = 'Copied';
      setTimeout(() => { copy.classList.remove('copied'); copy.replaceChildren(icon('copy')); copy.title = 'Copy code'; }, 1500);
      return;
    }
    const fold = target.closest('button.perm-fold');
    if (fold) {
      const entry = nodes.get(fold.closest('[data-id]').dataset.id);
      if (entry && entry.item) {
        setFolded(entry.item.requestId, !foldedAsks.includes(entry.item.requestId));
        fill(entry, entry.item);
        if (stick) scrollEnd();
      }
      return;
    }
    const decision = target.closest('button[data-decision]');
    if (decision) {
      const entry = nodes.get(decision.closest('[data-id]').dataset.id);
      if (entry) answer(entry, decision.dataset.decision);
      return;
    }
    const answerBtn = target.closest('button.q-submit, button.q-cancel');
    if (answerBtn) {
      const entry = nodes.get(answerBtn.closest('[data-id]').dataset.id);
      if (!entry || !entry.values) return;
      const accepting = answerBtn.classList.contains('q-submit');
      entry.submit.disabled = true;
      entry.cancel.disabled = true;
      const values = accepting ? entry.values() : {};
      if (accepting) entry.answerText = answerText(entry.item, values);
      api.postMessage({ type: 'question', requestId: answerBtn.dataset.request, action: accepting ? 'accept' : 'cancel', values });
      entry.sent = true;
      noteAsks();
      return;
    }
    const diff = target.closest('button.diff');
    if (diff) { api.postMessage({ type: 'viewDiff', requestId: diff.dataset.request }); return; }
    const fork = target.closest('button.fork');
    if (fork) {
      const holder = fork.closest('[data-id]');
      if (holder) api.postMessage({ type: 'forkFrom', itemId: holder.dataset.id });
      return;
    }
    const rewind = target.closest('button.rewind');
    if (rewind) {
      const holder = rewind.closest('[data-id]');
      if (holder) api.postMessage({ type: 'rewind', itemId: holder.dataset.id });
      return;
    }
    /* A click on a folded prompt opens it; on an open one it does nothing, so the text can be selected. */
    const folded = target.closest('.tool.has-prompt:not(.open) > .tool-body > .tool-in');
    if (folded) {
      const entry = nodes.get(folded.closest('[data-id]').dataset.id);
      if (entry && entry.inBox === folded) { setOpen(entry, true); fill(entry, entry.item); }
      return;
    }
    const toolHead = target.closest('.tool-head');
    if (toolHead) {
      const entry = nodes.get(toolHead.closest('[data-id]').dataset.id);
      if (entry && entry.head === toolHead && !entry.el.classList.contains('asking')) { setOpen(entry, !entry.open); fill(entry, entry.item); }
    }
  });
  log.addEventListener('keydown', (e) => {
    const toolHead = e.target.closest && e.target.closest('.tool-head');
    if (!toolHead || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    toolHead.click();
  });

  /* ---------- scrolling ---------- */

  const atBottom = () => log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  function scrollEnd() {
    log.scrollTop = log.scrollHeight;
    endTop = log.scrollTop;
  }
  /* A log at its end is scrolled back to it one frame after a message's changes; a burst of messages then lays
     the page out once. */
  let endFrame = 0;
  function scheduleEnd() {
    if (endFrame) return;
    endFrame = requestAnimationFrame(() => { endFrame = 0; if (stick) scrollEnd(); });
  }
  /* The log's size as the resize observer last saw it. A scroll while the size differs is the browser keeping a row
     in place as the log is resized (scroll anchoring), not the user leaving the end, so it leaves `stick` to the
     observer, whose callback comes after the scroll events of the same frame. */
  const observed = typeof ResizeObserver === 'function';
  let seenSize = `${log.clientWidth}x${log.clientHeight}`;
  /* scrollEnd's own scroll event comes a frame later, maybe after a message added rows and before scheduleEnd scrolls
     to them, when atBottom can be false. A log still at endTop has not moved since scrollEnd, so it keeps following
     its end. */
  log.addEventListener('scroll', () => {
    if (stick && log.scrollTop === endTop) return;
    if (!observed || `${log.clientWidth}x${log.clientHeight}` === seenSize) stick = atBottom();
    /* At the top of the log the browser keeps no row in place as a slice goes in above it, so it would show each new
       slice in turn: the rest go in at once and the log stays at the first message, as with the top button. */
    if (log.scrollTop === 0 && staged.lastChild) { showStaged(); log.scrollTop = 0; }
  });
  /* The scrollbar's width, which the rail and an open request allow for. */
  const gutter = () => document.body.style.setProperty('--sb', `${Math.max(0, log.offsetWidth - log.clientWidth)}px`);
  gutter();
  /* The bottom bar's height: the bar floats over the log, which keeps that much room below its last row. */
  const floatH = () => document.body.style.setProperty('--float-h', `${bottom.offsetHeight}px`);
  floatH();
  /* When the log is resized, or the bottom bar grows (a list, attachments, a status line), a log scrolled to its end
     stays there. */
  if (observed) {
    const sized = new ResizeObserver(() => { seenSize = `${log.clientWidth}x${log.clientHeight}`; gutter(); floatH(); if (stick) scrollEnd(); schedulePin(); });
    sized.observe(log);
    sized.observe(bottom);
  }
  /* VS Code hides a tab's page by shrinking its frame and gives the frame its size back when the tab shows again. The
     log is laid out at the small size meanwhile, where the browser moves its scroll position to keep a row in view,
     and the observer above reports nothing while the page is hidden. So a log that followed its end goes back to it
     as soon as the frame is resized, and the scroll event that comes after finds it at endTop and keeps following. */
  window.addEventListener('resize', () => { if (stick) scrollEnd(); });

  /* ---------- the plan bar ---------- */

  /* Agent Plus's fragment (media/plan-bar.js) draws the summary of this conversation's work plan right above the
     message box, as wide as it. A null summary hides it. The bar goes above the / and @ lists so that those stay next to
     the box. */
  const PB = window.agentPlusPlanBar;
  let planBar = null;
  function applyPlanBar(summary) {
    if (!PB || typeof PB.create !== 'function') return;
    if (!planBar) {
      if (!summary) return;
      planBar = PB.create(document, { ...P.planBarCalls((m) => api.postMessage(m)), lang: planLang() });
      dock.insertBefore(planBar.el, menuEl);
    }
    planBar.update(summary || null);
  }

  /* ---------- messages from the extension ---------- */

  window.addEventListener('message', (e) => {
    const m = e.data || {};
    if (typeof m.now === 'number') skew = m.now - Date.now();
    if (m.type === 'reset') {
      heard = null;
      foldWatch.disconnect();
      nodes.clear();
      ordered.length = 0;
      userEntries.length = 0;
      turnLast.clear();
      turnSent.clear();
      toRender.clear();
      pace.clear();
      plainOpen.clear();
      log.replaceChildren();
      staged.replaceChildren();
      scheduleSide();
      resetting = true;
      try { for (const item of m.items || []) upsert(item); } finally { resetting = false; }
      if (m.head) applyHead(m.head);
      noteAsks();
      stick = true;
      showStaged(performance.now() + SLICE_MS);
      scrollEnd();
    } else if (m.type === 'update') {
      const wasAtBottom = stick;
      for (const item of m.items || []) upsert(item);
      if (m.head) applyHead(m.head);
      if (wasAtBottom) scheduleEnd();
      if ((m.items || []).some((it) => it && (it.kind === 'permission' || it.kind === 'question'))) noteAsks();
      markLines();
    } else if (m.type === 'models') {
      lastModels = m;
      applyModels(m);
    } else if (m.type === 'conversations') {
      applyConversations(m);
    } else if (m.type === 'supervisorBadge') {
      supBadge = { mode: ['auto', 'chinese', 'english'].includes(m.mode) ? m.mode : 'auto', ui: typeof m.ui === 'string' ? m.ui : '' };
      paintSupervisors();
      if (planBar && typeof planBar.language === 'function') planBar.language(planLang());
    } else if (m.type === 'supervisors') {
      supKeys = new Set((Array.isArray(m.keys) ? m.keys : []).filter((k) => typeof k === 'string').map((k) => k.toLowerCase()));
      paintSenders();
    } else if (m.type === 'planBar') {
      const wasAtBottom = stick;
      applyPlanBar(m.summary && typeof m.summary === 'object' ? m.summary : null);
      if (wasAtBottom) scheduleEnd();
    } else if (m.type === 'options') {
      applyOptions(m.options);
    } else if (m.type === 'permissionMode') {
      perm = { shown: m.shown === true, auto: m.auto === true, bypass: m.bypass === true };
      applyOptions(lastOptions);
    } else if (m.type === 'composer') {
      composerSet = { ctrlEnter: m.ctrlEnter === true, attachFile: m.attachFile !== false, attachSelection: m.attachSelection !== false };
      placeholder();
      renderAttachments();
    } else if (m.type === 'note') {
      showNote(typeof m.text === 'string' ? m.text : '');
    } else if (m.type === 'compose') {
      const refs = (Array.isArray(m.refs) ? m.refs : []).filter((r) => r && r.token && r.path);
      for (const r of refs) if (!picked.some((x) => x.token === r.token && x.path === r.path)) picked.push(r);
      let text = input.value;
      /* A draft already names its references in its text, so they are not inserted again, only kept to go with the
         message. */
      if (refs.length && !m.draft) {
        const at = document.activeElement === input ? input.selectionStart : text.length;
        const r = C.insertRefs(text, at, refs);
        text = r.text;
      }
      if (typeof m.draft === 'string' && m.draft) text = C.appendDraft(text, m.draft);
      input.value = text;
      saveDraft();
      paintSend();
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    } else if (m.type === 'prefill') {
      const want = C.prefillText(input.value, typeof m.text === 'string' ? m.text : '');
      input.value = want;
      saveDraft();
      paintSend();
      input.focus();
      input.setSelectionRange(want.length, want.length);
      api.postMessage({ type: 'prefilled', id: m.id, ok: !!m.text && input.value === want && input.value.endsWith(m.text) });
    } else if (m.type === 'draftMessage') {
      /* A message from another conversation, for the user to send. The chat recognizes its first line only at the top
         of the box, so a box with text in it is not touched, and the focus does not move. */
      const text = typeof m.text === 'string' ? m.text : '';
      if (input.value.trim()) {
        api.postMessage({ type: 'messageDrafted', id: m.id, ok: false, busy: true });
      } else {
        input.value = text;
        heldLine = text.split('\n')[0];
        saveDraft();
        paintSend();
        api.postMessage({ type: 'messageDrafted', id: m.id, ok: !!text && input.value === text });
      }
    } else if (m.type === 'draftText') {
      api.postMessage({ type: 'draftText', id: m.id, text: input.value });
    } else if (m.type === 'focus') {
      input.focus();
    } else if (m.type === 'agentMap') {
      agentMap = m.shown === true ? m : null;
      const keys = new Set(entriesOf(agentMap).map((x) => x.key));
      for (const k of [...stopping]) if (!keys.has(k)) stopping.delete(k);
      drawMap();
    } else if (m.type === 'stopWork') {
      if (m.ok !== true) {
        stopping.delete(String(m.key || ''));
        if (agentMap) drawMap();
      }
    } else if (m.type === 'commands') {
      commands = Array.isArray(m.commands) ? m.commands : [];
      placeholder();
      if (document.activeElement === input) updateMenu();
    } else if (m.type === 'caps') {
      caps = { images: m.images === true, files: m.files === true, selection: m.selection === true, rewind: m.rewind === true, info: m.info === true, replyImages: m.replyImages === true,
        connect: m.connect === true, forkFrom: m.forkFrom === true, detached: m.detached === true };
      renderAttachments();
      if (lastModels) applyModels(lastModels);
      infoBtn.hidden = !caps.info;
      placeholder();
      applySelection(selectionLabel);
      showRewinds();
    } else if (m.type === 'sound') {
      sound = { shown: m.shown === true, on: m.on === true };
      paintSound();
    } else if (m.type === 'info') {
      showInfo(m);
    } else if (m.type === 'image') {
      const src = imageWaiting.get(m.id);
      if (!src) return;
      imageWaiting.delete(m.id);
      imageCache.set(src, m.ok === true && typeof m.dataUrl === 'string' && IMG_DATA.test(m.dataUrl) ? { state: 'ok', url: m.dataUrl }
        : { state: 'error', reason: typeof m.reason === 'string' && m.reason ? m.reason : 'The image could not be read.' });
      const wasAtBottom = stick;
      for (const img of [...log.querySelectorAll('img.reply-image')]) if (img.dataset.src === src) drawImage(img, src);
      if (wasAtBottom) scheduleEnd();
    } else if (m.type === 'draft') {
      if (!input.value.trim() && typeof m.text === 'string') {
        input.value = m.text;
        saveDraft();
        paintSend();
      }
      input.focus();
    } else if (m.type === 'selection') {
      applySelection(m.label, m.context);
    } else if (m.type === 'selectionAdded' && m.item) {
      const it = m.item;
      if (!selections.some((s) => s.path === it.path && s.startLine === it.startLine && s.endLine === it.endLine)) {
        selections.push({ ...it, id: ++attSeq });
        renderAttachments();
      }
      input.focus();
    } else if (m.type === 'files') {
      if (!menu || menu.kind !== 'at' || m.seq !== fileSeq) return;
      const at = C.atToken(input.value, input.selectionStart);
      if (!at) { closeMenu(); return; }
      menu = { kind: 'at', items: Array.isArray(m.items) ? m.items : [], index: 0, token: at, loading: false };
      renderMenu();
    } else if (m.type === 'fold') {
      setFold(m.lines);
    } else if (m.type === 'view') {
      view = { focus: m.focus === true, pin: m.pin !== false, toggle: m.toggle === true };
      paintFocus();
      renderSide();
      renderStatus();
    } else if (m.type === 'paths') {
      filesAnswered(m.results);
    } else if (m.type === 'questionErrors') {
      for (const entry of nodes.values()) {
        if (!entry.item || entry.item.kind !== 'question' || entry.item.requestId !== m.requestId) continue;
        entry.errors.textContent = (m.errors || []).join(' ');
        entry.submit.disabled = false;
        entry.cancel.disabled = false;
        entry.sent = false;
      }
      noteAsks();
    }
  });

  const saved = api.getState();
  if (saved && typeof saved.draft === 'string') {
    input.value = saved.draft;
    if (typeof saved.heldLine === 'string') heldLine = saved.heldLine;
  }
  tellHeld();
  paintSend();
  input.focus();
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (_) { tz = ''; }
  api.postMessage({ type: 'ready', tz });
  /* Tells the host that this window still shows the page. A hidden tab keeps its page, so it reports too. */
  setInterval(() => api.postMessage({ type: 'alive' }), 30000);
})();
