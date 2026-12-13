// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The plan bar above each chat page's input box, which media/chat.js draws with media/plan-bar.js (copied from Agent
 * Plus). It shows the summary Agent Plus's planSummary() gives for the page's conversation (Plan bar in its
 * docs/protocol.md).
 *
 * Agent Plus is asked for summaries, and listened to, only while some page follows one, the bar is switched on
 * (`on()`) and Agent Plus offers planSummary; otherwise the summary is null and the page draws no bar. No editor API
 * here.
 *
 * A click on the bar opens the conversation's plan in Agent Plus's Work plan view. Under a waiting row the bar can
 * name what the row waits for: a click on a row named there opens the view at that row, and one on a conversation
 * opens it with agentPlus.openConversation, as Agent Plus's own pages do.
 */
const ownId = require('./source-id');
const ids = require('../shared/source-ids');
/* A plan's row number, such as 2.1 (Agent Plus's src/workplan.js). */
const ROW_NUMBER = /^[1-9][0-9]{0,5}(?:\.[1-9][0-9]{0,5}){0,7}$/;
const SOURCE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/* `run(command, arg)` is vscode.commands.executeCommand, passed in so the tests need no editor. */
function createPlanBar({ on, run, log = () => {} }) {
  let core = null, sub = null, closed = false;
  /* sessionId -> the pages' listeners for its summary */
  const followers = new Map();
  const say = (e) => { try { log(`plan bar: ${(e && e.message) || e}`); } catch (_) { /* not logged */ } };
  const enabled = () => { try { return on() !== false; } catch (_) { return false; } };
  const usesCore = () => !!(core && Array.isArray(core.features) && core.features.includes('planSummary')
    && typeof core.planSummary === 'function' && typeof core.onDidChangePlanSummary === 'function');
  const summaryOf = (sessionId) => {
    if (closed || !enabled() || !usesCore()) return null;
    try { return core.planSummary(ownId.current(), sessionId) || null; } catch (e) { say(e); return null; }
  };
  const tell = (sessionId) => {
    const fns = followers.get(sessionId);
    if (!fns || !fns.size) return;
    const summary = summaryOf(sessionId);
    for (const fn of [...fns]) { try { fn(summary); } catch (e) { say(e); } }
  };
  const unhook = () => { if (sub) { try { sub.dispose(); } catch (_) { /* gone */ } sub = null; } };
  const hook = () => {
    if (closed || !followers.size || !enabled() || !usesCore()) { unhook(); return; }
    if (sub) return;
    try {
      sub = core.onDidChangePlanSummary((e) => {
        if (closed || !e || !ids.same(e.sourceId, ownId.current()) || typeof e.sessionId !== 'string') return;
        tell(e.sessionId);
      });
    } catch (e) { sub = null; say(e); }
  };

  return {
    /* The agentPlus interface once this extension is registered with it, or null; every page is sent its summary. */
    attach(next) {
      unhook();
      core = next || null;
      hook();
      for (const id of followers.keys()) tell(id);
    },
    settingChanged() {
      hook();
      for (const id of followers.keys()) tell(id);
    },
    summaryOf,
    /* Calls `fn` with the summary of `sessionId` each time it changes, until the returned object is disposed. */
    follow(sessionId, fn) {
      if (closed || typeof sessionId !== 'string' || !sessionId || typeof fn !== 'function') return { dispose() {} };
      if (!followers.has(sessionId)) followers.set(sessionId, new Set());
      followers.get(sessionId).add(fn);
      hook();
      return {
        dispose: () => {
          const fns = followers.get(sessionId);
          if (fns) { fns.delete(fn); if (!fns.size) followers.delete(sessionId); }
          if (!followers.size) unhook();
        },
      };
    },
    async open(sessionId, part, row) {
      if (closed || typeof sessionId !== 'string' || !sessionId || !usesCore()) return false;
      if (part === 'answer') await run('agentPlus.answerQuestionOf', { sourceId: ownId.current(), sessionId });
      else if (typeof row === 'string' && ROW_NUMBER.test(row)) await run('agentPlus.showWorkPlanOf', { sourceId: ownId.current(), sessionId, row });
      else await run('agentPlus.showWorkPlanOf', { sourceId: ownId.current(), sessionId });
      return true;
    },
    /* `target` can be another agent's conversation, so any well-formed source id is accepted, not only this extension's. */
    async openConversation(target) {
      const t = target && typeof target === 'object' ? target : {};
      if (closed || !usesCore() || typeof t.sourceId !== 'string' || !SOURCE_ID.test(t.sourceId)
        || typeof t.sessionId !== 'string' || !t.sessionId || t.sessionId.length > 200) return false;
      await run('agentPlus.openConversation', { sourceId: t.sourceId, sessionId: t.sessionId, title: typeof t.title === 'string' ? t.title.slice(0, 200) : '' });
      return true;
    },
    following: () => [...followers.keys()],
    dispose() { closed = true; unhook(); followers.clear(); },
  };
}

module.exports = { createPlanBar, ROW_NUMBER };

/* Read when asked: the id is picked at activation, after this module has loaded (src/host/source-id.js). */
Object.defineProperty(module.exports, 'SOURCE', { enumerable: true, get: () => ownId.current() });
