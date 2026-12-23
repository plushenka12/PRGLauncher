const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const executablePath = process.env.PRG_TEST_BROWSER;
const hour = 3600000;

test('the day chart sums sessions per day and ends on the last day played', () => {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'ui-game-detail.js'), 'utf8'), sandbox);
  const { dailyPlay } = sandbox.window.createGameDetailUi();
  const at = (day, clock) => new Date(2026, 9, day, clock).getTime();
  const days = dailyPlay([{ start: at(27, 10), dur: hour }, { start: at(27, 20), dur: hour }, { start: at(24, 9), dur: 2 * hour }, { start: 0, dur: hour }]);
  assert.equal(days.length, 30);
  assert.equal(new Date(days[29].at).getDate(), 27);
  assert.equal(days[29].dur, 2 * hour);
  assert.equal(days[26].dur, 2 * hour, 'the clock change on 25 October does not shift the days');
  assert.equal(days.reduce((sum, day) => sum + day.dur, 0), 4 * hour);
  assert.equal(dailyPlay([]).length, 0);
});

test('the game window plays, saves and fits every width, scale and language', { skip: !executablePath }, async () => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href);
    await page.waitForFunction(() => document.getElementById('login-overlay')?.style.display === 'flex', null, { timeout: 15000 });
    await page.evaluate(hour => {
      document.getElementById('login-overlay').style.display = 'none';
      currentUser = { uid: 'demo' };
      window.pushed = 0;
      pushToFb = async () => { window.pushed++; };
      launchAndTrack = async id => startTimer(id);
      const now = Date.now();
      games = schema.migrateGames([
        { id: 'a', title: 'A Very Long Demo Title: The Complete Anniversary Edition', status: 'Playing', platform: 'PC', steamAppId: 10, rating: 7, notes: 'old note', genres: ['Action'], playtime: 30 * hour, lastPlayed: now - 24 * hour, added: 1,
          sessions: Array.from({ length: 90 }, (_, i) => ({ start: now - (i + 1) * 24 * hour, end: now - (i + 1) * 24 * hour + hour, dur: hour })),
          hltb: { id: 1, title: 'Demo', checkedAt: now, mainStoryMinutes: 1200, mainExtraMinutes: 1260, completionistMinutes: 6000, allStylesMinutes: 1500 } },
        { id: 'b', title: 'Beta', status: 'Backlog', platform: 'Nintendo Switch', hltb: { hidden: true } },
      ]);
      buildFilterBar(); renderGrid(); updateStats(); openDetail('a');
    }, hour);
    const game = () => page.evaluate(() => getGame('a'));
    const text = selector => page.locator(selector).textContent();

    assert.equal(await text('#d-playtime'), '30 год');
    assert.equal(await text('#d-avg'), '1 год');
    assert.equal(await page.locator('#d-log .session-row').count(), 5);
    assert.equal(await page.locator('.hltb-marks .passed').count(), 2);
    assert.equal(await page.locator('#hltb-actions').isVisible(), false);
    await page.locator('[data-hltb-action="toggle"]').click();
    assert.equal(await page.locator('#hltb-actions').isVisible(), true);

    assert.equal(await page.locator('#d-badge button').getAttribute('title'), 'Змінити статус гри: Граю');
    assert.equal(await page.locator('#game-grid [data-id="a"] .card-status-badge').getAttribute('title'), 'Змінити статус гри: Граю · Є підказка щодо статусу');
    assert.equal(await page.locator('.card-status-badge[data-tooltip]').count(), 0);

    // rating: saved by the click itself
    await page.locator('.rating-btn[data-val="9"]').click();
    assert.equal((await game()).rating, 9);
    assert.equal(await text('#d-rating'), '★ 9');
    assert.equal(await page.evaluate(() => window.pushed), 1);
    await page.locator('.rating-btn.clear').click();
    assert.equal((await game()).rating, null);
    assert.equal(await page.locator('#d-rating').isVisible(), false);

    // typed text survives a status change, then saves
    await page.locator('#d-notes-input').fill('new note');
    await page.locator('#d-review-edit').click();
    await page.locator('#d-review-input').fill('**Good** game');
    await page.locator('#d-badge button').click();
    await page.locator('#quick-status-menu button', { hasText: 'Пройдено' }).click();
    assert.equal((await game()).status, 'Completed');
    assert.equal(await page.locator('#d-notes-input').inputValue(), 'new note');
    assert.equal(await page.locator('#d-review-input').inputValue(), '**Good** game');
    assert.equal(await page.locator('#d-review-pane').isVisible(), true);
    await page.locator('#d-save-notes').click();
    await page.locator('#d-save-review').click();
    assert.equal((await game()).notes, 'new note');
    assert.equal((await game()).review.markdown, '**Good** game');
    assert.equal(await text('#d-review-preview strong'), 'Good');
    assert.equal(await text('#d-review-state'), 'Відгук збережено');

    // the whole history, not only the newest events
    await page.locator('#d-history-toggle').click();
    assert.ok(await page.locator('#d-history .history-item').count() >= 91);
    assert.equal(await page.locator('#d-log').isVisible(), false);

    // play and pause
    assert.equal(await text('#d-play'), 'Грати');
    await page.locator('#d-play').click();
    assert.match(await text('#d-play'), /^Пауза00:00:0/);
    await page.evaluate(() => { activeStart -= 7200000; tickTimer(); });
    assert.match(await text('#d-play-timer'), /^02:00:0/);
    await page.locator('#d-play').click();
    assert.equal(await text('#d-play'), 'Грати');
    assert.equal(await text('#d-playtime'), '32 год');
    assert.equal(await text('#d-sessions'), '91');

    // another game starts clean
    await page.locator('#d-close').click();
    await page.evaluate(() => openDetail('b'));
    assert.equal(await text('#d-play'), 'Таймер');
    assert.equal(await page.locator('#d-notes-input').inputValue(), '');
    assert.equal(await page.locator('#d-review-input').inputValue(), '');
    assert.equal(await page.locator('#d-review-pane').isVisible(), false);
    assert.equal(await page.locator('#d-days').isVisible(), false);

    // + Session opens the time editor; the menu closes with Esc before the window
    await page.locator('#d-edit-time').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'as-h');
    await page.locator('#time-cancel').click();
    await page.evaluate(() => openDetail('b'));
    await page.locator('#d-more').click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#quick-status-menu').count(), 0);
    assert.equal(await page.locator('#detail-modal').isVisible(), true);

    for (const language of ['uk', 'en']) for (const scale of ['0.9', '1.2']) for (const [width, height] of [[620, 600], [900, 640], [1920, 1000]]) {
      await page.setViewportSize({ width, height });
      const fit = await page.evaluate(([language, scale]) => {
        closeDetail(); applyLanguage(language); applyUiScale(scale); openDetail('a');
        const inner = document.querySelector('.detail-modal-inner').getBoundingClientRect();
        const body = document.querySelector('.detail-body');
        const marks = [...document.querySelectorAll('.hltb-marks span')].map(node => node.getBoundingClientRect());
        const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        const info = document.querySelector('.detail-cover-info').getBoundingClientRect(), actions = document.querySelector('.detail-cover-actions').getBoundingClientRect();
        return {
          window: inner.top >= 0 && inner.bottom <= innerHeight && inner.left >= 0 && inner.right <= innerWidth,
          body: body.scrollWidth <= body.clientWidth + 1,
          cards: [...document.querySelectorAll('.detail-group')].every(node => node.scrollWidth <= node.clientWidth + 1),
          marks: !marks.some((a, i) => marks.some((b, j) => j > i && hit(a, b))),
          title: !hit(info, actions),
        };
      }, [language, scale]);
      assert.deepEqual(fit, { window: true, body: true, cards: true, marks: true, title: true }, `${language} ${scale} ${width}`);
    }
    assert.equal(await text('#d-review-edit'), 'Edit');

    await page.locator('#d-more').click();
    await page.locator('#quick-status-menu button', { hasText: 'Delete game' }).click();
    assert.deepEqual(await page.evaluate(() => games.map(item => item.id)), ['b']);
    assert.equal(await page.locator('#detail-modal').isVisible(), false);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
