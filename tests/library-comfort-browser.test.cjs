const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const executablePath = process.env.PRG_TEST_BROWSER;
const index = pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href;

async function open(browser, { lang = 'uk', context = null } = {}) {
  const page = await (context || browser).newPage({ ...(context ? {} : { viewport: { width: 1100, height: 760 } }) });
  page.errors = [];
  page.on('pageerror', error => page.errors.push(error.message));
  await page.route(/^https?:/, route => route.abort());
  await page.addInitScript(value => localStorage.setItem('gv-language', value), lang);
  await page.goto(index);
  await page.waitForFunction(() => document.getElementById('login-overlay')?.style.display === 'flex', null, { timeout: 60000 });
  await page.evaluate(() => {
    document.getElementById('login-overlay').style.display = 'none';
    currentUser = { uid: PRG_OWNER_UID }; pushToFb = async () => true; maybeLookupHltb = () => {};
    launchAndTrack = id => { window.launched = id; };
    const start = new Date(2026, 4, 5, 18).getTime();
    games = schema.migrateGames([
      { id: 'a', title: 'Alpha Demo', status: 'Backlog', platform: 'PC', steamAppId: 10, added: Date.now() },
      { id: 'b', title: 'Beta Demo', status: 'Playing', platform: 'Nintendo Switch', added: Date.now(), sessions: [{ start, end: start + 7200000, dur: 7200000, source: 'manual' }] },
      { id: 'c', title: 'NARUTO STORM', status: 'Playing', platform: 'PC', added: Date.now() },
    ]);
    buildFilterBar(); renderGrid(); updateStats();
  });
  return page;
}
async function withBrowser(run) {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true });
  try { await run(browser); } finally { await browser.close(); }
}
const titles = page => page.evaluate(() => [...document.querySelectorAll('#game-grid .card-title')].map(node => node.textContent).sort());

test('filters survive a restart and a vanished platform does not hide the library', { skip: !executablePath }, async () => {
  await withBrowser(async browser => {
    const context = await browser.newContext({ viewport: { width: 1100, height: 760 } });
    const first = await open(browser, { context });
    await first.evaluate(() => { const select = document.getElementById('f-bar-platform'); select.value = 'Nintendo Switch'; select.onchange({ target: select }); setStatusFilter('Playing'); });
    assert.deepEqual(await titles(first), ['Beta Demo']);
    await first.close();
    const second = await open(browser, { context });
    assert.deepEqual(await titles(second), ['Beta Demo']);
    assert.equal(await second.locator('#f-bar-platform').inputValue(), 'Nintendo Switch');
    assert.equal(await second.locator('.filter-tab.active').getAttribute('data-filter'), 'Playing');
    assert.equal(await second.locator('#filter-toggle').getAttribute('data-active'), '1');
    await second.evaluate(() => { games = games.filter(game => game.platform === 'PC'); buildFilterBar(); renderGrid(); });
    assert.deepEqual(await titles(second), ['NARUTO STORM']);
    await second.evaluate(() => localStorage.setItem('gv-library-filters-v1', '{"status":"<b>","year":"x","rating":"99","length":7,"platform":{}}'));
    await second.reload();
    assert.deepEqual(await second.evaluate(() => [filter, yearFilter, ratingFilter, lengthFilter, platformFilter]), Array(5).fill('all'));
    assert.deepEqual([...first.errors, ...second.errors], []);
  });
});

test('shortcuts search, open, clear and add, but not over a dialog', { skip: !executablePath }, async () => {
  await withBrowser(async browser => {
    const page = await open(browser);
    await page.keyboard.press('Control+f');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'library-search');
    await page.keyboard.type('beta');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => detailId), 'b');
    await page.keyboard.press('Control+n');
    assert.equal(await page.locator('#add-source-modal').isVisible(), false, 'a dialog is open');
    await page.evaluate(() => closeDetail());
    await page.locator('#library-search').focus();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#library-search').inputValue(), '');
    assert.equal((await titles(page)).length, 3);
    await page.keyboard.type('a/b');
    assert.equal(await page.locator('#library-search').inputValue(), 'a/b', 'typing is never a shortcut');
    await page.locator('#library-search').fill('');
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press('/');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'library-search');
    await page.keyboard.press('Control+n');
    assert.equal(await page.locator('#add-source-modal').isVisible(), true);
    assert.deepEqual(page.errors, []);
  });
});

test('the card menu plays, opens, edits and sets a status with mouse and keyboard', { skip: !executablePath }, async () => {
  await withBrowser(async browser => {
    for (const lang of ['uk', 'en']) {
      const page = await open(browser, { lang });
      const menu = page.locator('.game-menu');
      await page.locator('.game-card[data-id="a"]').click({ button: 'right' });
      const box = await menu.boundingBox();
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 1100 && box.y + box.height <= 760);
      assert.deepEqual((await menu.locator('button').allTextContents()).slice(0, 3), lang === 'uk' ? ['Грати', 'Відкрити гру', 'Редагувати'] : ['Play', 'Open game', 'Edit']);
      await menu.locator('button').first().click();
      assert.equal(await page.evaluate(() => window.launched), 'a');
      await page.locator('.game-card[data-id="a"]').click({ button: 'right' });
      for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      assert.equal(await page.evaluate(() => getGame('a').status), 'Completed');
      await page.locator('.game-card[data-id="c"]').click({ button: 'right' });
      await page.keyboard.press('Escape');
      assert.equal(await menu.count(), 0);
      assert.deepEqual(page.errors, []);
      await page.close();
    }
  });
});

test('the profile QR and the recap picture are made on this PC', { skip: !executablePath }, async () => {
  await withBrowser(async browser => {
    const page = await open(browser);
    await page.evaluate(() => openProfileQr());
    assert.equal(await page.locator('#qr-link').textContent(), 'https://prg.145-241-163-181.sslip.io/');
    const box = await page.locator('.qr-modal').boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= 760);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#qr-modal').isVisible(), false);
    const picture = await page.evaluate(async () => {
      const recap = makeStatsDashboard().yearly[2026];
      const blob = await PRGRecapImage.draw(PRGRecapImage.fromYear(recap, { hours: fmtHours, title: 'Year', footer: 'f', labels: { gameOfYear: 'g', played: 'p', sessions: 's', days: 'd', games: 'n' } }));
      const bitmap = await createImageBitmap(blob);
      return { type: blob.type, width: bitmap.width, height: bitmap.height, size: blob.size };
    });
    assert.deepEqual({ ...picture, size: picture.size > 10000 }, { type: 'image/png', width: 1080, height: 1920, size: true });
    await page.evaluate(() => { localStorage.setItem('gv-recap-year-v1', '2026'); setMainPage('stats'); renderStatsPage(); });
    const download = page.waitForEvent('download');
    await page.locator('#stats-picture-btn').click();
    assert.equal((await download).suggestedFilename(), 'PRG-Recap-2026.png');
    assert.deepEqual(page.errors, []);
  });
});

test('the Nintendo check explains every title and links one by hand', { skip: !executablePath }, async () => {
  await withBrowser(async browser => {
    const page = await open(browser);
    const result = await page.evaluate(() => {
      nintendoHistoryData = normalizeNintendoHistory({ playHistories: [
        { titleId: '01', titleName: 'NARUTO STORM', totalPlayedMinutes: 468, lastPlayedAt: '2026-11-12T20:00:00Z' },
        { titleId: '02', titleName: 'Beta Demo', totalPlayedMinutes: 60, lastPlayedAt: '2026-11-12T20:00:00Z' },
        { titleId: '03', titleName: 'Ignored Game', totalPlayedMinutes: 30, lastPlayedAt: '2026-11-12T20:00:00Z' },
        { titleId: '04', titleName: 'Some Expansion', totalPlayedMinutes: 0, type: 'DLC' },
      ] });
      nintendoIgnoredIds = new Set(['03']);
      document.getElementById('settings-modal').classList.remove('hidden');
      document.getElementById('nintendo-check').hidden = false;
      renderNintendoCheck();
      const rows = () => Object.fromEntries([...document.querySelectorAll('.nintendo-check-row')].map(row => [row.querySelector('b').textContent, [...row.classList].find(name => name.startsWith('is-'))]));
      const before = rows();
      const row = [...document.querySelectorAll('.nintendo-check-row')].find(item => item.textContent.includes('NARUTO'));
      row.querySelector('input').checked = true;
      [...row.querySelectorAll('button')].at(-1).click();
      return { before, after: rows(), game: getGame('c') };
    });
    assert.deepEqual(result.before, { 'NARUTO STORM': 'is-unlinked', 'Beta Demo': 'is-matches', 'Ignored Game': 'is-ignored', 'Some Expansion': 'is-addon' });
    assert.equal(result.after['NARUTO STORM'], 'is-linked');
    assert.equal(result.game.playtime, 468 * 60000);
    assert.equal(result.game.nintendoLastSeenMinutes, 468, 'the next sync adds only new time');
    assert.deepEqual(page.errors, []);
  });
});
