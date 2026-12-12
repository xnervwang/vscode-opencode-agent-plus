// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The model file beside a conversation's plan (src/host/model-file.js): what it holds, that an unchanged file is not
 * written again, that a supervisor's change stays until the user picks another model or effort, and the shared
 * plan_common.read_model() reading it back.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createModelFiles, MAX_CHOICES } = require('../../src/host/model-file');
const { PYTHONS } = require('../../src/shared/python-runtime');

const ID = 'ses_0000000000MODELFILE01';
const A = { id: 'amazon-bedrock/model-a', name: 'Model A', providerId: 'amazon-bedrock' };
const B = { id: 'amazon-bedrock/model-b', name: 'Model B', providerId: 'amazon-bedrock' };
const HOOKS = path.join(__dirname, '..', '..', 'opencode-plugin', 'agent-work-plan', 'hooks');

/* A stand-in for the conversation object of src/host/model-choice.js, with a model, an effort option and events. */
function conversation(model, effort, efforts) {
  const listeners = new Set();
  const c = {
    modelName: model,
    effort,
    efforts,
    options: () => (c.efforts.length ? [{ id: 'mode', value: 'build', values: [] }, { id: 'effort', name: 'Effort', value: c.effort, values: c.efforts.map((v) => ({ value: v, name: v })) }] : []),
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    emit(ev) { for (const fn of [...listeners]) fn(ev); },
  };
  return c;
}

function setup(t, list = [A, B]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-model-file-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let clock = 1765555200000;
  const told = [];
  const files = createModelFiles({ dir: () => dir, models: () => list, now: () => clock, told: (id, change, rec) => told.push([id, change, rec.model]) });
  return { dir, files, told, file: path.join(dir, `${ID}.model.json`), tick: (ms) => { clock += ms; }, read: () => JSON.parse(fs.readFileSync(path.join(dir, `${ID}.model.json`), 'utf8')) };
}

test('the file holds the model, its label and effort, and the picker\'s models, with efforts for the current one only', (t) => {
  const s = setup(t);
  const conv = conversation(A.id, 'low', ['low', 'high', 'default']);
  assert.equal(s.files.write(ID, conv), true);
  assert.deepEqual(s.read(), { format: 1, agent: 'opencode-plus', writtenAt: 1765555200000, model: A.id, label: 'Model A', effort: 'low',
    choices: [{ model: A.id, label: 'Model A', efforts: ['low', 'high', 'default'] }, { model: B.id, label: 'Model B', efforts: [] }] });
  assert.deepEqual(fs.readdirSync(s.dir), [`${ID}.model.json`], 'no temporary file is left');
});

test('a file that would differ only in writtenAt is not rewritten; a new model or effort is written', (t) => {
  const s = setup(t);
  const conv = conversation(A.id, 'low', ['low', 'high']);
  s.files.write(ID, conv);
  s.tick(60000);
  assert.equal(s.files.write(ID, conv), false);
  assert.equal(s.read().writtenAt, 1765555200000);
  conv.effort = 'high';
  assert.equal(s.files.write(ID, conv), true);
  assert.deepEqual([s.read().effort, s.read().writtenAt], ['high', 1765555260000]);
});

test('a conversation on the agent\'s default model and without an effort option writes empty strings, and a model the picker does not list is named by its id', (t) => {
  const s = setup(t);
  s.files.write(ID, conversation('', '', []));
  assert.deepEqual([s.read().model, s.read().label, s.read().effort], ['', '', '']);
  s.files.write(ID, conversation('other/model-z', '', []));
  assert.deepEqual([s.read().model, s.read().label], ['other/model-z', 'other/model-z']);
  const empty = setup(t, []);
  empty.files.write(ID, conversation(A.id, '', []));
  assert.equal('choices' in empty.read(), false, 'with no list the file has no choices');
});

test('at most 200 choices, strings cut to 200 characters and a duplicate model kept once; past 200 models, no choices', (t) => {
  const many = [...Array(250)].map((_, i) => ({ id: `p/m${i}`, name: `M ${i}`.padEnd(300, 'x') }));
  const s = setup(t, [many[0], ...many.slice(0, MAX_CHOICES)]);
  s.files.write(ID, conversation('p/m0', '', []));
  const r = s.read();
  assert.equal(r.choices.length, MAX_CHOICES);
  assert.equal(r.choices[0].label.length, 200);
  assert.equal(new Set(r.choices.map((c) => c.model)).size, MAX_CHOICES);
  const over = setup(t, many);
  over.files.write(ID, conversation('p/m0', '', []));
  assert.equal('choices' in over.read(), false, 'a cut list would have a supervisor refused a model OpenCode offers');
});

test('a supervisor\'s change stays while the model and effort are the ones it set, and goes once the user picks another', (t) => {
  const s = setup(t);
  const conv = conversation(B.id, 'high', ['low', 'high']);
  const change = { by: 'codex:sup1', byTitle: 'Codex lead', at: 1765555100000, from: { model: A.id, effort: 'low' } };
  s.files.write(ID, conv, change);
  assert.deepEqual(s.read().change, change);
  conv.emit({ type: 'turnEnd' });
  s.files.write(ID, conv);
  assert.deepEqual(s.read().change, change, 'the turn ended on the same model');
  conv.effort = 'low';
  s.files.write(ID, conv);
  assert.equal('change' in s.read(), false, 'the user picked another effort');
});

test('track() writes on opening, and again after a model, an option or the end of a turn', async (t) => {
  const s = setup(t);
  const conv = conversation(A.id, 'low', ['low', 'high']);
  const off = s.files.track(ID, conv);
  assert.equal(s.read().model, A.id);
  conv.modelName = B.id;
  conv.emit({ type: 'ui.model', model: B });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(s.read().model, B.id);
  conv.effort = 'high';
  conv.emit({ type: 'text', delta: 'x' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(s.read().effort, 'low', 'reply text writes nothing');
  conv.emit({ type: 'options', options: [] });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(s.read().effort, 'high');
  off();
  conv.effort = 'low';
  conv.emit({ type: 'turnEnd' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(s.read().effort, 'high', 'nothing after the returned function was called');
});

test('a change kept while no window showed the conversation is told once, when it opens on that model', (t) => {
  const s = setup(t);
  const change = { by: 'codex:sup1', byTitle: 'Codex lead', at: 1765555100000, from: { model: A.id, effort: 'low' }, told: false };
  s.files.writeKept(ID, { model: B.id, effort: 'high' }, change);
  assert.deepEqual([s.read().model, s.read().label, s.read().effort, s.read().change.told], [B.id, 'Model B', 'high', false]);
  const conv = conversation(B.id, 'high', ['low', 'high']);
  s.files.track(ID, conv);
  const { told, ...rest } = change;
  assert.deepEqual(s.told, [[ID, rest, B.id]]);
  assert.deepEqual(s.read().change, rest, 'told: false is gone from the file');
  s.files.write(ID, conv);
  assert.equal(s.told.length, 1);
});

test('read_model() of the shared plan_common.py reads the file back', { skip: !PYTHONS.length && 'no Python' }, (t) => {
  const python = PYTHONS.find(([cmd, ...pre]) => cp.spawnSync(cmd, [...pre, '-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { t.skip('no Python 3.7 or later here'); return; }
  const s = setup(t);
  s.files.write(ID, conversation(A.id, 'low', ['low', 'high']), { by: 'codex:sup1', byTitle: 'Codex lead', at: 1765555100000, from: { model: B.id, effort: '' } });
  const r = cp.spawnSync(python[0], [...python.slice(1), '-B', '-c', 'import json, sys; sys.path.insert(0, sys.argv[1]); import plan_common as C; print(json.dumps(C.read_model(sys.argv[2])))',
    HOOKS, path.join(s.dir, `${ID}.json`)], { encoding: 'utf8' });
  const got = JSON.parse(r.stdout);
  assert.deepEqual([got.agent, got.model, got.label, got.effort, got.choices.length, got.change.byTitle], ['opencode-plus', A.id, 'Model A', 'low', 2, 'Codex lead']);
});
