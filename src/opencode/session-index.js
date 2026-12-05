// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * OpenCode 2's own record of its sessions, for the session list: what ACP's session/list leaves out. Each row of
 * /api session.list carries the session's folder, parent, cost and tokens, and its times: created; busy and idle, which
 * only a turn moves (an archive, an unarchive or a rename moves `updated` instead); viewed, which a viewer such as the
 * terminal interface writes when it shows a finished turn; archived.
 *
 * The rows are read from the background service when one runs: state/service.json names its address, process and
 * password, and a file whose process is gone is left over from a crash. Otherwise from a private server of that one
 * command (`opencode api ... --standalone`). Never with `opencode api` alone: with no service running it starts one, and
 * a service that starts resumes every turn a crash left unfinished. A file left over from a restart can name a process
 * number that another program now has, so a service that does not answer at its address counts as gone until the file
 * is written again.
 *
 * session.list filters a folder by exact match, so the whole list is read a page at a time and filtered here, which keeps
 * the folders below a workspace folder. It is read again only once OpenCode's database has changed.
 *
 * A private server writes the database as it starts (2.4.1 renews a lease row in its kv table), so without more, every
 * private read would make this window and every other one see a change and read again. A private run that only reads
 * records the database's stamp before and after it, here and in `readsFile`, which every window shares; stamp() maps a
 * stamp such a run left back to the one before it. That maps away a write by someone else during the run (about half a
 * second) as well.
 *
 * After its private server lists the sessions, the window shares the rows in `rowsFile` with their hash, the stamp from
 * stamp() before the read, and the time the read ended. Another window with the same stamp uses those rows instead of
 * running a private read if it has no rows for that stamp or its rows are older and differ from the shared rows. Even
 * with the same stamp, the later read includes any write by someone else that landed before the private server
 * answered, so sharing its rows puts that write in every window's list. One that lands after it answers, or while the
 * day's statistics are read, goes unseen until something other than a private read writes the database again. A window
 * can use the day's statistics in `statsFile` for the recorded end time or a later one if the stamp, start of day and
 * time zone match. Windows do not wait for each other, so two windows that see a change at the same moment each run a
 * private read.
 *
 * Each private read costs most of a second of CPU, and while a turn runs anywhere OpenCode writes the database all the
 * time. So with no background service, a change is read no sooner than HOLD_MS after the last private read of the
 * list; until then the rows read last are returned, and holding() gives the time left. all({ fresh: true }) reads at
 * once, for a change this window made.
 */
const crypto = require('crypto');
const fsDefault = require('fs');
const path = require('path');
const httpDefault = require('http');
const { writeAtomic } = require('../shared/files');

const PAGE = 1000;
const MOST = 20000;
const SERVICE_TIMEOUT_MS = 5000;
const READS_KEPT = 50;
const HOLD_MS = 30000;
/* Errors that mean nothing serves the address in service.json, as opposed to a service that answered with an error. */
const NO_ANSWER = new Set(['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EADDRNOTAVAIL', 'EPIPE', 'ETIMEDOUT']);

const num = (v) => (typeof v === 'number' && isFinite(v) && v > 0 ? v : 0);

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return !!e && e.code === 'EPERM'; }
}

/* Whether `dir` is `folder` or below it. Windows paths compare without case. */
function within(dir, folder, platform = process.platform) {
  if (!dir || !folder) return false;
  const P = platform === 'win32' ? path.win32 : path.posix;
  const norm = (p) => {
    let s = P.normalize(String(p)).replace(/[\\/]+$/, '');
    if (platform === 'win32') s = s.replace(/\//g, '\\').toLowerCase();
    return s;
  };
  const d = norm(dir);
  const f = norm(folder);
  if (!f) return false;
  const sep = platform === 'win32' ? '\\' : '/';
  return d === f || d.startsWith(f.endsWith(sep) ? f : f + sep);
}

function toRecord(row) {
  if (!row || typeof row.id !== 'string' || !row.id) return null;
  const t = row.time || {};
  const created = num(t.created);
  const busy = num(t.busy);
  const idle = num(t.idle);
  const tokens = row.tokens || {};
  const cache = tokens.cache || {};
  const model = row.model && typeof row.model.id === 'string'
    ? `${typeof row.model.providerID === 'string' ? `${row.model.providerID}/` : ''}${row.model.id}` : '';
  return {
    id: row.id,
    title: typeof row.title === 'string' ? row.title : '',
    cwd: (row.location && typeof row.location.directory === 'string' && row.location.directory) || '',
    parentId: typeof row.parentID === 'string' ? row.parentID : '',
    /* The session a fork was copied from. OpenCode forks only a session with messages, and a fork has no turn of its own
       until one is sent to it. */
    forkOf: row.fork && typeof row.fork.sessionID === 'string' ? row.fork.sessionID : '',
    createdAt: created,
    lastActiveAt: Math.max(busy, idle) || created,
    lastReplyAt: idle,
    /* When the last turn began: a message from the user, or OpenCode going on by itself once background work ended. */
    lastTurnAt: busy,
    viewedAt: num(t.viewed),
    archivedAt: num(t.archived),
    /* A turn that began and has not ended, as OpenCode recorded it; a process that crashed mid-turn leaves this on. */
    busy: busy > idle,
    cost: typeof row.cost === 'number' && isFinite(row.cost) ? row.cost : 0,
    tokens: { input: num(tokens.input), output: num(tokens.output), reasoning: num(tokens.reasoning), cacheRead: num(cache.read), cacheWrite: num(cache.write) },
    model,
    outcome: typeof row.outcome === 'string' ? row.outcome : '',
  };
}

/*
 * deps:
 *   found()          { path, version } of the OpenCode in use, or a Promise of it; throws when there is none
 *   paths()          Promise of `opencode debug paths` as { state, db, ... }
 *   execFile         child_process.execFile
 *   env              the environment for subcommands, or a function returning it
 *   request          optional (url, { method, headers, body, timeout }) => Promise<{ status, body }>, plain HTTP
 *   store()          optional: Promise of null, or of a backend's own records ({ rows(), view(id, idle), stats(from, to) },
 *                    rows in the shape of session.list's), used instead of OpenCode's
 *   readsFile        optional: the file the windows share, holding the stamps of their private reads
 *   rowsFile         optional: the same, for the rows a private server read last
 *   statsFile        optional: the same, for the statistics a private server read last
 *   fs, platform, now, log
 */
function createSessionIndex(deps) {
  const fs = deps.fs || fsDefault;
  const platform = deps.platform || process.platform;
  const now = deps.now || Date.now;
  const log = deps.log || (() => {});
  /* When the list was last read from a private server. */
  let privateAt = 0;
  const request = deps.request || httpGet;
  let cache = null;
  let reading = null;
  /* Address, process and modification time of the service.json whose service did not answer. */
  let deadKey = '';
  const left = new Map();

  function readsLeft() {
    if (deps.readsFile) {
      try {
        const v = JSON.parse(fs.readFileSync(deps.readsFile, 'utf8'));
        for (const p of Array.isArray(v && v.reads) ? v.reads : []) {
          if (Array.isArray(p) && typeof p[0] === 'string' && typeof p[1] === 'string' && !left.has(p[1])) left.set(p[1], p[0]);
        }
      } catch (_) { /* none yet */ }
    }
    while (left.size > READS_KEPT) left.delete(left.keys().next().value);
    return left;
  }

  function noteRead(before, after) {
    if (!before || !after || before === after) return;
    const m = readsLeft();
    m.delete(after);
    m.set(after, before);
    while (m.size > READS_KEPT) m.delete(m.keys().next().value);
    if (!deps.readsFile) return;
    try {
      fs.mkdirSync(path.dirname(deps.readsFile), { recursive: true });
      const tmp = `${deps.readsFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ format: 1, reads: [...m].map(([a, b]) => [b, a]) }));
      fs.renameSync(tmp, deps.readsFile);
    } catch (e) { log(`noting a private read of OpenCode's database failed: ${e.message}`); }
  }

  /* A shared file is parsed again only when its inode, size or modification time changes. */
  const parsed = new Map();
  /* Rows in `rowsFile` read before the last invalidate() are not taken. */
  let takenAfter = 0;

  /* A shared file's content, or null unless it can be read and parses as format 1. */
  function sharedRead(file) {
    if (!file) return null;
    let st;
    try { st = fs.statSync(file); } catch (_) { parsed.delete(file); return null; }
    const key = `${st.ino}:${st.size}:${st.mtimeMs}`;
    const hit = parsed.get(file);
    if (hit && hit.key === key) return hit.value;
    let value = null;
    try {
      const v = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (v && v.format === 1 && typeof v.stamp === 'string' && v.stamp && typeof v.at === 'number' && isFinite(v.at)) value = v;
    } catch (_) { value = null; }
    parsed.set(file, { key, value });
    return value;
  }

  function sharedWrite(file, text) {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      writeAtomic(file, text);
    } catch (e) { log(`sharing a reading of OpenCode's database failed: ${e.message}`); }
  }

  /* The reading in `rowsFile` if it is for stamp `s` and all() takes it: this window has no rows for `s`, or older ones
     that differ. */
  function theirRows(s) {
    const v = s ? sharedRead(deps.rowsFile) : null;
    if (!v || v.stamp !== s || !Array.isArray(v.rows) || typeof v.sig !== 'string' || v.at < takenAfter) return null;
    if (cache && cache.stamp === s && (cache.at >= v.at || cache.sig === v.sig)) return null;
    return v;
  }

  /* The background service as { url, password, pid }, or null when none runs. */
  async function service() {
    const p = await deps.paths().catch(() => null);
    if (!p || !p.state) return null;
    const file = path.join(p.state, 'service.json');
    let v;
    let written;
    try { written = fs.statSync(file).mtimeMs; v = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
    if (!v || typeof v.url !== 'string' || !/^http:\/\/127\.0\.0\.1:\d+$/.test(v.url) || typeof v.password !== 'string') return null;
    if (!processAlive(v.pid)) return null;
    const key = `${v.url}|${v.pid}|${written}`;
    if (key === deadKey) return null;
    return { url: v.url, password: v.password, pid: v.pid, key };
  }

  async function fromService(svc, apiPath, { method = 'GET', body } = {}) {
    const auth = `Basic ${Buffer.from(`opencode:${svc.password}`).toString('base64')}`;
    const headers = { authorization: auth, ...(body === undefined ? {} : { 'content-type': 'application/json' }) };
    const r = await request(`${svc.url}${apiPath}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), timeout: SERVICE_TIMEOUT_MS });
    if (!r || r.status < 200 || r.status >= 300) throw new Error(`the background service answered ${r ? r.status : 'nothing'}`);
    return r.body ? JSON.parse(r.body) : null;
  }

  /* Sends the request to the service, or calls `privately` when there is no service or nothing answers at its
     address. */
  async function ask(svc, apiPath, privately, opts) {
    if (svc && svc.key !== deadKey) {
      try { return await fromService(svc, apiPath, opts); } catch (e) {
        if (!e || !NO_ANSWER.has(e.code)) throw e;
        deadKey = svc.key;
        log(`OpenCode's background service does not answer at ${svc.url} (${e.code}); using a private server instead`);
      }
    }
    return privately();
  }

  async function fromPrivate(params, { operation = 'session.list', data } = {}) {
    const found = await deps.found();
    const args = ['api', operation, ...params.flatMap(([k, v]) => ['--param', `${k}=${v}`]), ...(data === undefined ? [] : ['-d', JSON.stringify(data)]), '--standalone'];
    /* session.view marks a turn seen, a change the other windows have to read; the other operations only read. */
    const reads = operation !== 'session.view';
    const before = reads ? await rawStamp() : '';
    try {
      return await new Promise((resolve, reject) => {
        deps.execFile(found.path, args, { timeout: 60000, maxBuffer: 64 * 1024 * 1024, env: (typeof deps.env === 'function' ? deps.env() : deps.env) || process.env, windowsHide: true }, (err, stdout, stderr) => {
          if (err) { reject(new Error(String(stderr || err.message).trim().slice(0, 300))); return; }
          const text = String(stdout || '').trim();
          try { resolve(text ? JSON.parse(text) : null); } catch (e) { reject(new Error(`${operation} was not JSON: ${e.message}`)); }
        });
      });
    } finally {
      if (reads) noteRead(before, await rawStamp());
      if (operation === 'session.list') privateAt = now();
    }
  }

  const store = () => (typeof deps.store === 'function' ? Promise.resolve().then(() => deps.store()).catch(() => null) : Promise.resolve(null));

  /* Every session OpenCode has, newest first, one page after another: the records, the session.list rows they were
     made from, and whether any page came from a private server. */
  async function readAll() {
    const own = await store();
    if (own) return { rows: ((await own.rows()) || []).map(toRecord).filter(Boolean), raw: [], privately: false };
    const svc = await service();
    const rows = [];
    const raw = [];
    let privately = false;
    let cursor = '';
    for (let i = 0; rows.length < MOST && i < MOST / PAGE + 1; i++) {
      const params = [['limit', String(PAGE)]];
      if (cursor) params.push(['cursor', cursor]);
      const query = params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
      const page = await ask(svc, `/api/session?${query}`, () => { privately = true; return fromPrivate(params); });
      const data = page && Array.isArray(page.data) ? page.data : [];
      for (const r of data) { const rec = toRecord(r); if (rec) { rows.push(rec); raw.push(r); } }
      cursor = page && page.cursor && typeof page.cursor.next === 'string' ? page.cursor.next : '';
      if (!cursor || data.length < PAGE) break;
    }
    return { rows, raw, privately };
  }

  /* Changes whenever OpenCode writes its database (the file, or its write-ahead log). */
  async function rawStamp() {
    const p = await deps.paths().catch(() => null);
    if (!p || !p.db) return '';
    const one = (f) => { try { const s = fs.statSync(f); return `${s.size}:${s.mtimeMs}`; } catch (_) { return '-'; } };
    return `${one(p.db)}|${one(`${p.db}-wal`)}`;
  }

  /* rawStamp() with the writes of private reads left out. */
  async function stamp() {
    let s = await rawStamp();
    const m = readsLeft();
    for (let i = 0; i < READS_KEPT && m.has(s); i++) s = m.get(s);
    return s;
  }

  /* The time left before a change to the database is read: 0 with a background service, or once HOLD_MS has passed
     since the last private read of the list. */
  async function holding() {
    const left = privateAt ? HOLD_MS - (now() - privateAt) : 0;
    if (left <= 0 || await store()) return 0;
    return (await service()) ? 0 : left;
  }

  async function all({ fresh = false } = {}) {
    if (await store()) return (await readAll()).rows;
    const s = await stamp();
    const theirs = theirRows(s);
    if (theirs) cache = { stamp: s, at: theirs.at, sig: theirs.sig, rows: theirs.rows.map(toRecord).filter(Boolean) };
    if (cache && s && cache.stamp === s) return cache.rows;
    if (cache && !reading && !fresh && (await holding()) > 0) return cache.rows;
    if (!reading) {
      reading = readAll().then(({ rows, raw, privately }) => {
        const at = now();
        let sig = '';
        if (privately && s && deps.rowsFile) {
          const text = JSON.stringify(raw);
          sig = crypto.createHash('sha1').update(text).digest('hex');
          sharedWrite(deps.rowsFile, `{"format":1,"stamp":${JSON.stringify(s)},"at":${at},"sig":"${sig}","rows":${text}}`);
        }
        cache = { stamp: s, at, sig, rows };
        return rows;
      }).finally(() => { reading = null; });
    }
    return reading;
  }

  return {
    /* The records of the sessions in `folders` (real paths) or folders below them. */
    async list({ folders = [], fresh = false } = {}) {
      const rows = await all({ fresh });
      return rows.filter((r) => folders.some((f) => within(r.cwd, f, platform)));
    },
    all,
    /* Session `id`'s record from the rows read last, or read at once when they do not have it; null when OpenCode has no
       such session. */
    async find(id) {
      const hit = (await all()).find((r) => r.id === id);
      return hit || (await all({ fresh: true })).find((r) => r.id === id) || null;
    },
    holding,
    /* A key naming the reading in `rowsFile` that all() would now take instead of a private read (theirRows()), or ''
       when there is none. `s` is the database's stamp, stamp() when left out. */
    async othersReading(s) {
      if (await store()) return '';
      const v = theirRows(s === undefined ? await stamp() : s);
      return v ? `${v.at}:${v.sig}` : '';
    },
    /* The database's stamp when the rows were last read ('' before the first read). */
    readStamp: () => (cache ? cache.stamp : ''),
    /* Whether the rows read last have session `id`. */
    known(id) {
      if (!cache) return false;
      if (!cache.ids) cache.ids = new Set(cache.rows.map((r) => r.id));
      return cache.ids.has(id);
    },
    /* The ids of the sessions running a turn in the background service; empty when no service runs. */
    async active() {
      if (await store()) return new Set();
      const svc = await service();
      if (!svc) return new Set();
      try {
        /* A private server runs no turns. */
        const v = await ask(svc, '/api/session/active', () => null);
        return new Set(Object.keys((v && v.data) || {}));
      } catch (e) {
        log(`asking OpenCode's background service for its running sessions failed: ${e.message}`);
        return new Set();
      }
    },
    service,
    stamp,
    /* Marks the turn of `id` that ended at `idle` as seen. */
    async view(id, idle) {
      const own = await store();
      if (own) { await own.view(id, idle); return; }
      const svc = await service();
      await ask(svc, `/api/session/${encodeURIComponent(id)}/view`, () => fromPrivate([['sessionID', id]], { operation: 'session.view', data: { idle } }), { method: 'POST', body: { idle } });
      /* The write still counts as a change for the next read. */
      if (cache) cache.rows = cache.rows.map((r) => (r.id === id ? { ...r, viewedAt: Math.max(r.viewedAt, num(idle)) } : r));
    },
    /* OpenCode's cost and token totals for all sessions from `from` to `to` (epoch milliseconds). */
    async stats(from, to, timeZone) {
      const own = await store();
      if (own) return own.stats(from, to, timeZone);
      const params = [['from', String(Math.floor(from))], ['to', String(Math.floor(to))], ...(timeZone ? [['timezone', timeZone]] : [])];
      const svc = await service();
      /* At an unchanged stamp no session has changed, so totals read up to an earlier `to` hold for this `to` too. */
      const v = await ask(svc, `/api/experimental/session/stats?${params.map(([k, x]) => `${k}=${encodeURIComponent(x)}`).join('&')}`, async () => {
        const s = await stamp();
        const key = { from: Math.floor(from), timeZone: timeZone || '' };
        const theirs = s ? sharedRead(deps.statsFile) : null;
        if (theirs && theirs.stamp === s && theirs.from === key.from && theirs.timeZone === key.timeZone && typeof theirs.to === 'number' && theirs.to <= Math.floor(to)
          && theirs.value && typeof theirs.value === 'object') return theirs.value;
        const got = await fromPrivate(params, { operation: 'experimental.session.stats' });
        if (s && deps.statsFile && got && typeof got === 'object') sharedWrite(deps.statsFile, JSON.stringify({ format: 1, stamp: s, at: now(), ...key, to: Math.floor(to), value: got }));
        return got;
      });
      return (v && v.data) || null;
    },
    invalidate() { cache = null; takenAfter = now(); },
  };
}

function httpGet(url, { method = 'GET', headers = {}, body, timeout = SERVICE_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const req = httpDefault.request(url, { method, headers, timeout }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    req.end(body);
  });
}

module.exports = { createSessionIndex, toRecord, within, processAlive, PAGE, HOLD_MS };
