// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * setModel() of this extension's Agent Plus source (src/host/set-model.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSetModel, noticeText, languageOf } = require('../../src/host/set-model');
const { createModelFiles } = require('../../src/host/model-file');

const ID = 'ses_0000000000SETMODEL001';
const A = { id: 'amazon-bedrock/model-a', invokeId: 'model-a', name: 'Model A', providerId: 'amazon-bedrock' };
const B = { id: 'amazon-bedrock/model-b', invokeId: 'model-b', name: 'Model B', providerId: 'amazon-bedrock' };
const C = { id: 'amazon-bedrock/model-c', invokeId: 'model-c', name: 'Model C', providerId: 'amazon-bedrock' };
const EFFORTS = { [A.id]: ['low', 'high', 'default'], [B.id]: ['medium', 'max', 'default'], [C.id]: [] };
const BY = { key: 'codex:0199a1b2-sup1', title: 'Codex lead' };

/* A conversation as src/host/model-choice.js gives it, on a backend that resets the effort to 'default' when the model
   changes, as OpenCode 2.4.1 does. */
function conversation(model, effort) {
  const calls = [];
  const c = {
    modelName: model,
    effort,
    calls,
    options: () => (EFFORTS[c.modelName] && EFFORTS[c.modelName].length ? [{ id: 'effort', value: c.effort, values: EFFORTS[c.modelName].map((v) => ({ value: v, name: v })) }] : []),
    async setModel(m) { calls.push(['setModel', m.id]); c.modelName = m.id; c.effort = EFFORTS[m.id].length ? 'default' : ''; },
    async setOption(id, v) { calls.push(['setOption', id, v]); if (id === 'effort') c.effort = v; },
    preferEffort(v) { calls.push(['preferEffort', v]); },
    on() { return () => {}; },
  };
  return c;
}

function setup(t, { open = null, state = 'stopped', keep } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-set-model-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = createModelFiles({ dir: () => dir, models: () => [A, B, C], now: () => 1765555200000 });
  const notices = [], lines = [], kept = [];
  const entries = new Map(open ? [[ID, { conversation: open, state, title: 'Docs pass' }]] : []);
  const s = createSetModel({
    manager: { get: (id) => entries.get(id) || null },
    models: async () => [A, B, C],
    files,
    keep: keep || (async (id, choice) => { kept.push([id, choice]); return true; }),
    title: () => 'Docs pass',
    notify: (text) => notices.push(text),
    language: () => 'en',
    now: () => 1765555300000,
    log: (l) => lines.push(l),
  });
  return { s, dir, files, notices, lines, kept, read: () => JSON.parse(fs.readFileSync(path.join(dir, `${ID}.model.json`), 'utf8')) };
}

test('open here: the model and the effort change as when the user picks them', async (t) => {
  const conv = conversation(A.id, 'low');
  const s = setup(t, { open: conv });
  const r = await s.s.setModel(ID, { model: B.id, effort: 'max', by: BY, shown: true });
  assert.deepEqual(r, { outcome: 'set', reason: '', model: B.id, effort: 'max', label: 'Model B', from: { model: A.id, effort: 'low' } });
  assert.deepEqual(conv.calls, [['setModel', B.id], ['setOption', 'effort', 'max']]);
  assert.deepEqual([s.read().model, s.read().effort, s.read().change], [B.id, 'max', { by: BY.key, byTitle: BY.title, at: 1765555300000, from: { model: A.id, effort: 'low' } }]);
  assert.deepEqual(s.notices, ['Supervisor "Codex lead" changed the model of "Docs pass" to Model B, effort max, as you asked.']);
  assert.match(s.lines[0], /^the supervisor Codex lead changed the model of ses_0000000000SETMODEL001 to amazon-bedrock\/model-b, effort max, from amazon-bedrock\/model-a low$/);
});

test('open here: a model named without its provider, and an effort on its own', async (t) => {
  const conv = conversation(A.id, 'low');
  const s = setup(t, { open: conv });
  assert.equal((await s.s.setModel(ID, { model: 'model-b', by: BY })).model, B.id);
  const effortOnly = await s.s.setModel(ID, { effort: 'medium', by: BY });
  assert.deepEqual([effortOnly.outcome, effortOnly.model, effortOnly.effort], ['set', B.id, 'medium']);
  const same = await s.s.setModel(ID, { model: B.id, effort: 'medium', by: BY });
  assert.deepEqual([same.outcome, same.from], ['unchanged', { model: B.id, effort: 'medium' }]);
  assert.equal(s.notices.length, 2, 'no change, no notice');
});

test('refused: an unlisted model, an effort the model does not take, an effort for a model without efforts, and a call that names neither', async (t) => {
  const s = setup(t, { open: conversation(A.id, 'low') });
  const r = await s.s.setModel(ID, { model: 'other/model-z', by: BY });
  assert.deepEqual([r.outcome, r.reason], ['refused', 'OpenCode does not offer other/model-z; it can switch to: Model A (amazon-bedrock/model-a), Model B (amazon-bedrock/model-b), Model C (amazon-bedrock/model-c)']);
  assert.deepEqual([(await s.s.setModel(ID, { effort: 'max', by: BY })).reason], ['amazon-bedrock/model-a takes low, high, default, not max']);
  const c = setup(t, { open: conversation(C.id, '') });
  assert.deepEqual([(await c.s.setModel(ID, { effort: 'high', by: BY })).reason], ['OpenCode offers no effort for amazon-bedrock/model-c']);
  assert.deepEqual([(await s.s.setModel(ID, { by: BY })).reason, (await s.s.setModel('not an id!', { model: A.id })).reason],
    ['name a model, an effort or both', 'that is not an OpenCode conversation id']);
  assert.equal(fs.existsSync(path.join(s.dir, `${ID}.model.json`)), false, 'nothing was written');
});

test('a new model that does not offer the effort keeps its own, and says so', async (t) => {
  const conv = conversation(A.id, 'low');
  const s = setup(t, { open: conv });
  const r = await s.s.setModel(ID, { model: B.id, effort: 'low', by: BY });
  assert.deepEqual([r.outcome, r.effort, r.reason], ['set', 'default', 'amazon-bedrock/model-b takes medium, max, default, not low, so the effort is default']);
});

test('during a turn the model waits for the next message, and its effort is chosen then', async (t) => {
  const conv = conversation(A.id, 'low');
  const s = setup(t, { open: conv, state: 'working' });
  const r = await s.s.setModel(ID, { model: B.id, effort: 'max', by: BY });
  assert.deepEqual(conv.calls, [['setModel', B.id], ['preferEffort', 'max']]);
  assert.deepEqual([r.outcome, r.reason], ['set', 'the effort is set with the model before the next message, if amazon-bedrock/model-b offers it']);
  assert.deepEqual([r.effort, s.read().model, s.read().effort, !!s.read().change], ['max', B.id, 'max', true], 'the effort asked for, not the old model\'s option read during the turn');
  assert.deepEqual(s.notices, ['Supervisor "Codex lead" changed the model of "Docs pass" to Model B, effort max, as you asked.']);
  conv.effort = 'max';
  s.files.write(ID, conv);
  assert.deepEqual([s.read().effort, s.read().change && s.read().change.from], ['max', { model: A.id, effort: 'low' }], 'the change stays once the turn ends with that effort');
});

test('a backend error is answered with failed, and the file is not written', async (t) => {
  const conv = conversation(A.id, 'low');
  conv.setModel = async () => { throw new Error('OpenCode went away'); };
  const s = setup(t, { open: conv });
  assert.deepEqual(await s.s.setModel(ID, { model: B.id, by: BY }), { outcome: 'failed', reason: 'OpenCode went away', model: A.id, effort: 'low', label: A.id, from: { model: A.id, effort: 'low' } });
  assert.equal(fs.existsSync(path.join(s.dir, `${ID}.model.json`)), false);
});

test('shown nowhere: the choice is kept until the conversation opens', async (t) => {
  const s = setup(t);
  s.files.writeKept(ID, { model: A.id, effort: 'low' });
  const r = await s.s.setModel(ID, { model: B.id, effort: 'max', by: BY, shown: false });
  assert.deepEqual(r, { outcome: 'set', reason: 'no window shows the conversation; it uses this from when it opens', model: B.id, effort: 'max', label: 'Model B', from: { model: A.id, effort: 'low' } });
  assert.deepEqual(s.kept, [[ID, { model: B.id, effort: 'max' }]]);
  assert.deepEqual([s.read().model, s.read().effort, s.read().change.told, s.read().change.from], [B.id, 'max', false, { model: A.id, effort: 'low' }]);
  assert.deepEqual(s.notices, [], 'no window shows it, so no notice yet');
  const same = await s.s.setModel(ID, { model: B.id, by: BY, shown: false });
  assert.equal(same.outcome, 'unchanged');
  const failing = setup(t, { keep: async () => false });
  assert.deepEqual([(await failing.s.setModel(ID, { model: B.id, by: BY })).outcome], ['failed']);
});

test('the notice in English and in Chinese, as the supervisor badge picks its language', () => {
  assert.equal(noticeText('zh', { supervisor: 'Codex lead', conversation: 'Docs pass', label: 'Model B', effort: 'max' }),
    '主管「Codex lead」按你的要求把「Docs pass」的模型改成了 Model B，档位 max。');
  assert.equal(noticeText('en', { supervisor: 'Codex lead', conversation: 'Docs pass', label: 'Model C', effort: '' }),
    'Supervisor "Codex lead" changed the model of "Docs pass" to Model C, as you asked.');
  assert.deepEqual([languageOf('auto', 'zh-cn'), languageOf('auto', 'en'), languageOf('chinese', 'en'), languageOf('english', 'zh-tw')], ['zh', 'en', 'zh', 'en']);
});
