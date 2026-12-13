// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Messages between conversations through Agent Plus, on the fake backend. Two of this extension's conversations are
 * open, "Parser fix" and "Fix CI", and stand-ins for Claude Code Plus's and Codex Plus's sources are registered as the
 * protocol describes them. The Claude Code one has its SendMessage channel as well as Agent Plus's, and two
 * conversations: "Release work", with a red title colour in Agent Plus's session list, and "Fleet lead", which
 * supervises this extension's conversations. The Codex one has only Agent Plus's channel and a conversation,
 * "Docs pass", with no colour.
 *
 * Parser fix sends Fix CI a message with the plugin's message_conversation tool: the fake backend plays the call and
 * runs the plugin's own message-tool.py, and Agent Plus confirms the call with this extension before it delivers. Then
 * each stand-in sends Fix CI one by writing a request into Agent Plus's request folder, the way the shared messaging.py
 * does. Fix CI's page draws each as a message from its sender, not the user's: a grey row with a bar in the sender's
 * title colour (grey with none, purple for its supervisor) and a label whose title opens the sender's conversation. The
 * pictures are taken in English and Chinese, in the dark and the light theme. The turns these messages start are not
 * the user's, and lastUserAt stays at the user's own last message. With opencodeAgentPlus.opencode.askPermissions off,
 * tools run without asking, so the next message only goes into the message box. One that comes during a turn waits in
 * the queue under its sender's name, and scrolled past, a message's copy pinned over the log has its sender's bar.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SCHEME = 'opencodeagentplus-session:';
const EDITOR = '#workbench\\.parts\\.editor';
const CC = '7a1d0c2e-1111-4a8b-9c41-2a6d8e0f1b01';
const LEAD = '7a1d0c2e-2222-4a8b-9c41-2a6d8e0f1b02';
const CX = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61';
const LIGHT = 'Default Light Modern';
const DARK = 'Default Dark Modern';
const BADGE = 'supervisorBadgeLanguage';

/* Registers the two stand-ins in the extension host and keeps their registrations in globalThis. */
const STAND_INS = `
  const e = vscode.extensions.getExtension('xnervwang.agent-plus');
  const core = (e.isActive ? e.exports : await e.activate()).agentPlus;
  const g = globalThis.__opencodeAgentPlusMessageStandIns = { got: [], regs: [] };
  const changed = new vscode.EventEmitter();
  const make = (id, label, list, more) => {
    const r = core.registerSource(Object.assign({
      protocol: 1, id, label, features: ['messages'].concat(more.features || []),
      planDir: () => arg.dir, planPath: () => null, sessionForTab: () => null,
      onDidFocus: new vscode.EventEmitter().event, onDidChangeConversations: new vscode.EventEmitter().event,
      listConversations: async () => list.map((c) => ({ sessionId: c.sessionId, title: c.title, cwd: arg.folder, state: 'idle', activity: 'stopped', running: true, lastActiveAt: Date.now() })),
      messaging: { generic: true, channels: more.channels || [], addressOf: (ch, sid) => 'name-' + sid.slice(0, 4), instructionFor: (ch, a) => 'Send it with SendMessage to "' + a + '".' },
      madeRequest: async () => true,
      canDeliver: (sid) => list.some((c) => c.sessionId === sid),
      deliverAnswer: async (sid, text) => { g.got.push({ id, sid, text }); return { outcome: 'submitted' }; },
    }, more.extra || {}));
    g.regs.push(r.registration);
    return { accepted: r.accepted, code: r.code || '', reason: r.reason || '' };
  };
  const lead = { sourceId: 'claude-code', sessionId: arg.lead, title: 'Fleet lead', lead: true, open: true };
  const cc = make('claude-code', 'Claude Code (stand-in)', [{ sessionId: arg.cc, title: 'Release work' }, { sessionId: arg.lead, title: 'Fleet lead' }],
    { channels: [{ id: 'claude-code-send-message', send: true, receive: true, reach: 'machine' }], features: ['stewards', 'stewardList'],
      extra: { stewardOf: (src) => (/^opencode(-plus)?$/.test(src) ? lead : null), stewardsOf: (src) => (/^opencode(-plus)?$/.test(src) ? [lead] : []), onDidChangeStewards: changed.event } });
  const codex = make('codex', 'Codex (stand-in)', [{ sessionId: arg.cx, title: 'Docs pass' }], {});
  changed.fire();
  return { cc, codex, features: core.features };`;
const DISPOSE = 'const g = globalThis.__opencodeAgentPlusMessageStandIns; if (g) for (const r of g.regs) { try { if (r) r.dispose(); } catch (_) {} } return true;';

/* t: { page, call, ext, check, shot, until, sleep, frameWith, front, folder } */
async function run(t) {
  const { page, call, ext, check, shot, until, sleep, frameWith, front } = t;
  const setting = (section, key, value) => call('await vscode.workspace.getConfiguration(arg.section).update(arg.key, arg.value, vscode.ConfigurationTarget.Global); return true;', { section, key, value });
  const theme = (name) => setting('', 'workbench.colorTheme', name);
  const inFront = () => call('const t = vscode.window.tabGroups.activeTabGroup.activeTab; return t && t.input instanceof vscode.TabInputCustom ? t.input.uri.path.split("/")[1] : "";');
  const picture = async (name, opts) => { await page.mouse.move(2, 450); await shot(name, { part: EDITOR, ...opts }); };
  const listed = async (id) => ((await ext('return api.test.source.listConversations();')) || []).find((c) => c.sessionId === id) || null;

  const core = await call('const e = vscode.extensions.getExtension("xnervwang.agent-plus"); const ap = (e.isActive ? e.exports : await e.activate()).agentPlus; return { features: ap.features, version: ap.version };');
  const source = await ext('const s = api.test.source; return { features: s.features, messaging: s.messaging, made: typeof s.madeRequest };');
  /* The id the extension registered its conversations under (src/host/source-id.js); keys the core writes use it. */
  const OC = (await ext('return api.test.source.id;')) || 'opencode-plus';
  check(!!core && core.features.includes('messages'), "Agent Plus lists 'messages' among its features", core);
  check(!!source && source.features.includes('messages') && source.messaging.generic === true && source.messaging.channels.length === 0 && source.made === 'function',
    "this extension's source uses only Agent Plus's channel and confirms requests with madeRequest", source);
  if (!core || !core.features.includes('messages')) return;
  const home = await call('return process.env.AGENT_WORK_PLAN_HOME || require("path").join(require("os").homedir(), ".agent-work-plan");');
  const mail = path.join(home, 'messages');

  // M1. The stand-ins, and Release work's title colour in Agent Plus's session list.
  const reg = await call(STAND_INS, { dir: path.join(home, 'stand-in-plans'), folder: t.folder, cc: CC, lead: LEAD, cx: CX });
  check(!!reg && reg.cc.accepted && reg.codex.accepted, 'the stand-ins for Claude Code Plus and Codex Plus are registered', reg);
  const store = path.join(home, 'session-list');
  fs.mkdirSync(store, { recursive: true });
  const colours = path.join(store, 'f0e1d2c3b4a59687.json');
  fs.writeFileSync(colours, JSON.stringify({ format: 1, label: '', groups: {}, imported: {}, sweepAt: 0, s: { [JSON.stringify(['claude-code', CC])]: { c: ['red', Date.now()] } } }));

  // M2. The two conversations, named.
  const fresh = async (title) => {
    await call('await vscode.commands.executeCommand("workbench.action.editorLayoutSingle"); await vscode.commands.executeCommand("notifications.clearAll"); return vscode.commands.executeCommand("opencodeAgentPlus.newConversation");').catch(() => {});
    await sleep(1500);
    const f = await frameWith(page, '#input', 30000);
    const id = f ? await until(async () => (await inFront()) || null, 10000) : '';
    if (!f || !id) return { f, id };
    await say(f, 'Reply with only the word ready.');
    await ext('return api.test.rename(arg.id, arg.title);', { id, title });
    await until(async () => ((await listed(id)) || {}).title === title || null, 10000);
    return { f, id };
  };
  const idle = (f) => until(() => f.evaluate(() => document.body.dataset.status === 'idle' || null), 30000);
  const say = async (f, text) => {
    await f.fill('#input', text);
    await f.press('#input', 'Enter');
    await until(() => f.evaluate((w) => [...document.querySelectorAll('#log .msg.user .bubble')].some((b) => b.textContent === w) || null, text), 15000);
    return idle(f);
  };
  const sender = await fresh('Parser fix');
  const receiver = await fresh('Fix CI');
  check(!!sender.id && !!receiver.id && sender.id !== receiver.id, 'two conversations open, named Parser fix and Fix CI', { sender: sender.id, receiver: receiver.id });
  if (!sender.id || !receiver.id) { await call(DISPOSE); return; }
  const X = sender.id, Y = receiver.id;
  const own = await listed(Y);
  const userAt = own && own.lastUserAt;

  /* What Fix CI's page shows of each message from another conversation. */
  const frameOf = async (id) => { await front(`${SCHEME}/${id}`); await until(async () => ((await inFront()) === id ? true : null), 10000); return frameWith(page, '#input', 10000); };
  const look = (f) => f.evaluate(() => {
    const probe = (css) => { const d = document.createElement('div'); d.style.cssText = `color: ${css}; position: absolute; width: 0; height: 0;`; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; };
    const rows = [...document.querySelectorAll('#log .msg.user.peer')].map((m) => {
      const box = m.querySelector('.user-box'), name = m.querySelector('a.peer-name'), from = m.querySelector('.peer-from');
      return { label: from ? from.textContent : '', lang: from ? from.lang : '', source: name ? name.dataset.source : '', session: name ? name.dataset.session : '',
        body: m.querySelector('.bubble').textContent, bar: getComputedStyle(box).borderLeftColor, barWidth: getComputedStyle(box).borderLeftWidth,
        fill: getComputedStyle(box).backgroundColor, sup: m.classList.contains('peer-sup'), timeFirst: m.querySelector('.meta').firstElementChild === m.querySelector('.time') };
    });
    return { rows, grey: probe('var(--vscode-descriptionForeground)'), red: probe('var(--vscode-charts-red)'), status: document.body.dataset.status,
      input: document.getElementById('input').value, line: document.getElementById('log').textContent.includes('not from the user:'),
      light: document.body.classList.contains('vscode-light') };
  });
  /* Writes a request from a stand-in's conversation the way messaging.py does; resolves to Agent Plus's answer. */
  const request = async (fromSource, fromSession, text) => {
    const at = Date.now();
    const key = at.toString(16) + crypto.randomBytes(6).toString('hex');
    fs.mkdirSync(mail, { recursive: true });
    fs.writeFileSync(path.join(mail, `${key}.json.tmp`), JSON.stringify({ format: 1, key, kind: 'send', from: { sourceId: fromSource, sessionId: fromSession }, to: `opencode-plus:${Y}`, text, at, via: 'command' }));
    fs.renameSync(path.join(mail, `${key}.json.tmp`), path.join(mail, `${key}.json`));
    const answer = path.join(mail, `${key}.result.json`);
    const got = await until(() => { try { return JSON.parse(fs.readFileSync(answer, 'utf8')); } catch (_) { return null; } }, 60000, 200);
    try { fs.unlinkSync(answer); } catch (_) { /* gone */ }
    return got;
  };
  const rowsSettle = (f, n, more = () => true) => until(async () => { const l = await look(f); return l.rows.length >= n && l.status === 'idle' && more(l) ? l : null; }, 30000);

  // M3. OpenCode to OpenCode, with the plugin's tool.
  let xf = await frameOf(X);
  const ask = `Use the message_conversation tool to send opencode-plus:${Y} this message: Please rebase onto main before the review.`;
  await xf.fill('#input', ask);
  await xf.press('#input', 'Enter');
  await idle(xf);
  const said = await until(() => xf.evaluate(() => { const r = [...document.querySelectorAll('#log .msg.reply')].pop(); return r && /Sent\.|not sent/.test(r.textContent) ? r.textContent : null; }), 70000);
  const result = await until(() => {
    let db = null;
    try { db = JSON.parse(fs.readFileSync(path.join(t.home, 'fake-backend.json'), 'utf8')); } catch (_) { return null; }
    const ev = ((db.sessions[X] || {}).events || []).filter((e) => e.type === 'toolResult' && /^(Sent|Not sent|Unclear)/.test(e.content || '')).pop();
    return ev ? ev.content : null;
  }, 70000);
  check(!!result && result.startsWith(`Sent: "Fix CI" (${OC}:${Y}) has the message. That is message 1 of the 5 the two conversations may send in a row`),
    'Parser fix\'s message_conversation call is confirmed with this extension and delivered on Agent Plus\'s channel, and the tool says it was sent', { result, said });
  let yf = await frameOf(Y);
  let l = yf ? await rowsSettle(yf, 1) : null;
  const r1 = l && l.rows[0];
  check(!!r1 && r1.label === 'Message from Parser fix' && r1.source === OC && r1.session === X && r1.body === 'Please rebase onto main before the review.'
    && !l.line && r1.timeFirst, "Fix CI shows Parser fix's message on a row of its own without the first line, with the time and then a label naming the sender", l);
  check(!!r1 && r1.bar === l.grey && Math.abs(parseFloat(r1.barWidth) - 3) < 0.5 && r1.fill === 'rgba(128, 128, 128, 0.12)' && !r1.sup,
    'with no title colour the bar is a 3 pixel line (as the system rounds it) in the grey of description text, and the row has a grey fill', r1 && { bar: r1.bar, grey: l.grey, width: r1.barWidth, fill: r1.fill });
  const afterOne = await listed(Y);
  check(!!afterOne && afterOne.lastTurnByUser === false && afterOne.lastUserAt === userAt,
    "the turn the message started is not the user's, and lastUserAt is still the user's own message", { afterOne, userAt });

  // M4. Claude Code, Codex and the supervisor to OpenCode.
  const fromCc = await request('claude-code', CC, 'The release notes are ready for review.');
  const fromCx = await request('codex', CX, 'The docs build passes with the new flag.');
  const fromLead = await request('claude-code', LEAD, 'Hold the merge until the nightly run is green.');
  check([fromCc, fromCx, fromLead].every((r) => r && r.outcome === 'submitted' && r.count === 1 && r.max === 5),
    'each stand-in\'s message is delivered on Agent Plus\'s channel, the first of its pair', { fromCc, fromCx, fromLead });
  l = await until(async () => { const x = await look(yf); return x.rows.length >= 4 && x.status === 'idle' && x.rows[1].bar === x.red && x.rows[3].sup ? x : null; }, 30000) || await look(yf);
  const [, rc, rx, rl] = l.rows;
  check(!!rc && rc.label === 'Message from Release work' && rc.source === 'claude-code' && rc.session === CC && rc.bar === l.red,
    "Release work's message has its label and a bar in its red title colour from Agent Plus's session list", rc && { label: rc.label, bar: rc.bar, red: l.red });
  check(!!rx && rx.label === 'Message from Docs pass' && rx.source === 'codex' && rx.session === CX && rx.bar === l.grey,
    "Docs pass's message, from Codex, has its label and a grey bar", rx && { label: rx.label, bar: rx.bar });
  check(!!rl && rl.sup && rl.label === 'Message from supervisor Fleet lead · not from you' && rl.bar === 'rgb(192, 132, 252)',
    "the supervisor's message has the purple bar and a label ending in 'not from you'", rl && { label: rl.label, bar: rl.bar });
  const afterAll = await listed(Y);
  check(!!afterAll && afterAll.lastTurnByUser === false && afterAll.lastUserAt === userAt, 'none of them counts as the user\'s', { afterAll, userAt });
  await yf.evaluate(() => { const l2 = document.getElementById('log'); l2.scrollTop = l2.scrollHeight; });
  await picture('mc1-messages-english-dark', { features: ['messages between conversations', 'message from another conversation'],
    expect: 'The Fix CI chat tab. Near the top, the user\'s own "Reply with only the word ready." in a box with a blue bar and its reply "ready". Below it come four messages from other conversations, each on a row of its own with a faint grey background and a thin bar on its left, and the reply "Noted; on it." after each. First, with a grey bar, a small grey label "Message from Parser fix" after the time, "Parser fix" in the link colour, and the words "Please rebase onto main before the review."; then, with a red bar, "Message from Release work" and "The release notes are ready for review."; then, with a grey bar, "Message from Docs pass" and "The docs build passes with the new flag."; last, with a purple bar, "Message from supervisor Fleet lead · not from you" and "Hold the merge until the nightly run is green.". No line starting "Message from \\"" with a key in brackets shows anywhere.' });

  // M5. The labels in Chinese, then the light theme.
  await setting('opencodeAgentPlus', BADGE, 'chinese');
  const zh = await until(async () => { const x = await look(yf); return x.rows.length >= 4 && x.rows.every((r) => r.lang === 'zh-CN') ? x : null; }, 10000);
  check(!!zh && zh.rows[0].label === '来自 Parser fix 的消息' && zh.rows[1].label === '来自 Release work 的消息' && zh.rows[3].label === '主管 Fleet lead 发来的消息 · 不是你的话',
    'with the badge language set to chinese, every label is Chinese and the titles stay as they are', zh && zh.rows.map((r) => r.label));
  await picture('mc2-messages-chinese-dark', { features: ['message from another conversation', 'badge language'],
    expect: 'The same four messages in Fix CI, now labelled "来自 Parser fix 的消息", "来自 Release work 的消息", "来自 Docs pass 的消息" and "主管 Fleet lead 发来的消息 · 不是你的话", the conversation titles in the link colour. The words of the messages are unchanged.' });
  await setting('opencodeAgentPlus', BADGE, undefined);
  await theme(LIGHT);
  const light = await until(async () => { const x = await look(yf); return x.light && x.rows.length >= 4 && x.rows[3].bar === 'rgb(124, 58, 237)' ? x : null; }, 15000);
  check(!!light && light.rows.every((r) => r.fill === 'rgba(0, 0, 0, 0.05)') && light.rows[1].bar === light.red && light.rows[0].bar === light.grey,
    "in the light theme the fill is a fainter grey, the bars keep their colours and the supervisor's is a deeper purple", light && light.rows.map((r) => [r.bar, r.fill]));
  await picture('mc3-messages-light', { features: ['message from another conversation', 'light theme'],
    expect: 'The light theme: the four messages on a very faint grey background, their bars in the same colours except the last, a deeper purple, each label in the description colour of the theme (in Default Light Modern the same dark grey as the words) with the conversation title in the link colour, every word readable.' });
  await theme(DARK);
  await sleep(1000);

  // M6. The title opens the sender's conversation.
  await yf.evaluate(() => { const a = document.querySelector('#log .msg.user.peer a.peer-name'); if (a) a.click(); });
  const opened = await until(async () => ((await inFront()) === X ? true : null), 15000);
  check(!!opened, "a click on Parser fix in the label brings Parser fix's tab to the front", { front: await inFront(), X });

  // M7. Tools that run unasked: the message waits in the box.
  await setting('opencodeAgentPlus', 'opencode.askPermissions', false);
  yf = await frameOf(Y);
  const held = await request('claude-code', CC, 'Merge the branch now.');
  const box = await until(async () => { const x = await look(yf); return x.input ? x : null; }, 10000);
  check(!!held && held.outcome === 'drafted' && held.count === 2, 'with OpenCode\'s own rules, the message only goes into the message box and the answer says it was drafted', held);
  check(!!box && box.input === `Message from "Release work" (claude-code:${CC}), not from the user:\nMerge the branch now.` && box.rows.length === 4 && box.status === 'idle',
    'the box holds the message with its first line, and nothing was sent', box && { input: box.input, rows: box.rows.length, status: box.status });
  const waits = await until(async () => { const x = await listed(Y); return x && x.activity === 'waiting' && x.waitingFor && x.waitingFor.kind === 'heldMessage' ? x : null; }, 10000);
  check(!!waits && waits.state === 'prompt', 'Agent Plus lists Fix CI as waiting for the user while the message is held in its box', waits || await listed(Y));
  // Open Agent Plus's session list whatever steps ran before, so the picture shows Fix CI waiting there too.
  await call('await vscode.commands.executeCommand("workbench.view.extension.agentPlusSessions"); return true;').catch(() => {});
  const heldDot = await until(async () => {
    for (const f of page.frames()) {
      try {
        const d = await f.evaluate((key) => { const r = document.querySelector(`.sl-root .sl-section:not([data-key="closed"]) .sl-row[data-key='${key}']`); return r ? r.dataset.dot || '' : null; }, JSON.stringify([OC, Y]));
        if (d === 'red') return d;
      } catch (_) { /* not that frame */ }
    }
    return null;
  }, 15000);
  check(heldDot === 'red', "Agent Plus's session list shows a red dot on the Fix CI row", heldDot);
  await picture('mc4-message-held-in-box', { features: ['message from another conversation', 'tools run unasked', 'conversation waiting for you'],
    expect: 'Fix CI as before, scrolled up a little, and the message box at the bottom holding the message from Release work: its first line "Message from \\"Release work\\" (claude-code:7a1d0c2e-1111-4a8b-9c41-2a6d8e0f1b01), not from the user:", which may wrap onto a second line, then "Merge the branch now." on a line of its own. The send button is lit; no turn is running and no new message has been added to the log. In the whole window, the Fix CI tab\'s icon has a small red dot. Agent Plus\'s session list in the side bar shows the Fix CI row with a red dot and counts at least one under Needs you. The status bar says a conversation needs you.' });
  await call('await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup"); return true;').catch(() => {});
  const refused = await request('claude-code', CC, 'And tag it.');
  check(!!refused && refused.outcome === 'notReceived' && /message box already has text/.test(refused.reason || '') && refused.count === 2,
    'a second message while the box holds the first is refused with a reason and not counted', refused);
  await yf.press('#input', 'Enter');
  const sent = await rowsSettle(yf, 5);
  const r5 = sent && sent.rows[4];
  check(!!r5 && r5.label === 'Message from Release work' && r5.body === 'Merge the branch now.' && sent.input === '',
    'sent from the box with Enter, the message is shown with Release work as its sender', r5);
  const afterHeld = await until(async () => { const x = await listed(Y); return x && !(x.waitingFor && x.waitingFor.kind === 'heldMessage') ? x : null; }, 10000);
  check(!!afterHeld && afterHeld.lastUserAt === userAt, 'sending the held message ends the wait and leaves lastUserAt as it was', { afterHeld: afterHeld || await listed(Y), userAt });
  await setting('opencodeAgentPlus', 'opencode.askPermissions', undefined);

  // M8. During a turn, a message from another conversation waits in the queue under its sender's name.
  await yf.fill('#input', 'Wait 10 seconds, then reply with only the word later.');
  await yf.press('#input', 'Enter');
  const working = await until(() => yf.evaluate(() => document.body.dataset.status === 'working' || null), 20000);
  const queuedAnswer = request('codex', CX, 'Check the docs once this turn is over.');
  const chips = () => yf.evaluate(() => [...document.querySelectorAll('#queued .chip')].map((c) => {
    const from = c.querySelector('.chip-from');
    return { peer: c.classList.contains('chip-peer'), from: from ? from.textContent : '', tip: from ? from.title : '',
      text: (c.querySelector('.chip-text') || {}).textContent || '', edge: getComputedStyle(c).boxShadow, fill: getComputedStyle(c).backgroundColor };
  }));
  const chip = await until(async () => (await chips()).find((c) => c.peer) || null, 15000);
  const grey = (await look(yf)).grey;
  check(!!working && !!chip && chip.from === 'Docs pass' && chip.tip === 'Message from Docs pass' && chip.text === 'Check the docs once this turn is over.'
    && chip.fill === 'rgba(128, 128, 128, 0.12)' && chip.edge.includes(grey),
  "during a turn Docs pass's message waits in the queue with its name, on a grey fill with a grey edge", { working: !!working, chip, grey });
  await picture('mc5-message-queued', { features: ['message from another conversation', 'queue'],
    expect: 'A turn is running in Fix CI: a stop button shows at the right end of the message box. Just above the message box one queued row on a faint grey background with a thin grey edge on its left: "Queued", then "Docs pass" in grey and the words "Check the docs once this turn is over.". The message box is empty.' });
  const fromQueue = await queuedAnswer;
  const later = await rowsSettle(yf, 6);
  const r6 = later && later.rows[5];
  check(!!fromQueue && fromQueue.outcome === 'submitted' && fromQueue.count === 1 && !!r6 && r6.label === 'Message from Docs pass' && r6.body === 'Check the docs once this turn is over.',
    "once the turn is over, the queued message is drawn as from Docs pass, counted from one again after the user's own message", { fromQueue, r6 });

  // M9. The counts Agent Plus keeps in pairs.json.
  let pairs = {};
  try { pairs = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(mail, 'pairs.json'), 'utf8')).pairs.map((p) => [[p.a, p.b].sort().join(' & '), p.n])); } catch (_) { /* none */ }
  const pair = (a, b) => [a, b].sort().join(' & ');
  check(pairs[pair(`${OC}:${X}`, `${OC}:${Y}`)] === 1 && pairs[pair(`claude-code:${CC}`, `${OC}:${Y}`)] === 2
    && pairs[pair(`codex:${CX}`, `${OC}:${Y}`)] === 1 && pairs[pair(`claude-code:${LEAD}`, `${OC}:${Y}`)] === 1,
  "each pair keeps its own count: one each, two for Release work, and one for Docs pass, counted again after the user's message", pairs);

  // M10. With the log scrolled past a message from another conversation, the copy pinned over the log has its
  // sender's bar and fill.
  //      A message is pinned only with a line of its turn showing under the pin, and the other messages here have a
  //      one-line reply, so Release work sends one more, answered with the long demo turn. It starts Release work's
  //      count again, which is why M9 reads the counts first.
  const longAsk = await request('claude-code', CC, 'The release notes have a plan.\nDemo: page-long');
  const longTurn = await until(async () => { const x = await look(yf); return x.rows.length >= 7 && x.status === 'idle'
    && (await yf.evaluate(() => document.getElementById('log').textContent.includes('Step 40 of the plan'))) ? x : null; }, 30000);
  check(!!longAsk && longAsk.outcome === 'submitted' && !!longTurn, "Release work's next message is submitted, and the long demo turn answers it", { longAsk, rows: longTurn && longTurn.rows.length });
  const past = await yf.evaluate(() => {
    const log = document.getElementById('log');
    const box = [...log.querySelectorAll('.msg.user.peer .user-box')][6];
    if (!box) return null;
    const below = box.getBoundingClientRect().bottom - log.getBoundingClientRect().top + log.scrollTop;
    if (below + 2 + log.clientHeight > log.scrollHeight) return { fits: false };
    log.scrollTop = below + 2;
    return { fits: true, text: box.querySelector('.bubble').textContent, bar: getComputedStyle(box).borderLeftColor, fill: getComputedStyle(box).backgroundColor };
  });
  const pinned = past && past.fits ? await until(() => yf.evaluate(() => {
    const p = document.getElementById('pinned');
    return p && !p.hidden && p.getClientRects().length && p.classList.contains('peer')
      ? { text: p.querySelector('.pinned-text').textContent, bar: getComputedStyle(p).borderLeftColor, fill: getComputedStyle(p).backgroundColor,
        image: getComputedStyle(p).backgroundImage, color: p.dataset.peerColor || '' } : null;
  }), 5000) : null;
  check(!!pinned && pinned.text === past.text && pinned.bar === past.bar && pinned.color === 'red' && pinned.image.includes(past.fill) && /^rgb\(/.test(pinned.fill),
    "scrolled past Release work's message, the copy pinned over the log has its red bar and its grey fill over the page's background", { past, pinned });
  await picture('mc6-message-pinned', { features: ['message from another conversation', 'pinned prompt'],
    expect: 'Fix CI scrolled so that Release work\'s last message has just gone above the top of the log. Pinned over the top of the log is a copy of it: its time and "The release notes have a plan." with "Demo: page-long" after it, on one or two lines. The copy has a faint grey background and a red bar on its left, like the message itself, not the blue of the user\'s own messages; nothing of the rows under it shows through it. Below it the reply\'s paragraphs go on ("Step 2 of the plan: …" and on); the first of them may be under the copy.' });

  await call(DISPOSE);
  fs.rmSync(colours, { force: true });
}

module.exports = { run };
