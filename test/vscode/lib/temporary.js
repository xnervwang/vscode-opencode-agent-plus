// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Agent Plus's temporary conversations with this extension's source (src/host/temporary.js): the New bar's hourglass
 * starts one in a tab, the tab's title starts with the hourglass, and the session list leaves it out though the source
 * lists it; once its tab is closed, the notification's Delete Now has OpenCode and this extension delete it. With an
 * Agent Plus that keeps no temporary conversations the step says so and checks nothing.
 */
const fs = require('fs');
const sessionList = require('./session-list');

const HOURGLASS = '\u23F3';
const TITLE = 'Scratch question';
const CORE = 'xnervwang.agent-plus';

/* t: { page, call, ext, check, shot, until, sleep } */
async function run(t) {
  const { page, call, ext, check, shot, until, sleep } = t;
  const h = sessionList.create({ page, call, until, sleep });
  const coreHas = await call(`const e = vscode.extensions.getExtension(${JSON.stringify(CORE)}); const a = e && e.exports && e.exports.agentPlus;
    return !!a && Array.isArray(a.features) && a.features.includes("temporary");`).catch(() => false);
  if (!coreHas) { console.log('  note  this Agent Plus keeps no temporary conversations: nothing to check'); return; }
  const isTemporary = (id) => call(`return vscode.extensions.getExtension(${JSON.stringify(CORE)}).exports.agentPlus.isTemporary("opencode-plus", arg);`, id);
  const labelOf = (id) => call(`const t = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((x) => x.input instanceof vscode.TabInputCustom && x.input.uri.path.split("/")[1] === arg);
    return t ? t.label : null;`, id);
  const toast = (text) => page.locator('.notifications-toasts .notification-toast', { hasText: text }).first();
  const opencodeHas = async (id) => ((await ext('return api.test.sessions();')) || []).some((s) => s.id === id);
  let id = '';
  try {
    await call('await vscode.commands.executeCommand("notifications.clearAll"); return true;').catch(() => {});
    check(!!await h.show(), "Agent Plus's session list opens");
    if (!h.sl) return;
    const features = await until(async () => { const f = await ext('return api.test.source.features;'); return Array.isArray(f) && f.includes('temporary') ? f : null; }, 15000);
    check(!!features, "the source lists 'temporary', which this Agent Plus has", features || await ext('return api.test.source.features;'));

    // T1. The New bar's hourglass, then New in tab, starts a temporary conversation in a tab; the hourglass lets go.
    const temp = h.sl.locator('.sl-new-temp');
    const pressed = () => temp.getAttribute('aria-pressed').catch(() => null);
    const usable = await until(() => temp.evaluate((b) => !b.disabled).catch(() => false), 15000);
    check(usable, "the New bar's hourglass can be turned on with OpenCode Agent Plus picked");
    await temp.click();
    check(await until(async () => (await pressed()) === 'true', 5000), 'the hourglass stays pressed until a conversation is started', await pressed());
    const was = await h.frontId();
    await h.sl.locator('.sl-new-half[data-where="tab"]').click();
    id = (await until(async () => { const f = await h.frontId(); return f && f !== was && /^ses_/.test(f) ? f : null; }, 30000)) || '';
    check(!!id, 'New in tab opens the temporary conversation in an editor tab', id);
    if (!id) return;
    check(await until(async () => (await pressed()) === 'false', 5000), 'the hourglass lets go once the conversation has started', await pressed());
    check(await until(() => isTemporary(id), 10000), 'Agent Plus has it as temporary, from the id the create action answered with');

    // T2. With a message and a title it would be listed, were it not temporary: the source lists it, the list does not.
    await ext('return api.test.send(arg[0], arg[1]);', [id, 'Say: a question for a moment']);
    const replied = await until(async () => { const s = await ext('return api.test.snapshot(arg);', id); return s && s.activity === 'stopped' && s.lastReplyAt ? s : null; }, 30000);
    check(!!replied, 'the temporary conversation answers like any other');
    const renamed = await ext('return api.test.source.runSessionAction("rename", [arg[0]], { title: arg[1] });', [id, TITLE]);
    check(renamed && renamed.results && renamed.results[0].outcome === 'done', 'it is renamed', renamed);
    const label = await until(async () => { const l = await labelOf(id); return l === `${HOURGLASS} ${TITLE}` ? l : null; }, 15000);
    check(!!label, `its tab is titled "${HOURGLASS} ${TITLE}": the hourglass, a space, then its title`, await labelOf(id));
    const rows = replied ? (await ext('return api.test.source.listSessions({ folders: [arg] });', replied.cwd)).sessions || [] : [];
    check(rows.some((r) => r.sessionId === id && r.title === TITLE), 'the source lists it as before, under its title without the hourglass', rows.map((r) => [r.sessionId, r.title]));
    await sleep(2500);
    const shown = await h.rows();
    check(!shown.some((r) => r.id === id), "Agent Plus's session list leaves it out", shown.map((r) => [r.id, r.title, r.section]));
    const reply = await ext('return api.test.replyFile(arg);', id);
    check(!!reply && fs.existsSync(reply), 'the latest reply file is written beside its plan', reply);
    await h.away();
    await shot('16-temporary', { features: ['temporary conversation'],
      expect: `An editor tab titled "${HOURGLASS} ${TITLE}" is in front, its page showing the message "Say: a question for a moment" and the reply. In the side bar Agent Plus's session list has no row titled "${TITLE}" (with no other conversation that has a message, it says "No conversations yet"); the hourglass button at the right end of its New bar, after New in tab and New in sidebar, is not pressed.` });

    // T3. Closed: a notification says it is deleted in 10 minutes, with Keep and Delete Now.
    await h.close(id);
    const closedText = `Temporary conversation "${TITLE}" was closed`;
    const told = await until(() => toast(closedText).isVisible().catch(() => false), 30000);
    const buttons = told ? (await toast(closedText).locator('.monaco-button').allTextContents()).map((b) => b.trim()) : [];
    const text = told ? (await toast(closedText).textContent()).trim() : '';
    check(told && /It is deleted in 10 minutes/.test(text) && buttons.includes('Keep') && buttons.includes('Delete Now'),
      'closing its tab brings a notification that it is deleted in 10 minutes, with Keep and Delete Now', { text, buttons });
    check(await opencodeHas(id), 'until then OpenCode still has it');
    await shot('16b-temporary-closed', { features: ['temporary conversation'],
      expect: `At the bottom right a notification reads "Temporary conversation "${TITLE}" was closed. It is deleted in 10 minutes.", after the time in square brackets, with Keep and Delete Now buttons. The "${HOURGLASS} ${TITLE}" tab is gone, and the session list in the side bar has no row for it.` });

    // T4. Delete Now: OpenCode no longer has it, nor this extension its files, nor Agent Plus its record.
    if (told) {
      await toast(closedText).locator('.monaco-button', { hasText: 'Delete Now' }).first().click();
      const gone = await until(async () => !(await opencodeHas(id)), 30000);
      check(gone, 'after Delete Now OpenCode no longer has the conversation');
      check(!!reply && !fs.existsSync(reply), "this extension's files for it, such as its latest reply, are deleted", reply);
      check(await until(async () => !(await isTemporary(id)), 10000), 'and Agent Plus has no record of it as temporary');
      if (gone) id = '';
    }
  } finally {
    if (id) {
      await h.close(id);
      await ext('return api.test.source.runSessionAction("delete", [arg], {});', id).catch(() => {});
    }
    await call('await vscode.commands.executeCommand("notifications.clearAll"); return true;').catch(() => {});
  }
}

module.exports = { run };
