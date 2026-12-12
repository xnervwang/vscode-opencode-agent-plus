// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * setModel(sessionId, { model, effort, by, shown }), which this extension's Agent Plus source offers (Agent Plus's
 * docs/protocol.md, "Changing a conversation's model"): at the user's request, a supervisor changes the model or effort
 * a conversation uses from its next message.
 *
 *   shown      the conversation is open here: it changes as when the user picks in its chat tab, the model through
 *              setModel() and the effort through setOption(); a turn already running finishes on the old ones. A
 *              model chosen during a turn reaches OpenCode before the next message, and so does an effort for it
 *              (preferEffort), if the model offers it
 *   not shown  the backend keeps the choice in opencode-choices.json (keepSupervisorChoice) and sets it when the
 *              conversation next opens; the model file says what it will use, with `told: false` so that the window that
 *              opens it tells the user
 *
 * A model is named as the picker shows it, <provider>/<model> or the model part alone; one the picker does not list is
 * refused with the list. An effort is checked against the conversation's effort option when the model it is for is the
 * one OpenCode has set. Each change writes the model file with `change` (src/host/model-file.js), tells the user in
 * the window that shows the conversation, and writes a line to the output channel.
 *
 * No editor API here.
 */
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const MAX_TEXT = 200;
const MAX_REASON = 300;
const MAX_LISTED = 40;

const text = (v) => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : '');
const fullId = (m) => (String(m.id).includes('/') || !m.providerId ? String(m.id) : `${m.providerId}/${m.id}`);
const nameOf = (m) => String((m && (m.name || m.id)) || '');

/* The notice to the user, in English or in Chinese (`lang` 'zh'). */
function noticeText(lang, { supervisor, conversation, label, effort }) {
  if (lang === 'zh') {
    return `主管「${supervisor || '主管'}」按你的要求把「${conversation}」的模型改成了 ${label}${effort ? `，档位 ${effort}` : ''}。`;
  }
  return `Supervisor "${supervisor || 'supervisor'}" changed the model of "${conversation}" to ${label}${effort ? `, effort ${effort}` : ''}, as you asked.`;
}

/* 'zh' or 'en', as the badge on a supervisor's message picks it: `mode` is opencodeAgentPlus.supervisorBadgeLanguage,
   `ui` VS Code's display language. */
function languageOf(mode, ui) {
  if (mode === 'chinese') return 'zh';
  if (mode === 'english') return 'en';
  return /^zh\b/i.test(String(ui || '')) ? 'zh' : 'en';
}

const listing = (models) => {
  const shown = models.slice(0, MAX_LISTED).map((m) => `${nameOf(m)} (${fullId(m)})`);
  return shown.length ? `it can switch to: ${shown.join(', ')}${models.length > shown.length ? `, and ${models.length - shown.length} more` : ''}` : 'OpenCode lists no models yet';
};

/*
 * deps:
 *   manager            src/host/session-manager.js: get(id) gives { conversation, title, state } for one open here
 *   models()           Promise of the models the picker shows (ModelInfo[])
 *   files              src/host/model-file.js
 *   keep(id, { model, effort })  Promise<boolean>: the backend's keepSupervisorChoice
 *   title(id)          optional: the conversation's title for the notice
 *   notify(text)       optional: shows the notice in this window
 *   language()         optional: 'zh' or 'en'
 *   now(), log(line)
 */
function createSetModel(deps) {
  const now = deps.now || Date.now;
  const log = (line) => { try { if (deps.log) deps.log(line); } catch (_) { /* not logged */ } };
  const lang = () => { try { return deps.language ? deps.language() : 'en'; } catch (_) { return 'en'; } };
  const titleOf = (id) => { try { return String((deps.title && deps.title(id)) || '') || id; } catch (_) { return id; } };

  function tell(id, by, rec) {
    const words = noticeText(lang(), { supervisor: by.title || by.key, conversation: titleOf(id), label: rec.label || rec.model, effort: rec.effort });
    try { if (deps.notify) deps.notify(words); } catch (_) { /* not shown */ }
  }

  const answer = (outcome, reason, now_, from) => ({ outcome, reason: String(reason || '').slice(0, MAX_REASON), model: text(now_.model),
    effort: text(now_.effort), label: text(now_.label || now_.model), from: { model: text(from.model), effort: text(from.effort) } });

  async function setModel(sessionId, args) {
    const a = args && typeof args === 'object' ? args : {};
    const model = typeof a.model === 'string' ? a.model : '';
    const effort = typeof a.effort === 'string' ? a.effort : '';
    const by = { key: text(a.by && a.by.key), title: text(a.by && a.by.title) };
    const none = { model: '', effort: '', label: '' };
    if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return answer('refused', 'that is not an OpenCode conversation id', none, none);
    if (!model && !effort) return answer('refused', 'name a model, an effort or both', none, none);
    let list = [];
    try { list = await deps.models(); } catch (e) { return answer('failed', `listing the models failed: ${(e && e.message) || e}`, none, none); }
    list = Array.isArray(list) ? list.filter((m) => m && m.id) : [];
    const picked = model ? list.find((m) => fullId(m) === model || m.id === model || m.invokeId === model) : null;
    if (model && !picked) return answer('refused', `OpenCode does not offer ${model}; ${listing(list)}`, none, none);
    const entry = deps.manager.get(sessionId);
    const change = (from) => ({ by: by.key, byTitle: by.title, at: now(), from: { model: text(from.model), effort: text(from.effort) } });
    if (entry && entry.conversation) return changeOpen(sessionId, entry, { model, effort, by, picked, change });
    return keepFor(sessionId, { effort, by, picked, change });
  }

  async function changeOpen(id, entry, { effort, by, picked, change }) {
    const conv = entry.conversation;
    const before = deps.files.currentOf(conv);
    const from = { model: before.model, effort: before.effort };
    const target = picked ? fullId(picked) : before.model;
    const newModel = target !== before.model;
    const running = entry.state === 'working' || entry.state === 'waiting';
    const effortNow = (cur) => cur.efforts.includes(effort);
    if (!newModel && (!effort || effort === before.effort)) {
      return answer('unchanged', '', { ...before, label: picked ? nameOf(picked) : '' }, from);
    }
    if (!newModel && effort && !effortNow(before)) {
      return answer('refused', before.efforts.length ? `${target} takes ${before.efforts.join(', ')}, not ${effort}` : `OpenCode offers no effort for ${target}`, { ...before, label: picked ? nameOf(picked) : '' }, from);
    }
    let note = '';
    try {
      if (newModel) await conv.setModel(picked);
      if (effort) {
        const cur = deps.files.currentOf(conv);
        if (effortNow(cur) && cur.effort !== effort && (!newModel || !running)) await conv.setOption('effort', effort);
        else if (newModel && running && typeof conv.preferEffort === 'function') {
          conv.preferEffort(effort);
          note = `the effort is set with the model before the next message, if ${target} offers it`;
        } else if (!effortNow(cur)) note = cur.efforts.length ? `${target} takes ${cur.efforts.join(', ')}, not ${effort}, so the effort is ${cur.effort || 'unchanged'}` : `OpenCode offers no effort for ${target}`;
      }
    } catch (e) {
      log(`setting the model of ${id} for the supervisor ${by.title || by.key} failed: ${(e && e.message) || e}`);
      return answer('failed', String((e && e.message) || e), { ...before, label: '' }, from);
    }
    const after = deps.files.currentOf(conv);
    const label = picked ? nameOf(picked) : '';
    const rec = { model: after.model, effort: after.effort, label: label || after.model };
    deps.files.write(id, conv, change(from));
    tell(id, by, rec);
    log(`the supervisor ${by.title || by.key} changed the model of ${id} to ${rec.model}${rec.effort ? `, effort ${rec.effort}` : ''}, from ${from.model || 'the default'}${from.effort ? ` ${from.effort}` : ''}${note ? ` (${note})` : ''}`);
    return answer('set', note, rec, from);
  }

  async function keepFor(id, { effort, by, picked, change }) {
    const was = deps.files.read(id) || {};
    const from = { model: text(was.model), effort: text(was.effort) };
    const target = picked ? fullId(picked) : from.model;
    const label = picked ? nameOf(picked) : text(was.label) || target;
    const same = target === from.model && (!effort || effort === from.effort);
    if (same) return answer('unchanged', '', { model: target, effort: from.effort, label }, from);
    const listed = (Array.isArray(was.choices) ? was.choices : []).find((c) => c && c.model === target);
    if (effort && target === from.model && listed && Array.isArray(listed.efforts) && listed.efforts.length && !listed.efforts.includes(effort)) {
      return answer('refused', `${target} takes ${listed.efforts.join(', ')}, not ${effort}`, { model: target, effort: from.effort, label }, from);
    }
    let kept = false;
    try { kept = await deps.keep(id, { model: picked ? target : '', effort }); } catch (e) { return answer('failed', String((e && e.message) || e), { model: from.model, effort: from.effort, label }, from); }
    if (!kept) return answer('failed', 'the choice could not be kept for the conversation', { model: from.model, effort: from.effort, label }, from);
    const rec = { model: target, effort: effort || (target === from.model ? from.effort : ''), label };
    deps.files.writeKept(id, rec, Object.assign(change(from), { told: false }));
    log(`the supervisor ${by.title || by.key} chose ${rec.model}${rec.effort ? `, effort ${rec.effort}` : ''} for ${id}, which no window shows; it is set when the conversation opens`);
    return answer('set', 'no window shows the conversation; it uses this from when it opens', rec, from);
  }

  return { setModel, told: (id, change, rec) => tell(id, { key: change.by, title: change.byTitle }, rec) };
}

module.exports = { createSetModel, noticeText, languageOf };
