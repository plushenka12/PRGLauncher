const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const context = { window: {} };
vm.runInNewContext(fs.readFileSync('src/renderer/document-cache.js', 'utf8'), context);
const { createDocumentCache } = context.window;
const HOUR = 3600000;

// A pretend cloud: documents with the writer's clock in ts.
function cloud(clock) {
  const games = new Map(), sessions = new Map();
  const stats = { all: 0, since: [], docs: 0 };
  const doc = (id, data) => ({ id, data: () => data });
  const list = (map, since) => [...map].filter(([, data]) => data.ts >= since).map(([id, data]) => doc(id, data));
  const count = lists => { stats.docs += lists[0].length + lists[1].length; return lists; };
  return {
    games, sessions, stats,
    options: (key = 'u:g') => ({
      key,
      fetchAll: async () => { stats.all++; return count([list(games, 0), list(sessions, 0)]); },
      fetchSince: async since => { stats.since.push(since); return count([list(games, since), list(sessions, since)]); },
      check: (g, s) => ({ games: g.map(item => `${item.id}=${item.data().v}`).sort().join(), sessions: s.length }),
    }),
    put: (id, v, ts = clock()) => games.set(id, { v, ts }),
  };
}

test('a refresh reads only what changed and sees own, new, edited and deleted documents', async () => {
  let time = 100 * HOUR;
  const c = cloud(() => time);
  for (let i = 0; i < 500; i++) c.put(`g${i}`, 1, 10 * HOUR);
  const cache = createDocumentCache({ now: () => time });
  assert.equal((await cache.read(c.options())).full, true);
  time += HOUR / 2;
  c.put('g7', 2); c.put('new', 1); c.games.set('g9', { v: 'deleted', ts: time });
  const result = await cache.read(c.options());
  assert.equal(result.full, false);
  assert.equal(result.read, 3, 'three documents instead of 501');
  assert.match(result.result.games, /g7=2/);
  assert.match(result.result.games, /new=1/);
  assert.match(result.result.games, /g9=deleted/, 'a deletion is a document too, the caller drops it');
  assert.equal(c.stats.all, 1);
});

test('a PC whose clock is behind is still seen within the margin', async () => {
  let time = 100 * HOUR;
  const c = cloud(() => time);
  c.put('a', 1, HOUR);
  const cache = createDocumentCache({ now: () => time });
  await cache.read(c.options());
  time += 60000;
  c.put('a', 'from a slow clock', time - 50 * 60000);
  assert.match((await cache.read(c.options())).result.games, /slow clock/);
  time += 60000;
  c.put('a', 'from a fast clock', time + 5 * HOUR);
  assert.match((await cache.read(c.options())).result.games, /fast clock/);
  time += 60000;
  c.put('b', 'own write after the fast one');
  assert.match((await cache.read(c.options())).result.games, /own write/, 'another clock never moves the window forward');
});

test('the whole library is read again when in doubt', async () => {
  let time = 100 * HOUR;
  const c = cloud(() => time);
  c.put('a', 1);
  const cache = createDocumentCache({ now: () => time });
  const read = async (options, extra) => (await cache.read({ ...options, ...extra })).full;
  await read(c.options());
  assert.equal(await read(c.options(), { full: true }), true, 'asked for');
  assert.equal(await read(c.options('other:g')), true, 'another account or generation');
  await read(c.options());
  time -= 2 * HOUR;
  assert.equal(await read(c.options()), true, 'the clock went back');
  time += 7 * HOUR;
  assert.equal(await read(c.options()), true, 'too long ago');
  assert.equal(await read(c.options(), { fetchSince: null }), true, 'no queries available');
  assert.equal(await read(c.options(), { fetchSince: async () => { throw new Error('denied'); } }), true, 'the query failed');
  let checks = 0;
  const fussy = { check: (g, s) => { if (++checks === 1) throw new Error('incomplete'); return { games: g.length, sessions: s.length }; } };
  assert.equal(await read(c.options(), fussy), true, 'an incomplete result');
  await assert.rejects(cache.read({ ...c.options(), full: true, check: () => { throw new Error('incomplete'); } }), /incomplete/, 'a full read that is incomplete still fails');
});

test('only the read after an own write and the live refresh are incremental', () => {
  const app = fs.readFileSync('src/renderer/app.js', 'utf8');
  assert.equal((app.match(/readDocumentLibrary\([^)]*,true\)/g) || []).length, 2);
  assert.match(app, /const remote=await readDocumentLibrary\(user,documentOrderIds,true,true\)/);
  assert.match(app, /where\('ts','>=',since\)/);
  for (const name of ['session-sync.js', 'document-sync.js']) {
    const source = fs.readFileSync(`src/renderer/${name}`, 'utf8');
    for (const write of source.match(/generation,\s*deleted: [^}]+\}/g) || []) assert.match(write, /ts:/, `${name}: every document carries ts`);
  }
});
