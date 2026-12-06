// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The conversations open in this window. Each has its session object from the backend (src/host/backend.js), the
 * panels showing it, and the state that Agent Plus and the Conversations view read through snapshot(). That state
 * starts from the session object's own fields; after that its AgentEvents update it, and later session lists bring only
 * titles and times. A lock (src/host/locks.js), when given, keeps a conversation to one window: each window runs its
 * own OpenCode process, and two of them driving one session would talk over each other.
 *
 * Messages from another conversation, and the notices and hand-offs a supervisor gets (src/notices.js), are not the
 * user's: each leaves lastUserAt alone, and a turn that had such a message and none from the user ends with
 * lastTurnByUser false in the snapshot. A turn OpenCode starts on its own, with no message, counts as the user's.
 */
const { EventEmitter } = require('events');
const { supervisorOf, senderOf } = require('../ui/view-model');
const { isNotice } = require('../notices');

const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;

const validId = (id) => typeof id === 'string' && SESSION_ID.test(id);
const num = (v) => {
  const n = typeof v === 'string' && !/^\d+$/.test(v) ? Date.parse(v) : Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/* Same shape as vscode.Event, so the module needs no vscode. */
function emitter() {
  const listeners = new Set();
  return {
    event(listener) {
      listeners.add(listener);
      return { dispose: () => { listeners.delete(listener); } };
    },
    fire(v) { for (const fn of [...listeners]) { try { fn(v); } catch (_) { /* the other listeners still run */ } } },
    dispose() { listeners.clear(); },
  };
}

/*
 * Subscribes to a conversation's AgentEvents whichever way it offers them: a vscode-style onEvent(fn), a Node
 * EventEmitter's on('event', fn), or on(fn). Returns a function that unsubscribes.
 */
function subscribe(conv, fn) {
  const undo = (d) => () => {
    try { if (typeof d === 'function') d(); else if (d && typeof d.dispose === 'function') d.dispose(); } catch (_) { /* gone */ }
  };
  if (conv && typeof conv.onEvent === 'function') return undo(conv.onEvent(fn));
  if (conv && typeof conv.on === 'function') {
    if (conv instanceof EventEmitter) {
      conv.on('event', fn);
      return () => { conv.removeListener('event', fn); };
    }
    return undo(conv.on(fn));
  }
  return () => {};
}

function stateOfInfo(info) {
  const s = info && info.status;
  if (s === 'working' || s === 'busy') return 'working';
  if (s === 'waiting') return 'waiting';
  return 'stopped';
}
const kindOfInfo = (info) => {
  if (!info || stateOfInfo(info) !== 'waiting') return '';
  const w = info.waitingFor;
  return (w && w.kind === 'question') || info.waitingKind === 'question' ? 'question' : 'permission';
};
const toolOfInfo = (info) => {
  if (!info) return '';
  const w = info.waitingFor;
  return String((w && w.tool) || info.waitingTool || info.tool || '');
};
const modelOf = (conv) => {
  try { return conv && typeof conv.modelName === 'string' ? conv.modelName.slice(0, 200) : ''; } catch (_) { return ''; }
};

/*
 * deps:
 *   makeConversation({ id })      its session object, or a Promise of it; throws when there is no such session
 *   info(id, conversation)        optional: the session's { title, cwd, createdAt, lastActiveAt, status, waitingFor,
 *                                 lastUserAt, lastReplyAt }, or null for none; the conversation's own fields otherwise
 *   isLooking(id)                 whether the user sees its panel in a focused window now
 *   locks                         optional, src/host/locks.js
 *   keepInterrupted(id)           optional: the window is closing or reloading and is about to abort this
 *                                 conversation's running turn, so record that the turn was interrupted; called only on
 *                                 the disposeAll path
 *   keepUnsent(id, items)         optional: the window is closing or reloading, and `items` are the messages this
 *                                 conversation has not given OpenCode yet, oldest first, as its unsent() lists them, for
 *                                 the window that opens it next to send (src/host/unsent.js); called only on the
 *                                 disposeAll path, and only when there are some
 *   now(), log(line)              optional
 */
function createSessionManager(deps) {
  const now = deps.now || Date.now;
  const log = (line) => { try { if (deps.log) deps.log(line); } catch (_) { /* not logged */ } };
  const locks = deps.locks || null;
  const entries = new Map();
  const opening = new Map();
  const changed = emitter();
  const fire = (id) => changed.fire({ sessionId: id });
  const looking = (id) => { try { return deps.isLooking ? deps.isLooking(id) === true : false; } catch (_) { return false; } };

  function snapshot(e) {
    const out = {
      sessionId: e.id,
      title: e.title || 'New conversation',
      named: !!e.title,
      cwd: e.cwd,
      /* A turn over with background work still running: a command moved to the background, a subagent, or a command
         that left OpenCode (setDetached). */
      activity: e.state === 'stopped' && (e.background.size || e.detached) ? 'background' : e.state,
      unseen: e.unseen,
      lastActiveAt: e.lastActiveAt,
      running: true,
      lastUserAt: e.lastUserAt,
      lastReplyAt: e.lastReplyAt,
      background: [...e.background.values()].map((b) => ({ ...b })),
      detached: e.detached,
    };
    if (e.state === 'waiting') out.waitingFor = e.waitingKind === 'question' ? { kind: 'question' } : { kind: 'permission', tool: e.waitingTool || '' };
    /* setHeld marks that the page's box holds a message another conversation sent. While no turn runs, that message
       is what the conversation waits on. */
    else if (e.state === 'stopped' && e.held) { out.activity = 'waiting'; out.waitingFor = { kind: 'heldMessage' }; }
    if (e.lastTurnByUser === false) out.lastTurnByUser = false;
    /* The model the next message goes to, as <provider>/<model>: the one picked in the chat tab, or else the session's
       own (src/host/model-choice.js modelName). Account & usage shows it before the conversation has any record. */
    const model = modelOf(e.conversation);
    if (model) out.model = model;
    return out;
  }

  function stillAsking(e) {
    const last = [...e.asking.values()].pop();
    if (last) { e.waitingTool = last.tool; e.waitingKind = last.kind; } else if (e.state === 'waiting') { e.state = 'working'; e.waitingTool = ''; e.waitingKind = ''; }
  }

  function onEvent(e, ev) {
    if (!ev || typeof ev !== 'object') return;
    const at = num(ev.at) || now();
    switch (ev.type) {
      case 'turnStart':
        e.state = 'working'; e.lastActiveAt = at; e.turnUser = false; e.turnPeer = false; break;
      case 'userMessage': {
        if (ev.synthetic === true) return;
        const peer = senderOf(ev.text);
        const notice = !peer && !supervisorOf(ev.text) && isNotice(ev.text);
        if (peer || notice) e.turnPeer = true;
        else { e.lastUserAt = at; e.turnUser = true; }
        e.lastActiveAt = at;
        if (!e.title && !notice && typeof ev.text === 'string') {
          /* The title skips the first line of a supervisor's message, which names the supervisor, and of a message
             from another conversation; a notice gives none. */
          const from = supervisorOf(ev.text);
          const words = (from ? from.body : peer ? peer.body : ev.text).trim();
          if (words) e.title = words.split('\n')[0].slice(0, 80);
        }
        break;
      }
      case 'permission':
        e.asking.set(ev.requestId, { tool: (ev.request && ev.request.tool) || '', kind: 'permission' });
        e.state = 'waiting'; e.waitingTool = (ev.request && ev.request.tool) || ''; e.waitingKind = 'permission'; break;
      case 'question':
        if (ev.settled) break;
        e.asking.set(ev.requestId, { tool: 'question', kind: 'question' });
        e.state = 'waiting'; e.waitingTool = 'question'; e.waitingKind = 'question'; break;
      case 'permissionSettled':
      case 'questionSettled':
        e.asking.delete(ev.requestId);
        stillAsking(e);
        break;
      case 'turnEnd':
        e.asking.clear(); e.waitingTool = ''; e.waitingKind = '';
        e.state = 'stopped'; e.lastActiveAt = at;
        e.lastTurnByUser = !(e.turnPeer && !e.turnUser);
        if (ev.reason !== 'aborted') { e.lastReplyAt = at; e.unseen = !looking(e.id); }
        break;
      case 'title':
        if (typeof ev.title === 'string' && ev.title.trim()) e.title = ev.title.trim(); break;
      case 'background': {
        const key = `command:${ev.id}`;
        if (ev.status === 'running') e.background.set(key, { kind: 'command', id: String(ev.id || ''), title: String(ev.title || ''), pid: num(ev.pid), since: e.background.has(key) ? e.background.get(key).since : at });
        else if (!e.background.delete(key)) return;
        break;
      }
      case 'subagent': {
        const key = `subagent:${ev.childId}`;
        if (ev.status === 'running') {
          if (e.background.has(key) && e.background.get(key).title === String(ev.title || '')) return;
          e.background.set(key, { kind: 'subagent', id: String(ev.childId || ''), title: String(ev.title || ''), pid: 0, since: e.background.has(key) ? e.background.get(key).since : at });
        } else if (!e.background.delete(key)) return;
        break;
      }
      /* A model picked in the chat tab changes the snapshot's model, not when the conversation was last active. */
      case 'ui.model':
        break;
      case 'options':
      case 'commands':
        return;
      default:
        e.lastActiveAt = now();
        return;
    }
    fire(e.id);
  }

  async function start(id) {
    if (locks) {
      const lock = locks.acquire(id);
      if (!lock.ok) return { ok: false, pid: lock.pid || 0, error: lock.error || '' };
    }
    let conversation = null;
    try {
      conversation = await deps.makeConversation({ id });
      const info = deps.info ? await deps.info(id, conversation) : conversation;
      if (!info) throw new Error('there is no such conversation');
      const e = {
        id, conversation, cwd: String(info.cwd || ''), panels: new Set(), asking: new Map(), background: new Map(), detached: 0,
        state: stateOfInfo(info), waitingTool: toolOfInfo(info), waitingKind: kindOfInfo(info), unseen: false,
        title: typeof info.title === 'string' ? info.title : '',
        lastUserAt: num(info.lastUserAt), lastReplyAt: num(info.lastReplyAt),
        lastActiveAt: num(info.lastActiveAt) || num(info.createdAt) || now(),
        lastTurnByUser: true, turnUser: false, turnPeer: false,
        unsub: () => {},
      };
      e.unsub = subscribe(conversation, (ev) => onEvent(e, ev));
      entries.set(id, e);
      fire(id);
      return { ok: true, entry: e };
    } catch (err) {
      try { if (conversation && typeof conversation.dispose === 'function') conversation.dispose(); } catch (_) { /* gone */ }
      if (locks) locks.release(id);
      log(`opening ${id} failed: ${(err && err.stack) || err}`);
      return { ok: false, pid: 0, error: String((err && err.message) || err) };
    }
  }

  /* { ok: true, entry } | { ok: false, pid } (another window has it) | { ok: false, error }. */
  function open(id) {
    if (!validId(id)) return Promise.resolve({ ok: false, pid: 0, error: `not a conversation id: ${String(id).slice(0, 80)}` });
    if (entries.has(id)) return Promise.resolve({ ok: true, entry: entries.get(id) });
    if (!opening.has(id)) opening.set(id, start(id).finally(() => opening.delete(id)));
    return opening.get(id);
  }

  /* Lets go of a conversation here. The backend keeps it; a turn still running is stopped only with `abort`. */
  function close(id, { abort = false, keepInterrupted = false } = {}) {
    const e = entries.get(id);
    if (!e) return;
    entries.delete(id);
    e.unsub();
    if (abort && e.state !== 'stopped') {
      if (keepInterrupted && typeof deps.keepInterrupted === 'function') { try { deps.keepInterrupted(id); } catch (_) { /* best effort */ } }
      try { if (typeof e.conversation.abort === 'function') e.conversation.abort(); } catch (_) { /* already stopped */ }
    }
    try { if (typeof e.conversation.dispose === 'function') e.conversation.dispose(); } catch (_) { /* already disposed */ }
    if (locks) locks.release(id);
    fire(id);
  }

  function update(infos) {
    for (const info of Array.isArray(infos) ? infos : []) {
      const e = info && entries.get(info.id);
      if (!e) continue;
      let moved = false;
      if (typeof info.title === 'string' && info.title.trim() && info.title !== e.title) { e.title = info.title; moved = true; }
      for (const k of ['lastUserAt', 'lastReplyAt', 'lastActiveAt']) {
        const v = num(info[k]);
        if (v > e[k]) { e[k] = v; moved = true; }
      }
      if (moved) fire(e.id);
    }
  }

  return {
    open,
    close,
    update,
    get: (id) => entries.get(id) || null,
    has: (id) => entries.has(id),
    ids: () => [...entries.keys()],
    list: () => [...entries.values()].map(snapshot),
    snapshot: (id) => (entries.has(id) ? snapshot(entries.get(id)) : null),
    attach(id, panel) { const e = entries.get(id); if (e) e.panels.add(panel); },
    /* The last panel to go closes the conversation here and aborts a running turn: users close the tab to stop one. */
    detach(id, panel) {
      const e = entries.get(id);
      if (!e) return;
      e.panels.delete(panel);
      if (!e.panels.size) close(id, { abort: true });
    },
    panelOf(id) { const e = entries.get(id); return e && e.panels.size ? [...e.panels][e.panels.size - 1] : null; },
    seen(id) { const e = entries.get(id); if (e && e.unseen) { e.unseen = false; fire(id); } },
    setHeld(id, on) {
      const e = entries.get(id);
      if (!e || !!e.held === !!on) return;
      e.held = !!on;
      fire(id);
    },
    setDetached(id, count) {
      const e = entries.get(id);
      const n = Math.max(0, Math.floor(Number(count) || 0));
      if (!e || e.detached === n) return;
      e.detached = n;
      fire(id);
    },
    /* A turn in progress queues the text. `extra` is what goes with it, { images, files }, as conversation.send takes it. */
    send(id, text, extra) {
      const e = entries.get(id);
      if (!e) throw new Error('the conversation is not open in this window');
      const r = extra && Object.keys(extra).length ? e.conversation.send(text, extra) : e.conversation.send(text);
      if (r && typeof r.catch === 'function') r.catch((err) => log(`send to ${id} failed: ${(err && err.message) || err}`));
    },
    /* For the window's shutdown: closes every conversation, aborting running turns when `abort` is set. A running turn
       whose message had not reached OpenCode is not recorded as interrupted: that message is kept with the others. */
    disposeAll({ abort = false } = {}) {
      for (const id of [...entries.keys()]) {
        const e = entries.get(id);
        let kept = [];
        if (typeof deps.keepUnsent === 'function' && typeof e.conversation.unsent === 'function') {
          try {
            const left = e.conversation.unsent();
            if (Array.isArray(left) && left.length) { deps.keepUnsent(id, left); kept = left; }
          } catch (err) { log(`keeping what ${id} had not sent failed: ${(err && err.message) || err}`); }
        }
        close(id, { abort, keepInterrupted: abort && !(kept[0] && kept[0].running) });
      }
      if (locks) locks.releaseAll();
    },
    onDidChange: changed.event,
    dispose() { changed.dispose(); },
  };
}

module.exports = { createSessionManager, subscribe, validId, emitter, stateOfInfo, SESSION_ID };
