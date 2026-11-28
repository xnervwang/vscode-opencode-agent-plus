// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Temporary conversations (Agent Plus docs/protocol.md, Temporary conversations). Agent Plus keeps which conversations
 * are temporary, leaves them out of its session list, and asks this extension to delete one once it has been closed for
 * its grace period. This extension starts them, marks their tabs, and deletes their own things.
 *
 *   mark      an hourglass before the tab title while the conversation is temporary. It is drawn, never stored: a title
 *             typed in the rename box or set by the conversation loses it, as it loses the marks of
 *             src/shared/title-marks.js.
 *   pending   a conversation this window started as temporary is marked from the start, before Agent Plus registers it
 *             from the create action's answer. If Agent Plus has not registered it CONFIRM_MS after that answer (it gave
 *             up waiting, say), this window registers it with addTemporary, and the mark goes when that is refused.
 *   deleting  OpenCode's session, which takes its subagents' sessions with it, and what this extension keeps by session
 *             id for it and for each subagent: the plan and the files beside it (src/workplan removePlan), the scratch
 *             folder, and a lock that no live process holds; then what this window holds for it in memory.
 */
const fs = require('fs');
const path = require('path');

const HOURGLASS = '\u23F3';
/* With the emoji or the text variation selector after it, or neither. */
const HOURGLASSES = /\u23F3[\uFE0E\uFE0F]?/gu;
const CONFIRM_MS = 5000;
/* The members of Agent Plus's feature 'temporary'. */
const MEMBERS = ['isTemporary', 'temporaryIds', 'onDidChangeTemporary', 'addTemporary'];

/** `title` without any hourglass, each run of spaces left in it joined into one, and the ends trimmed. */
function withoutTemporary(title) {
  const s = String(title == null ? '' : title);
  HOURGLASSES.lastIndex = 0;
  if (!HOURGLASSES.test(s)) return s;
  HOURGLASSES.lastIndex = 0;
  return s.split(HOURGLASSES).map((p) => p.trim()).filter(Boolean).join(' ').replace(/\s{2,}/g, ' ');
}

/** `title`, which may carry the other marks, with one hourglass before it when `on`, and none otherwise. */
function withTemporary(title, on = true) {
  const t = withoutTemporary(title);
  if (!on) return t;
  return t ? `${HOURGLASS} ${t}` : HOURGLASS;
}

/* The session ids of `id`'s subagents and theirs, from OpenCode's records ({ id, parentId }). */
function descendants(records, id) {
  const out = [];
  const seen = new Set([id]);
  for (let i = -1; i < out.length; i++) {
    const parent = i < 0 ? id : out[i];
    for (const r of Array.isArray(records) ? records : []) {
      if (r && r.parentId === parent && !seen.has(r.id)) { seen.add(r.id); out.push(r.id); }
    }
  }
  return out;
}

/*
 * Which of this source's conversations are temporary, for its tabs and its session actions.
 *
 *   sourceId          this source's id with Agent Plus
 *   log(line)         optional
 *   confirmMs         optional: how long after the create action's answer Agent Plus has to register it
 *   setTimeout, clearTimeout   optional
 */
function createTemporary({ sourceId, log, confirmMs = CONFIRM_MS, setTimeout: later = setTimeout, clearTimeout: cancel = clearTimeout } = {}) {
  const say = (line) => { try { if (log) log(line); } catch (_) { /* not logged */ } };
  let core = null, sub = null;
  /* Started here as temporary and not registered yet: session id -> the timer that registers it, or null. */
  const pending = new Map();
  const listeners = new Set();
  const fire = () => { for (const fn of [...listeners]) { try { fn(); } catch (_) { /* the others still run */ } } };
  const registered = (id) => { try { return !!core && core.isTemporary(sourceId, id) === true; } catch (_) { return false; } };
  /* Drops the pending ones Agent Plus has registered now. */
  function settle() {
    for (const [id, t] of [...pending]) if (registered(id)) { if (t) cancel(t); pending.delete(id); }
  }
  function supported() {
    if (!core) return false;
    let features;
    try { features = core.features; } catch (_) { return false; }
    return Array.isArray(features) && features.includes('temporary') && MEMBERS.every((k) => typeof core[k] === 'function');
  }
  async function confirm(id) {
    if (!pending.has(id)) return;
    pending.set(id, null);
    if (registered(id)) { pending.delete(id); fire(); return; }
    let r = null;
    if (supported()) { try { r = await core.addTemporary(sourceId, id, { by: 'source' }); } catch (e) { r = { ok: false, reason: String((e && e.message) || e) }; } }
    pending.delete(id);
    if (r && r.ok === true) say(`registered ${id} with Agent Plus as temporary`);
    else say(`Agent Plus did not take ${id} as temporary: ${(r && r.reason) || 'it keeps no temporary conversations'}`);
    fire();
  }
  return {
    /* Whether the Agent Plus attached has the members of its feature 'temporary'. */
    supported,
    /* `c` is Agent Plus's interface, or null. Returns supported(). */
    attach(c) {
      if (sub) { try { sub.dispose(); } catch (_) { /* gone */ } sub = null; }
      core = c || null;
      if (supported()) {
        try { sub = core.onDidChangeTemporary((e) => { if (!e || e.sourceId === sourceId) { settle(); fire(); } }); } catch (_) { sub = null; }
      }
      settle();
      fire();
      return supported();
    },
    /* Whether Agent Plus has it as temporary. */
    registered: (id) => supported() && registered(id),
    /* Whether its tab carries the hourglass: Agent Plus has it as temporary, or this window started it as temporary and
       Agent Plus has not answered yet. */
    is: (id) => typeof id === 'string' && !!id && (pending.has(id) || (supported() && registered(id))),
    /* This window has just started `id` as temporary, before answering the create action. */
    starting(id) {
      if (typeof id !== 'string' || !id || pending.has(id)) return;
      pending.set(id, null);
      fire();
    },
    /* The create action answered with `id`: Agent Plus registers it now, or this window does after confirmMs. */
    answered(id) {
      if (typeof id !== 'string' || !id) return;
      if (registered(id)) { if (pending.has(id)) { const t = pending.get(id); if (t) cancel(t); pending.delete(id); fire(); } return; }
      const was = pending.get(id);
      if (was) cancel(was);
      const t = later(() => { confirm(id).catch((e) => say(`registering ${id} as temporary failed: ${(e && e.message) || e}`)); }, confirmMs);
      if (t && typeof t.unref === 'function') t.unref();
      const fresh = !pending.has(id);
      pending.set(id, t);
      if (fresh) fire();
    },
    /* fn() when is() may answer differently for some conversation. */
    onDidChange(fn) {
      listeners.add(fn);
      return { dispose: () => { listeners.delete(fn); } };
    },
    dispose() {
      if (sub) { try { sub.dispose(); } catch (_) { /* gone */ } sub = null; }
      for (const t of pending.values()) if (t) cancel(t);
      pending.clear();
      listeners.clear();
      core = null;
    },
  };
}

/*
 * The delete of a temporary conversation, as session-source's removeTemporary(id, { children, gone }): OpenCode's session
 * unless `gone` (OpenCode no longer has it), then for it and each of `children` the plan with the files beside it, the
 * scratch folder and a lock no live process holds, then forget(id). Resolves to the names removed, for the log.
 *
 *   deleteSession(id)   Promise: OpenCode's delete, which takes the subagents' sessions too
 *   removePlan(id)      the names removed (src/workplan removePlan)
 *   removeScratch(id)   whether there was a folder to remove (src/workplan removeScratch)
 *   lockFile(id)        optional: the lock's path (src/host/locks.js file)
 *   held(id)            optional: whether a live process, this one included, holds that lock
 *   forget(id)          optional: drops what this window keeps for it in memory
 */
function remover({ deleteSession, removePlan, removeScratch, lockFile, held, forget, log }) {
  const say = (line) => { try { if (log) log(line); } catch (_) { /* not logged */ } };
  return async (id, { children = [], gone = false } = {}) => {
    if (!gone) await deleteSession(id);
    const removed = [];
    for (const s of [id, ...children]) {
      for (const n of removePlan(s) || []) removed.push(n);
      try { if (removeScratch(s)) removed.push(path.join('scratch', s)); } catch (e) { say(`could not delete the scratch folder of ${s}: ${e.message}`); }
      if (lockFile && !(held && held(s))) {
        const f = lockFile(s);
        try { fs.unlinkSync(f); removed.push(path.join('locks', path.basename(f))); } catch (_) { /* none left */ }
      }
    }
    try { if (forget) forget(id); } catch (e) { say(`forgetting ${id} failed: ${e.message}`); }
    say(`deleted temporary conversation ${id}${gone ? ', which OpenCode no longer had,' : ''} and ${removed.length ? removed.join(', ') : 'no files of its own'}`);
    return removed;
  };
}

module.exports = { createTemporary, remover, withTemporary, withoutTemporary, descendants, HOURGLASS, CONFIRM_MS };
