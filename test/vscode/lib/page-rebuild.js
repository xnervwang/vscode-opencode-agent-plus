// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A chat page whose script does not arrive (src/ui/page-rebuild.js), for test/vscode/run.js after its other steps. The
 * installed extension's media/chat.js is moved away while a new conversation opens, so the page's request for it
 * fails, as one does for a page made while the webview service worker is being installed again. With the file put
 * back as soon as the page reports it, the page built 2 s later works: it shows the model and answers a message. Kept
 * away, the page is built again twice, the log says it was left as it is, and no third build comes once the file is
 * back.
 */
const fs = require('fs');
const path = require('path');

const PREFIX = 'xnervwang.opencode-agent-plus-';
const GAVE_UP = /the chat page of (ses_\w+) still did not get chat\.js after being built again 2 times; left as it is/;

/* The text of every .log file under `dir`. */
function logText(dir) {
  let out = '';
  const walk = (d) => {
    let names = [];
    try { names = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
    for (const n of names) {
      const f = path.join(d, n.name);
      if (n.isDirectory()) walk(f);
      else if (n.name.endsWith('.log')) { try { out += fs.readFileSync(f, 'utf8'); } catch (_) { /* being written */ } }
    }
  };
  walk(dir);
  return out;
}

/* t: { page, call, ext, check, shot, until, sleep, exts, logs } */
async function run(t) {
  const { page, call, ext, check, shot, until, sleep, exts, logs } = t;
  const dir = fs.readdirSync(exts).find((n) => n.startsWith(PREFIX));
  if (!check(!!dir, "this extension's installed folder is found", fs.readdirSync(exts))) return;
  const file = path.join(exts, dir, 'media', 'chat.js');
  const away = `${file}.away`;
  let isAway = false;
  const takeAway = () => { fs.renameSync(file, away); isAway = true; };
  const putBack = () => { if (!isAway) return; fs.renameSync(away, file); isAway = false; };

  const builds = async (id) => ((await ext('return api.test.pageBuilds();')) || []).find((b) => b.id === id) || null;
  const frontId = () => call(`const t = vscode.window.tabGroups.activeTabGroup.activeTab;
    return t && t.input instanceof vscode.TabInputCustom && t.input.viewType === "opencodeAgentPlus.chat" ? t.input.uri.path.split("/")[1] : null;`);
  /* Opens a new conversation; its pages are the frames that were not there before. */
  let before = new Set();
  const openNew = async () => {
    const was = await frontId();
    before = new Set(page.frames());
    await call('return vscode.commands.executeCommand("opencodeAgentPlus.newConversation");');
    return until(async () => { const f = await frontId(); return f && f !== was && /^ses_/.test(f) ? f : null; }, 30000);
  };
  const closeTab = (id) => call(`const t = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((x) => x.input instanceof vscode.TabInputCustom && x.input.uri.path.split("/")[1] === arg);
    if (t) await vscode.window.tabGroups.close(t); return true;`, id);
  /* The new conversation's chat page as it is now: whether media/chat.js ran in it, and what its model pill says. A page
     built again is a frame of its own, and the one it replaced is detached. */
  const pageNow = async () => {
    for (const f of page.frames().reverse()) {
      if (before.has(f) || f.isDetached()) continue;
      const s = await f.evaluate(() => (document.getElementById('input') ? {
        ran: typeof window.ChatPage === 'object' && !!window.ChatPage, model: (document.getElementById('model') || {}).textContent || '' } : null)).catch(() => null);
      if (s) return { ...s, frame: f };
    }
    return null;
  };

  await call('await vscode.commands.executeCommand("notifications.clearAll"); return true;').catch(() => {});
  let id = '';
  let id2 = '';
  try {
    // B1. With the script missing, the new page reports it; put back at once, the page built 2 s later works.
    takeAway();
    id = (await openNew()) || '';
    if (!check(!!id, 'a new conversation opens in a tab while the page script is missing', id)) return;
    const reported = await until(async () => { const b = await builds(id); return b && b.reports >= 1 ? b : null; }, 30000, 100);
    check(!!reported, 'the page tells the extension that its script did not arrive', await builds(id));
    const bare = await pageNow();
    /* Back before the build 2 s after the report, which then finds it. */
    putBack();
    check(!!bare && !bare.ran, 'the page has its HTML but media/chat.js did not run in it', bare && { ran: bare.ran, model: bare.model });
    if (bare) {
      await shot('rb1-script-missing', { features: ['page whose script did not arrive'],
        expect: 'A chat tab whose page has its layout but no working script: the empty page\'s mark and hint in the middle, the message box at the bottom, and the model pill still reading "Loading models…".',
        part: '#workbench\\.parts\\.editor', settle: 0 });
    }
    const up = await until(async () => { const s = await pageNow(); return s && s.ran && s.model && !/Loading models/.test(s.model) ? s : null; }, 30000, 300);
    check(!!up, 'with the file back, the page built again runs its script and shows the model', up && { model: up.model });
    const once = await builds(id);
    check(!!once && once.built === 1 && !once.gaveUp, 'it was built again once', once);
    if (up) {
      await up.frame.fill('#input', 'Say: built again and answering');
      await up.frame.press('#input', 'Enter');
      const answered = await until(() => up.frame.evaluate(() => (document.querySelector('#log').textContent.split('built again and answering').length > 2 ? true : null)), 30000);
      check(!!answered, 'the page built again sends a message and shows the reply');
      await shot('rb2-built-again', { features: ['page built again'],
        expect: 'The same chat tab, now working: the user message "Say: built again and answering" and the reply "built again and answering" in the log, and the model pill showing the model.',
        part: '#workbench\\.parts\\.editor' });
    }
    await closeTab(id);

    // B2. Kept missing, the page is built again 2 s and then 10 s after its reports, and left as it is after that.
    takeAway();
    id2 = (await openNew()) || '';
    if (!check(!!id2, 'a second new conversation opens with the page script missing', id2)) return;
    const seen = {};
    const gaveUp = await until(async () => {
      const b = await builds(id2);
      if (b && b.reports && !seen.r1) seen.r1 = Date.now();
      if (b && b.built >= 1 && !seen.b1) seen.b1 = Date.now();
      if (b && b.built >= 2 && !seen.b2) seen.b2 = Date.now();
      return b && b.gaveUp ? b : null;
    }, 40000, 100);
    check(!!gaveUp && gaveUp.built === 2, 'kept missing, the page is built again twice and then left as it is', gaveUp || await builds(id2));
    const firstGap = seen.b1 - seen.r1;
    const secondGap = seen.b2 - seen.b1;
    check(firstGap >= 1500 && firstGap <= 5000 && secondGap >= 9500 && secondGap <= 14000,
      'the first build comes about 2 s after the first report, the second about 10 s after the first build', { firstGap, secondGap });
    putBack();
    await sleep(12000);
    const after = await builds(id2);
    const still = await pageNow();
    check(!!after && after.built === 2 && !!still && !still.ran, 'with the file back afterwards, no third build comes and the page stays as it was', { builds: after, ran: still && still.ran });
    const line = await until(() => { const m = GAVE_UP.exec(logText(logs)); return m && m[1] === id2 ? m[0] : null; }, 10000);
    check(!!line, "the extension's log has a line saying the page was left as it is", line);
    await shot('rb3-left-as-is', { features: ['page left as it is'],
      expect: 'A chat tab whose page never got its script, left as it is after two builds: the layout without a conversation, and the model pill reading "Loading models…".',
      part: '#workbench\\.parts\\.editor' });
  } finally {
    putBack();
    for (const x of [id, id2]) if (x) await closeTab(x).catch(() => {});
  }
}

module.exports = { run, logText };
