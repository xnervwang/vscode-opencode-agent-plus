// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Calls Agent Plus's setModel() the way a Claude Code Plus window does for a supervisor (Agent Plus docs/protocol.md,
 * "Changing a conversation's model"), on a conversation of this extension open in this window, with the fake backend.
 * The chat tab's model picker and effort show the new ones, a notice names the supervisor and the new model, and the
 * model file beside the conversation's plan records the change. A model OpenCode does not offer is refused and leaves
 * the page and the file as they were.
 */
const fs = require('fs');

const SOURCE = 'opencode-plus';
const CORE = 'const e = vscode.extensions.getExtension("xnervwang.agent-plus"); const ap = (e.isActive ? e.exports : await e.activate()).agentPlus;';
const TITLE = 'Model set by a supervisor';
const BY = { key: '0199bbbb-0000-4000-8000-0000000000bb', title: 'Release supervisor' };
/* Two of the fake backend's models (test/vscode/fake-backend.js MODELS): the conversation is moved to whichever it is not on. */
const MODELS = [{ id: 'fake/fake-small', name: 'Fake Small' }, { id: 'fake/fake-large', name: 'Fake Large' }];

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; } };

/* t: { page, call, ext, check, shot, until, sleep, frameWith } */
async function run(t) {
  const { page, call, ext, check, shot, until, sleep, frameWith } = t;
  const core = await call(`${CORE} return { features: ap.features };`);
  const own = await ext('return api.test.source.features;');
  check(!!core && core.features.includes('setModel') && Array.isArray(own) && own.includes('setModel'),
    "Agent Plus lists 'setModel', and so does this extension's source", { core, own });
  if (!core || !core.features.includes('setModel')) return;
  const api = (name, arg) => call(`${CORE} return ap.${name}(arg);`, arg, 60000);
  const inFront = () => call('const t = vscode.window.tabGroups.activeTabGroup.activeTab; return t && t.input instanceof vscode.TabInputCustom ? t.input.uri.path.split("/")[1] : "";');

  // M1. A conversation in a tab, with a message, on the first model.
  await call('await vscode.commands.executeCommand("workbench.action.editorLayoutSingle"); await vscode.commands.executeCommand("notifications.clearAll"); return vscode.commands.executeCommand("opencodeAgentPlus.newConversation");').catch(() => {});
  await sleep(1500);
  const f = await frameWith(page, '#input', 30000);
  const id = f ? await until(async () => (await inFront()) || null, 10000) : '';
  check(!!f && !!id, 'a new conversation is open in a tab', id);
  if (!f || !id) return;
  await f.fill('#input', 'Reply with only the word ready.');
  await f.press('#input', 'Enter');
  await until(() => f.evaluate(() => document.body.dataset.status === 'idle' || null), 30000);
  await ext('return api.test.rename(arg.id, arg.title);', { id, title: TITLE });
  const picker = () => f.evaluate(() => {
    const m = document.getElementById('model'), e = document.getElementById('effort');
    return { id: m ? m.dataset.current || '' : '', name: m ? m.textContent : '', effort: e && !e.hidden ? e.value : '' };
  });
  const before = await picker();
  const FROM = MODELS.find((m) => m.id === before.id) || { id: before.id, name: before.name };
  const TO = MODELS.find((m) => m.id !== before.id);
  const NOTICE = `Supervisor "${BY.title}" changed the model of "${TITLE}" to ${TO.name}, effort high, as you asked.`;
  check(!!before.id && before.name === FROM.name && before.effort !== 'high', `the picker shows ${FROM.name} before the change, with an effort other than high`, before);
  const file = await ext('return api.test.modelFile(arg);', id);
  check(!!await until(() => { const r = readJson(file); return r && r.model === FROM.id && !r.change ? true : null; }, 10000),
    'the model file beside the plan names the model, with no change recorded yet', readJson(file));

  // M2. The supervisor changes model and effort.
  await call('return vscode.commands.executeCommand("notifications.clearAll");');
  const set = await api('setModel', { sourceId: SOURCE, sessionId: id, model: TO.id, effort: 'high', by: BY });
  check(!!set && set.outcome === 'set' && set.model === TO.id && set.effort === 'high' && set.label === TO.name && !!set.from && set.from.model === FROM.id
    && set.from.effort === before.effort, 'setModel() returns set with the new model, effort and label, and the model and effort the conversation used before', set);
  const after = await until(async () => { const p = await picker(); return p.id === TO.id && p.name === TO.name && p.effort === 'high' ? p : null; }, 10000);
  check(!!after, `the chat tab's picker shows ${TO.name} with effort high, as if the user had picked them`, await picker());
  const toast = await until(() => page.evaluate((text) => [...document.querySelectorAll('.notification-toast')].map((e) => e.textContent).find((x) => x.includes(text)) || null, NOTICE), 10000);
  check(!!toast, 'a notice names the supervisor, the conversation and the new model and effort', toast);
  const changed = await until(() => { const r = readJson(file); return r && r.model === TO.id && r.effort === 'high' && r.change ? r : null; }, 10000);
  check(!!changed && changed.change.by === BY.key && changed.change.byTitle === BY.title && changed.change.from.model === FROM.id && changed.change.from.effort === before.effort
    && changed.label === TO.name, 'the model file has the new model and effort and records the change: who asked and what it was before', readJson(file));
  await page.mouse.move(2, 450);
  /* VS Code draws a notification on one line, cut with an ellipsis, until it is expanded; the picture shows all of it. */
  await call('await vscode.commands.executeCommand("notifications.focusToasts"); return vscode.commands.executeCommand("notification.expand");').catch(() => {});
  await shot('sm1-model-set-by-supervisor', { features: ['supervisor model'],
    expect: `The "${TITLE}" chat tab in front. Under its message box the model pill reads "${TO.name}" with the effort "High" beside it. `
      + `A notification at the bottom right, expanded so that its whole text wraps onto further lines, reads, after the time in brackets: ${NOTICE} `
      + 'As every VS Code notification does, it lies over the right end of the message box. The conversation shows "Reply with only the word ready." '
      + 'and its reply, marked with the model it ran on. No error notice. Tabs left from earlier steps may be beside it.' });

  // M3. A model OpenCode does not offer.
  const refused = await api('setModel', { sourceId: SOURCE, sessionId: id, model: 'nowhere/model-z', by: BY });
  check(!!refused && refused.outcome === 'refused' && /^OpenCode does not offer nowhere\/model-z; it can switch to: /.test(refused.reason),
    'a model OpenCode does not offer is refused, and the reason lists the models the conversation can switch to', refused);
  await sleep(500);
  const still = await picker();
  const kept = readJson(file);
  check(still.id === TO.id && still.effort === 'high' && !!kept && kept.model === TO.id && kept.effort === 'high' && !!kept.change && kept.change.from.model === FROM.id,
    'the picker and the model file stay as they were', { still, kept });
  await call('return vscode.commands.executeCommand("notifications.clearAll");');
}

module.exports = { run };
