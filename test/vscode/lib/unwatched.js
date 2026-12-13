// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The unwatched-wait step, on the fake backend: a conversation led by the stand-in supervisor of lib/steward.js, whose
 * plan has a row waiting on the build, is checked through api.test.unwatched.check() with the clock set ahead. Its lead
 * is told after half an hour idle and again an hour after that, through Agent Plus's deliver(), and the record of it is
 * kept in this extension's global storage. While a background command runs, the next check sends nothing and ends
 * that round; once the conversation is idle half an hour after the command's own turn, the lead is told again from the
 * first notice. No notice is sent for a row waiting on the user. Before that, the plan bar's supervisor label is
 * checked in English, in Chinese and in a narrow bar.
 */
const fs = require('fs');
const path = require('path');
const { DOCS, STAND_IN, SET_LIST } = require('./steward');

const EDITOR = '#workbench\\.parts\\.editor';
const LANG_KEY = 'supervisorBadgeLanguage';
const MIN = 60000;
const HEAD = 'Supervisor notice from OpenCode Agent Plus, not a message from the user. Conversations you manage changed:\n';
const TAIL = '\nFor each of these: if a command can tell when the wait is over, ask the conversation to start one background command that exits then. If none can, ask it to check once now. If the row waits for a person to act, leave it.'
  + '\nRead one with the supervisor skill\'s steward-peek.py only if you need its latest reply. If none of it needs the user, reply with exactly [[quiet]] or a single dash.';
const ROW = { title: 'Wait for the nightly build', state: 'waiting', waitingOn: 'build', note: 'CI run on main' };
const SYSTEM = { darwin: 'macOS', win32: 'Windows' }[process.platform];

/* t: { page, call, ext, check, shot, until, sleep, frameWith, folder, root, plans } */
async function run(t) {
  const { page, call, ext, check, shot, until, sleep, frameWith } = t;
  const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; } };
  const gotNow = async () => (await call('return globalThis.__opencodeAgentPlusStewardStandIn.got;')) || [];
  const look = (at) => ext('return api.test.unwatched.check(arg);', at, 90000);
  const snapshot = (id) => ext('return api.test.snapshot(arg);', id);
  const standDir = path.join(t.root, 'unwatched-stand-in-plans');
  const entry = path.join(standDir, 'windows', `${process.pid}.json`);
  const show = () => {
    fs.mkdirSync(path.dirname(entry), { recursive: true });
    fs.writeFileSync(entry, JSON.stringify({ pid: process.pid, at: Date.now(), name: 'stand-in window', sessions: [DOCS.sessionId] }));
  };
  show();
  const showing = setInterval(show, 20000);
  let planFile = '';
  try {
    // U1. The conversation, its lead and its plan.
    const reg = await until(() => ext('return api.test.agentPlus.accepted ? api.test.agentPlus : null;'), 60000);
    const stand = await call(STAND_IN, { list: [{ ...DOCS, lead: true }], dir: standDir, folder: t.folder });
    await call('await vscode.commands.executeCommand("workbench.action.editorLayoutSingle"); await vscode.commands.executeCommand("opencodeAgentPlus.newConversation"); return true;');
    const tab = await until(() => call(`const x = vscode.window.tabGroups.activeTabGroup.activeTab;
      return x && x.input instanceof vscode.TabInputCustom && /^opencodeagentplus-session:/.test(x.input.uri.toString()) ? x.input.uri.path.split("/")[1] : null;`), 30000);
    const id = tab || '';
    const chat = await frameWith(page, '#input', 30000);
    const idle = () => until(() => chat.evaluate(() => (document.body.dataset.status === 'idle' ? true : null)), 30000);
    const say = async (text) => {
      await chat.fill('#input', text);
      await chat.press('#input', 'Enter');
      await until(() => chat.evaluate((w) => [...document.querySelectorAll('#log .msg.user .bubble')].some((b) => b.textContent === w) || null, text), 15000);
      return idle();
    };
    const said = chat ? await say('Reply with only the word ready.') : false;
    const stewardFile = id ? await ext('return api.test.stewardFile(arg);', id) : '';
    const led = await until(() => { const s = readJson(stewardFile); return s && s.lead && s.lead.sessionId === DOCS.sessionId && s.lead.open === true ? s : null; }, 30000);
    planFile = path.join(t.plans, `${id}.json`);
    fs.writeFileSync(planFile, JSON.stringify({ format: 1, nodes: [{ title: 'Port the reader', state: 'done' }, ROW] }));
    const timing = await ext('return api.test.unwatched.timing();');
    check(!!reg && !!stand && stand.accepted && !!id && !!said && !!led && timing === true,
      'a conversation led by the stand-in is idle after a turn, its plan has a row waiting on the build, and the window looks for unwatched waits on a timer',
      { reg: !!reg, stand, id, said, led, timing });

    // U1b. The plan bar's supervisor label: the lead's title after "Supervisor:" or "主管：", as the badge language
    // setting says, and the title alone in a bar narrower than 400 pixels.
    if (chat) {
      const label = () => chat.evaluate(() => {
        const bar = document.querySelector('[data-agent-plus-plan-bar]');
        const sup = bar && bar.querySelector('.apb-sup');
        const words = sup && sup.querySelector('.apb-text');
        if (!sup || !words || bar.style.display === 'none') return null;
        const b = bar.getBoundingClientRect(), s = sup.getBoundingClientRect();
        return { text: words.textContent, lang: sup.lang, button: sup.getAttribute('role') === 'button', compact: bar.getAttribute('data-compact'),
          compass: !!sup.querySelector('svg'), inside: s.left >= b.left - 0.5 && s.right <= b.right + 0.5, cut: words.scrollWidth > words.clientWidth + 1 };
      });
      const labelIs = (text, compact) => until(async () => { const l = await label(); return l && l.text === text && l.compact === compact ? l : null; }, 15000);
      const setLang = (value) => call('await vscode.workspace.getConfiguration("opencodeAgentPlus").update(arg.key, arg.value, vscode.ConfigurationTarget.Global); return true;', { key: LANG_KEY, value });
      const picture = async (name, opts) => { await page.mouse.move(2, 450); await shot(name, { part: EDITOR, ...opts }); };
      const langWas = await call('return vscode.workspace.getConfiguration("opencodeAgentPlus").inspect(arg).globalValue;', LANG_KEY);
      const en = await labelIs(`Supervisor: ${DOCS.title}`, '0');
      check(!!en && en.lang === 'en' && en.button && en.compass && en.inside && !en.cut,
        'the plan bar ends with a compass and "Supervisor: <lead>" as a button that opens the lead', en || await label());
      await picture('uw1-plan-bar-supervisor', { features: ['plan bar', 'supervisor label'],
        expect: `Right above the message box, the plan bar as wide as the box: a list icon, "Plan", a bubble with a grey clock and "1" for the row waiting on the build, and at the right end a small compass and "Supervisor: ${DOCS.title}" followed by an arrow. The label is not cut off and does not overlap the bubble or the arrow.` });
      await setLang('chinese');
      const zh = await labelIs(`主管：${DOCS.title}`, '0');
      check(!!zh && zh.lang === 'zh-CN' && zh.inside && !zh.cut, 'with the badge language set to chinese the label reads "主管：<lead>"', zh || await label());
      await picture('uw2-plan-bar-supervisor-chinese', { features: ['plan bar', 'supervisor label', 'badge language'],
        expect: `The same plan bar, its supervisor label now in Chinese: the compass and "主管：${DOCS.title}", the lead's title unchanged. The Chinese characters are drawn as characters, not boxes. "Plan" and the bubble are as before.` });
      await setLang(langWas);
      await chat.evaluate(() => { document.querySelector('[data-agent-plus-plan-bar]').style.maxWidth = '340px'; });
      const narrowLabel = await labelIs(DOCS.title, '1');
      check(!!narrowLabel && narrowLabel.inside && !narrowLabel.cut, 'narrower than 400 pixels the label keeps the compass and the lead\'s title, without "Supervisor:"', narrowLabel || await label());
      await picture('uw3-plan-bar-supervisor-narrow', { features: ['plan bar', 'supervisor label'],
        expect: `The plan bar, only about 340 pixels wide: a list icon, the grey clock bubble with "1", and at the right end the compass and "${DOCS.title}" alone, with no "Supervisor:" before it; no "Plan" and no arrow.` });
      await chat.evaluate(() => { document.querySelector('[data-agent-plus-plan-bar]').style.maxWidth = ''; });
      await labelIs(`Supervisor: ${DOCS.title}`, '0');
    }

    // U2. Not told before half an hour; told at half an hour, in one message to the lead, with the record kept.
    const s1 = (await snapshot(id)) || {};
    const since = Math.max(Number(s1.lastReplyAt) || 0, Number(s1.lastUserAt) || 0) || Number(s1.lastActiveAt) || 0;
    const early = await look(since + 20 * MIN);
    const gotEarly = await gotNow();
    const first = await look(since + 31 * MIN);
    const got1 = await gotNow();
    const title = String(s1.title || '');
    /* The notice names the conversation by its key, with the id the extension registered under (src/host/source-id.js). */
    const oc = (await ext('return api.test.source.id;')) || 'opencode-plus';
    const name = title && title !== 'New conversation' ? `"${title}" (${oc}:${id})` : `a conversation (${oc}:${id})`;
    const text1 = got1.length ? got1[got1.length - 1].text : '';
    const opening = `${HEAD}- ${name} has been idle for 31 minutes, since `;
    const middle = ' UTC, and row 2 of its plan, "Wait for the nightly build", waits on the build: "CI run on main". '
      + (SYSTEM ? 'No background command or subagent of its own is running to wake it. OpenCode Agent Plus cannot see detached commands '
        + `or opencode runs on ${SYSTEM}, so one may still be running for it.`
        : 'No background command, subagent, opencode run or detached command of its own is running to wake it.')
      + '\nFor each of these: if a command can tell when the wait is over';
    check(Array.isArray(early) && early.length === 0 && gotEarly.length === 0 && Array.isArray(first) && first.length === 1 && first[0].outcome === 'submitted'
      && got1.length === 1 && got1[0].sessionId === DOCS.sessionId && text1.startsWith(opening) && text1.includes(middle) && text1.endsWith(TAIL),
    `nothing at 20 minutes idle; at 31 minutes the lead gets one notice naming the row and what it waits on${SYSTEM ? `, saying detached commands and opencode runs cannot be seen on ${SYSTEM}` : ''}`,
    { early, first: (first || []).map((d) => ({ outcome: d.outcome, rows: d.rows })), got: got1.map((g) => ({ to: g.sessionId, text: g.text })) });
    console.log(`  note  the lead got: ${JSON.stringify(text1)}`);
    const recordFile = await ext('return api.test.unwatched.file(arg);', id);
    const record = readJson(recordFile);
    const row = record && record.rows ? record.rows['2\nWait for the nightly build'] : null;
    check(!!record && record.format === 1 && record.lead === `claude-code:${DOCS.sessionId}` && !!row && row.sent === 1 && row.first === since + 31 * MIN
      && !recordFile.startsWith(t.plans), 'the record of the notice is kept in the global storage, not beside the plan', { recordFile, record });

    // U3. An hour after the first notice the lead gets a reminder, which says when it was first told.
    await look(since + 92 * MIN);
    const got2 = (await gotNow()).slice(1);
    check(got2.length === 1 && got2[0].text === `${HEAD}- ${name} is still idle, since ${new Date(since).toISOString().slice(11, 16)} UTC, and row 2 `
      + '"Wait for the nightly build" still waits on the build, with nothing of its own running to wake it. You were told 1 hour ago.'
      + TAIL,
    'an hour after the first notice the lead gets a reminder', { got: got2.map((g) => g.text) });

    // U4. While a background command runs, the next check sends nothing and the round ends. Once the command's turn is
    // over and the conversation has been idle half an hour, the lead gets a new first notice.
    const bgSaid = await say('Use the shell tool to start the command "sleep 8; echo bg-done" in the background, without waiting for it to finish. Then reply with only the word started and end your response at once.');
    const running = await until(async () => { const s = await snapshot(id); return s && s.activity === 'background' ? s : null; }, 10000, 200);
    const during = running ? await look(since + 3 * 60 * MIN) : null;
    const gone = !fs.existsSync(recordFile);
    /* OpenCode starts a turn by itself when the command ends, and that turn's reply says so. */
    const ended = await until(() => chat.evaluate(() => (document.body.dataset.status === 'idle'
      && document.getElementById('log').textContent.includes('The background command has ended') ? true : null)), 60000, 500);
    await until(async () => { const s = await snapshot(id); return s && s.activity === 'stopped' ? s : null; }, 10000, 200);
    const s2 = (await snapshot(id)) || {};
    const since2 = Math.max(Number(s2.lastReplyAt) || 0, Number(s2.lastUserAt) || 0);
    const before = (await gotNow()).length;
    const again = await look(since2 + 31 * MIN);
    const got3 = (await gotNow()).slice(before);
    check(!!bgSaid && !!running && Array.isArray(during) && during.length === 0 && gone && !!ended && Array.isArray(again) && again.length === 1
      && got3.length === 1 && got3[0].text.startsWith(opening) && got3[0].text.includes(middle),
    'while a background command runs, no notice is sent and the record is deleted; idle half an hour after its turn, the notices start over',
    { bgSaid, running: !!running, during, gone, ended: !!ended, again: (again || []).map((d) => d.outcome), got: got3.map((g) => g.text.slice(0, 200)) });

    // U5. The row waits on the user now: nothing is sent and the record goes.
    fs.writeFileSync(planFile, JSON.stringify({ format: 1, nodes: [{ title: 'Port the reader', state: 'done' }, { ...ROW, waitingOn: 'user', question: 'Which branch?' }] }));
    const before2 = (await gotNow()).length;
    const userRow = await look(since2 + 3 * 60 * MIN);
    check(Array.isArray(userRow) && userRow.length === 0 && (await gotNow()).length === before2 && !fs.existsSync(recordFile),
      'no notice is sent for a row waiting on the user, and the row\'s record goes', { userRow });

    await call(SET_LIST, []);
    await until(() => !fs.existsSync(stewardFile), 15000);
    await call('const st = globalThis.__opencodeAgentPlusStewardStandIn; if (st && st.registration) st.registration.dispose(); return true;');
    await call('await vscode.commands.executeCommand("workbench.action.closeActiveEditor"); return true;').catch(() => {});
    await sleep(500);
  } finally {
    clearInterval(showing);
    try { fs.unlinkSync(entry); } catch (_) { /* never written */ }
    if (planFile) { try { fs.unlinkSync(planFile); } catch (_) { /* never written */ } }
  }
}

module.exports = { run };
