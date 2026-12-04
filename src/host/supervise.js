// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A supervisor's requests (Agent Plus docs/protocol.md, "Supervisors in any agent"), on this extension's side of making
 * them. An OpenCode conversation the user picked as a supervisor acts with the plugin's supervise_relay,
 * supervise_manage, supervise_take_lead and supervise_hand_over tools, which have the shared supervising.py write the
 * request for Claude Code Plus. The Claude Code Plus window that takes it asks this source, through Agent Plus's
 * confirmRequest() and madeRequest(), whether the conversation made that call, so that no other process on the machine
 * can act in its name.
 *
 * This watches each conversation open in this window for the four tools' calls, as src/host/messages.js watches
 * message_conversation's, and confirms a request only when that conversation's own events hold a call of the tool for
 * `kind` whose parameters, defaults filled in, are `text` and the fields of `details` but `at` and `via`, string for
 * string. `details` must hold exactly those fields besides `at` and `via`, and `via` must be 'tool': this conversation
 * has no command line. The call must have been seen from CALL_BEFORE_MS before the request was written to
 * CALL_AFTER_MS after it, the time this window saw the call standing for when it was made. Each call confirms one
 * request. A request from a conversation not open here is refused at once: no record of it is seen here.
 *
 * No editor API here.
 */

/* The tool's name as the conversation reports the call; OpenCode may put a prefix before a plugin's tool. */
const TOOL = /(?:^|[_.:/-])(supervise_(?:relay|manage|take_lead|hand_over))$/;
/* Each kind's tool, whether its `text` is the tool's `text` parameter (otherwise it is ''), and its other parameters
   with their defaults; `undefined` marks one the tool requires. */
const KINDS = Object.freeze({
  relay: Object.freeze({ tool: 'supervise_relay', text: true, fields: Object.freeze({ to: undefined, action: 'send', asked: false }) }),
  manage: Object.freeze({ tool: 'supervise_manage', text: false, fields: Object.freeze({ op: undefined, key: '', value: '' }) }),
  'take-lead': Object.freeze({ tool: 'supervise_take_lead', text: false, fields: Object.freeze({ key: undefined, ask: false }) }),
  'hand-over': Object.freeze({ tool: 'supervise_hand_over', text: true, fields: Object.freeze({ key: undefined }) }),
});
/* The protocol's window: no earlier than 5 minutes before the request was written. */
const CALL_BEFORE_MS = 5 * 60 * 1000;
/* OpenCode reports the call to this window at about the time the tool starts, which may be just after the shared
   Python has written the request. */
const CALL_AFTER_MS = 8000;
/* How long madeRequest() waits for the call: under the 10 seconds Agent Plus allows. */
const CONFIRM_MS = 8000;
const POLL_MS = 200;
/* Calls kept per conversation, the newest. */
const KEPT = 16;

/* The value a call gave parameter `name`, or `fallback` when it gave none; a value of another type than the default's
   (a string where the default is undefined) gives undefined, which matches nothing. */
function given(input, name, fallback) {
  const v = input[name];
  if (v === undefined || v === null) return fallback;
  if (typeof fallback === 'boolean') return typeof v === 'boolean' ? v : undefined;
  return typeof v === 'string' ? v : undefined;
}

/*
 * deps (all optional):
 *   isOpen(id)          whether the conversation is open in this window
 *   now(), confirmMs, pollMs, log(line)
 */
function createSuperviseChecks(deps = {}) {
  const now = deps.now || Date.now;
  const confirmMs = deps.confirmMs == null ? CONFIRM_MS : deps.confirmMs;
  const pollMs = deps.pollMs || POLL_MS;
  const log = (line) => { try { if (deps.log) deps.log(line); } catch (_) { /* not logged */ } };
  const open = (id) => { try { return deps.isOpen ? deps.isOpen(id) === true : true; } catch (_) { return false; } };
  /* id -> [{ tool, input, at }], the calls seen in it lately, oldest first */
  const calls = new Map();
  let gone = false;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function saw(id, tool, input) {
    const list = (calls.get(id) || []).filter((c) => now() - c.at < CALL_BEFORE_MS + CALL_AFTER_MS);
    list.push({ tool, input, at: now() });
    calls.set(id, list.slice(-KEPT));
  }

  /* Watches `conversation` for the tools' calls until the returned function is called. The stored history is not read:
     a call in it belongs to an earlier request, which has had its answer. */
  function track(id, conversation) {
    const take = (ev) => {
      if (!ev || typeof ev !== 'object' || ev.type !== 'toolCall') return;
      const m = TOOL.exec(String(ev.name || ''));
      if (!m) return;
      const input = ev.input && typeof ev.input === 'object' && !Array.isArray(ev.input) ? { ...ev.input } : {};
      saw(id, m[1], input);
    };
    let off = null;
    try { off = conversation && typeof conversation.on === 'function' ? conversation.on(take) : null; } catch (_) { /* nothing to follow */ }
    return () => { try { if (typeof off === 'function') off(); else if (off && off.dispose) off.dispose(); } catch (_) { /* gone */ } };
  }

  /* Whether `call` is the one `kind`'s request with `text` and `details` names. */
  function matches(spec, call, text, details) {
    if (call.tool !== spec.tool) return false;
    if (spec.text ? given(call.input, 'text', undefined) !== text : text !== '') return false;
    for (const [name, fallback] of Object.entries(spec.fields)) {
      const v = given(call.input, name, fallback);
      if (v === undefined || v !== details[name]) return false;
    }
    return true;
  }

  /* Why `details` cannot stand for a call of `spec`'s tool, or '' when it can. */
  function shapeFault(spec, details) {
    if (!details || typeof details !== 'object' || Array.isArray(details)) return 'no details';
    if (details.via !== 'tool') return `via ${JSON.stringify(details.via)}, not "tool"`;
    if (!Number.isFinite(details.at) || details.at <= 0) return 'no time';
    const want = Object.keys(spec.fields).sort().join(',');
    const got = Object.keys(details).filter((k) => k !== 'at' && k !== 'via').sort().join(',');
    return want === got ? '' : `the fields ${got || '(none)'}, not ${want}`;
  }

  /* The index of a call in `id` that confirms this request, or -1. */
  function find(id, spec, text, details) {
    const at = details.at;
    const list = calls.get(id) || [];
    return list.findIndex((c) => c.at >= at - CALL_BEFORE_MS && c.at <= at + CALL_AFTER_MS && matches(spec, c, text, details));
  }

  /* Agent Plus's madeRequest(sessionId, kind, text, details) for the four kinds above: resolves to true once a matching
     call is seen, and to false for any other kind or shape, for a conversation not open here, or when none is seen
     within confirmMs. */
  async function madeRequest(id, kind, text, details) {
    const spec = Object.prototype.hasOwnProperty.call(KINDS, kind) ? KINDS[kind] : null;
    if (!spec || typeof id !== 'string' || typeof text !== 'string' || !open(id)) return false;
    const fault = shapeFault(spec, details);
    if (fault) { log(`${kind} request from ${id}: ${fault}`); return false; }
    for (let waited = 0; !gone; waited += pollMs) {
      const i = find(id, spec, text, details);
      if (i >= 0) {
        calls.get(id).splice(i, 1);
        return true;
      }
      if (waited >= confirmMs) break;
      await sleep(pollMs);
    }
    log(`${kind} request from ${id}: no ${spec.tool} call with those parameters was seen in it`);
    return false;
  }

  return {
    track,
    madeRequest,
    kinds: () => Object.keys(KINDS),
    /* Call when the conversations open here change. */
    forget(ids) { const keep = new Set(ids); for (const id of [...calls.keys()]) if (!keep.has(id)) calls.delete(id); },
    dispose() { gone = true; calls.clear(); },
  };
}

module.exports = { createSuperviseChecks, KINDS, TOOL, CALL_BEFORE_MS, CALL_AFTER_MS, CONFIRM_MS };
