// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A supervisor's message, delivered through the source's deliverAnswer() as Agent Plus delivers one. It goes into the
 * conversation without the message box, whose draft stays as it was; during a turn it waits in the queue with the
 * supervisor's compass and comes once the turn is over. The page draws it with a purple bar and tint, the time first,
 * then a badge naming the supervisor and a link that opens its conversation, and the supervisor's own sentences a shade
 * lighter. The badge's words follow VS Code's display language unless the setting names one. The light theme is checked
 * too, then a high contrast theme, where the text keeps the theme's own colour, and a narrow log, where the badge is
 * only the compass and the supervisor's name. The supervisor here is another of this extension's conversations, so
 * that its link can be followed in this window.
 */
const SCHEME = 'opencodeagentplus-session:';
const EDITOR = '#workbench\\.parts\\.editor';
const LIGHT = 'Default Light Modern';
const DARK = 'Default Dark Modern';
const CONTRAST = 'Default High Contrast';
const KEY = 'supervisorBadgeLanguage';
const DRAFT = 'half-written note, not to be sent yet';
const DRAFT2 = 'a second draft that stays put';
const EN_BODY = ['The build on main is green again.', "Run the unit tests next and post the count. (the supervisor's arrangement)", 'Reply with only the word two.'];
const QUEUED_BODY = ['Check the logs once this turn is over.', 'Reply with only the word four.'];
const ZH_BODY = ['主干上的构建又通过了。', '先把单元测试跑一遍，再把通过的条数告诉我。（主管的安排）', '有审批我来点。'];
/* Scrolls the log, and only the log, so that the latest supervisor's message sits in the middle of the part above the
   bottom bar, as the page's own scrollLogTo does: scrollIntoView would also scroll VS Code's frame around the page. */
const centreLast = (frame) => frame.evaluate(() => {
  const ms = document.querySelectorAll('#log .msg.user.supervisor');
  const log = document.getElementById('log'), bottom = document.getElementById('bottom');
  const l = log.getBoundingClientRect(), r = ms[ms.length - 1].getBoundingClientRect();
  log.scrollTop += (r.top + r.height / 2) - (l.top + (l.height - bottom.offsetHeight) / 2);
});

/* t: { page, call, ext, check, shot, until, sleep, frameWith, chatUris, front, real } */
async function run(t) {
  const { page, call, ext, check, shot, until, sleep, frameWith, chatUris, front, real } = t;
  const theme = (name) => call('await vscode.workspace.getConfiguration().update("workbench.colorTheme", arg, vscode.ConfigurationTarget.Global); return true;', name);
  const setting = (value) => call('await vscode.workspace.getConfiguration("opencodeAgentPlus").update(arg.key, arg.value, vscode.ConfigurationTarget.Global); return true;', { key: KEY, value });
  const inFront = () => call('const t = vscode.window.tabGroups.activeTabGroup.activeTab; return t && t.input instanceof vscode.TabInputCustom ? t.input.uri.path.split("/")[1] : "";');
  /* The pointer goes to the activity bar's edge before each picture, so that no button looks hovered. */
  const picture = async (name, opts) => { await page.mouse.move(2, 450); await shot(name, { part: EDITOR, ...opts }); };
  const turnMs = real ? 240000 : 30000;
  const deliver = (id, text, key) => ext('return api.test.source.deliverAnswer(arg.id, arg.text, { deliveryId: arg.key });', { id, text, key }, 20000);
  /* The supervisor is an OpenCode conversation, so its key on the first line is opencode-plus:<session id>. */
  const signed = (id, title, lines) => `Sent by the supervisor "${title}" (${id}) for the user:\n${lines.join('\n')}`;

  /* Opens a new conversation in one editor group across the window: its page and its session id. */
  const fresh = async () => {
    await call('await vscode.commands.executeCommand("workbench.action.editorLayoutSingle"); await vscode.commands.executeCommand("notifications.clearAll"); return vscode.commands.executeCommand("opencodeAgentPlus.newConversation");').catch(() => {});
    await sleep(1500);
    const f = await frameWith(page, '#input', 30000);
    const id = f ? await until(async () => (await inFront()) || null, 10000) : '';
    return { f, id };
  };
  const idle = (f) => until(() => f.evaluate(() => document.body.dataset.status === 'idle' || null), turnMs);
  const say = async (f, text) => {
    await f.fill('#input', text);
    await f.press('#input', 'Enter');
    await until(() => f.evaluate((w) => [...document.querySelectorAll('#log .msg.user .bubble')].some((b) => b.textContent === w) || null, text), 15000);
    return idle(f);
  };
  const setBox = (f, text) => f.evaluate((v) => {
    const i = document.getElementById('input');
    i.value = v;
    i.dispatchEvent(new Event('input', { bubbles: true }));
  }, text);
  /* What the page shows of the supervisor's messages, the queue and the message box. */
  const look = (f) => f.evaluate(() => {
    const shown = (e) => !!e && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0;
    const log = document.getElementById('log');
    const kids = [...log.children];
    const sups = [...log.querySelectorAll('.msg.user.supervisor')].map((m) => {
      const box = m.querySelector('.user-box'), meta = m.querySelector('.meta'), from = m.querySelector('.sup-from');
      const badge = m.querySelector('.sup-badge'), time = m.querySelector('.time'), own = m.querySelector('.sup-own');
      return {
        at: kids.indexOf(m), session: from ? from.dataset.session : '', lang: from ? from.lang : '',
        full: (m.querySelector('.sup-full') || {}).textContent || '', short: (m.querySelector('.sup-short') || {}).textContent || '',
        open: (m.querySelector('.sup-open') || {}).textContent || '', fullShown: shown(m.querySelector('.sup-full')),
        shortShown: shown(m.querySelector('.sup-short')), openShown: shown(m.querySelector('.sup-open')),
        own: [...m.querySelectorAll('.sup-own')].map((e) => e.textContent), body: m.querySelector('.bubble').textContent,
        timeFirst: !!meta && meta.firstElementChild === time, timeLeft: time ? Math.round(time.getBoundingClientRect().left) : -1,
        badgeAfterTime: !!badge && !!time && badge.getBoundingClientRect().left > time.getBoundingClientRect().right,
        bar: getComputedStyle(box).borderLeftColor, tint: getComputedStyle(box).backgroundColor,
        ownTint: own ? getComputedStyle(own).backgroundColor : '', ownPad: own ? `${getComputedStyle(own).paddingLeft} ${getComputedStyle(own).paddingRight}` : '',
        badgeFg: badge ? getComputedStyle(badge).color : '', ownFg: own ? getComputedStyle(own).color : '',
        compass: (() => { const s = badge && badge.querySelector('svg.sup-compass'); return s ? { width: Math.round(s.getBoundingClientRect().width), color: getComputedStyle(s).color } : null; })(),
        emoji: !!badge && /\u{1F9ED}/u.test(badge.textContent),
      };
    });
    const own = [...log.querySelectorAll('.msg.user:not(.supervisor)')].map((m) => ({ at: kids.indexOf(m), text: m.querySelector('.bubble').textContent,
      timeLeft: Math.round(m.querySelector('.time').getBoundingClientRect().left), bar: getComputedStyle(m.querySelector('.user-box')).borderLeftColor,
      tint: getComputedStyle(m.querySelector('.user-box')).backgroundColor }));
    /* The theme's blue, focus colour, page background and input background, as the page resolves them. */
    const probe = document.createElement('div');
    probe.style.cssText = 'color: var(--vscode-charts-blue); background: var(--page-bg); position: absolute; width: 0; height: 0;';
    const probe2 = document.createElement('div');
    probe2.style.cssText = 'color: var(--vscode-focusBorder, var(--vscode-textLink-foreground)); background: var(--vscode-input-background); position: absolute; width: 0; height: 0;';
    log.append(probe, probe2);
    const blue = getComputedStyle(probe).color, pageBg = getComputedStyle(probe).backgroundColor;
    const focus = getComputedStyle(probe2).color, inputBg = getComputedStyle(probe2).backgroundColor;
    probe.remove();
    probe2.remove();
    const replies = [...log.querySelectorAll('.msg.reply')].map((m) => ({ at: kids.indexOf(m), text: m.textContent }));
    return {
      sups, own, replies, blue, pageBg, focus, inputBg, users: log.querySelectorAll('.msg.user').length, input: document.getElementById('input').value, status: document.body.dataset.status,
      queued: [...document.querySelectorAll('#queued .chip')].map((c) => ({ sup: c.classList.contains('chip-sup'), from: ((c.querySelector('.chip-from') || {}).textContent || '').trim(),
        compass: !!c.querySelector('.chip-from svg.sup-compass'),
        text: (c.querySelector('.chip-text') || {}).textContent || '' })),
      line: log.textContent.includes('Sent by the supervisor'), width: log.clientWidth, light: document.body.classList.contains('vscode-light'),
      contrast: document.body.classList.contains('vscode-high-contrast'), fg: getComputedStyle(document.body).color,
    };
  });
  const toLast = (f) => f.evaluate(() => { const l = document.getElementById('log'); l.scrollTop = l.scrollHeight; });

  // S1. The supervisor: another conversation of this extension, with one message so that it is listed.
  const lead = await fresh();
  check(!!lead.f && !!lead.id, 'a conversation opens to stand in for the supervisor', lead.id);
  if (!lead.f || !lead.id) return;
  await say(lead.f, 'Reply with only the word lead.');

  // S2. The conversation the supervisor looks after, with a message of the user's own in English.
  let { f: chat, id } = await fresh();
  check(!!chat && !!id && id !== lead.id, 'a second conversation opens for the supervisor\'s messages', { id, lead: lead.id });
  if (!chat || !id) return;
  await say(chat, 'Reply with only the word one.');

  // S3. A supervisor's message while a draft is in the message box.
  await setBox(chat, DRAFT);
  const r1 = await deliver(id, signed(`opencode-plus:${lead.id}`, 'Fleet lead', EN_BODY), 'window-supervisor-1');
  const after1 = await until(async () => { const l = await look(chat); return l.sups.length === 1 && l.status === 'idle' && l.replies.some((r) => /two/.test(r.text)) ? l : null; }, turnMs);
  check(!!r1 && r1.outcome === 'submitted' && !!after1 && after1.input === DRAFT,
    "a supervisor's message is sent and answered, and the draft in the message box is kept", { r1, after1 });
  const s1 = after1 && after1.sups[0];
  const mine = after1 && after1.own[0];
  check(!!s1 && !after1.line && s1.session === lead.id && s1.body === EN_BODY.join('\n')
    && s1.own.length === 1 && s1.own[0] === EN_BODY[1] && s1.ownTint !== s1.tint,
  "the page leaves out the supervisor's first line, keeps its words, and gives the sentence the supervisor added a lighter shade", s1);
  check(!!s1 && !!mine && s1.timeFirst && s1.badgeAfterTime && Math.abs(s1.timeLeft - mine.timeLeft) <= 1 && s1.bar === 'rgb(192, 132, 252)' && s1.bar !== mine.bar,
    "its time lines up with the user's own messages, with the badge after it and a purple bar", { s1, mine });
  /* The colours Claude Code Plus gives the user's own messages: the bar in the focus colour, the fill 18% of the theme's
     blue over the input background in a dark theme. */
  /* rgb(r, g, b) from 0 to 255, or color(srgb r g b) from 0 to 1 as a color-mix() resolves to. */
  const rgb = (c) => { const n = (String(c).match(/[\d.]+/g) || []).slice(0, 3).map(Number); return /^color\(srgb/.test(String(c)) ? n.map((x) => x * 255) : n; };
  const mixed = (a, b, share) => rgb(a).map((x, i) => x * share + rgb(b)[i] * (1 - share));
  const near = (c, want) => rgb(c).length === 3 && want.length === 3 && rgb(c).every((x, i) => Math.abs(x - want[i]) <= 2);
  check(!!mine && mine.bar === after1.focus && near(mine.tint, mixed(after1.blue, after1.inputBg, 0.18)) && mine.tint !== s1.tint,
    "the user's own message has the theme's focus colour for its bar and a fill of 18% of the theme's blue over the input background",
    { mine, focus: after1.focus, blue: after1.blue, input: after1.inputBg, want: mixed(after1.blue, after1.inputBg, 0.18), sup: s1 && s1.tint });
  /* A supervisor's message folds as the user's do: at two lines, the three lines of this one fold behind Show more. */
  const foldTo = (n) => call('await vscode.workspace.getConfiguration("opencodeAgentPlus").update("foldedMessageLines", arg.n, vscode.ConfigurationTarget.Global); return true;', { n });
  const supFold = () => chat.evaluate(() => { const m = [...document.querySelectorAll('#log .msg.user.supervisor')].pop(); const c = m && m.querySelector('.fold-clip');
    return m ? { folded: c.classList.contains('folded'), more: !m.querySelector('.fold-more').hidden, height: c.getBoundingClientRect().height, full: c.scrollHeight } : null; });
  check(!!(await supFold()) && !(await supFold()).folded, "at the default eight lines the supervisor's three-line message is shown whole", await supFold());
  await foldTo(2);
  const sf = await until(async () => { const x = await supFold(); return x && x.folded ? x : null; }, 5000);
  check(!!sf && sf.more && sf.full > sf.height, "with opencodeAgentPlus.foldedMessageLines 2 the supervisor's three-line message folds behind Show more", sf || await supFold());
  await foldTo(undefined);
  await until(async () => { const x = await supFold(); return x && !x.folded ? x : null; }, 5000);
  check(!!s1 && !!s1.compass && s1.compass.width > 0 && s1.compass.color === s1.badgeFg && !s1.emoji,
    "the supervisor's badge has a compass drawn in the badge's own colour, and no compass emoji", s1 && { compass: s1.compass, badgeFg: s1.badgeFg, emoji: s1.emoji });
  check(!!s1 && s1.lang === 'en' && s1.full === 'Instruction from supervisor Fleet lead' && s1.open === 'Open the supervisor ↗' && s1.fullShown && s1.openShown && !s1.shortShown,
    "with VS Code in English, the badge reads as the supervisor's instruction and the link is in English", s1);
  await toLast(chat);
  await picture('sm1-supervisor-english-dark', { features: ['supervisor message', 'supervisor badge'],
    expect: `The chat tab with three messages: the user's "Reply with only the word one." in a box with a blue bar and a plainly blue background, its reply "one", then a box with a purple bar and a faint purple background. That box starts with its time in the same column as the user's message, then a rounded purple badge holding a small compass and "Instruction from supervisor Fleet lead", both in pale purple, and an underlined link "Open the supervisor ↗". Below are the three lines of the message; the middle one, ending "(the supervisor's arrangement)", sits on a slightly lighter purple patch in a lighter purple. No line starting "Sent by the supervisor". The reply "two" follows. The message box holds "${DRAFT}".` });

  // S4. A supervisor's message during a turn.
  await chat.fill('#input', 'Wait 6 seconds, then reply with only the word three.');
  await chat.press('#input', 'Enter');
  const busy = await until(async () => { const l = await look(chat); return l.status === 'working' ? l : null; }, 15000);
  await setBox(chat, DRAFT2);
  const r2 = await deliver(id, signed(`opencode-plus:${lead.id}`, 'Fleet lead', QUEUED_BODY), 'window-supervisor-2');
  const waiting = await until(async () => { const l = await look(chat); return l.queued.some((q) => q.sup) ? l : null; }, 5000);
  check(!!busy && !!r2 && r2.outcome === 'submitted' && !!waiting && waiting.status === 'working' && waiting.sups.length === 1
    && waiting.queued.length === 1 && waiting.queued[0].from === 'Fleet lead' && waiting.queued[0].compass && waiting.queued[0].text === QUEUED_BODY.join('\n'),
  "during a turn a supervisor's message is queued, with its compass and the supervisor's name, and does not show in the conversation yet", { r2, waiting });
  await picture('sm2-supervisor-queued-dark', { features: ['supervisor message', 'queue'],
    expect: `A turn is running (the status shows it working). Above the message box one queued row: "Queued", then a small drawn compass and "Fleet lead" in purple and the words "Check the logs once this turn is over. Reply with only the word four.", on a faint purple background with a purple edge on its left. The message box holds "${DRAFT2}".` });
  const after2 = await until(async () => { const l = await look(chat); return l.sups.length === 2 && l.status === 'idle' && l.replies.some((r) => /four/.test(r.text)) ? l : null; }, turnMs);
  const three = after2 && after2.replies.find((r) => /three/.test(r.text));
  check(!!after2 && !!three && after2.sups[1].at > three.at && after2.queued.length === 0 && after2.input === DRAFT2,
    "the queued message comes once the running turn has ended, after its reply, and the second draft is still in the box", after2);

  // S5. The badge follows VS Code's display language (English here), not the language of the user's messages; the setting picks one.
  for (const words of ['Say: 好的，先这样。', 'Say: 继续看日志。', 'Say: 先别动配置。']) await say(chat, words);
  await sleep(1000);
  const still = await look(chat);
  check(still.sups.length === 2 && still.sups.every((s) => s.lang === 'en' && s.full === 'Instruction from supervisor Fleet lead'),
    "with the user's own messages in Chinese, the badges stay in VS Code's display language", still.sups);
  await setting('chinese');
  const zh = await until(async () => { const l = await look(chat); return l.sups.every((s) => s.full === '主管「Fleet lead」的指示' && s.open === '打开主管 ↗' && s.lang === 'zh-CN') ? l : null; }, 10000);
  check(!!zh, "with the setting at chinese, every badge and link is Chinese; the supervisor's title stays as it is", zh && zh.sups);
  const r3 = await deliver(id, signed(`opencode-plus:${lead.id}`, '构建主管', ZH_BODY), 'window-supervisor-3');
  const after3 = await until(async () => { const l = await look(chat); return l.sups.length === 3 && l.status === 'idle' ? l : null; }, turnMs);
  const s3 = after3 && after3.sups[2];
  check(!!r3 && r3.outcome === 'submitted' && !!s3 && s3.full === '主管「构建主管」的指示' && s3.own.length === 1 && s3.own[0] === ZH_BODY[1],
    "a supervisor's message in Chinese gets the Chinese badge, and its sentence marked （主管的安排） the lighter shade", s3);
  await setting('auto');
  const auto = await until(async () => { const l = await look(chat); return l.sups.every((s) => s.lang === 'en' && /^Instruction from supervisor /.test(s.full)) ? l : null; }, 10000);
  await setting('english');
  const en = await until(async () => { const l = await look(chat); return l.sups.every((s) => s.lang === 'en' && /^Instruction from supervisor /.test(s.full)) ? l : null; }, 10000);
  await setting('chinese');
  const zh2 = await until(async () => { const l = await look(chat); return l.sups.every((s) => s.lang === 'zh-CN') ? l : null; }, 10000);
  check(!!auto && !!en && !!zh2, `the ${KEY} setting at auto follows VS Code's display language, and english or chinese puts every badge in that language`, { auto: !!auto, en: !!en, zh: !!zh2 });
  await centreLast(chat);
  await picture('sm3-supervisor-chinese-dark', { features: ['supervisor message', 'supervisor badge', 'badge language'],
    expect: `In the lower part of the log, scrolled to its end, the latest supervisor's message: a box with a purple bar and a faint purple background, its time first (in the same column as the user's own messages), then a rounded purple badge with its compass and "主管「构建主管」的指示", and an underlined "打开主管 ↗". Its three lines below; the middle one, "${ZH_BODY[1]}", sits on a slightly lighter purple patch in a lighter purple. Above it the user's own Chinese messages ("Say: 先别动配置。" and the like) with the blue bar; any earlier supervisor's message in sight has the Chinese badge "主管「Fleet lead」的指示", with its compass, too.` });

  // S6. The link opens the supervisor's conversation.
  await chat.evaluate(() => { const b = document.querySelectorAll('#log .sup-open'); b[b.length - 1].click(); });
  const opened = await until(async () => ((await inFront()) === lead.id ? true : null), 15000);
  check(!!opened, "Open the supervisor's conversation brings the supervisor's tab to the front", { front: await inFront(), lead: lead.id });
  await front(`${SCHEME}/${id}`);
  chat = await until(async () => ((await inFront()) === id ? frameWith(page, '#input', 5000) : null), 20000);
  if (!chat) { check(false, 'the conversation comes back to the front'); return; }

  // S7. The light theme.
  await theme(LIGHT);
  const light = await until(async () => { const l = await look(chat); return l.light && l.sups.length === 3 ? l : null; }, 15000);
  check(!!light && light.own.length > 0 && light.own.every((o) => o.bar === light.focus && near(o.tint, mixed(light.blue, light.inputBg, 0.12))),
    "in the light theme the user's own messages have the focus colour for their bar and a fill of 12% of the theme's blue over the input background",
    light && { own: light.own.map((o) => [o.bar, o.tint]), focus: light.focus, want: mixed(light.blue, light.inputBg, 0.12) });
  check(!!light && light.sups.every((s) => s.bar === 'rgb(124, 58, 237)') && light.sups[2].ownTint !== light.sups[2].tint,
    'in the light theme the bar is a deeper purple, the tint very faint, and the supervisor\'s sentence a shade more purple', light && light.sups.map((s) => [s.bar, s.tint, s.ownTint]));
  await centreLast(chat);
  await picture('sm4-supervisor-chinese-light', { features: ['supervisor message', 'light theme'],
    expect: 'The light theme: the supervisor\'s message has a deeper purple bar and a very faint purple background; its badge has dark purple words on a pale purple fill with a purple outline, and "打开主管 ↗" is underlined in dark purple. The sentence ending "（主管的安排）" sits on a slightly more purple patch in dark purple. The user\'s own messages keep their blue bar and a pale blue background that is plainly bluer than the page. Every word reads clearly.' });
  await theme(CONTRAST);
  const hc = await until(async () => { const l = await look(chat); return l.contrast && !l.light && l.sups.length === 3 ? l : null; }, 15000);
  check(!!hc && hc.own.every((o) => o.tint === hc.pageBg && o.bar === hc.focus),
    "in a high contrast theme the user's own messages have the theme's focus colour for their bar and no fill", hc && { own: hc.own.map((o) => [o.bar, o.tint]), page: hc.pageBg, focus: hc.focus });
  check(!!hc && hc.sups.every((s) => s.bar === 'rgb(192, 132, 252)' && s.badgeFg === hc.fg) && hc.sups[2].ownFg === hc.fg,
    "in a high contrast theme the bar stays purple and the badge and the supervisor's sentence take the theme's own text colour", hc && { fg: hc.fg, sups: hc.sups.map((s) => [s.bar, s.badgeFg, s.ownFg]) });
  check(!!hc && hc.sups.some((s) => s.own.length) && hc.sups.every((s) => !s.own.length || s.ownPad === '0px 0px'),
    "in a high contrast theme, where it has no fill, the supervisor's sentence has no padding at its left and right", hc && hc.sups.map((s) => [s.own.length, s.ownPad]));
  await picture('sm4b-supervisor-high-contrast', { features: ['supervisor message', 'high contrast theme'],
    expect: 'The high contrast theme on black: the supervisor\'s messages keep their purple bar and the badge its purple outline, with no tinted fill; the badge and every line are in the theme\'s own bright text colour, the link in the theme\'s link colour, and the sentence ending "（主管的安排）" is marked by a dashed purple line under it, with no extra space around it. Everything reads clearly.' });
  await theme(DARK);
  await sleep(1000);

  // S8. A narrow log.
  await call(`const folder = vscode.workspace.workspaceFolders[0].uri;
    for (const name of ["README.md", "notes.txt"]) await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.joinPath(folder, name)), { viewColumn: vscode.ViewColumn.Beside, preview: false });
    return true;`);
  chat = await frameWith(page, '#input', 20000);
  const narrow = chat ? await until(async () => { const l = await look(chat); return l.width <= 480 && l.sups.length === 3 && l.sups.every((s) => s.shortShown && !s.fullShown && !s.openShown) ? l : null; }, 10000) : null;
  check(!!narrow && narrow.sups[2].short === '构建主管' && narrow.sups[0].short === 'Fleet lead',
    "in a narrow log each badge shrinks to the compass and the supervisor's name, and the link beside it is left out", narrow || (chat && await look(chat)));
  if (chat) {
    await centreLast(chat);
    await picture('sm5-supervisor-narrow-dark', { features: ['supervisor message', 'narrow log'],
      expect: 'The editor area in three columns, the chat narrow in the left one. Each supervisor\'s message has its time, then a badge cut down to the compass and the name: "构建主管" on the latest, in the middle of the log; any earlier one in sight has "Fleet lead". No "打开主管" link beside a badge. The purple bar, the faint tint and the lighter supervisor\'s sentence are as before, and the text wraps normally in the narrow column, with nothing squeezed into a sliver.' });
    await chat.evaluate(() => { const b = document.querySelectorAll('#log .sup-badge'); b[b.length - 1].click(); });
    const opened2 = await until(async () => ((await inFront()) === lead.id ? true : null), 15000);
    check(!!opened2, "in a narrow log a click on the badge opens the supervisor's conversation", { front: await inFront() });
  }
  await setting('auto');
  await call(`const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((x) => x.input instanceof vscode.TabInputText);
    await vscode.window.tabGroups.close(tabs); await vscode.commands.executeCommand("workbench.action.editorLayoutSingle"); return true;`).catch(() => {});
  void chatUris;
}

module.exports = { run };
