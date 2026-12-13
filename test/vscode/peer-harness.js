// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * This extension's module for Agent Plus's three-agent window test, passed with --opencode-plus (Agent Plus's
 * test/vscode/peers.js and peers/README.md say what a module gives). It installs this extension, packed from this
 * repository, and loads peer-helper/ as a development extension so that the extension runs on the fake backend of the
 * window tests (fake-backend.js).
 *
 * Each conversation runs on the fake backend's model. send() has that model start two turns by itself: the turns the
 * backend plays for "Use the list_conversations tool." and for "Use the message_conversation tool to send <key> this
 * message: <text>". The backend makes each call by running the plugin's own message-tool.py, as in run.js's messages
 * step. Nothing is typed into the sender, because a message the user typed would start the count of messages in a row
 * again. A new conversation has no demo turns (OPENCODE_AGENT_PLUS_FAKE_PLAIN), so what say() types gets a short reply.
 *
 * For a conversation acting as a supervisor (Agent Plus's docs/protocol.md, "Supervisors in any agent"), manage(),
 * relay() and peek() have its model call supervise_manage, supervise_relay or supervise_peek the same way, in a turn of
 * its own, and the backend runs the plugin's supervise-tool.py; each resolves to what the tool returned. lastNotice()
 * reads the newest notice or hand-off on its page. say() types into a conversation's message box as its user would and
 * waits for the turn to end.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const { until, sleep } = require('./lib/window');

const ROOT = path.join(__dirname, '..', '..');
/* The extension registers as 'opencode' once every reader beside it declares it reads that id, else as 'opencode-plus'
   (src/host/source-id.js); a key may carry either. */
const SOURCE = 'opencode-plus';
const SOURCES = ['opencode', SOURCE];
const ID = 'xnervwang.opencode-agent-plus';
const SCHEME = 'opencodeagentplus-session:';
/* The words a list row uses to say how to send to a conversation of this extension (hooks/message-tool.py HOW). */
const HOW = (key) => `send with message_conversation to ${key}`;

const idOf = (key) => {
  const of = typeof key === 'string' ? SOURCES.find((s) => key.startsWith(`${s}:`)) : null;
  if (!of) throw new Error(`${key} is not a conversation of OpenCode Agent Plus`);
  return key.slice(of.length + 1);
};

/* Runs `body` in the extension host through the helper's control folder `dir`, as test/vscode/lib/window.js does. */
function caller(dir) {
  let next = 0;
  return async (body, arg, ms = 60000) => {
    const id = `p${process.pid}-${++next}`;
    const tmp = path.join(dir, `.${id}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify({ body, arg }));
    fs.renameSync(tmp, path.join(dir, `${id}.req.json`));
    const res = path.join(dir, `${id}.res.json`);
    if (!(await until(() => fs.existsSync(res), ms, 100))) throw new Error(`no answer from the extension host in ${ms / 1000} s to: ${body.slice(0, 120)}`);
    const r = JSON.parse(fs.readFileSync(res, 'utf8'));
    fs.rmSync(res, { force: true });
    if (!r.ok) throw new Error(`in the extension host: ${r.error}`);
    return r.value;
  };
}

/* The tool results the fake backend recorded for conversation `id`, oldest first. */
function results(handle, id) {
  let db = null;
  try { db = JSON.parse(fs.readFileSync(path.join(handle.agentHome, 'fake-backend.json'), 'utf8')); } catch (_) { return []; }
  return ((db.sessions[id] || {}).events || []).filter((e) => e.type === 'toolResult').map((e) => String(e.content || ''));
}

/* This extension's chat pages in the window: frames with the log, the message box and a status. A hidden tab's page
   stays loaded, and the other agents' pages are in the window too. With `visible`, only those whose webview shows. */
async function chatFrames(page, visible) {
  const shown = async (f) => {
    let top = f;
    while (top.parentFrame() && top.parentFrame().parentFrame()) top = top.parentFrame();
    const el = top.parentFrame() ? await top.frameElement() : null;
    return !el || await el.isVisible();
  };
  const out = [];
  for (const f of page.frames()) {
    try {
      if (await f.evaluate(() => !!document.getElementById('log') && !!document.getElementById('input') && 'status' in document.body.dataset)
        && (!visible || await shown(f))) out.push(f);
    } catch (_) { /* detached, or not a page of ours */ }
  }
  return out;
}

/* The chat page on screen once it is the only one shown, twice in a row: while a tab comes to the front the one it
   replaces may still show. `not` leaves out frames that were there before. */
function chatFrame(page, ms = 15000, not = new Set()) {
  let last = null;
  return until(async () => {
    const seen = (await chatFrames(page, true)).filter((f) => !not.has(f));
    const one = seen.length === 1 ? seen[0] : null;
    const steady = one && one === last ? one : null;
    last = one;
    return steady;
  }, ms, 300);
}

/* Brings conversation `id`'s tab to the front and returns the frame of its page. */
async function pageOf(page, handle, id) {
  await handle.call(`const t = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((x) => x.input instanceof vscode.TabInputCustom && x.input.uri.path.split("/")[1] === arg);
    if (!t) return false;
    await vscode.commands.executeCommand("vscode.openWith", t.input.uri, "opencodeAgentPlus.chat", { viewColumn: t.group.viewColumn, preview: false });
    return true;`, id);
  await until(async () => ((await inFront(handle)) === id ? true : null), 10000);
  const f = await chatFrame(page);
  if (!f) throw new Error(`the page of ${SOURCE}:${id} did not come to the front`);
  return f;
}
const inFront = (handle) => handle.call('const t = vscode.window.tabGroups.activeTabGroup.activeTab; return t && t.input instanceof vscode.TabInputCustom && t.input.viewType === "opencodeAgentPlus.chat" ? t.input.uri.path.split("/")[1] : "";');
const idle = (f, ms = 60000) => until(() => f.evaluate(() => document.body.dataset.status === 'idle' || null), ms);

/* Sends `text` from the message box of the page in frame `f`, then waits for the turn to end. */
async function say(f, text) {
  await f.fill('#input', text);
  await f.press('#input', 'Enter');
  await until(() => f.evaluate((w) => [...document.querySelectorAll('#log .msg.user .bubble')].some((b) => b.textContent === w) || null, text), 15000);
  return idle(f);
}

/* Has the fake model of conversation `id` start, by itself, the turn the backend plays for `prompt`, and resolves to
   the tool result that matches `re`. */
async function tool(page, handle, id, prompt, re) {
  const before = results(handle, id).length;
  const played = await handle.call('const own = globalThis.__opencodeAgentPlusFakeOwnTurn; const go = own && own.get(arg.id); return go ? go(arg.prompt) : false;', { id, prompt });
  if (!played) throw new Error(`the fake backend of ${SOURCE}:${id} has no turn for the prompt: ${prompt}`);
  const got = await until(() => results(handle, id).slice(before).find((r) => re.test(r)) || null, 100000, 300);
  const f = await pageOf(page, handle, id).catch(() => null);
  if (f) await idle(f).catch(() => null);
  return got || '';
}

/* The command whose permission request waitOnPermission() leaves open. */
const WAIT_COMMAND = 'echo waited';
/* How a notice to a supervisor, or a hand-off to one, begins (src/notices.js). */
const NOTICE = /^\s*(?:Supervisor notice from |Steward notice from |Handoff from )/;
/* What each supervisor's tool returns, as supervise-tool.py prints it: describe()'s words for a request, peek()'s text. */
const SAID = /^(?:Sent|Not sent|Not done|Done|Unclear|Queued|source: |title: )/;

/* Maps what message_conversation returned (the shared messaging.py describe()) to the answer send() gives. */
function outcomeOf(said) {
  if (/^Sent: /.test(said)) return { outcome: 'submitted', reason: '' };
  if (/^Not sent yet: the message is in the input box/.test(said)) return { outcome: 'drafted', reason: '' };
  if (/^Unclear whether .* got the message: /.test(said)) return { outcome: 'uncertain', reason: said };
  if (/^Unclear whether it was sent: /.test(said)) return { outcome: 'unclear', reason: said };
  if (/none took it\.$/.test(said)) return { outcome: 'untaken', reason: said.replace(/^Not sent: /, '') };
  if (/^Not sent: /.test(said)) return { outcome: 'refused', reason: said.replace(/^Not sent: /, '') };
  return { outcome: 'notReceived', reason: said || 'the tool returned nothing' };
}

module.exports = {
  /* This extension packed from the repository, and the helper. */
  extensions: (opts) => {
    const vsix = path.join(opts.out, 'opencode-agent-plus.vsix');
    const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'build', 'pack-vsix.js'), ROOT, '--out', vsix], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`packing OpenCode Agent Plus failed: ${r.stderr || r.stdout}`);
    return [vsix, path.join(__dirname, 'peer-helper')];
  },

  /* The control folder, and what the helper puts in the extension host's environment. */
  start: async (opts) => {
    const dir = path.join(opts.home, '.opencode-agent-plus-peer');
    fs.mkdirSync(dir, { recursive: true });
    const agentHome = path.join(opts.home, '.opencode-agent-plus');
    fs.writeFileSync(path.join(dir, 'env.json'), JSON.stringify({ OPENCODE_AGENT_PLUS_TEST_BACKEND: path.join(__dirname, 'fake-backend.js'),
      OPENCODE_AGENT_PLUS_TEST_CONTROL: '1', OPENCODE_AGENT_PLUS_HOME: agentHome, OPENCODE_AGENT_PLUS_FAKE_PLAIN: '1' }));
    const call = caller(dir);
    const ext = (body, arg, ms) => call(`const e = vscode.extensions.getExtension(${JSON.stringify(ID)}); const api = e.isActive ? e.exports : await e.activate(); ${body}`, arg, ms);
    return { dir, agentHome, call, ext, out: opts.out };
  },

  /* Points the helper at the control folder, and picks the fake backend's model so that the first conversation does
     not ask which model to use. */
  settings: (handle) => ({ 'opencodeAgentPlusPeerTest.control': handle.dir, 'opencodeAgentPlus.model': 'fake/fake-small' }),

  /* The fake backend runs in the window, which the runner closes. */
  stop: async () => {},

  /* Waits for the helper, and for this extension to start with the fake backend and its test members. */
  ready: async (page, handle) => {
    const up = await until(() => fs.readdirSync(handle.dir).some((n) => /^host-\d+\.json$/.test(n)), 60000, 250);
    if (!up) throw new Error('the peer helper did not start in the extension host');
    const has = await until(async () => { try { return await handle.ext('return !!(api && api.test && api.test.source);', null, 20000); } catch (_) { return false; } }, 60000, 500);
    if (!has) throw new Error('OpenCode Agent Plus has no api.test, so it likely activated before the peer helper set its environment');
    await handle.call('await vscode.commands.executeCommand("notifications.clearAll"); return true;').catch(() => {});
  },

  /* Opens a new conversation titled `title`, with one message from the user so that it is listed. */
  open: async (page, handle, title) => {
    const known = new Set(await handle.call('return vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputCustom && t.input.viewType === "opencodeAgentPlus.chat").map((t) => t.input.uri.path.split("/")[1]);'));
    const before = new Set(await chatFrames(page, false));
    await handle.call('await vscode.commands.executeCommand("notifications.clearAll"); return vscode.commands.executeCommand("opencodeAgentPlus.newConversation");').catch(() => {});
    const id = await until(async () => { const x = await inFront(handle); return x && !known.has(x) ? x : null; }, 30000, 300);
    if (!id) throw new Error('after opencodeAgentPlus.newConversation, no new conversation tab was in front');
    const f = await chatFrame(page, 30000, before);
    if (!f) throw new Error('the new conversation\'s page did not open');
    await say(f, 'Reply with only the word ready.');
    /* Renamed the way the user renames it in a session list, which also writes the title record that a supervisor's
       peek reads. */
    const renamed = await handle.ext('return api.test.source.runSessionAction("rename", [arg.id], { title: arg.title });', { id, title });
    const r = renamed && Array.isArray(renamed.results) ? renamed.results[0] : null;
    if (!r || r.outcome !== 'done') throw new Error(`open: renaming the new conversation "${title}" gave ${JSON.stringify(renamed)}`);
    await until(async () => ((await handle.ext('return api.test.source.listConversations();')) || []).some((c) => c.sessionId === id && c.title === title) || null, 15000, 300);
    return `${(await handle.ext('return api.test.source.id;')) || SOURCE}:${id}`;
  },

  /* The fake model lists the conversations it can reach, then sends as the row for `toKey` says. */
  send: async (page, handle, fromKey, toKey, text) => {
    const id = idOf(fromKey);
    const listed = await tool(page, handle, id, 'Use the list_conversations tool.', /^(Other conversations on this machine|No other conversation|Not )/);
    const row = listed.split('\n').find((l) => l.includes(`(${toKey})`)) || '';
    if (!row) return { outcome: 'refused', via: '', reason: listed || 'the list did not come back' };
    if (!row.includes(HOW(toKey))) return { outcome: 'refused', via: '', reason: row };
    const said = await tool(page, handle, id, `Use the message_conversation tool to send ${toKey} this message: ${text}`, /^(Sent|Not sent|Unclear)/);
    return { ...outcomeOf(said), via: 'generic' };
  },

  /* The newest message on `key`'s page from another conversation or from a supervisor for the user. */
  lastReceived: async (page, handle, key) => {
    const f = await pageOf(page, handle, idOf(key));
    return f.evaluate(() => {
      const all = [...document.querySelectorAll('#log .msg.user.peer, #log .msg.user.supervisor')];
      const m = all[all.length - 1];
      if (!m) return null;
      const sup = m.classList.contains('supervisor') || m.classList.contains('peer-sup');
      const label = m.classList.contains('supervisor') ? (m.querySelector('.sup-full') || {}).textContent : (m.querySelector('.peer-from') || {}).textContent;
      return { text: m.querySelector('.bubble').textContent, kind: sup ? 'supervisor' : 'peer', label: label || '',
        barColor: getComputedStyle(m.querySelector('.user-box')).borderLeftColor };
    });
  },

  draft: async (page, handle, key) => {
    const f = await pageOf(page, handle, idOf(key));
    return f.evaluate(() => document.getElementById('input').value);
  },

  /* `bypass` is OpenCode's own rules for this extension's conversations, which run tools unasked: the extension's
     opencodeAgentPlus.opencode.askPermissions off. It applies to every conversation of this extension. */
  setInbound: async (handle, key, how) => {
    idOf(key);
    const value = how && how.mode === 'bypass' ? false : undefined;
    await handle.call('await vscode.workspace.getConfiguration("opencodeAgentPlus").update("opencode.askPermissions", arg.off ? false : undefined, vscode.ConfigurationTarget.Global); return true;',
      { off: value === false });
    await sleep(500);
  },

  say: async (page, handle, key, text) => {
    const f = await pageOf(page, handle, idOf(key));
    await idle(f);
    if (!await say(f, text)) throw new Error(`say: ${key} did not finish the turn for ${text.slice(0, 60)} within 60 s`);
  },

  /* supervise_manage: `op` take or drop with the conversation `key`, or all or new with `key` on or off. */
  manage: (page, handle, supKey, key, op) => {
    const id = idOf(supKey);
    if (op === 'take' || op === 'drop') return tool(page, handle, id, `Use the supervise_manage tool to ${op} ${key}.`, SAID);
    if (op === 'all' || op === 'new') return tool(page, handle, id, `Use the supervise_manage tool to turn ${op} ${key}.`, SAID);
    throw new Error(`manage: op is take, drop, all or new, not ${JSON.stringify(op)}`);
  },
  /* supervise_relay: passes `text` on to `key` for the user. */
  relay: (page, handle, supKey, key, text) => tool(page, handle, idOf(supKey), `Use the supervise_relay tool to pass ${key} this message: ${text}`, SAID),
  /* supervise_peek: the title, state, plan and latest reply of `key`. */
  peek: (page, handle, supKey, key) => tool(page, handle, idOf(supKey), `Use the supervise_peek tool to read ${key}.`, SAID),
  /* Has the fake model of `key` start a turn of its own that asks to run a shell command, and resolves once this
     extension's list of conversations shows it waiting on a permission. */
  waitOnPermission: async (page, handle, key) => {
    const id = idOf(key);
    const played = await handle.call('const own = globalThis.__opencodeAgentPlusFakeOwnTurn; const go = own && own.get(arg.id); return go ? go(arg.prompt) : false;',
      { id, prompt: `Run the command \`${WAIT_COMMAND}\` with the shell tool, then reply with only the word done.` });
    if (!played) throw new Error(`waitOnPermission: the fake backend could not start a turn of its own in ${key}`);
    const waits = await until(async () => {
      const list = await handle.ext('return api.test.source.listConversations();').catch(() => []);
      const c = (list || []).find((x) => x.sessionId === id);
      return c && c.waitingFor && c.waitingFor.kind === 'permission' ? c : null;
    }, 30000, 300);
    if (!waits) throw new Error(`waitOnPermission: ${key} was not listed as waiting on a permission within 30 s`);
  },
  endPermission: async (page, handle, key) => {
    const f = await pageOf(page, handle, idOf(key));
    const deny = f.locator('#log .permission:not(.settled) button[data-decision="deny"]').last();
    await deny.click({ timeout: 15000 });
    if (!await idle(f)) throw new Error(`endPermission: ${key} did not finish the turn within 60 s of the denial`);
  },
  /* The text of the newest notice or hand-off on the supervisor's page, or null. */
  lastNotice: async (page, handle, supKey) => {
    const f = await pageOf(page, handle, idOf(supKey));
    return f.evaluate((source) => {
      const re = new RegExp(source);
      const texts = [...document.querySelectorAll('#log .msg.user .bubble')].map((b) => b.textContent).filter((t) => re.test(t));
      return texts.length ? texts[texts.length - 1].trim() : null;
    }, NOTICE.source);
  },
};
