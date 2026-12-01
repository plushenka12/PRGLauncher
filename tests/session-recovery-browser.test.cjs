const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const executablePath = process.env.PRG_TEST_BROWSER;
const HOUR = 3600000;

async function withPage(seed, run) {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/^https?:/, route => route.abort());
    if (seed) await page.addInitScript(seed.script, seed.data);
    await page.goto(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href);
    await page.waitForFunction(() => document.getElementById('login-overlay')?.style.display === 'flex', null, { timeout: 15000 });
    await page.evaluate(() => {
      currentUser = { uid: 'owner' };
      pushToFb = async () => true;
      games = schema.migrateGames([{ id: 'g1', title: 'Demo', status: 'Playing', platform: 'PC', steamAppId: 10, playtime: 3600000, sessions: [{ start: 1, end: 3600001, dur: 3600000, source: 'steam' }] }, { id: 'ns', title: 'Console', status: 'Playing', platform: 'Nintendo Switch' }]);
    });
    await run(page);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
const seed = data => ({ data, script: entries => { if (localStorage.getItem('seeded')) return; localStorage.setItem('seeded', '1'); for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, String(value)); } });

test('a killed session is recovered up to its last mark, once, for its own account', { skip: !executablePath }, async () => {
  const start = Date.now() - 9 * HOUR, beat = start + 2 * HOUR;
  await withPage(seed({ 'gv-active': 'g1', 'gv-start': start, 'gv-beat': beat, 'gv-paused': HOUR / 2, 'gv-active-source': 'steam', 'gv-active-uid': 'owner' }), async page => {
    const result = await page.evaluate(() => {
      const before = { active: activeGameId, stored: localStorage.getItem('gv-active'), waiting: loadInterruptedSessions().length };
      currentUser = { uid: 'someone-else' }; const foreign = recoverInterruptedSessions();
      currentUser = { uid: 'owner' }; syncConflictRemote = { games: [] }; const conflict = recoverInterruptedSessions(); syncConflictRemote = null;
      const first = recoverInterruptedSessions(), second = recoverInterruptedSessions();
      return { before, foreign, conflict, first, second, game: games.find(g => g.id === 'g1'), left: localStorage.getItem(INTERRUPTED_KEY) };
    });
    assert.deepEqual(result.before, { active: null, stored: null, waiting: 1 });
    assert.deepEqual([result.foreign, result.conflict, result.first, result.second], [0, 0, 1, 0]);
    assert.equal(result.game.playtime, HOUR + 1.5 * HOUR, 'seven hours with the PC off and half an hour asleep do not count');
    assert.deepEqual(result.game.sessions.at(-1), { start, end: beat, dur: 1.5 * HOUR, source: 'steam' });
    assert.equal(result.left, null);
  });
});

test('a session without a last mark invents no time', { skip: !executablePath }, async () => {
  await withPage(seed({ 'gv-active': 'g1', 'gv-start': Date.now() - 9 * HOUR, 'gv-active-source': 'steam' }), async page => {
    const result = await page.evaluate(() => ({ added: recoverInterruptedSessions(), playtime: games.find(g => g.id === 'g1').playtime, stored: localStorage.getItem('gv-active') }));
    assert.deepEqual(result, { added: 0, playtime: HOUR, stored: null });
  });
});

test('a running session leaves marks and a normal stop clears them', { skip: !executablePath }, async () => {
  await withPage(null, async page => {
    const result = await page.evaluate(() => {
      startTimer('g1', 'steam');
      const marks = SESSION_KEYS.map(key => localStorage.getItem(key) !== null);
      activeStart -= 600000;
      stopTimer(false);
      return { marks, left: SESSION_KEYS.filter(key => localStorage.getItem(key) !== null), game: games.find(g => g.id === 'g1') };
    });
    assert.deepEqual(result.marks, Array(6).fill(true));
    assert.deepEqual(result.left, []);
    assert.ok(Math.abs(result.game.playtime - HOUR - 600000) < 2000);
    assert.equal(result.game.sessions.length, 2);
  });
});

test('sleep is not counted for a PC game, but is for a console timer kept by hand', { skip: !executablePath }, async () => {
  await withPage(null, async page => {
    const played = (id, source, from, to) => page.evaluate(([id, source, from, to]) => {
      const before = getGame(id).playtime || 0;
      startTimer(id, source); activeStart = Date.now() - 10 * 3600000;
      excludeSleep(Date.now() - from * 3600000, Date.now() - to * 3600000);
      const shown = Date.now() - miniBarState().startedAt;
      stopTimer(true);
      return { hours: Math.round((getGame(id).playtime - before) / 360000) / 10, shown: Math.round(shown / 360000) / 10 };
    }, [id, source, from, to]);
    assert.deepEqual(await played('g1', 'steam', 9, 1), { hours: 2, shown: 2 });
    assert.deepEqual(await played('g1', 'steam', 12, 4), { hours: 4, shown: 4 }, 'only the part inside the session');
    assert.deepEqual(await played('ns', 'manual', 9, 1), { hours: 10, shown: 10 });
    assert.deepEqual(await played('g1', 'manual', 9, 1), { hours: 2, shown: 2 });
    assert.equal(await page.evaluate(() => { excludeSleep(1, 2); return activePaused; }), 0, 'no session running');
  });
});

test('a full browser store neither loses nor doubles a session', { skip: !executablePath }, async () => {
  await withPage(null, async page => {
    const result = await page.evaluate(() => {
      window.alert = () => {};
      startTimer('g1', 'steam'); activeStart -= 3600000;
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
      try { stopTimer(false); stopTimer(false); } finally { Storage.prototype.setItem = real; }
      return { hours: Math.round(getGame('g1').playtime / 360000) / 10, sessions: getGame('g1').sessions.length, active: activeGameId };
    });
    assert.deepEqual(result, { hours: 2, sessions: 2, active: null });
  });
});

test('quitting closes the window normally and sleep reaches the renderer', () => {
  const main = fs.readFileSync('src/main/index.js', 'utf8');
  assert.doesNotMatch(main, /mainWindow\?\.destroy\(\)/, 'destroy() skips beforeunload and would drop the session');
  assert.match(main, /powerMonitor\.on\('suspend'/);
  assert.match(main, /send\('power:slept', span\)/);
  assert.match(fs.readFileSync('src/renderer/app.js', 'utf8'), /addEventListener\('beforeunload',\(\)=>\{if\(activeGameId\)stopTimer\(false\);\}\)/);
});
