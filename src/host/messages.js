// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Messages between conversations (Agent Plus docs/protocol.md, "Messages between conversations"), on this extension's
 * side of sending. A conversation sends with the plugin's message_conversation tool, which has the shared messaging.py
 * write Agent Plus's request. The window that takes the request asks this source, through madeRequest(), whether the
 * conversation made that call, so that no other process on the machine can send in its name.
 *
 * This watches each conversation open in this window for the tool's calls, as src/host/retitle.js watches set_title's,
 * and confirms a request to send only when that conversation's own events hold a call with the same `to` and the same
 * text, seen from CALL_BEFORE_MS before the request was written to CALL_AFTER_MS after it. Each call confirms one
 * request. A request from a conversation not open here is refused at once: no record of it is seen here.
 *
 * No editor API here.
 */

/* The tool's name as the conversation reports the call; OpenCode may put a prefix before a plugin's tool. */
const TOOL = /(?:^|[_.:/-])message_conversation$/;
/* The tool starts Python, which writes the request a moment after the call begins; a slow machine may take seconds. */
const CALL_BEFORE_MS = 60000;
/* OpenCode reports the call to this window at about the time the tool starts, which may be just after the request. */
const CALL_AFTER_MS = 8000;
/* How long madeRequest() waits for the call: under the 10 seconds Agent Plus allows. */
const CONFIRM_MS = 8000;
const POLL_MS = 200;
/* Calls kept per conversation, the newest. */
const KEPT = 16;

/*
 * deps (all optional):
 *   isOpen(id)          whether the conversation is open in this window
 *   now(), confirmMs, pollMs, log(line)
 */
function createMessageChecks(deps = {}) {
  const now = deps.now || Date.now;
  const confirmMs = deps.confirmMs == null ? CONFIRM_MS : deps.confirmMs;
  const pollMs = deps.pollMs || POLL_MS;
  const log = (line) => { try { if (deps.log) deps.log(line); } catch (_) { /* not logged */ } };
  const open = (id) => { try { return deps.isOpen ? deps.isOpen(id) === true : true; } catch (_) { return false; } };
  /* id -> [{ to, text, at }], the calls seen in it lately, oldest first */
  const calls = new Map();
  let gone = false;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function saw(id, to, text) {
    const list = (calls.get(id) || []).filter((c) => now() - c.at < CALL_BEFORE_MS + CALL_AFTER_MS);
    list.push({ to, text, at: now() });
    calls.set(id, list.slice(-KEPT));
  }

  /* Watches `conversation` for the tool's calls until the returned function is called. The stored history is not read:
     a call in it belongs to an earlier request, which has had its answer. */
  function track(id, conversation) {
    const take = (ev) => {
      if (!ev || typeof ev !== 'object' || ev.type !== 'toolCall' || !TOOL.test(String(ev.name || ''))) return;
      const input = ev.input && typeof ev.input === 'object' ? ev.input : {};
      if (typeof input.to === 'string' && typeof input.text === 'string') saw(id, input.to.trim(), input.text);
    };
    let off = null;
    try { off = conversation && typeof conversation.on === 'function' ? conversation.on(take) : null; } catch (_) { /* nothing to follow */ }
    return () => { try { if (typeof off === 'function') off(); else if (off && off.dispose) off.dispose(); } catch (_) { /* gone */ } };
  }

  /* The index of a call in `id` that confirms this request, or -1. */
  function find(id, to, text, at) {
    const list = calls.get(id) || [];
    return list.findIndex((c) => c.to === to && c.text === text && (!at || (c.at >= at - CALL_BEFORE_MS && c.at <= at + CALL_AFTER_MS)));
  }

  /* Agent Plus's madeRequest(sessionId, kind, text, details): resolves to true once a matching call is seen, and to
     false for any other kind, for a conversation not open here, or when none is seen within confirmMs. */
  async function madeRequest(id, kind, text, details) {
    if (kind !== 'send' || typeof id !== 'string' || typeof text !== 'string' || !open(id)) return false;
    const to = details && typeof details.to === 'string' ? details.to.trim() : '';
    const at = details && Number.isFinite(details.at) ? details.at : 0;
    if (!to) return false;
    for (let waited = 0; !gone; waited += pollMs) {
      const i = find(id, to, text, at);
      if (i >= 0) {
        const list = calls.get(id);
        list.splice(i, 1);
        return true;
      }
      if (waited >= confirmMs) break;
      await sleep(pollMs);
    }
    log(`message from ${id} to ${to}: no message_conversation call with that text was seen in it`);
    return false;
  }

  return {
    track,
    madeRequest,
    /* Call when the conversations open here change. */
    forget(ids) { const keep = new Set(ids); for (const id of [...calls.keys()]) if (!keep.has(id)) calls.delete(id); },
    dispose() { gone = true; calls.clear(); },
  };
}

module.exports = { createMessageChecks, TOOL, CALL_BEFORE_MS, CALL_AFTER_MS, CONFIRM_MS };
