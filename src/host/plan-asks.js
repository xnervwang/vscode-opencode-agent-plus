// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A question in a conversation's plan asked after the user's last message gives the conversation a red dot in Agent
 * Plus's session list (its docs/protocol.md, Activity dots). The chat tab's icon and the agent map's own row show the
 * same red dot while no turn runs, as Claude Code Plus's tabs do; while a turn runs they keep the green one.
 *
 * A question is a row with a title that waits on the user, in `waiting` or `discussing`, under at most MAX_DEPTH rows
 * and among the first MAX_NODES rows with a title; the rows under one with no title do not count. It was asked at its `asked` time when it has a question text, otherwise at its `since`
 * time; both are ISO dates. Agent Plus reads a plan the same way (its src/workplan.js). Without the time of the user's
 * last message no question counts.
 *
 * The plan, <plans>/<id>.json, is read again only when its size or modification time, or the time of the user's last
 * message, is not what it was at the last reading.
 */
const fs = require('fs');
const path = require('path');

const ASKING = new Set(['waiting', 'discussing']);
const MAX_DEPTH = 8;
const MAX_NODES = 2000;
const MAX_PLAN_BYTES = 8 * 1024 * 1024;
const MAX_KEPT = 200;
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;

const when = (v) => {
  if (typeof v !== 'string') return 0;
  const t = Date.parse(v.trim());
  return Number.isFinite(t) ? t : 0;
};
const hasText = (v) => typeof v === 'string' && v.trim() !== '';

/* Whether `nodes`, a plan's rows as written, hold a question asked after `since` (epoch milliseconds). */
function asksAfter(nodes, since) {
  if (!(since > 0)) return false;
  const budget = { left: MAX_NODES };
  const walk = (list, depth) => {
    for (const n of Array.isArray(list) ? list : []) {
      if (budget.left <= 0) return false;
      if (!n || typeof n !== 'object' || !hasText(n.title)) continue;
      budget.left--;
      if (n.waitingOn === 'user' && ASKING.has(typeof n.state === 'string' ? n.state.trim() : '')
        && ((hasText(n.question) ? when(n.asked) : 0) || when(n.since)) > since) return true;
      if (depth < MAX_DEPTH && walk(n.children, depth + 1)) return true;
    }
    return false;
  };
  return walk(nodes, 0);
}

/* The dot of a tab or of the agent map's own row: the conversation's activity, or 'waiting' when its plan asks
   (`asks`) and no turn runs. */
function dotOf(activity, asks) {
  const a = ['working', 'waiting', 'background'].includes(activity) ? activity : 'stopped';
  return asks === true && (a === 'stopped' || a === 'background') ? 'waiting' : a;
}

/* `dir()` the plans folder. asks(snapshot) says whether the plan of the conversation of a session manager snapshot
   asks a question that gives it the red dot; it reads nothing for a conversation that runs a turn or waits already. */
function createPlanAsks({ dir }) {
  const kept = new Map();
  return {
    asks(s) {
      if (!s || typeof s.sessionId !== 'string' || !SESSION_ID.test(s.sessionId) || !(Number(s.lastUserAt) > 0)) return false;
      if (dotOf(s.activity, false) !== 'stopped' && s.activity !== 'background') return false;
      let file;
      let st;
      try {
        file = path.join(dir(), `${s.sessionId}.json`);
        st = fs.statSync(file, { throwIfNoEntry: false });
      } catch (_) { st = null; }
      if (!st || st.size > MAX_PLAN_BYTES) { kept.delete(s.sessionId); return false; }
      const key = `${st.mtimeMs}:${st.size}:${Number(s.lastUserAt)}`;
      const had = kept.get(s.sessionId);
      if (had && had.key === key) return had.on;
      let on = false;
      try { const plan = JSON.parse(fs.readFileSync(file, 'utf8')); on = asksAfter(plan && plan.nodes, Number(s.lastUserAt)); } catch (_) { on = false; }
      if (kept.size >= MAX_KEPT && !kept.has(s.sessionId)) kept.clear();
      kept.set(s.sessionId, { key, on });
      return on;
    },
    forget(id) { kept.delete(id); },
  };
}

module.exports = { createPlanAsks, asksAfter, dotOf, MAX_DEPTH, MAX_NODES };
