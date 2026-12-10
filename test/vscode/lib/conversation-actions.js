// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Agent Plus's closeConversation() and resumeConversation() with this extension's source (Agent Plus docs/protocol.md,
 * "Closing and reopening a conversation for another extension"), called through Agent Plus's interface as a Claude Code
 * Plus window calls them for a supervisor's --close and --resume of an OpenCode Agent Plus conversation, on the fake
 * backend. An idle conversation's tab is closed and the conversation stays in the session list with the stripe of one
 * closed here. A conversation running a turn is not closed until the call is confirmed. The first is then reopened with a
 * message, which it answers.
 */
const sessionList = require('./session-list');

const SOURCE = 'opencode-plus';
const SCHEME = 'opencodeagentplus-session:';
const EDITOR = '#workbench\\.parts\\.editor';
const SIDEBAR = '#workbench\\.parts\\.sidebar';
const CORE = 'const e = vscode.extensions.getExtension("xnervwang.agent-plus"); const ap = (e.isActive ? e.exports : await e.activate()).agentPlus;';
const T = { idle: 'Closed while idle', busy: 'Closed while working' };
/* The fake backend answers a message by its whole text, so the message is a single line. */
const WORDS = 'Reply with only the word reopened.';
const BUSY = 'Use the shell tool to run the command "sleep 600" in the foreground.';

/* t: { page, call, ext, check, shot, until, sleep, frameWith, chatUris, front } */
async function run(t) {
  const { page, call, ext, check, shot, until, sleep, frameWith, chatUris, front } = t;
  const core = await call(`${CORE} return { features: ap.features, version: ap.version };`);
  check(!!core && core.features.includes('closeConversation') && core.features.includes('resumeConversation'),
    "Agent Plus lists the 'closeConversation' and 'resumeConversation' features", core);
  if (!core || !core.features.includes('closeConversation')) return;
  const actions = await ext('return api.test.source.sessionActions;');
  check(!!actions && actions.close === true, "this extension's session list source offers close", actions);
  const api = (name, arg) => call(`${CORE} return ap.${name}(arg);`, arg, 60000);
  const inFront = () => call('const t = vscode.window.tabGroups.activeTabGroup.activeTab; return t && t.input instanceof vscode.TabInputCustom ? t.input.uri.path.split("/")[1] : "";');
  const shown = async (id) => (await chatUris()).includes(`${SCHEME}/${id}`);
  const snapshot = (id) => ext('return api.test.snapshot(arg);', id);
  const idleFrame = (f) => until(() => f.evaluate(() => document.body.dataset.status === 'idle' || null), 30000);

  // A1. Two conversations in tabs, each with a message.
  const fresh = async (title) => {
    await call('await vscode.commands.executeCommand("workbench.action.editorLayoutSingle"); await vscode.commands.executeCommand("notifications.clearAll"); return vscode.commands.executeCommand("opencodeAgentPlus.newConversation");').catch(() => {});
    await sleep(1500);
    const f = await frameWith(page, '#input', 30000);
    const id = f ? await until(async () => (await inFront()) || null, 10000) : '';
    if (!f || !id) return '';
    await f.fill('#input', 'Reply with only the word ready.');
    await f.press('#input', 'Enter');
    await idleFrame(f);
    await ext('return api.test.rename(arg.id, arg.title);', { id, title });
    return id;
  };
  const A = await fresh(T.idle);
  const B = await fresh(T.busy);
  check(!!A && !!B && A !== B && await shown(A) && await shown(B), 'two conversations are open in tabs', { A, B, tabs: await chatUris() });
  if (!A || !B) return;
  const folder = ((await snapshot(A)) || {}).cwd || '';

  // A2. The idle one is closed: its tab goes, the conversation stays.
  const idle = await api('closeConversation', { sourceId: SOURCE, sessionId: A, confirmed: false });
  check(!!idle && idle.outcome === 'closed' && idle.reason === '', 'closeConversation() closes the conversation at rest', idle);
  check(!!await until(async () => (!(await shown(A)) && !(await snapshot(A))) || null, 10000) && await shown(B),
    'its tab is gone and this window let go of it; the other tab stays', { tabs: await chatUris(), snapshot: await snapshot(A) });
  const rows = folder ? ((await ext('return api.test.source.listSessions({ folders: [arg] });', folder)) || {}).sessions || [] : [];
  check(rows.some((r) => r.sessionId === A), 'the source still lists it, so it can be opened again', rows.map((r) => [r.sessionId, r.title]));

  // A3. The busy one is not closed without confirmed, and is with it.
  await ext('return api.test.send(arg.id, arg.text);', { id: B, text: BUSY });
  const working = await until(async () => { const s = await snapshot(B); return s && s.activity === 'working' ? s : null; }, 20000);
  check(!!working, 'the second conversation is running a turn', await snapshot(B));
  const busy = await api('closeConversation', { sourceId: SOURCE, sessionId: B, confirmed: false });
  check(!!busy && busy.outcome === 'busy' && busy.reason === 'it is working' && await shown(B),
    'without confirmed a conversation running a turn is not closed, and the reason says it is working', busy);
  const forced = await api('closeConversation', { sourceId: SOURCE, sessionId: B, confirmed: true });
  check(!!forced && forced.outcome === 'closed', 'with confirmed it is closed', forced);
  check(!!await until(async () => (!(await shown(B)) && !(await snapshot(B))) || null, 10000),
    'its tab is gone and its turn stopped with it', { tabs: await chatUris(), snapshot: await snapshot(B) });
  const again = await api('closeConversation', { sourceId: SOURCE, sessionId: B, confirmed: false });
  check(!!again && again.outcome === 'notShown', 'closing it again finds no window that shows it', again);

  const sl = sessionList.create({ page, call, until, sleep });
  check(!!await sl.show(), "Agent Plus's session list opens");
  const listed = await sl.wait((r) => [A, B].every((id) => { const x = sl.find(r, id, 'ungrouped'); return x && x.stripe === 'closed'; }), 20000);
  check(!!listed, 'the session list has both, with the grey stripe of a conversation closed in this window', (listed || await sl.rows().catch(() => [])).filter((r) => r.id === A || r.id === B));
  await sl.away();
  await shot('ca1-closed-by-agent-plus', { part: SIDEBAR, features: ['conversation actions', 'close'],
    expect: `The side bar shows Agent Plus's session list. Its rows include "${T.idle}" and "${T.busy}", each with the thin grey stripe at its left edge that marks a conversation closed in this window; they are also under RECENTLY CLOSED if that section is shown. Rows from earlier steps may be listed too. No error and no notice.` });

  // A4. The first is reopened with a message.
  const resumed = await api('resumeConversation', { sourceId: SOURCE, sessionId: A, text: WORDS, title: T.idle, cwd: folder });
  check(!!resumed && resumed.outcome === 'submitted' && resumed.opened === true, 'resumeConversation() opens it in a tab here and sends it the message', resumed);
  check(!!await until(() => shown(A), 15000), 'its tab is back', await chatUris());
  await front(`${SCHEME}/${A}`);
  await until(async () => ((await inFront()) === A ? true : null), 10000);
  const f = await frameWith(page, '#input', 20000);
  const got = f ? await until(() => f.evaluate((w) => {
    const asked = [...document.querySelectorAll('#log .msg.user .bubble')].some((b) => b.textContent === w);
    const replies = [...document.querySelectorAll('#log .msg.reply')].map((r) => r.textContent);
    return asked && replies.some((r) => /reopened/.test(r)) && document.body.dataset.status === 'idle' ? { asked, replies } : null;
  }, WORDS).catch(() => null), 30000) : null;
  check(!!got, 'the message is in the conversation as the user\'s, and the conversation answers it', got);
  /* Agent Plus counts a reply as seen once its tab has been in front for a moment, and the row then reads it back. */
  const unread = () => sl.sl.evaluate((key) => {
    const r = document.querySelector(`.sl-section:not([data-key="closed"]) .sl-row[data-key='${key}']`);
    return r ? !!r.querySelector('.sl-unread') : null;
  }, JSON.stringify([SOURCE, A])).catch(() => null);
  check(!!await until(async () => ((await unread()) === false ? true : null), 15000),
    'with its tab in front, its session list row stops marking the reply as unread', await unread());
  const twice = await api('resumeConversation', { sourceId: SOURCE, sessionId: A, text: WORDS });
  check(!!twice && twice.outcome === 'alreadyOpen' && twice.opened === false, 'resuming it again finds it open and sends nothing', twice);
  await page.mouse.move(2, 450);
  await shot('ca2-resumed-by-agent-plus', { part: EDITOR, features: ['conversation actions', 'resume'],
    expect: `The "${T.idle}" chat tab in front. Its page shows "Reply with only the word ready." and the reply "ready", then "${WORDS}" in the same kind of box as the user's other message and the reply "reopened". No tab is titled "${T.busy}". Tabs left from earlier steps may be beside it. No error notice.` });
  await sl.close(A);
}

module.exports = { run };
