const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const executablePath = process.env.PRG_TEST_BROWSER;

test('the library header counts games per status and fits every width, scale and language', { skip: !executablePath }, async () => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href);
    await page.waitForFunction(() => document.getElementById('login-overlay')?.style.display === 'flex', null, { timeout: 15000 });
    const state = () => page.evaluate(() => ({
      tabs: Object.fromEntries([...document.querySelectorAll('.library-status-tabs .filter-tab')].filter(tab => !tab.hidden).map(tab => [tab.dataset.filter, tab.textContent])),
      heading: document.querySelector('.library-heading').hidden ? null : document.querySelector('.library-heading').textContent,
    }));
    await page.evaluate(() => {
      document.getElementById('login-overlay').style.display = 'none';
      currentUser = { uid: 'demo' };
      games = [];
      buildFilterBar(); renderGrid(); updateStats();
    });
    assert.deepEqual(await state(), { tabs: { all: 'Усі', Playing: 'Граю', Backlog: 'Беклог', Completed: 'Пройдено' }, heading: null });

    await page.evaluate(() => {
      const hour = 3600000;
      games = schema.migrateGames([
        { id: 'a', title: 'Alpha Demo', status: 'Playing', platform: 'PC', steamAppId: 10, playtime: 2 * hour, lastPlayed: Date.now() },
        { id: 'b', title: 'Beta Demo', status: 'Playing', platform: 'PC', playtime: hour, lastPlayed: Date.now() - 1000 },
        { id: 'c', title: 'Gamma', status: 'Backlog', platform: 'Nintendo Switch' },
        { id: 'd', title: 'Delta', status: 'QuickPlay', platform: 'PC', playtime: 5 * hour },
      ]);
      buildFilterBar(); renderGrid(); updateStats();
    });
    assert.deepEqual(await state(), { tabs: { all: 'Усі3', Playing: 'Граю2', Backlog: 'Беклог1', Completed: 'Пройдено0', QuickPlay: 'QuickPlay1' }, heading: 'Усі ігри3.0 год' });
    assert.deepEqual(await page.locator('.playing-card-play').allTextContents(), ['Грати', 'Таймер']);

    await page.locator('.filter-tab[data-filter="Playing"]').click();
    assert.equal((await state()).heading, 'Граю3.0 год');
    await page.locator('.filter-tab[data-filter="all"]').click();
    await page.locator('#library-search').fill('demo');
    await page.waitForFunction(() => document.getElementById('library-heading-title').textContent === 'Знайдено');
    assert.deepEqual((await state()).tabs, { all: 'Усі2', Playing: 'Граю2', Backlog: 'Беклог0', Completed: 'Пройдено0', QuickPlay: 'QuickPlay0' });
    await page.locator('#library-search').fill('nothing like this');
    await page.waitForFunction(() => document.querySelector('.library-heading').hidden);
    await page.locator('#library-search').press('Escape');
    assert.equal((await state()).heading, 'Усі ігри3.0 год', 'Escape clears the search and the counts');
    await page.evaluate(() => resetLibraryFilters());

    await page.locator('#filter-toggle').click();
    assert.equal(await page.locator('#filter-toggle').getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#filter-toggle svg').count(), 1, 'the icon stays when the filters open');
    await page.locator('#filter-toggle').click();

    await page.evaluate(() => { activeGameId = 'a'; activeStart = Date.now(); updateSessionBar(); applyLanguage('en'); });
    assert.equal(await page.locator('#sb-title').textContent(), 'Now playing: Alpha Demo');
    await page.evaluate(() => { activeGameId = null; updateSessionBar(); });
    assert.equal((await state()).heading, 'All games3.0h');
    assert.equal(await page.locator('#filter-toggle').getAttribute('aria-label'), 'Filters');

    for (const language of ['uk', 'en']) for (const scale of ['0.9', '1.2']) for (const width of [900, 1280, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate(([language, scale]) => { applyLanguage(language); applyUiScale(scale); }, [language, scale]);
      const fit = await page.evaluate(() => {
        const bar = document.querySelector('.library-controls').getBoundingClientRect();
        const boxes = [...document.querySelector('.library-controls').children].map(node => node.getBoundingClientRect());
        const overlap = boxes.some((a, i) => boxes.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
        const tabs = document.querySelector('.library-status-tabs');
        return { page: document.documentElement.scrollWidth - innerWidth, inside: boxes.every(box => box.left >= bar.left - 1 && box.right <= bar.right + 1), overlap, tabs: tabs.scrollWidth - tabs.clientWidth };
      });
      assert.ok(fit.page <= 0 && fit.inside && !fit.overlap && fit.tabs <= 0, `${language} ${scale} ${width} ${JSON.stringify(fit)}`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
