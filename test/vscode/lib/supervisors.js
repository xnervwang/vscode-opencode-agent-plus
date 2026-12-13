// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * An OpenCode conversation as a supervisor (Agent Plus docs/protocol.md, "Supervisors in any agent"), on the fake
 * backend. Two of this extension's conversations are open, "OpenCode lead" and "Docs pass", and Claude Code Plus's
 * table is written in the form its Supervisor panel uses. Agent Plus lists the source's conversations with
 * `supervises`, and OpenCode lead also with `steward`. OpenCode lead's title has a crown in Agent Plus's list, on its
 * tab and on its session list row until the table no longer names it. With a reply not read yet, the envelope comes
 * after the crown on both. No Claude Code Plus runs in the window to report a change of the table, so the session
 * list's poll reads it again.
 *
 * OpenCode lead calls supervise_list and supervise_relay; for each, the fake backend runs the plugin's own
 * supervise-tool.py, which lists its conversations and writes the request through the shared Python. The test stands in
 * for the Claude Code Plus window that takes the request: Agent Plus's confirmRequest() checks with this extension that
 * OpenCode lead made that call, and the window sends the message with deliver() under the supervisor's first line,
 * which names OpenCode lead by its key. Docs pass draws it as a message the supervisor sent for the user:
 * the purple bar and tint, the badge naming OpenCode lead, and a link that opens it. A forged request in OpenCode
 * lead's name is refused. A notice from Claude Code Plus reaches OpenCode lead as a message that is not the user's.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const supervisorLine = require('../../../src/shared/supervisor-line');
const sessionList = require('./session-list');
const claudeData = require('../../../src/host/claude-data');

const SCHEME = 'opencodeagentplus-session:';
const EDITOR = '#workbench\\.parts\\.editor';
const SIDEBAR = '#workbench\\.parts\\.sidebar';
const CROWN = '\u{1F451}';
/* The envelope after the title of a conversation with an unread reply, as the window's dark theme draws it. */
const ENVELOPE = require('../../../src/shared/envelope').COLOUR;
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
    "Agent Plus lists the 'supervise' and 'confirmRequest' features", core);
  check(!!source && source.features.includes('supervise') && source.made === 'function',
    "this extension's source lists 'supervise' and confirms requests with madeRequest", source);
  if (!core || !core.features.includes('confirmRequest')) return;
  const where = await call('const p = require("path"), os = require("os"); return { claude: process.env.CLAUDE_CONFIG_DIR || p.join(os.homedir(), ".claude"), home: os.homedir() };');
  check(!!where && where.claude.startsWith(where.home), "Claude Code Plus's data folder is under the window's own home", where);
  if (!where || !where.claude.startsWith(where.home)) return;
  /* Claude Code Plus's data folder under its new name. */
  const named = claudeData.names();
  const data = path.join(where.claude, 'plugins', 'data', named.name);
  const relayDir = path.join(data, 'relay');
  const plans = path.join(t.home, 'plans');

  // V1. Open the two conversations and name them.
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
  /* The keys carry the id the extension registered under (src/host/source-id.js), as the shared scripts give them. */
  const OC = (await ext('return api.test.source.id;')) || 'opencode-plus';
  const leadKey = `${OC}:${X}`, docsKey = `${OC}:${Y}`;

  // V2. Claude Code Plus's table, and Agent Plus's list with `supervises`.
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, named.mark), '{}\n');
  fs.writeFileSync(path.join(data, 'stewards.json'), JSON.stringify({ version: 5,
    stewards: { [leadKey]: { manages: [docsKey], at: Date.now(), title: 'OpenCode lead', names: { [docsKey]: 'Docs pass' }, paths: { [docsKey]: path.join(plans, `${Y}.json`) } } },
    leads: { [docsKey]: { lead: leadKey, term: 1, at: Date.now(), why: 'first' } }, tickets: {} }));
  await call(LISTEN);
  const entries = await until(async () => {
    const all = await call(`${CORE} return ap.allConversations().filter((c) => /^opencode(-plus)?$/.test(c.sourceId));`);
    return Array.isArray(all) && all.some((c) => c.sessionId === X) && all.some((c) => c.sessionId === Y) ? all : null;
  }, 20000);
  check(!!entries && entries.filter((c) => c.sessionId === X || c.sessionId === Y).every((c) => c.supervises === true),
    "Agent Plus's list of every conversation marks this extension's conversations with supervises: true", entries && entries.map((c) => [c.title, c.supervises]));

  // V2b. The crown.
  const sl = sessionList.create({ page, call, until, sleep });
  check(!!await sl.show(), "Agent Plus's session list opens");
  const tabLabel = (id) => call('const t = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((x) => x.input instanceof vscode.TabInputCustom && x.input.uri.path.split("/")[1] === arg); return t ? t.label : "";', id);
  const rowCrowns = () => sl.sl.evaluate((ids) => ids.map((id) => {
    const r = ['opencode', 'opencode-plus'].map((src) => document.querySelector(`.sl-section:not([data-key="closed"]) .sl-row[data-key='${JSON.stringify([src, id])}']`)).find(Boolean);
    return r ? !!r.querySelector('.sl-crown') : null;
  }), [X, Y]);
  const crowns = async () => {
    const all = await call(`${CORE} return ap.allConversations().filter((c) => /^opencode(-plus)?$/.test(c.sourceId) && (c.sessionId === arg.x || c.sessionId === arg.y))
      .map((c) => ({ id: c.sessionId, steward: c.steward === true, title: c.title }));`, { x: X, y: Y });
    let rows = [null, null];
    try { rows = await rowCrowns(); } catch (_) { await sl.show().catch(() => null); }
    return { lead: (all || []).find((c) => c.id === X) || null, docs: (all || []).find((c) => c.id === Y) || null, tabs: [await tabLabel(X), await tabLabel(Y)], rows,
      table: await ext('return api.test.supervisors();') };
  };
  const crowned = await until(async () => { const c = await crowns(); return c.lead && c.lead.steward && c.tabs[0] === `OpenCode lead ${CROWN}` && c.rows[0] === true ? c : null; }, 40000)
    || await crowns();
  check(!!crowned.lead && crowned.lead.steward && crowned.lead.title === `OpenCode lead ${CROWN}` && !!crowned.docs && !crowned.docs.steward && !crowned.docs.title.includes(CROWN),
    "Agent Plus lists OpenCode lead with steward true and the crown after its title, and Docs pass with neither", crowned);
  check(crowned.tabs[0] === `OpenCode lead ${CROWN}` && !crowned.tabs[1].includes(CROWN), "OpenCode lead's tab title ends with the crown, and the Docs pass tab title has no crown", crowned.tabs);
  check(crowned.rows[0] === true && crowned.rows[1] === false, "the session list draws the crown on the OpenCode lead row, not on the Docs pass row", crowned.rows);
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
      'supervise_relay reports that the message reached Docs pass as the user\'s message', said);
    check(!!first && first.request.caller === leadKey && first.request.via === 'tool' && first.request.action === 'send' && first.confirmed
      && JSON.stringify(first.request.call) === JSON.stringify({ tool: 'supervise_relay', text: PASSED, to: docsKey, action: 'send', asked: false }),
    "the request has OpenCode lead's key as its caller, via tool and the tool's call as given, and Agent Plus confirms it with this extension", first && { ...first.request, confirmed: first.confirmed });
    await picture('sv1-supervisor-tools', { features: ['supervisor of any agent', 'supervise_list', 'supervise_relay'],
      expect: 'The OpenCode lead chat tab. Its title "OpenCode lead" has a crown after it, and no other tab has one. The page shows the user\'s "Use the supervise_list tool." with a supervise_list tool row and the reply "Listed.", then "Use the supervise_relay tool to pass opencode-plus:ses_… this message: Run the docs build." with "Reply with only the word built." on the next line, a supervise_relay tool row and the reply "Passed on.". No error notice.' });

    // V4b. With a plan of its own, OpenCode lead's plan bar ends with what it leads and observes: "Leads 1 · Observes 1",
    // and "Lead 1 · Obs 1" in a bar narrower than 400 pixels. Agent Plus counts these from the stewardsOf() of Claude
    // Code Plus's source, so a stand-in for it names OpenCode lead as Docs pass's lead and as an observer of a
    // conversation of its own meanwhile. The stand-in and the plan go again afterwards.
    fs.mkdirSync(path.join(t.home, 'own-label-stand-in-plans'), { recursive: true });
    const ownStandIn = await call(`${CORE}
      const lead = { sourceId: 'opencode-plus', sessionId: arg.lead, title: 'OpenCode lead', lead: true, open: true };
      const of = (src, sid) => (/^opencode(-plus)?$/.test(src) && sid === arg.docs ? [lead] : src === 'claude-code' && sid === arg.other ? [{ ...lead, lead: false }] : []);
      const r = ap.registerSource({ protocol: 1, id: 'claude-code', label: 'Claude Code (stand-in)', extensionId: 'opencode-agent-plus-tests.opencode-agent-plus-ui-helper',
        features: ['stewards', 'stewardList'], planDir: () => arg.dir, planPath: () => null, sessionForTab: () => null,
        onDidFocus: new vscode.EventEmitter().event, onDidChangeConversations: new vscode.EventEmitter().event, listConversations: async () => [{ sessionId: arg.other, title: 'Release notes', cwd: arg.dir, state: 'idle', lastActiveAt: Date.now() }],
        stewardOf: (src, sid) => of(src, sid)[0] || null, stewardsOf: of, onDidChangeStewards: new vscode.EventEmitter().event });
      globalThis.__opencodeAgentPlusOwnLabelStandIn = r.registration;
      return { accepted: r.accepted, reason: r.reason || '' };`, { lead: X, docs: Y, other: 'bbbbbbbb-2222-4333-8444-555555555555', dir: path.join(t.home, 'own-label-stand-in-plans') });
    check(!!ownStandIn && ownStandIn.accepted, 'a stand-in for Claude Code Plus that names OpenCode lead as Docs pass\'s lead and as an observer of its own conversation registers with Agent Plus', ownStandIn);
    const ownPlan = path.join(plans, `${X}.json`);
    fs.mkdirSync(plans, { recursive: true });
    fs.writeFileSync(ownPlan, JSON.stringify({ format: 1, nodes: [{ title: 'Watch the docs pass', state: 'doing' }] }));
    const ownLabel = () => lf.evaluate(() => {
      const bar = document.querySelector('[data-agent-plus-plan-bar]');
      const sup = bar && bar.querySelector('.apb-sup');
      const words = sup && sup.querySelector('.apb-text');
      if (!sup || !words || bar.style.display === 'none') return null;
      const b = bar.getBoundingClientRect(), s = sup.getBoundingClientRect();
      return { text: words.textContent, compact: bar.getAttribute('data-compact'), compass: !!sup.querySelector('svg'),
        inside: s.left >= b.left - 0.5 && s.right <= b.right + 0.5, cut: words.scrollWidth > words.clientWidth + 1 };
    }).catch(() => null);
    const ownIs = (text, compact) => until(async () => { const l = await ownLabel(); return l && l.text === text && l.compact === compact ? l : null; }, 30000);
    const leads = await ownIs('Leads 1 \u00b7 Observes 1', '0');
    check(!!leads && leads.compass && leads.inside && !leads.cut,
      "with a plan of its own, OpenCode lead's plan bar ends with a compass and \"Leads 1 · Observes 1\", inside the bar and not cut", leads || await ownLabel());
    await picture('sv1c-supervisor-own-label', { features: ['plan bar', 'supervisor label'],
      expect: 'The OpenCode lead chat tab. Right above the message box, the plan bar as wide as the box: a list icon, "Plan", a bubble with a play mark and "1" for the row being worked on, and at the right end a small compass and "Leads 1 · Observes 1" followed by an arrow. The label is not cut off and does not overlap the bubble or the arrow.' });
    await lf.evaluate(() => { document.querySelector('[data-agent-plus-plan-bar]').style.maxWidth = '340px'; }).catch(() => {});
    const lead1 = await ownIs('Lead 1 \u00b7 Obs 1', '1');
    check(!!lead1 && lead1.inside && !lead1.cut, 'narrower than 400 pixels the label shortens to "Lead 1 · Obs 1"', lead1 || await ownLabel());
    await picture('sv1d-supervisor-own-label-narrow', { features: ['plan bar', 'supervisor label'],
      expect: 'The plan bar, only about 340 pixels wide: a list icon, the bubble with its play mark and "1", and at the right end the compass and "Lead 1 · Obs 1"; no "Plan" and no arrow.' });
    await lf.evaluate(() => { document.querySelector('[data-agent-plus-plan-bar]').style.maxWidth = ''; }).catch(() => {});
    // With the badge language set to chinese, the label and "to decide" are in Chinese: "监督 1 · 旁观 1" and "1 待你定".
    const LANG = 'supervisorBadgeLanguage';
    const langWas = await call('return vscode.workspace.getConfiguration("opencodeAgentPlus").inspect(arg).globalValue;', LANG);
    const setLang = (value) => call('await vscode.workspace.getConfiguration("opencodeAgentPlus").update(arg.key, arg.value, vscode.ConfigurationTarget.Global); return true;', { key: LANG, value });
    fs.writeFileSync(ownPlan, JSON.stringify({ format: 1, nodes: [{ title: 'Watch the docs pass', state: 'doing' },
      { title: 'Pick a name', state: 'waiting', waitingOn: 'user', question: 'Which name should the docs page take?' }] }));
    await setLang('chinese');
    const askText = () => lf.evaluate(() => { const q = document.querySelector('[data-agent-plus-plan-bar] .apb-q'); return q ? q.textContent : ''; }).catch(() => '');
    const zh = await until(async () => { const l = await ownLabel(); return l && l.text === '监督 1 · 旁观 1' && l.compact === '0' && (await askText()) === '1 待你定' ? l : null; }, 30000);
    check(!!zh && zh.inside && !zh.cut,
      'with the badge language set to chinese the label reads "监督 1 · 旁观 1" and "to decide" reads "1 待你定"', zh || { label: await ownLabel(), ask: await askText() });
    await picture('sv1e-supervisor-own-label-chinese', { features: ['plan bar', 'supervisor label', 'badge language'],
      expect: 'The same plan bar as wide as the box: "Plan" in English and the play bubble with "1" at the left; at the right, a solid amber pill with a question mark and "1 待你定" in dark words, then the compass and "监督 1 · 旁观 1" in the light grey capsule, then an arrow. The Chinese characters are drawn as characters, not boxes, and neither pill is cut off.' });
    await setLang(langWas);
    await call('const r = globalThis.__opencodeAgentPlusOwnLabelStandIn; if (r) r.dispose(); globalThis.__opencodeAgentPlusOwnLabelStandIn = null; return true;').catch(() => {});
    fs.rmSync(ownPlan, { force: true });

    // V5. How Docs pass draws the message.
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
      && /^opencode(-plus)?$/.test(got.source) && got.session === X && got.bar === 'rgb(192, 132, 252)',
    "Docs pass draws the message as one its supervisor sent for the user: without the first line, with the purple bar, and with a badge that names OpenCode lead and links to it by its key", got);
    const after = await listed(Y);
    check(!!after && !!before && after.lastUserAt > before.lastUserAt && after.lastTurnByUser !== false,
      "in Docs pass the supervisor's message counts as the user's: lastUserAt moves on and lastTurnByUser is not false", { before, after });
    await df.evaluate(() => { const l = document.getElementById('log'); l.scrollTop = l.scrollHeight; });
    await picture('sv2-relayed-by-opencode-supervisor', { features: ['supervisor of any agent', 'supervisor message'],
      expect: 'The Docs pass chat tab. Only the OpenCode lead tab has a crown after its title. The page shows the user\'s "Reply with only the word ready." in a box with a blue bar and its reply "ready". Below them, a box with a purple bar and a faint purple background starts with its time, a rounded purple badge with a small compass and "Instruction from supervisor OpenCode lead", and an underlined link "Open the supervisor ↗"; under these are the two lines "Run the docs build." and "Reply with only the word built.", and after the box comes the reply "built". No line starting "Sent by the supervisor".' });
    await df.evaluate(() => { const b = [...document.querySelectorAll('#log .msg.user.supervisor .sup-open')].pop(); if (b) b.click(); });
    check(!!(await until(async () => ((await inFront()) === X ? true : null), 15000)), "the badge's link opens OpenCode lead, found by its key's agent and session id", { front: await inFront(), X });

    // V6. A forged request.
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

    // V7b. A turn of OpenCode lead's ends while Docs pass is in front.
    await frameOf(Y);
    await call(`${CORE} return ap.deliver({ sourceId: "opencode-plus", sessionId: arg.id, text: arg.text });`,
      { id: X, text: 'Supervisor notice from Claude Code Plus, not a message from the user: "Docs pass" is idle.' }, 60000);
    const rowMarks = () => sl.sl.evaluate((id) => {
      const r = ['opencode', 'opencode-plus'].map((src) => document.querySelector(`.sl-section:not([data-key="closed"]) .sl-row[data-key='${JSON.stringify([src, id])}']`)).find(Boolean);
      return r ? [...r.querySelectorAll('.sl-crown, .sl-unread')].map((m) => m.className) : null;
    }, X).catch(async () => { await sl.show().catch(() => null); return null; });
    const both = await until(async () => {
      const tab = await tabLabel(X), row = await rowMarks();
      return tab === `OpenCode lead ${CROWN} ${ENVELOPE}` && row && row.length === 2 ? { tab, row } : null;
    }, 30000) || { tab: await tabLabel(X), row: await rowMarks() };
    check(both.tab === `OpenCode lead ${CROWN} ${ENVELOPE}` && !!both.row && both.row.join() === 'sl-crown,sl-unread',
      "with a reply not read yet, OpenCode lead's tab title and its session list row both show the crown, then the envelope", both);
    await page.mouse.move(2, 450);
    await shot('sv3-supervisor-crown-and-envelope', { features: ['supervisor crown', 'unread envelope'],
      expect: 'The Docs pass chat tab is in front. In the tab bar, the "OpenCode lead" tab shows its title, then a crown, then an envelope. In the side bar\'s session list, the "OpenCode lead" row has a crown and then an envelope after its title. No other tab or row has a crown. No error notice.' });

    // V8. Taken off the table, as the Supervisor panel writes it once nothing is ticked.
    const table = path.join(data, 'stewards.json');
    fs.writeFileSync(`${table}.tmp`, JSON.stringify({ version: 5, stewards: {}, leads: {}, tickets: {} }));
    fs.renameSync(`${table}.tmp`, table);
    const plain = await until(async () => { const c = await crowns(); return c.lead && !c.lead.steward && !c.tabs[0].includes(CROWN) && c.rows[0] === false ? c : null; }, 40000)
      || await crowns();
    check(!!plain.lead && !plain.lead.steward && !plain.lead.title.includes(CROWN) && plain.tabs[0].startsWith('OpenCode lead') && !plain.tabs[0].includes(CROWN) && plain.rows[0] === false,
      "once the table no longer names it, Agent Plus lists OpenCode lead without steward or crown, and its tab and row have no crown", plain);
  } finally {
    clearInterval(timer);
    await call(UNLISTEN);
    try { fs.rmSync(path.join(data, 'stewards.json'), { force: true }); } catch (_) { /* gone */ }
  }
}

module.exports = { run };
