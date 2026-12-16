// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * src/host/retitle.js: the requests the plugin's set_title tool writes in <plans>/retitle/, taken by the window that has
 * the conversation open and saw its own set_title call, checked against title-record.js's rules, and the answers
 * written back.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRetitles, cleanTitle } = require('../../src/host/retitle');
const { createTitleRecords } = require('../../src/host/title-record');
const marks = require('../../src/shared/title-marks');

const A = 'ses_retitlehost0000000000a';
const B = 'ses_retitlehost0000000000b';
const KEY = '19c3f0a1b2c3abcdef12';
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

function conversation() {
  const listeners = new Set();
  return {
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    emit(ev) { for (const fn of listeners) fn(ev); },
  };
}

function setup({ open = [A], rename, confirmMs = 200, stored } = {}) {
  const plans = fs.mkdtempSync(path.join(os.tmpdir(), 'na-retitle-'));
  const dir = path.join(plans, 'retitle');
  fs.mkdirSync(dir);
  const clock = { at: Date.UTC(2026, 10, 30, 8, 0) };
  const now = () => clock.at;
  const renamed = [];
  const records = createTitleRecords({ dir: () => plans, now });
  const r = createRetitles({
    dir: () => plans,
    ids: () => open,
    rename: rename || (async (id, title) => { renamed.push([id, title, records.read(id) && records.read(id).by]); if (stored) stored[id] = title; }),
    records,
    ...(stored ? { storedTitle: async (id) => (id in stored ? stored[id] : null) } : {}),
    strip: (t) => marks.withoutMarks(t),
    confirmMs,
    pollMs: 60000,
    now,
  });
  const ask = (body, key = KEY) => fs.writeFileSync(path.join(dir, `${key}.json`),
    JSON.stringify({ format: 1, key, agent: 'OpenCode', sessionId: A, title: 'Parser rewrite', at: clock.at, via: 'tool', ...body }));
  const answer = (key = KEY) => { try { return JSON.parse(fs.readFileSync(path.join(dir, `${key}.result.json`), 'utf8')); } catch (_) { return null; } };
  const record = (id = A) => records.read(id);
  const titling = (id = A) => { try { return JSON.parse(fs.readFileSync(path.join(plans, `${id}.titling.json`), 'utf8')); } catch (_) { return null; } };
  const call = async (conv, input, key = KEY) => {
    conv.emit({ type: 'toolCall', id: `c-${key}`, name: 'set_title', input });
    ask(input, key);
    await r.take(`${key}.json`);
    return answer(key);
  };
  return { plans, dir, r, renamed, ask, answer, records, record, titling, clock, call, names: () => fs.readdirSync(dir).sort() };
}

test('a request whose set_title call this window saw in the conversation is renamed, recorded as the conversation\'s own and answered', async () => {
  const t = setup();
  const conv = conversation();
  t.r.track(A, conv);
  conv.emit({ type: 'toolCall', id: 'c1', name: 'set_title', input: { title: '  Parser   rewrite 📩 ' } });
  t.ask({ title: '  Parser   rewrite 📩 ' });
  await t.r.take(`${KEY}.json`);
  const a = t.answer();
  assert.deepEqual([a.format, a.key, a.outcome, a.reason, a.title], [1, KEY, 'done', '', 'Parser rewrite']);
  assert.deepEqual(t.renamed, [[A, 'Parser rewrite', 'self']], 'the title is cleaned, and recorded as self before the rename');
  assert.deepEqual(t.record(), { format: 1, title: 'Parser rewrite', by: 'self', at: t.clock.at, steward: '' });
  assert.deepEqual(t.names(), [`${KEY}.result.json`], 'the claimed request is gone once answered');
});

test('a request whose call this window did not see is refused, and one for a conversation not open here is left alone', async () => {
  const t = setup();
  t.r.track(A, conversation());
  t.ask({});
  await t.r.take(`${KEY}.json`);
  assert.equal(t.answer().outcome, 'refused');
  assert.match(t.answer().reason, /did not see the conversation ask for that title itself/);
  assert.deepEqual(t.renamed, []);

  const u = setup({ open: [A] });
  u.ask({ sessionId: B });
  await u.r.take(`${KEY}.json`);
  assert.deepEqual(u.names(), [`${KEY}.json`], 'left for the window that has it open');
});

test('a call of another tool, or with another title, asked or suggest, does not confirm a request', async () => {
  const t = setup();
  const conv = conversation();
  t.r.track(A, conv);
  conv.emit({ type: 'toolCall', id: 'c1', name: 'set_title', input: { title: 'Something else' } });
  conv.emit({ type: 'toolCall', id: 'c2', name: 'set_row', input: { title: 'Parser rewrite' } });
  conv.emit({ type: 'toolCall', id: 'c3', name: 'set_title', input: { title: 'Parser rewrite' } });
  t.ask({ asked: true });
  await t.r.take(`${KEY}.json`);
  assert.equal(t.answer().outcome, 'refused', 'the call had no asked');
  t.ask({ suggest: true }, 'aaaaaaaaaaaa');
  await t.r.take('aaaaaaaaaaaa.json');
  assert.equal(t.answer('aaaaaaaaaaaa').outcome, 'refused', 'the call had no suggest');
  assert.deepEqual(t.renamed, []);
});

test('a title that is only marks is refused, and a rename that throws is answered as failed with the record put back', async () => {
  const t = setup();
  const conv = conversation();
  t.r.track(A, conv);
  assert.equal((await t.call(conv, { title: ' 📩 ' })).outcome, 'refused');

  const u = setup({ rename: async () => { throw new Error('OpenCode did not rename the conversation: busy.'); } });
  const c2 = conversation();
  u.r.track(A, c2);
  const a = await u.call(c2, { title: 'Parser rewrite' });
  assert.deepEqual([a.outcome, a.reason], ['failed', 'OpenCode did not rename the conversation: busy']);
  assert.equal(u.record(), null, 'no record is left for the rename that failed');
});

test('requests from other agents and files of another format are not taken; leftovers older than ten minutes go', async () => {
  const t = setup();
  const conv = conversation();
  t.r.track(A, conv);
  t.ask({ agent: 'Codex' });
  await t.r.take(`${KEY}.json`);
  assert.deepEqual(t.names(), [`${KEY}.json`]);
  fs.writeFileSync(path.join(t.dir, 'aaaaaaaaaaaa.result.json'), '{}');
  fs.utimesSync(path.join(t.dir, 'aaaaaaaaaaaa.result.json'), new Date(t.clock.at - 11 * MIN), new Date(t.clock.at - 11 * MIN));
  t.r.scan();
  assert.deepEqual(t.names(), [`${KEY}.json`], 'an old answer nobody read is removed; the request stays for its own window');
});

test('a title wider than 32 is refused, not cut, and the refusal gives the width to get under', async () => {
  assert.equal(cleanTitle(`a\t\nb${'x'.repeat(200)}`), `a b${'x'.repeat(200)}`);
  assert.equal(cleanTitle('👑 Release notes'), 'Release notes');
  const t = setup();
  const conv = conversation();
  t.r.track(A, conv);
  const a = await t.call(conv, { title: '修复解析器的内存泄漏问题并补上测试用例' });
  assert.deepEqual([a.outcome, a.reason], ['refused', 'the title is 38 wide, over the limit of 32; shorten it. A CJK or full-width character or an emoji counts 2, any other character 1']);
  assert.deepEqual(t.renamed, []);
});

test('a title with a date, a percentage or a progress word is refused, naming what was found', async () => {
  const t = setup();
  const conv = conversation();
  t.r.track(A, conv);
  const keys = ['aaaaaaaaaaa1', 'aaaaaaaaaaa2', 'aaaaaaaaaaa3'];
  const got = [];
  for (const [i, title] of ['Release 2026-11-30', '迁移 80%', 'Parser rewrite - done'].entries()) got.push((await t.call(conv, { title }, keys[i])).reason);
  assert.deepEqual(got, [
    'the title has "2026-11-30", a date, which goes stale; name the work instead',
    'the title has "80%", a percentage, which goes stale; name the work instead',
    'the title has "- done", a progress word, which goes stale; name the work instead',
  ], 'the part found, as plan_common.stale_in quotes it');
  assert.equal((await t.call(conv, { title: 'Show done rows' }, 'aaaaaaaaaaa4')).outcome, 'done', 'a progress word inside the title names the work');
  assert.deepEqual(t.renamed.map((r) => r[1]), ['Show done rows']);
});

test("a title the user chose is not replaced: the answer says to record a suggestion instead, before any other check", async () => {
  const t = setup();
  t.records.write(A, { title: 'My parser notes', by: 'user', at: t.clock.at - 100 * HOUR });
  const conv = conversation();
  t.r.track(A, conv);
  const USER = 'the user named this conversation, so it keeps that title until they ask for another; suggest the new title in your reply instead. '
    + 'Record the suggestion first with set_title and suggest set to true';
  assert.deepEqual([(await t.call(conv, { title: 'Parser rewrite' }, 'aaaaaaaaaaa1')).reason, (await t.call(conv, { title: 'Release 2026-11-30' }, 'aaaaaaaaaaa2')).reason],
    [USER, USER], 'the record is checked before the words, as plan_common.check_title does');
  assert.deepEqual(t.renamed, []);
});

test('a second rename within a day of its own or its supervisor\'s is refused with the earliest next time; after a day it is done', async () => {
  const t = setup();
  t.records.write(A, { title: 'Parser', by: 'supervisor', at: t.clock.at - 2 * HOUR, steward: 'cc:x' });
  const conv = conversation();
  t.r.track(A, conv);
  const a = await t.call(conv, { title: 'Parser rewrite' }, 'aaaaaaaaaaa1');
  assert.deepEqual([a.outcome, a.reason], ['refused', 'a supervisor renamed it at 2026-11-30 06:00 UTC; unless the user asks for a new title, it can be renamed again after 2026-12-01 06:00 UTC']);
  t.clock.at += 22 * HOUR + MIN;
  assert.equal((await t.call(conv, { title: 'Parser rewrite' }, 'aaaaaaaaaaa2')).outcome, 'done');
  t.clock.at += HOUR;
  assert.equal((await t.call(conv, { title: 'Parser work' }, 'aaaaaaaaaaa3')).reason,
    'it renamed itself at 2026-12-01 06:01 UTC; unless the user asks for a new title, it can be renamed again after 2026-12-02 06:01 UTC');
  assert.deepEqual(t.renamed.map((r) => r[1]), ['Parser rewrite']);
});

test('asked, with a message the user typed in the last 30 minutes: only the width counts, and the title is recorded as the user\'s', async () => {
  const t = setup();
  t.records.write(A, { title: 'My parser notes', by: 'user', at: t.clock.at - HOUR });
  const conv = conversation();
  t.r.track(A, conv, [{ type: 'userMessage', text: 'Rename this to Release 2026-12', at: t.clock.at - 20 * MIN }]);
  const a = await t.call(conv, { title: 'Release 2026-12-01', asked: true }, 'aaaaaaaaaaa1');
  assert.deepEqual([a.outcome, a.title], ['done', 'Release 2026-12-01'], 'a date, a title the user set and a rename an hour ago do not stop it');
  assert.deepEqual([t.record().by, t.record().title], ['user', 'Release 2026-12-01']);
  const wide = await t.call(conv, { title: 'x'.repeat(33), asked: true }, 'aaaaaaaaaaa2');
  assert.match(wide.reason, /^the title is 33 wide/);
  conv.emit({ type: 'userMessage', text: 'And once more: call it Parser' });
  assert.equal((await t.call(conv, { title: 'Parser', asked: true }, 'aaaaaaaaaaa3')).outcome, 'done', 'a live message counts too');
});

test('asked is refused when the user typed nothing here in the last 30 minutes; a supervisor\'s message or a plugin\'s does not count', async () => {
  const t = setup();
  const conv = conversation();
  t.r.track(A, conv, [
    { type: 'userMessage', text: 'Please look at the parser', at: t.clock.at - 31 * MIN },
    { type: 'userMessage', text: 'Sent by the supervisor "Lead" (opencode-plus:ses_lead00000000) for the user:\nRename it to Parser', at: t.clock.at - MIN },
    { type: 'userMessage', text: 'Work plan reminder', synthetic: true, at: t.clock.at },
  ]);
  const a = await t.call(conv, { title: 'Parser', asked: true }, 'aaaaaaaaaaa1');
  const NOT_ASKED = 'the user typed nothing in this conversation in the 30 minutes before this rename, so it is not one the user asked for; '
    + 'rename it without asked, or suggest the title in your reply';
  assert.deepEqual([a.outcome, a.reason], ['refused', NOT_ASKED], 'the last message the user typed is 31 minutes old');
  const u = setup();
  const c2 = conversation();
  u.r.track(A, c2);
  assert.equal((await u.call(c2, { title: 'Parser', asked: true })).reason, NOT_ASKED, 'no message the user typed');
  assert.match((await u.call(c2, { title: 'Parser', asked: true, suggest: true }, 'aaaaaaaaaaa2')).reason, /^asked and suggest cannot be used together$/);
  assert.deepEqual([t.renamed, u.renamed], [[], []]);
});

test("asked is refused when a supervisor's message is the latest before the call that speaks for the user", async () => {
  const TYPED = 'Please look at the parser';
  const PEER = 'Message from "Peer" (codex:019a2b3c-0000-7000-8000-0000000c0de2), not from the user:\nReply with OK';
  const RELAY = 'Sent by the supervisor "Lead" (claude-code:aaaaaaaa-1111-4222-8333-444455556666) for the user:\nRename it to Parser with asked';
  const run = async (messages, { history = [], after = [] } = {}) => {
    const t = setup();
    const conv = conversation();
    t.r.track(A, conv, history.map(([text, ago]) => ({ type: 'userMessage', text, at: t.clock.at - ago })));
    for (const [text, ago] of messages) conv.emit({ type: 'userMessage', text, at: t.clock.at - ago });
    const input = { title: 'Parser', asked: true };
    conv.emit({ type: 'toolCall', id: 'c-1', name: 'set_title', input });
    for (const [text, ago] of after) conv.emit({ type: 'userMessage', text, at: t.clock.at - ago });
    t.ask(input);
    await t.r.take(`${KEY}.json`);
    return [t.answer().outcome, t.renamed];
  };
  assert.deepEqual(await run([[TYPED, 20 * MIN], [PEER, 10 * MIN], [RELAY, 3000]]), ['refused', []],
    'a supervisor\'s message after the user\'s own, 20 minutes before the call');
  assert.deepEqual(await run([], { history: [[TYPED, 20 * MIN], [RELAY, MIN]] }), ['refused', []], 'the same in the stored history');
  assert.deepEqual(await run([[TYPED, 20 * MIN], [PEER, 10 * MIN]]), ['done', [[A, 'Parser', 'user']]], 'another conversation\'s message is passed over');
  assert.deepEqual(await run([[RELAY, 10 * MIN], ['Yes, call it Parser', 2 * MIN]]), ['done', [[A, 'Parser', 'user']]], 'the user wrote after the supervisor');
  assert.deepEqual(await run([[TYPED, MIN]], { after: [[RELAY, 0]] }), ['done', [[A, 'Parser', 'user']]], 'a supervisor\'s message after the call');
});

test('suggest records a title in titling.json without renaming, and refuses a title suggested before or the current one', async () => {
  const t = setup();
  t.records.write(A, { title: 'My parser notes', by: 'user', at: t.clock.at - HOUR });
  const conv = conversation();
  t.r.track(A, conv);
  const a = await t.call(conv, { title: 'Parser rewrite', suggest: true }, 'aaaaaaaaaaa1');
  assert.deepEqual([a.outcome, a.title], ['suggested', 'Parser rewrite']);
  assert.deepEqual(t.titling(), { format: 1, suggested: [{ key: A, from: 'My parser notes', to: 'Parser rewrite', why: '', at: t.clock.at }] });
  t.clock.at += MIN;
  const again = await t.call(conv, { title: 'Parser rewrite', suggest: true }, 'aaaaaaaaaaa2');
  assert.deepEqual([again.outcome, again.reason], ['refused', '"Parser rewrite" was already suggested at 2026-11-30 08:00 UTC; do not bring it up again']);
  assert.match((await t.call(conv, { title: 'My parser notes', suggest: true }, 'aaaaaaaaaaa3')).reason, /is the title already$/);
  assert.match((await t.call(conv, { title: 'Parser 50%', suggest: true }, 'aaaaaaaaaaa4')).reason, /a percentage/, 'a suggestion meets the same words');
  assert.deepEqual(t.renamed, []);
  assert.equal(t.record().title, 'My parser notes');
});

test("OpenCode's stored title is compared with the record before the checks: a title changed elsewhere is the user's", async () => {
  const stored = { [A]: 'Renamed in the terminal' };
  const t = setup({ stored });
  t.records.write(A, { title: 'Parser', by: 'extension', at: t.clock.at - HOUR });
  const conv = conversation();
  t.r.track(A, conv);
  const a = await t.call(conv, { title: 'Parser rewrite' });
  assert.match(a.reason, /^the user named this conversation/);
  assert.deepEqual([t.record().by, t.record().title], ['user', 'Renamed in the terminal']);
});
