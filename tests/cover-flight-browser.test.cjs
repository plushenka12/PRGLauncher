const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const executablePath = process.env.PRG_TEST_BROWSER;

test('the cover flies between the card and the window, and a deleted game can be taken back', { skip: !executablePath }, async () => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    const art = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#28a"/></svg>';
    await page.route(/^https?:/, route => route.request().url().startsWith('https://media.rawg.io/demo/') ? route.fulfill({ contentType: 'image/svg+xml', body: art }) : route.abort());
    await page.goto(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href);
    await page.waitForFunction(() => document.getElementById('login-overlay')?.style.display === 'flex', null, { timeout: 15000 });
    await page.evaluate(() => {
      document.getElementById('login-overlay').style.display = 'none';
      currentUser = { uid: 'demo' };
      pushToFb = async () => {};
      const now = Date.now(), hltb = { hidden: true };
      games = schema.migrateGames(['a', 'b', 'c'].map((id, i) => ({ id, title: 'Game ' + id, status: 'Backlog', platform: 'PC', cover: `https://media.rawg.io/demo/${id}.png`, notes: 'note ' + id, playtime: 3600000, lastPlayed: now - i * 1000, sessions: [{ start: now - 3600000, end: now, dur: 3600000 }], hltb })));
      buildFilterBar(); renderGrid(); updateStats();
    });
    const artReady = () => page.waitForFunction(() => { const images = [...document.querySelectorAll('#game-grid .game-card img, .playing-card img')]; return images.length === 6 && images.every(img => img.complete && img.naturalWidth); });
    await artReady();

    // Freezes the flight and compares its ends with the card and the banner.
    const ends = (selector, start) => page.evaluate(([selector, start]) => {
      const box = node => { const r = node.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; };
      const card = box(document.querySelector(selector));
      let banner = null;
      if (start === 'close') { banner = box(document.getElementById('d-cover-banner')); closeDetail(); }
      else { document.querySelector(selector).click(); banner = box(document.getElementById('d-cover-banner')); }
      const ghost = document.querySelector('.cover-flight');
      if (!ghost) return null;
      const flight = ghost.getAnimations()[0], duration = flight.effect.getTiming().duration;
      flight.pause();
      flight.currentTime = 0;
      const from = box(ghost);
      const ownArt = document.querySelector('#d-cover-banner img').getAnimations()[0];
      if (start !== 'close' && Number(getComputedStyle(document.querySelector('#d-cover-banner img')).opacity) !== 0) throw new Error('the banner art shows under the flight');
      ownArt?.play();
      flight.currentTime = duration * 0.3;
      if (box(ghost)[2] === box(document.querySelector('#d-cover-banner'))[2]) throw new Error('the flight is over too soon');
      flight.currentTime = duration * 0.999;
      const to = box(ghost);
      flight.play();
      const off = (a, b) => Math.max(...a.map((value, i) => Math.abs(value - b[i])));
      return start === 'close' ? { from: off(from, banner), to: off(to, card) } : { from: off(from, card), to: off(to, banner) };
    }, [selector, start]);

    for (const scale of ['0.9', '1', '1.2']) for (const selector of ['#game-grid .game-card[data-id="b"]', '.playing-card[data-id="a"]']) {
      await page.evaluate(scale => applyUiScale(scale), scale);
      await artReady();
      for (const step of ['open', 'close']) {
        const gap = await ends(selector, step);
        assert.ok(gap && gap.from < 1.5 && gap.to < 1.5, `${scale} ${selector} ${step} ${JSON.stringify(gap)}`);
        await page.waitForFunction(() => !document.querySelector('.cover-flight'));
      }
    }

    // No card to come from, or animations turned off: the window just opens.
    await page.evaluate(() => { openDetail('a'); });
    assert.equal(await page.locator('.cover-flight').count(), 0);
    await page.evaluate(() => closeDetail());
    assert.equal(await page.locator('.cover-flight').count(), 0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await ends('#game-grid .game-card[data-id="b"]', 'open'), null);
    assert.equal(await page.locator('#detail-modal').isVisible(), true);

    const ids = () => page.evaluate(() => games.map(game => game.id));
    const remove = () => page.evaluate(() => deleteDetailGame());
    await remove();
    assert.deepEqual(await ids(), ['a', 'c']);
    assert.equal(await page.locator('.undo-toast span').textContent(), 'Гру видалено: Game b');
    await page.locator('.undo-toast button').click();
    assert.deepEqual(await ids(), ['a', 'b', 'c'], 'back in its place');
    assert.equal(await page.evaluate(() => getGame('b').notes + getGame('b').sessions.length), 'note b1');
    assert.equal(await page.locator('#game-grid .game-card').count(), 3);
    assert.equal(await page.locator('.undo-toast').count(), 0);

    // the offer never puts a game into another account's library
    await page.evaluate(() => { openDetail('b'); deleteDetailGame(); currentUser = { uid: 'other' }; });
    await page.locator('.undo-toast button').click();
    assert.deepEqual(await ids(), ['a', 'c']);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
