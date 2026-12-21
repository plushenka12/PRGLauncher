const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const executablePath = process.env.PRG_TEST_BROWSER;

test('the downloads page updates its cards in place, in both languages', { skip: !executablePath }, async () => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    for (const [lang, zoom] of [['uk', 0.9], ['uk', 1], ['en', 1.2]]) {
      const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route(/^https?:/, route => route.abort());
      await page.addInitScript(value => {
        localStorage.setItem('gv-language', value);
        localStorage.setItem('gv-steam-ignored-v1', JSON.stringify([{ id: '431960', title: 'Wallpaper Engine' }]));
        window.launcher = { platform: 'win32', onSteamDownloads: callback => { window.pushDownloads = callback; }, getSteamDownloads: async () => ({ supported: true, list: window.current || [] }) };
      }, lang);
      await page.goto(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href);
      await page.waitForFunction(() => document.getElementById('login-overlay')?.style.display === 'flex', null, { timeout: 15000 });
      const push = list => page.evaluate(items => { window.current = items; window.pushDownloads(items); }, list);
      await page.evaluate(scale => {
        document.getElementById('login-overlay').style.display = 'none';
        document.documentElement.style.zoom = String(scale);
        currentUser = { uid: 'demo' };
        games = schema.migrateGames([{ id: 'op', title: 'ONE PIECE ODYSSEY', status: 'Backlog', platform: 'PC', steamAppId: 814000 }]);
        renderGrid(); setMainPage('downloads');
      }, zoom);
      assert.equal(await page.locator('#download-list .empty-action-state').count(), 1);

      const GIB = 1024 ** 3;
      const base = { appId: '814000', name: 'x', phase: 'downloading', update: false, progress: 41, downloaded: 12 * GIB, total: 29 * GIB, speed: 58 * 1024 ** 2, eta: 290, estimated: true };
      const other = { appId: '5', name: '<img src=x onerror="window.hacked=1"> A very long title of a game that is not in the library at all', phase: 'paused', update: true, progress: 23, downloaded: GIB, total: 4 * GIB, speed: null, eta: null, estimated: false };
      await push([base, other, { ...base, appId: '431960', name: 'Wallpaper Engine' }]);
      const cards = page.locator('.download-card');
      assert.equal(await cards.count(), 2, 'an ignored app is not shown');
      assert.equal(await cards.nth(0).locator('.download-card-title').textContent(), 'ONE PIECE ODYSSEY');
      assert.equal(await cards.nth(0).locator('.download-card-state').textContent(), lang === 'uk' ? 'Завантажується ≈ 41%' : 'Downloading ≈ 41%');
      assert.equal(await cards.nth(0).locator('.steam-setup-detail').textContent(), lang === 'uk' ? '≈ 12.0 GB з 29.0 GB · 58.0 MB/с · ≈ 5 хв' : '≈ 12.0 GB of 29.0 GB · 58.0 MB/s · ≈ 5 min');
      assert.equal(await cards.nth(1).locator('.download-card-state').textContent(), lang === 'uk' ? 'На паузі 23%' : 'Paused 23%');
      assert.equal(await cards.nth(1).locator('.download-card-note').textContent(), lang === 'uk' ? 'Оновлення гри · Немає в бібліотеці' : 'Game update · Not in the library');
      assert.equal(await cards.nth(1).evaluate(card => card.tagName), 'DIV', 'an app outside the library opens nothing');
      assert.equal(await page.evaluate(() => window.hacked), undefined);
      if (process.env.PRG_SHOT_DIR) await page.screenshot({ path: path.join(process.env.PRG_SHOT_DIR, `downloads-${lang}-${zoom}.png`) });

      // The next numbers land in the same card; the keyboard focus stays.
      await cards.nth(0).focus();
      await page.evaluate(() => { window.firstCard = document.querySelector('.download-card'); });
      await push([{ ...base, progress: 42 }, other]);
      assert.equal(await page.evaluate(() => document.querySelector('.download-card') === window.firstCard && document.activeElement === window.firstCard), true);
      assert.equal(await cards.nth(0).locator('[role=progressbar]').getAttribute('aria-valuenow'), '42');
      await push([{ ...base, progress: null, downloaded: null, eta: null }]);
      assert.equal(await cards.nth(0).evaluate(card => card.classList.contains('is-unknown')), true);
      assert.equal(await cards.nth(0).locator('.download-card-state').textContent(), lang === 'uk' ? 'Завантажується' : 'Downloading', 'no invented percentage');
      for (const card of await page.locator('.download-card').all()) assert.equal(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true, `${lang} ${zoom} fits`);
      await push([{ ...base, phase: 'done', progress: 100, estimated: false, speed: null, eta: null }]);
      assert.equal(await cards.nth(0).locator('.download-card-state').textContent(), lang === 'uk' ? 'Готово' : 'Done');
      await push([]);
      assert.equal(await page.locator('#download-list .empty-action-state').count(), 1);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
