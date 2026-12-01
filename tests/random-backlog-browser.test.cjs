const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const executablePath = process.env.PRG_TEST_BROWSER;

test('the random backlog button draws, filters, opens and launches', { skip: !executablePath }, async () => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    for (const [lang, zoom] of [['uk', 0.9], ['uk', 1], ['en', 1.2]]) {
      const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route(/^https?:/, route => route.abort());
      await page.addInitScript(value => localStorage.setItem('gv-language', value), lang);
      await page.goto(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href);
      await page.waitForFunction(() => document.getElementById('login-overlay')?.style.display === 'flex', null, { timeout: 15000 });
      await page.evaluate(scale => {
        document.getElementById('login-overlay').style.display = 'none';
        document.documentElement.style.zoom = String(scale);
        currentUser = { uid: 'demo' };
        maybeLookupHltb = () => {};
        launchAndTrack = id => { window.launched = id; };
        games = schema.migrateGames([
          { id: 'steam', title: 'Steam backlog game with a very long title – Definitive Edition', status: 'Backlog', platform: 'PC', steamAppId: 10, hltb: { mainStoryMinutes: 240 } },
          { id: 'switch', title: 'Switch backlog', status: 'Backlog', platform: 'Nintendo Switch', hltb: { mainStoryMinutes: 3600 } },
          { id: 'third', title: 'Third backlog', status: 'Backlog', platform: 'PC' },
          { id: 'playing', title: 'Playing', status: 'Playing', platform: 'PC' }, { id: 'done', title: 'Done', status: 'Completed', platform: 'PC' },
        ]);
        buildFilterBar(); renderGrid();
      }, zoom);
      await page.locator('#random-backlog-btn').click();
      const modal = page.locator('#random-modal');
      assert.equal(await modal.isVisible(), true);
      const box = await page.locator('.random-modal').boundingBox();
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 900 && box.y + box.height <= 600, `${lang} ${zoom}: ${JSON.stringify(box)}`);
      // Two full rounds: each covers the whole backlog, nothing else.
      const ids = [await page.evaluate(() => randomGameId)];
      for (let i = 0; i < 5; i++) { await page.locator('#random-again').click(); ids.push(await page.evaluate(() => randomGameId)); }
      for (const round of [ids.slice(0, 3), ids.slice(3)]) assert.deepEqual([...round].sort(), ['steam', 'switch', 'third']);
      assert.notEqual(ids[2], ids[3], 'no repeat across rounds');
      assert.equal(await page.locator('#random-again').textContent(), lang === 'uk' ? '🎲 Ще раз' : '🎲 Again');
      await page.keyboard.press('Escape');
      assert.equal(await modal.isVisible(), false);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'random-backlog-btn');

      // A filter narrows the draw; a console game is opened, not "played".
      await page.evaluate(() => { platformFilter = 'Nintendo Switch'; });
      await page.locator('#random-backlog-btn').click();
      assert.equal(await page.locator('#random-title').textContent(), 'Switch backlog');
      assert.equal(await page.locator('#random-play').isVisible(), false);
      assert.equal(await page.locator('#random-again').isVisible(), false);
      await page.locator('#random-open').click();
      assert.equal(await page.evaluate(() => detailId), 'switch');
      assert.equal(await page.locator('#detail-modal').isVisible(), true);
      await page.evaluate(() => closeDetail());

      await page.evaluate(() => { platformFilter = 'all'; lengthFilter = 'short'; });
      await page.locator('#random-backlog-btn').click();
      await page.locator('#random-play').click();
      assert.equal(await page.evaluate(() => window.launched), 'steam');

      await page.evaluate(() => { games = games.filter(game => game.status !== 'Backlog'); });
      await page.locator('#random-backlog-btn').click();
      assert.equal(await page.locator('#random-title').textContent(), lang === 'uk' ? 'У беклозі немає ігор за цими фільтрами' : 'No backlog games match these filters');
      assert.deepEqual(await page.evaluate(() => ['random-play', 'random-open', 'random-again', 'random-cover'].filter(id => !document.getElementById(id).hidden)), []);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
