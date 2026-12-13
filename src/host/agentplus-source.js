// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * This extension's conversations as a source of Agent Plus (xnervwang.agent-plus, protocol 1; its docs/protocol.md).
 *
 *   tabs            a chat tab is a custom editor of opencodeagentplus-session:/<session id> (src/host/chat-editor.js), so the
 *                   session id is in the tab itself and sessionForTab never has to answer '' for one of ours
 *   conversations   the ones open in this window (src/host/session-manager.js); one not open here is not running;
 *                   listAllConversations() adds those of the other windows on this machine (src/host/window-states.js)
 *   focus           reported by the chat editor when its panel comes to the front (focus())
 *   answers         sent as a user message; a turn in progress queues it, so it counts as submitted. One waiting for
 *                   an approval or for an answer to a form is refused: the message would only go once the user has
 *                   answered in its window, while the sender takes it as delivered
 *   messages        listed with 'messages' when `deps.messages` is given. Sending is through Agent Plus's own channel
 *                   only, with the plugin's message_conversation tool, and
 *                   madeRequest() looks for the call in the conversation's own events (src/host/messages.js). A message
 *                   another conversation sent is delivered as any answer is, unless the conversation runs tools
 *                   without asking (deps.messages.bypasses): then it is only put in the message box, for the user to
 *                   send or not
 *   supervisors     listed with 'supervise' when `deps.supervise` is given: a conversation the user picks as a
 *                   supervisor acts with the plugin's supervise_* tools, and madeRequest() confirms the four request
 *                   kinds by the conversation's events (src/host/supervise.js). Notices and hand-offs come in through
 *                   deliverAnswer as any answer does, even where tools run without asking; only a message from another
 *                   conversation is held there.
 *                   listConversations() and listAllConversations() give a supervisor `steward: true` (`deps.steward`,
 *                   src/host/supervisor-marks.js), which Agent Plus draws as a crown; for a conversation another
 *                   window reported, this window's reading of the table decides
 *   models          listed with 'setModel' when `deps.setModel` is given: at the user's request, a supervisor changes
 *                   the model or effort a conversation uses from its next message (src/host/set-model.js)
 *   plans           the plugin's files (src/workplan); 'brief' is listed while the token mode lets the plugin keep one
 *   time zone       the one the chat pages report, the reader's even when this runs on a remote machine
 *   temporary       listed with the session list's features (src/host/session-source.js) while the Agent Plus attached
 *                   keeps temporary conversations (src/host/temporary.js)
 */
const path = require('path');
const vscode = require('vscode');
const brand = require('../brand');
const { isMessage } = require('../shared/message-line');
const ownId = require('./source-id');

const PROTOCOL = 1;
const CORE_ID = 'xnervwang.agent-plus';
const VIEW_TYPE = `${brand.prefix}.chat`;
const SCHEME = 'opencodeagentplus-session';
const EXTENSION_ID = `${brand.publisher}.${brand.packageName}`;
/* Agent Plus waits ten seconds for a prefill and takes no answer as 'uncertain'; this answers a little before that. */
const PREFILL_MS = 9500;
/* How long draft() may take to put a message in the box. */
const DRAFT_MS = 9500;

/* The session id of an opencodeagentplus-session:/<id> URI, or ''. */
function sessionOfUri(uri) {
  if (!uri || uri.scheme !== SCHEME) return '';
  const id = String(uri.path || '').replace(/^\/+/, '').split('/')[0];
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id) ? id : '';
}

/*
 * A chat tab's resource: the session id, then the conversation's title when known. VS Code names a tab whose page has
 * never set a title, such as one restored after a reload and not shown since, after the last part of its resource,
 * which is the title. Slashes in a title would start a new part, so they are replaced.
 */
const NO_TITLE = 'New conversation';
const tabName = (title) => String(title || '').replace(/[\\/]/g, '\u2215').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120);
const uriOf = (sessionId, title) => vscode.Uri.from({ scheme: SCHEME, path: `/${sessionId}/${tabName(title) || NO_TITLE}` });
const nameOfUri = (uri) => String((uri && uri.path) || '').split('/').slice(2).join('/');

const isChatTab = (tab) => !!tab && tab.input instanceof vscode.TabInputCustom && String(tab.input.viewType).endsWith(VIEW_TYPE);

/* The activity Agent Plus reads, and `state` for its builds that read only that. */
function stateOf(c) {
  if (c.activity === 'waiting') return 'prompt';
  if (c.activity === 'working') return 'working';
  return c.unseen ? 'unread' : 'idle';
}

function toConversation(s, steward = false) {
  const out = {
    sessionId: s.sessionId,
    title: String(s.title || 'New conversation').slice(0, 200),
    cwd: s.cwd || '',
    state: stateOf(s),
    activity: ['working', 'waiting', 'background'].includes(s.activity) ? s.activity : 'stopped',
    unseen: !!s.unseen,
    running: s.running !== false,
    lastActiveAt: s.lastActiveAt || 0,
    hasPlan: false,
  };
  if (s.lastUserAt > 0) out.lastUserAt = s.lastUserAt;
  if (s.lastReplyAt > 0) out.lastReplyAt = s.lastReplyAt;
  if (s.lastTurnByUser === false) out.lastTurnByUser = false;
  if (steward) out.steward = true;
  if (out.activity === 'waiting') {
    const tool = s.waitingFor && typeof s.waitingFor.tool === 'string' ? s.waitingFor.tool.slice(0, 80) : '';
    const kind = s.waitingFor && s.waitingFor.kind;
    out.waitingFor = kind === 'question' || kind === 'heldMessage' ? { kind } : tool ? { kind: 'permission', tool } : { kind: 'permission' };
  }
  return out;
}

function waitReason(s) {
  if (!s || s.activity !== 'waiting') return '';
  const w = s.waitingFor || {};
  /* A held message only fills the box, and draft already turns away a message for a box with text in it. */
  if (w.kind === 'heldMessage') return '';
  if (w.kind === 'question') return 'a question in its window is waiting for an answer';
  const tool = typeof w.tool === 'string' ? w.tool.slice(0, 80) : '';
  return tool ? `${tool} is waiting for approval in its window` : 'a tool is waiting for approval in its window';
}

function emitter() {
  const listeners = new Set();
  return {
    event(listener, thisArgs, disposables) {
      const fn = (v) => listener.call(thisArgs, v);
      listeners.add(fn);
      const d = { dispose: () => { listeners.delete(fn); } };
      if (Array.isArray(disposables)) disposables.push(d);
      return d;
    },
    fire(v) { for (const fn of [...listeners]) { try { fn(v); } catch (_) { /* the other listeners still run */ } } },
    dispose() { listeners.clear(); },
  };
}

/*
 * deps:
 *   manager            src/host/session-manager.js
 *   deliver(sessionId, text)  optional: used instead of manager.send; it also has the conversation's pages show the
 *                      message queued while a turn runs
 *   planDir()          the plans folder (src/workplan planDir)
 *   planPath(id)       optional: src/workplan planPath
 *   brief()            optional: whether the conversations keep a brief in their plans now
 *   planNotice()       optional: null or the row Agent Plus shows above the plan (a missing Python, say)
 *   logo()             { light, dark } Uris, or null
 *   reveal(sessionId)  Promise<boolean>: bring its tab in this window to the front
 *   openHere(sessionId)  Promise<boolean>: open it in this window
 *   prefill(sessionId, text, deadline)  optional, and needed for the 'prefill' feature: Promise<{ outcome, reason? }>;
 *                      puts `text` in its message box without sending it, answering by `deadline`, a Date.now() value
 *   trusted()          whether the workspace is trusted
 *   hidden(sessionId)  optional: true for a session not to list (a subagent's, open in a tab restored from before)
 *   allConversations() optional: every window's conversations on this machine
 *   timeZone()         optional: the reader's IANA time zone, or ''
 *   sessions           optional: the session list's members (src/host/session-source.js)
 *   messages           optional, and needed for the 'messages' feature: { madeRequest(sessionId, kind, text, details)
 *                      (src/host/messages.js), bypasses(sessionId), draft(sessionId, text, deadline) }; draft()
 *                      resolves to { outcome, reason? } by `deadline`, a Date.now() value
 *   supervise          optional, and needed for the 'supervise' feature: { madeRequest(sessionId, kind, text, details) }
 *                      for the kinds relay, manage, take-lead, hand-over and model (src/host/supervise.js)
 *   setModel(sessionId, { model, effort, by, shown })  optional, and needed for the 'setModel' feature: Promise of
 *                      { outcome, reason, model, effort, label, from } (src/host/set-model.js)
 *   steward(sessionId) optional: true while that conversation is a supervisor
 *   log(line)          optional
 */
function createAgentPlusSource(deps) {
  const focused = emitter(), changed = emitter(), noticed = emitter();
  const log = (line) => { try { if (deps.log) deps.log(line); } catch (_) { /* not logged */ } };
  /* The session of the latest focus report; cleared once a tab that is not ours comes to the front. */
  let front = '';
  const deliveries = new Map();
  const canPrefill = typeof deps.prefill === 'function';

  const activeTab = () => {
    try { const g = vscode.window.tabGroups.activeTabGroup; return g ? g.activeTab : undefined; } catch (_) { return undefined; }
  };
  const trusted = () => { try { return deps.trusted ? deps.trusted() !== false : true; } catch (_) { return false; } };

  const messages = deps.messages && typeof deps.messages === 'object' ? deps.messages : null;
  const supervise = deps.supervise && typeof deps.supervise === 'object' ? deps.supervise : null;
  /* Once Agent Plus keeps OpenCode's part on this machine (deps.yielded), this source neither offers nor confirms
     messages and supervisor requests. */
  const yielded = () => { try { return deps.yielded ? deps.yielded() === true : false; } catch (_) { return false; } };
  /* Whether conversation `sessionId` runs tools without asking (deps.messages.bypasses); true when that cannot be
     told. */
  const bypasses = (sessionId) => {
    try { return typeof messages.bypasses === 'function' ? messages.bypasses(sessionId) !== false : true; } catch (_) { return true; }
  };
  function draft(sessionId, text) {
    if (typeof messages.draft !== 'function') return Promise.resolve({ outcome: 'notReceived', reason: 'this window cannot put the message in its message box' });
    const deadline = Date.now() + DRAFT_MS;
    let timer = null;
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve({ outcome: 'uncertain', reason: 'this window took too long' }), DRAFT_MS); });
    const doing = Promise.resolve().then(() => messages.draft(sessionId, text, deadline)).then(
      (r) => (r && ['drafted', 'notReceived', 'uncertain'].includes(r.outcome) ? r : { outcome: 'uncertain', reason: 'an unexpected answer from this window\'s chat tab' }),
      (e) => ({ outcome: 'notReceived', reason: String((e && e.message) || e).slice(0, 200) }));
    return Promise.race([doing, late]).finally(() => clearTimeout(timer));
  }

  async function deliver(sessionId, text) {
    if (!trusted()) return { outcome: 'notReceived', reason: 'the workspace is not trusted' };
    if (!deps.manager.has(sessionId)) return { outcome: 'notReceived', reason: 'the conversation is not open in this window' };
    const busy = waitReason(typeof deps.manager.snapshot === 'function' ? deps.manager.snapshot(sessionId) : null);
    if (busy) return { outcome: 'notReceived', reason: busy };
    /* Another conversation's message is not the user's. Where tools run unasked nothing would stop what it asks for,
       so the user decides whether to send it; Claude Code holds such a message the same way when a session bypasses
       permission prompts. */
    if (messages && isMessage(String(text)) && bypasses(sessionId)) return draft(sessionId, String(text));
    try {
      if (typeof deps.deliver === 'function') deps.deliver(sessionId, String(text));
      else deps.manager.send(sessionId, String(text));
      return { outcome: 'submitted' };
    } catch (e) {
      return { outcome: 'notReceived', reason: String((e && e.message) || e).slice(0, 200) };
    }
  }

  const briefOn = () => { try { return deps.brief ? deps.brief() === true : false; } catch (_) { return false; } };
  const hiddenId = (id) => { try { return deps.hidden ? deps.hidden(id) === true : false; } catch (_) { return false; } };
  const stewardOf = (id) => { try { return deps.steward ? deps.steward(id) === true : false; } catch (_) { return false; } };
  const own = () => deps.manager.list().filter((x) => !hiddenId(x.sessionId)).map((x) => toConversation(x, stewardOf(x.sessionId)));
  const crowned = (c) => {
    const out = { ...c };
    delete out.steward;
    if (stewardOf(c.sessionId)) out.steward = true;
    return out;
  };

  const source = {
    protocol: PROTOCOL,
    get features() {
      const own = !yielded();
      return ['shows', 'openHere', ...(briefOn() ? ['brief'] : []), ...(canPrefill ? ['prefill'] : []), ...(messages && own ? ['messages'] : []),
        ...(supervise && own ? ['supervise'] : []), ...(typeof deps.setModel === 'function' ? ['setModel'] : []), ...(deps.sessions ? deps.sessions.features : [])];
    },
    id: ownId.current(),
    label: brand.displayName,
    extensionId: EXTENSION_ID,
    get logo() { try { return deps.logo ? deps.logo() : null; } catch (_) { return null; } },
    planDir: () => deps.planDir(),
    planPath: (sessionId) => {
      if (deps.planPath) return deps.planPath(sessionId);
      return typeof sessionId === 'string' && sessionOfUri(uriOf(sessionId)) ? path.join(deps.planDir(), `${sessionId}.json`) : null;
    },
    planNotice: () => { try { return deps.planNotice ? deps.planNotice() || null : null; } catch (_) { return null; } },
    onDidChangePlanNotice: noticed.event,
    onDidFocus: focused.event,
    onDidChangeConversations: changed.event,

    sessionForTab(tab) {
      if (!isChatTab(tab)) return null;
      return sessionOfUri(tab.input.uri);
    },

    isFocused(sessionId) {
      if (typeof sessionId !== 'string' || !sessionId) return false;
      const tab = activeTab();
      if (tab && isChatTab(tab)) return sessionOfUri(tab.input.uri) === sessionId;
      if (tab) return false;
      return front === sessionId;
    },

    async listConversations() {
      return own();
    },

    async listAllConversations() {
      if (!deps.allConversations) return own();
      const all = await deps.allConversations();
      return (Array.isArray(all) ? all : []).filter((c) => c && !hiddenId(c.sessionId)).map(crowned);
    },

    timeZone() {
      try { const z = deps.timeZone ? deps.timeZone() : ''; return typeof z === 'string' ? z : ''; } catch (_) { return ''; }
    },

    reveal(sessionId) {
      if (!deps.manager.has(sessionId)) return Promise.resolve(false);
      return Promise.resolve().then(() => deps.reveal(sessionId)).then((r) => r === true, () => false);
    },

    shows(sessionId) { return typeof sessionId === 'string' && !!deps.manager.panelOf(sessionId); },

    openHere(sessionId) {
      if (!trusted() || !sessionOfUri(uriOf(String(sessionId || '')))) return Promise.resolve(false);
      return Promise.resolve().then(() => deps.openHere(sessionId)).then((r) => r === true, () => false);
    },

    canDeliver(sessionId) { return trusted() && deps.manager.has(sessionId); },

    /* Never rejects, as Agent Plus requires. */
    prefill(sessionId, text) {
      if (!canPrefill) return Promise.resolve({ outcome: 'notReceived', reason: 'this window cannot fill in a message box' });
      if (!trusted()) return Promise.resolve({ outcome: 'notReceived', reason: 'the workspace is not trusted' });
      if (typeof sessionId !== 'string' || sessionOfUri(uriOf(sessionId)) !== sessionId) return Promise.resolve({ outcome: 'notReceived', reason: 'no such conversation' });
      if (typeof text !== 'string' || !text) return Promise.resolve({ outcome: 'notReceived', reason: 'there is no text to put in' });
      const deadline = Date.now() + PREFILL_MS;
      let timer = null;
      const late = new Promise((resolve) => { timer = setTimeout(() => resolve({ outcome: 'uncertain', reason: 'this window took too long' }), PREFILL_MS); });
      const doing = Promise.resolve().then(() => deps.prefill(sessionId, text, deadline)).then(
        (r) => (r && ['drafted', 'notReceived', 'uncertain'].includes(r.outcome) ? r : { outcome: 'uncertain', reason: 'an unexpected answer from this window\'s chat tab' }),
        (e) => ({ outcome: 'notReceived', reason: String((e && e.message) || e).slice(0, 200) }));
      return Promise.race([doing, late]).finally(() => clearTimeout(timer));
    },

    /* A repeated deliveryId gets the first call's result instead of typing the text again, also while that call runs;
       after notReceived the id is dropped, so the caller can retry. */
    deliverAnswer(sessionId, text, opts) {
      const id = opts && typeof opts.deliveryId === 'string' ? opts.deliveryId : '';
      if (!id) return deliver(sessionId, text);
      if (deliveries.has(id)) return deliveries.get(id);
      const p = deliver(sessionId, text);
      deliveries.set(id, p);
      p.then((r) => {
        if (!r || r.outcome === 'notReceived') deliveries.delete(id);
        else setTimeout(() => deliveries.delete(id), 120000).unref?.();
      });
      return p;
    },
  };

  if (messages) {
    /* The plugin's tools write requests on Agent Plus's channel; OpenCode has no channel of its own between
       conversations. */
    const messaging = Object.freeze({ generic: true, channels: Object.freeze([]) });
    Object.defineProperty(source, 'messaging', { get: () => (yielded() ? undefined : messaging), enumerable: true, configurable: true });
  }
  if (messages || supervise) {
    /* 'send' goes to deps.messages and the supervisor kinds to deps.supervise. Never rejects; anything but true
       refuses the request. */
    source.madeRequest = (sessionId, kind, text, details) => Promise.resolve()
      .then(() => {
        if (yielded()) return false;
        const by = kind === 'send' ? messages : supervise;
        return by && typeof by.madeRequest === 'function' ? by.madeRequest(sessionId, kind, text, details) : false;
      })
      .then((r) => r === true, () => false);
  }

  if (typeof deps.setModel === 'function') {
    /* Never rejects, and always answers with every field Agent Plus reads. */
    source.setModel = (sessionId, args) => {
      const end = (r) => {
        const o = r && typeof r === 'object' ? r : {};
        const t = (v) => (typeof v === 'string' ? v.slice(0, 200) : '');
        const from = o.from && typeof o.from === 'object' ? o.from : {};
        return { outcome: ['set', 'unchanged', 'refused', 'failed'].includes(o.outcome) ? o.outcome : 'failed', reason: t(o.reason) || (o.outcome ? '' : 'no answer'),
          model: t(o.model), effort: t(o.effort), label: t(o.label), from: { model: t(from.model), effort: t(from.effort) } };
      };
      if (!trusted()) return Promise.resolve(end({ outcome: 'refused', reason: 'the workspace is not trusted' }));
      return Promise.resolve().then(() => deps.setModel(sessionId, args)).then(end,
        (e) => end({ outcome: 'failed', reason: String((e && e.message) || e) }));
    };
  }

  if (deps.sessions) {
    const s = deps.sessions;
    source.onDidChangeSessions = s.onDidChangeSessions;
    source.onDidChangeAccountInfo = s.onDidChangeAccountInfo;
    source.onDidChangeSessionsNotice = s.onDidChangeSessionsNotice;
    for (const k of ['listSessions', 'runSessionAction', 'describeDeletion', 'wantSessionDetail', 'importSessions', 'noteSeen', 'accountInfo', 'sessionsNotice']) {
      source[k] = (...a) => s[k](...a);
    }
    Object.defineProperty(source, 'sessionActions', { get: () => s.sessionActions, enumerable: true });
  }

  return {
    source,
    /* The same list as listConversations(), for the window state file. */
    conversations: own,
    focus(sessionId) {
      if (typeof sessionId !== 'string' || !sessionId) return;
      front = sessionId;
      focused.fire({ sessionId });
    },
    /* `tab` is the active tab. */
    tabsChanged(tab) { if (tab && !isChatTab(tab)) front = ''; },
    refocus() {
      const tab = activeTab();
      const id = isChatTab(tab) ? sessionOfUri(tab.input.uri) : front;
      if (id) focused.fire({ sessionId: id });
    },
    changed() { changed.fire(); },
    noticeChanged() { noticed.fire(); },
    log,
    dispose() { focused.dispose(); changed.dispose(); noticed.dispose(); deliveries.clear(); },
  };
}

/*
 * Resolves to { accepted, code, reason, registration, core }, `core` being the agentPlus interface once accepted.
 * Never throws: without Agent Plus, or refused by it, the extension works on its own.
 */
async function register(source, { log = () => {} } = {}) {
  const ext = vscode.extensions.getExtension(CORE_ID);
  if (!ext) { log('Agent Plus is not installed or not enabled'); return { accepted: false, code: 'no-core', reason: 'Agent Plus is not installed', registration: null }; }
  let api;
  try { api = ext.isActive ? ext.exports : await ext.activate(); } catch (e) {
    log(`Agent Plus did not start: ${(e && e.message) || e}`);
    return { accepted: false, code: 'no-core', reason: 'Agent Plus did not start', registration: null };
  }
  const core = api && api.agentPlus;
  if (!core || typeof core.registerSource !== 'function') {
    log('Agent Plus has no agentPlus interface');
    return { accepted: false, code: 'no-core', reason: 'Agent Plus has no agentPlus interface', registration: null };
  }
  let r;
  try { r = core.registerSource(source); } catch (e) { r = { accepted: false, code: 'failed', reason: String((e && e.message) || e) }; }
  if (r && r.accepted === true && r.registration && typeof r.registration.dispose === 'function') {
    log(`registered with Agent Plus ${core.version || ''}`.trim());
    return { accepted: true, code: '', reason: '', registration: r.registration, core };
  }
  const code = (r && r.code) || 'failed', reason = (r && r.reason) || 'no reason given';
  log(`Agent Plus did not accept the registration (${code}): ${reason}`);
  return { accepted: false, code, reason, registration: null };
}

module.exports = { createAgentPlusSource, register, toConversation, stateOf, waitReason, sessionOfUri, uriOf, tabName, nameOfUri, isChatTab, PROTOCOL, CORE_ID, VIEW_TYPE, SCHEME, EXTENSION_ID, DRAFT_MS };

/* Read when asked: the id is picked at activation, after this module has loaded (src/host/source-id.js). */
Object.defineProperty(module.exports, 'ID', { enumerable: true, get: () => ownId.current() });
