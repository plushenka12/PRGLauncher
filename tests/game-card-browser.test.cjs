const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const executablePath = process.env.PRG_TEST_BROWSER;

test('a library card shows its time, opens the game and fits its buttons at every size', { skip: !executablePath }, async () => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href);
    await page.waitForFunction(() => document.getElementById('login-overlay')?.style.display === 'flex', null, { timeout: 15000 });
    await page.evaluate(() => {
      document.getElementById('login-overlay').style.display = 'none';
      currentUser = { uid: 'demo' };
      launchAndTrack = id => { window.launched = id; };
      openDetail = id => { window.opened = id; };
      games = schema.migrateGames([
        { id: 'a', title: 'A very long demo title that needs more than one line on a card', status: 'Playing', platform: 'PC', steamAppId: 10, rating: 9, playtime: 7200000, sessions: [{ start: 1, end: 7200001, dur: 7200000, source: 'manual' }] },
        { id: 'b', title: 'Beta Demo', status: 'Backlog', platform: 'Nintendo Switch' },
      ]);
      libraryGrid.clear(); renderGrid();
    });
    const card = id => page.locator(`#game-grid .game-card[data-id="${id}"]`);
    assert.equal(await card('a').locator('.card-meta').textContent(), '2.0 год · 1 сесія');
    assert.equal(await card('b').locator('.card-meta').textContent(), 'Ще не грав · Nintendo Switch');
    assert.equal(await card('a').locator('.card-btn-play').textContent(), 'Грати');
    assert.equal(await card('b').locator('.card-btn-play').textContent(), 'Таймер');

    for (const language of ['uk', 'en']) for (const scale of ['0.9', '1', '1.2']) for (const size of [180, 230, 360]) {
      await page.evaluate(([language, scale, size]) => { applyLanguage(language); applyUiScale(scale); applyCardSize(size); }, [language, scale, size]);
      await card('a').locator('.card-title').hover({ force: true });
      await card('a').evaluate(async node => { await new Promise(requestAnimationFrame); await Promise.all(node.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
      const fit = await card('a').evaluate(node => {
        const box = selector => node.querySelector(selector).getBoundingClientRect();
        const card = node.getBoundingClientRect(), info = box('.card-info'), actions = box('.card-actions'), play = node.querySelector('.card-btn-play');
        return { ratio: card.width / card.height, badges: info.top - Math.max(box('.card-status-badge').bottom, box('.card-rating').bottom), buttons: actions.top - info.bottom, inside: card.bottom - actions.bottom, text: play.scrollWidth - play.clientWidth, visible: getComputedStyle(node.querySelector('.card-actions')).opacity };
      });
      const at = `${language} ${scale} ${size} ${JSON.stringify(fit)}`;
      assert.ok(Math.abs(fit.ratio - 1.6) < 0.02, at);
      assert.ok(fit.badges >= 0 && fit.buttons >= 0 && fit.inside > 0 && fit.text <= 0, at);
      assert.equal(fit.visible, '1', at);
    }
    await page.evaluate(() => { applyLanguage('uk'); applyUiScale('1'); applyCardSize(230); });

    await card('a').hover();
    await card('a').locator('.card-btn-play').click();
    assert.deepEqual(await page.evaluate(() => [window.launched, window.opened]), ['a', undefined], 'the button does not open the game page');
    await card('a').locator('.card-btn-more').click();
    assert.equal(await page.locator('.game-menu').count(), 1, 'the menu stays open after the click');
    assert.equal(await page.evaluate(() => window.opened), undefined);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.className), 'card-btn card-btn-more');
    await card('b').locator('.card-status-badge').click();
    assert.equal(await page.evaluate(() => window.opened), undefined, 'the status button does not open the game page');
    await page.keyboard.press('Escape');
    await card('b').click({ position: { x: 100, y: 60 } });
    assert.equal(await page.evaluate(() => window.opened), 'b');

    await page.evaluate(() => { activeGameId = 'a'; activeStart = Date.now() - 65000; renderGrid(); tickTimer(); });
    assert.match(await card('a').locator('.card-meta').textContent(), /^● Зараз · 00:01:0[5-9]$/);
    assert.equal(await card('a').locator('.card-btn-pause').textContent(), 'Пауза');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
