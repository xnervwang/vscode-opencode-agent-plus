// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The model file beside a conversation's plan, <plans>/<session id>.model.json (Agent Plus's docs/protocol.md, "Model
 * files"), which a supervisor's list and supervise_peek read:
 *
 *   { format: 1, agent: <source id>, writtenAt, model, label, effort, choices: [{ model, label, efforts }], change }
 *
 * `agent` is this extension's source id in use, 'opencode' or 'opencode-plus' (src/host/source-id.js). `model` is the
 * <provider>/<model> the next message goes to, `label` the model picker's name for it and `effort` the
 * value of OpenCode's effort option, '' when it offers none. `choices` are the models the picker shows; OpenCode lists
 * the efforts of the conversation's current model only, so the others have none listed. With more than MAX_CHOICES the
 * file has no `choices`: a supervisor's request is checked against them, and one cut from the list would be refused,
 * so this extension judges the model instead (src/host/set-model.js).
 * `change` is the latest change a supervisor asked for. It stays while the model and effort are the ones it set and
 * goes once the user picks others. A change made while no window showed the conversation also has `told: false` until
 * the window that next shows the conversation has told the user.
 *
 * Written when a conversation opens here, when its model or effort changes and when a turn ends, through a temporary
 * file, and only when something other than writtenAt differs. Deleting the conversation deletes it (src/workplan
 * removePlan).
 */
const fs = require('fs');
const path = require('path');

const FORMAT = 1;
const ownId = require('./source-id');
const SUFFIX = '.model.json';
const MAX_TEXT = 200;
const MAX_CHOICES = 200;
const MAX_EFFORTS = 10;
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;

const text = (v) => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : '');
const fullId = (m) => (String(m.id).includes('/') || !m.providerId ? String(m.id) : `${m.providerId}/${m.id}`);

/* The model and effort conversation `conv` (src/host/model-choice.js) uses now, and the values its effort option lists. */
function currentOf(conv) {
  let model = '';
  try { model = String(conv.modelName || (typeof conv.getModel === 'function' ? conv.getModel() : '') || ''); } catch (_) { model = ''; }
  let options = [];
  try { options = typeof conv.options === 'function' ? conv.options() || [] : []; } catch (_) { options = []; }
  const o = Array.isArray(options) ? options.find((x) => x && x.id === 'effort') : null;
  const efforts = o && Array.isArray(o.values) ? o.values.map((v) => v && v.value).filter((v) => typeof v === 'string' && v) : [];
  return { model, effort: o && typeof o.value === 'string' ? o.value : '', efforts };
}

/* `models` is what the picker shows (ModelInfo[]); the one named `model` gets `efforts`. [] for more than MAX_CHOICES. */
function choicesOf(models, model, efforts) {
  const out = [];
  const seen = new Set();
  for (const m of Array.isArray(models) ? models : []) {
    if (!m || !m.id) continue;
    const id = text(fullId(m));
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ model: id, label: text(m.name || m.id) || id, efforts: id === model ? efforts.slice(0, MAX_EFFORTS).map(text) : [] });
  }
  return out.length > MAX_CHOICES ? [] : out;
}

const labelOf = (models, model) => {
  const m = (Array.isArray(models) ? models : []).find((x) => x && x.id && (fullId(x) === model || x.id === model));
  return text((m && (m.name || m.id)) || model);
};

/* The file's content with writtenAt left out, to compare with what is on disk. */
const body = (rec) => JSON.stringify(Object.assign({}, rec, { writtenAt: 0 }));

/*
 * deps:
 *   dir()               the plans folder
 *   models(current)     the models the picker shows now, `current` kept among them (src/host/models.js shown)
 *   told(id, change, record)  optional: called when a window shows the conversation and its `change` has `told: false`
 *   now(), log(line)
 */
function createModelFiles(deps) {
  const now = deps.now || Date.now;
  const log = (line) => { try { if (deps.log) deps.log(line); } catch (_) { /* not logged */ } };
  const models = (current) => { try { return deps.models(current) || []; } catch (_) { return []; } };

  function fileOf(id) {
    return SESSION_ID.test(String(id || '')) ? path.join(deps.dir(), `${id}${SUFFIX}`) : '';
  }

  /* The file as written, or null. */
  function read(id) {
    const f = fileOf(id);
    if (!f) return null;
    try {
      const v = JSON.parse(fs.readFileSync(f, 'utf8'));
      return v && typeof v === 'object' && v.format === FORMAT ? v : null;
    } catch (_) { return null; }
  }

  function put(id, rec) {
    const f = fileOf(id);
    if (!f) return false;
    const was = read(id);
    if (was && body(was) === body(rec)) return false;
    try {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      const tmp = `${f}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(rec));
      fs.renameSync(tmp, f);
      return true;
    } catch (e) { log(`writing the model file of ${id} failed: ${e.message}`); return false; }
  }

  function recordOf(id, cur, change) {
    const list = models(cur.model);
    const rec = { format: FORMAT, agent: ownId.current(), writtenAt: now(), model: text(cur.model), label: labelOf(list, cur.model), effort: text(cur.effort) };
    const choices = choicesOf(list, rec.model, cur.efforts || []);
    if (choices.length) rec.choices = choices;
    const was = change === undefined ? read(id) : null;
    const kept = change !== undefined ? change
      : was && was.change && typeof was.change === 'object' && was.model === rec.model && was.effort === rec.effort ? was.change : null;
    if (kept) rec.change = kept;
    return rec;
  }

  /* Writes the file of conversation `id`, open here as `conv`. With `change` (an object, or null for none) the file
     records that change; `over` replaces fields of what the conversation reports now. */
  function write(id, conv, change, over) {
    const rec = recordOf(id, Object.assign(currentOf(conv), over || null), change);
    if (rec.change && rec.change.told === false) {
      const { told, ...rest } = rec.change;
      rec.change = rest;
      try { if (typeof deps.told === 'function') deps.told(id, rest, rec); } catch (_) { /* not told */ }
    }
    return put(id, rec);
  }

  /* Writes the file of a conversation no window shows, with `cur` ({ model, effort }): what it gets when it next
     opens. */
  function writeKept(id, cur, change) {
    const was = read(id);
    const rec = recordOf(id, { model: cur.model, effort: cur.effort, efforts: [] }, change);
    /* The earlier file's choices: a file written while the conversation was open lists the efforts of its model. */
    if (was && Array.isArray(was.choices) && was.choices.length) rec.choices = was.choices;
    return put(id, rec);
  }

  /* Keeps the file of `conv` current until the returned function is called. */
  function track(id, conv) {
    let due = null;
    const soon = () => {
      if (due) return;
      due = setTimeout(() => { due = null; write(id, conv); }, 0);
    };
    let off = null;
    try {
      off = conv && typeof conv.on === 'function' ? conv.on((ev) => {
        if (ev && (ev.type === 'ui.model' || ev.type === 'options' || ev.type === 'turnEnd')) soon();
      }) : null;
    } catch (_) { off = null; }
    write(id, conv);
    return () => {
      if (due) { clearTimeout(due); due = null; }
      try { if (typeof off === 'function') off(); else if (off && off.dispose) off.dispose(); } catch (_) { /* gone */ }
    };
  }

  return { fileOf, read, write, writeKept, track, currentOf };
}

module.exports = { createModelFiles, currentOf, choicesOf, FORMAT, SUFFIX, MAX_CHOICES, MAX_EFFORTS };

/* Read when asked: the id is picked at activation, after this module has loaded (src/host/source-id.js). */
Object.defineProperty(module.exports, 'AGENT', { enumerable: true, get: () => ownId.current() });
