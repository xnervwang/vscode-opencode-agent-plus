// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * An OpenCode conversation as a supervisor (Agent Plus docs/protocol.md, "Supervisors in any agent"), on the fake
 * backend. Two of this extension's conversations are open, "OpenCode lead" and "Docs pass", and Claude Code Plus's table
 * is written as its Supervisor panel writes it: OpenCode lead leads Docs pass. Agent Plus lists the source's
 * conversations with `supervises`, and OpenCode lead with `steward` and the crown after its title, which its tab and its
 * row in the session list have too; once the table no longer names it, all three lose the crown. No Claude Code Plus
 * runs in the window to report a change of the table, so the session list's poll reads it again.
 *
 * OpenCode lead calls supervise_list and supervise_relay: the fake backend plays each call and runs the plugin's own
 * supervise-tool.py, which has the shared Python list its conversations and write the request. The test plays the
 * Claude Code Plus window that takes the request: it asks Agent Plus's confirmRequest(), which asks this extension
 * whether OpenCode lead made that call, then sends the message with deliver() under the supervisor's first line, which
 * names OpenCode lead by its opencode-plus key. Docs pass draws it as a message the supervisor sent for the user: the
 * purple bar and tint, the badge naming OpenCode lead, and a link that opens it. A request in OpenCode lead's name that
 * it did not make is not confirmed. A notice from Claude Code Plus reaches OpenCode lead as a message that is not the
 * user's.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const supervisorLine = require('../../../src/shared/supervisor-line');
const sessionList = require('./session-list');

const SCHEME = 'opencodeagentplus-session:';
const EDITOR = '#workbench\\.parts\\.editor';
const SIDEBAR = '#workbench\\.parts\\.sidebar';
const CROWN = '\u{1F451}';
const KIND = { send: 'relay', rename: 'relay', take: 'manage', drop: 'manage', all: 'manage', new: 'manage', 'take-lead': 'take-lead', 'hand-over': 'hand-over' };
const CORE = 'const e = vscode.extensions.getExtension("xnervwang.agent-plus"); const ap = (e.isActive ? e.exports : await e.activate()).agentPlus;';
/* Agent Plus keeps allConversations() current only while something listens. */
const LISTEN = `${CORE} const g = globalThis.__opencodeAgentPlusSupervisorsTest = globalThis.__opencodeAgentPlusSupervisorsTest || {};
  if (!g.sub) g.sub = ap.onDidChangeAllConversations(() => {}); return true;`;
const UNLISTEN = 'const g = globalThis.__opencodeAgentPlusSupervisorsTest; if (g && g.sub) { g.sub.dispose(); g.sub = null; } return true;';
/* The words passed on; the fake backend answers a message by its last line. */
const PASSED = 'Run the docs build.\nReply with only the word built.';

/* t: { page, call, ext, check, shot, until, sleep, frameWith, front, folder, home } */
async function run(t) {
  const { page, call, ext, check, shot, until, sleep, frameWith, front } = t;
  const inFront = () => call('const t = vscode.window.tabGroups.activeTabGroup.activeTab; return t && t.input instanceof vscode.TabInputCustom ? t.input.uri.path.split("/")[1] : "";');
  const picture = async (name, opts) => { await page.mouse.move(2, 450); await shot(name, { part: EDITOR, ...opts }); };
  const listed = async (id) => ((await ext('return api.test.source.listConversations();')) || []).find((c) => c.sessionId === id) || null;

  const core = await call(`${CORE} return { features: ap.features, version: ap.version };`);
  const source = await ext('const s = api.test.source; return { features: s.features, made: typeof s.madeRequest };');
  check(!!core && core.features.includes('supervise') && core.features.includes('confirmRequest'),
    "Agent Plus lists supervisors of any agent ('supervise') and confirms their requests ('confirmRequest')", core);
  check(!!source && source.features.includes('supervise') && source.made === 'function',
    "this extension's source lists 'supervise' and confirms requests with madeRequest", source);
  if (!core || !core.features.includes('confirmRequest')) return;
  const where = await call('const p = require("path"), os = require("os"); return { claude: process.env.CLAUDE_CONFIG_DIR || p.join(os.homedir(), ".claude"), home: os.homedir() };');
  check(!!where && where.claude.startsWith(where.home), "Claude Code Plus's data folder is under the window's own home", where);
  if (!where || !where.claude.startsWith(where.home)) return;
  const data = path.join(where.claude, 'plugins', 'data', 'agent-work-plan-claude-code-extras');
  const relayDir = path.join(data, 'relay');
  const plans = path.join(t.home, 'plans');

  // V1. The two conversations, named.
  const idle = (f) => until(() => f.evaluate(() => document.body.dataset.status === 'idle' || null), 30000);
  const say = async (f, text) => {
    await f.fill('#input', text);
    await f.press('#input', 'Enter');
    await until(() => f.evaluate((w) => [...document.querySelectorAll('#log .msg.user .bubble')].some((b) => b.textContent === w) || null, text), 15000);
    return idle(f);
  };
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
  const lead = await fresh('OpenCode lead');
  const docs = await fresh('Docs pass');
  check(!!lead.id && !!docs.id && lead.id !== docs.id, 'two conversations open, named OpenCode lead and Docs pass', { lead: lead.id, docs: docs.id });
  if (!lead.id || !docs.id) return;
  const X = lead.id, Y = docs.id;
  const leadKey = `opencode-plus:${X}`, docsKey = `opencode-plus:${Y}`;

  // V2. Claude Code Plus's table, and Agent Plus's list with `supervises`.
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, 'stewards.json'), JSON.stringify({ version: 5,
    stewards: { [leadKey]: { manages: [docsKey], at: Date.now(), title: 'OpenCode lead', names: { [docsKey]: 'Docs pass' }, paths: { [docsKey]: path.join(plans, `${Y}.json`) } } },
    leads: { [docsKey]: { lead: leadKey, term: 1, at: Date.now(), why: 'first' } }, tickets: {} }));
  await call(LISTEN);
  const entries = await until(async () => {
    const all = await call(`${CORE} return ap.allConversations().filter((c) => c.sourceId === "opencode-plus");`);
    return Array.isArray(all) && all.some((c) => c.sessionId === X) && all.some((c) => c.sessionId === Y) ? all : null;
  }, 20000);
  check(!!entries && entries.filter((c) => c.sessionId === X || c.sessionId === Y).every((c) => c.supervises === true),
    "Agent Plus's list of every conversation marks this extension's conversations as ones that can supervise", entries && entries.map((c) => [c.title, c.supervises]));

  // V2b. The crown: in Agent Plus's list, on the tab and on the row of the session list, which is shown so that it polls.
  const sl = sessionList.create({ page, call, until, sleep });
  check(!!await sl.show(), "Agent Plus's session list opens");
  const tabLabel = (id) => call('const t = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((x) => x.input instanceof vscode.TabInputCustom && x.input.uri.path.split("/")[1] === arg); return t ? t.label : "";', id);
  const rowCrowns = () => sl.sl.evaluate((ids) => ids.map((id) => {
    const r = document.querySelector(`.sl-section:not([data-key="closed"]) .sl-row[data-key='${JSON.stringify(['opencode-plus', id])}']`);
    return r ? !!r.querySelector('.sl-crown') : null;
  }), [X, Y]);
  const crowns = async () => {
    const all = await call(`${CORE} return ap.allConversations().filter((c) => c.sourceId === "opencode-plus" && (c.sessionId === arg.x || c.sessionId === arg.y))
      .map((c) => ({ id: c.sessionId, steward: c.steward === true, title: c.title }));`, { x: X, y: Y });
    let rows = [null, null];
    try { rows = await rowCrowns(); } catch (_) { await sl.show().catch(() => null); }
    return { lead: (all || []).find((c) => c.id === X) || null, docs: (all || []).find((c) => c.id === Y) || null, tabs: [await tabLabel(X), await tabLabel(Y)], rows,
      table: await ext('return api.test.supervisors();') };
  };
  const crowned = await until(async () => { const c = await crowns(); return c.lead && c.lead.steward && c.tabs[0] === `OpenCode lead ${CROWN}` && c.rows[0] === true ? c : null; }, 40000)
    || await crowns();
  check(!!crowned.lead && crowned.lead.steward && crowned.lead.title === `OpenCode lead ${CROWN}` && !!crowned.docs && !crowned.docs.steward && !crowned.docs.title.includes(CROWN),
    "Agent Plus lists OpenCode lead as a supervisor (steward) with the crown after its title, and Docs pass without", crowned);
  check(crowned.tabs[0] === `OpenCode lead ${CROWN}` && !crowned.tabs[1].includes(CROWN), "OpenCode lead's tab has the crown after its title; Docs pass's has none", crowned.tabs);
  check(crowned.rows[0] === true && crowned.rows[1] === false, "OpenCode lead's row in the session list has the crown; Docs pass's has none", crowned.rows);
  await sl.away();
  await shot('sv1b-supervisor-crown-side', { part: SIDEBAR, features: ['supervisor of any agent', 'supervisor crown'],
    expect: 'The side bar shows Agent Plus\'s session list. The "OpenCode lead" row has a small crown icon after its title; the "Docs pass" row has no crown. No error and no notice.' });

  /* The Claude Code Plus window, played: takes each request, asks Agent Plus's confirmRequest() with the request's call
     less tool and text, plus its at and via, and for a confirmed send calls deliver() with the supervisor's first line. */
  const taker = { seen: [], busy: false };
  const carry = async (r) => {
    const { tool, text, ...rest } = r.call || {};
    const [sourceId, sessionId] = [r.caller.slice(0, r.caller.indexOf(':')), r.caller.slice(r.caller.indexOf(':') + 1)];
    const yes = await call(`${CORE} return ap.confirmRequest(arg.sourceId, arg.sessionId, arg.kind, arg.text, arg.details);`,
      { sourceId, sessionId, kind: KIND[r.action], text, details: { ...rest, at: r.at, via: r.via } }, 20000);
    const seen = { request: r, confirmed: yes === true, delivered: null };
    taker.seen.push(seen);
    if (yes !== true) return { outcome: 'refused', reason: 'OpenCode Agent Plus has no record of that call.' };
    if (r.action !== 'send') return { outcome: 'submitted', reason: '' };
    const to = r.to.slice(r.to.indexOf(':') + 1);
    const body = `${supervisorLine.firstLine({ title: 'OpenCode lead', key: r.caller })}\n${r.text}`;
    seen.delivered = await call(`${CORE} return ap.deliver({ sourceId: "opencode-plus", sessionId: arg.to, text: arg.body });`, { to, body }, 60000);
    return { outcome: (seen.delivered && seen.delivered.outcome) || 'uncertain', reason: (seen.delivered && seen.delivered.reason) || '' };
  };
  const pump = async () => {
    if (taker.busy) return;
    taker.busy = true;
    try {
      let names = [];
      try { names = fs.readdirSync(relayDir); } catch (_) { return; }
      for (const n of names) {
        const m = /^([0-9a-f-]{36})\.v4\.json$/.exec(n);
        if (!m) continue;
        const held = path.join(relayDir, `${m[1]}.taken-${process.pid}`);
        try { fs.renameSync(path.join(relayDir, n), held); } catch (_) { continue; }
        let r = null;
        try { r = JSON.parse(fs.readFileSync(held, 'utf8')); } catch (_) { /* answered as unreadable */ }
        const answer = r ? await carry(r).catch((e) => ({ outcome: 'failed', reason: String(e && e.message) })) : { outcome: 'refused', reason: 'the request could not be read.' };
        const out = path.join(relayDir, `${m[1]}.result.json`);
        fs.writeFileSync(`${out}.tmp`, JSON.stringify(answer));
        fs.renameSync(`${out}.tmp`, out);
        fs.rmSync(held, { force: true });
      }
    } finally { taker.busy = false; }
  };
  const timer = setInterval(() => { pump().catch(() => {}); }, 100);

  const frameOf = async (id) => { await front(`${SCHEME}/${id}`); await until(async () => ((await inFront()) === id ? true : null), 10000); return frameWith(page, '#input', 10000); };
  const toolResult = (id, re) => until(() => {
    let db = null;
    try { db = JSON.parse(fs.readFileSync(path.join(t.home, 'fake-backend.json'), 'utf8')); } catch (_) { return null; }
    const ev = ((db.sessions[id] || {}).events || []).filter((e) => e.type === 'toolResult' && re.test(e.content || '')).pop();
    return ev ? ev.content : null;
  }, 90000);
  try {
    // V3. supervise_list.
    let lf = await frameOf(X);
    await lf.fill('#input', 'Use the supervise_list tool.');
    await lf.press('#input', 'Enter');
    const list = await toolResult(X, /^(You are the supervisor|No conversation|Not done)/);
    await idle(lf);
    check(!!list && list.startsWith('You are the supervisor of 1 conversation the user picked for you in the Supervisor panel (1 OpenCode Agent Plus)')
      && list.includes(`- "Docs pass" (${docsKey}, OpenCode Agent Plus): lead;`),
    "OpenCode lead's supervise_list runs the shared steward.py: one conversation, Docs pass, which it leads", list);

    // V4. supervise_relay, confirmed and delivered.
    const before = await listed(Y);
    await lf.fill('#input', `Use the supervise_relay tool to pass ${docsKey} this message: ${PASSED}`);
    await lf.press('#input', 'Enter');
    const said = await toolResult(X, /^(Sent|Not sent|Not done|Unclear)/);
    await idle(lf);
    const first = taker.seen[0];
    check(!!said && said === "Sent: it reached the conversation as the user's message.",
      'supervise_relay says the message reached Docs pass as the user\'s', said);
    check(!!first && first.request.caller === leadKey && first.request.via === 'tool' && first.request.action === 'send' && first.confirmed
      && JSON.stringify(first.request.call) === JSON.stringify({ tool: 'supervise_relay', text: PASSED, to: docsKey, action: 'send', asked: false }),
    "the request names OpenCode lead's key as the caller, via tool, with the call as the tool got it, and Agent Plus confirms it with this extension", first && { ...first.request, confirmed: first.confirmed });
    await picture('sv1-supervisor-tools', { features: ['supervisor of any agent', 'supervise_list', 'supervise_relay'],
      expect: 'The OpenCode lead chat tab, whose title in the tab row is "OpenCode lead" with a crown after it; no other tab has a crown. On the page: the user\'s "Use the supervise_list tool." with a supervise_list tool row and the reply "Listed.", then "Use the supervise_relay tool to pass opencode-plus:ses_… this message: Run the docs build." with "Reply with only the word built." on the next line, a supervise_relay tool row and the reply "Passed on.". No error notice.' });

    // V5. Docs pass draws it as the supervisor's message for the user.
    const df = await frameOf(Y);
    const look = () => df.evaluate(() => {
      const m = [...document.querySelectorAll('#log .msg.user.supervisor')].pop();
      if (!m) return null;
      const box = m.querySelector('.user-box'), from = m.querySelector('.sup-from');
      return { body: m.querySelector('.bubble').textContent, full: (m.querySelector('.sup-full') || {}).textContent || '', open: (m.querySelector('.sup-open') || {}).textContent || '',
        source: from ? from.dataset.source : '', session: from ? from.dataset.session : '', bar: getComputedStyle(box).borderLeftColor,
        line: document.getElementById('log').textContent.includes('Sent by the supervisor'), replies: [...document.querySelectorAll('#log .msg.reply')].map((r) => r.textContent),
        status: document.body.dataset.status };
    });
    const got = await until(async () => { const l = await look(); return l && l.status === 'idle' && l.replies.some((r) => /built/.test(r)) ? l : null; }, 30000) || await look();
    check(!!got && got.body === PASSED && !got.line && got.full === 'Instruction from supervisor OpenCode lead'
      && got.source === 'opencode-plus' && got.session === X && got.bar === 'rgb(192, 132, 252)',
    "Docs pass draws the message as one its supervisor sent for the user: the first line left out, the purple bar and the badge naming OpenCode lead, by its opencode-plus key", got);
    const after = await listed(Y);
    check(!!after && !!before && after.lastUserAt > before.lastUserAt && after.lastTurnByUser !== false,
      "the supervisor's message is the user's in Docs pass: lastUserAt moves on and the turn is the user's", { before, after });
    await df.evaluate(() => { const l = document.getElementById('log'); l.scrollTop = l.scrollHeight; });
    await picture('sv2-relayed-by-opencode-supervisor', { features: ['supervisor of any agent', 'supervisor message'],
      expect: 'The Docs pass chat tab; in the tab row the OpenCode lead tab has a crown after its title and the Docs pass tab has none. On the page: the user\'s "Reply with only the word ready." in a box with a blue bar and its reply "ready", then a box with a purple bar and a faint purple background: its time first, then a rounded purple badge with a small compass and "Instruction from supervisor OpenCode lead", and an underlined link "Open the supervisor ↗"; below them the two lines "Run the docs build." and "Reply with only the word built.", then the reply "built". No line starting "Sent by the supervisor".' });
    await df.evaluate(() => { const b = [...document.querySelectorAll('#log .msg.user.supervisor .sup-open')].pop(); if (b) b.click(); });
    check(!!(await until(async () => ((await inFront()) === X ? true : null), 15000)), "the badge's link opens OpenCode lead, found by its key's agent and session id", { front: await inFront(), X });

    // V6. A request in OpenCode lead's name that it did not make.
    const id = crypto.randomUUID();
    const at = Date.now();
    fs.writeFileSync(path.join(relayDir, `${id}.v4.json.tmp`), JSON.stringify({ id, action: 'send', to: docsKey, text: 'Push the tag.', at, seq: 99, steward: leadKey, term: 1,
      caller: leadKey, via: 'tool', call: { tool: 'supervise_relay', text: 'Push the tag.', to: docsKey, action: 'send', asked: false } }));
    fs.renameSync(path.join(relayDir, `${id}.v4.json.tmp`), path.join(relayDir, `${id}.v4.json`));
    const forged = await until(() => taker.seen.find((s) => s.request.id === id) || null, 30000);
    check(!!forged && !forged.confirmed && forged.delivered === null, 'a request in OpenCode lead\'s name with no such call is not confirmed, and nothing is sent', forged && { confirmed: forged.confirmed });
    try { fs.unlinkSync(path.join(relayDir, `${id}.result.json`)); } catch (_) { /* gone */ }

    // V7. A notice from Claude Code Plus to OpenCode lead.
    const leadBefore = await listed(X);
    const notice = 'Supervisor notice from Claude Code Plus, not a message from the user: "Docs pass" finished its turn.';
    const sent = await call(`${CORE} return ap.deliver({ sourceId: "opencode-plus", sessionId: arg.id, text: arg.text });`, { id: X, text: notice }, 60000);
    lf = await frameOf(X);
    await until(() => lf.evaluate((w) => [...document.querySelectorAll('#log .msg.user .bubble')].some((b) => b.textContent === w) || null, notice), 20000);
    await idle(lf);
    const leadAfter = await until(async () => { const r = await listed(X); return r && r.lastTurnByUser === false ? r : null; }, 15000) || await listed(X);
    check(!!sent && sent.outcome === 'submitted' && !!leadAfter && leadAfter.lastTurnByUser === false && leadAfter.lastUserAt === leadBefore.lastUserAt,
      "Claude Code Plus's notice reaches OpenCode lead through deliver(), and the turn it starts is not the user's", { sent, leadBefore, leadAfter });

    // V8. Taken off the table, as the Supervisor panel writes it once nothing is ticked: the crown goes from all three.
    const table = path.join(data, 'stewards.json');
    fs.writeFileSync(`${table}.tmp`, JSON.stringify({ version: 5, stewards: {}, leads: {}, tickets: {} }));
    fs.renameSync(`${table}.tmp`, table);
    const plain = await until(async () => { const c = await crowns(); return c.lead && !c.lead.steward && !c.tabs[0].includes(CROWN) && c.rows[0] === false ? c : null; }, 40000)
      || await crowns();
    check(!!plain.lead && !plain.lead.steward && !plain.lead.title.includes(CROWN) && plain.tabs[0].startsWith('OpenCode lead') && !plain.tabs[0].includes(CROWN) && plain.rows[0] === false,
      "once the table no longer names it, OpenCode lead loses the crown in Agent Plus's list, on its tab and on its row", plain);
  } finally {
    clearInterval(timer);
    await call(UNLISTEN);
    try { fs.rmSync(path.join(data, 'stewards.json'), { force: true }); } catch (_) { /* gone */ }
  }
}

module.exports = { run };
