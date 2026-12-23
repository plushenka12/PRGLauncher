const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const executablePath = process.env.PRG_TEST_BROWSER;

test('the statistics page shows the year and fits every width, scale and language', { skip: !executablePath }, async () => {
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
    await page.evaluate(() => {
      document.getElementById('login-overlay').style.display = 'none';
      currentUser = { uid: 'demo' };
      localStorage.setItem('gv-recap-year-v1', '2025');
      const hour = 3600000, at = (month, day) => new Date(2025, month, day, 19).getTime();
      const session = (month, day, hours) => ({ start: at(month, day), end: at(month, day) + hours * hour, dur: hours * hour });
      const hltb = { hidden: true };
      games = schema.migrateGames([
        { id: 'top', title: '<b>Zelda</b> with a very long title for one row', status: 'Playing', platform: 'Nintendo Switch', hltb, sessions: [session(4, 12, 20), session(4, 13, 10), session(4, 14, 1), session(1, 3, 2)] },
        ...Array.from({ length: 7 }, (_, i) => ({ id: 'g' + i, title: 'Game ' + i, status: 'Completed', platform: 'PC', hltb, sessions: [session(i, 20, 7 - i)] })),
        { id: 'old', title: 'Old', status: 'Completed', platform: 'PC', hltb, sessions: [{ start: new Date(2024, 3, 3).getTime(), end: 0, dur: hour }] },
      ]);
      setMainPage('stats'); renderStatsPage();
    });
    const text = selector => page.locator(selector).textContent();

    assert.equal(await text('.ys-total'), '61 год');
    assert.deepEqual(await page.locator('.ys-totals > div').allTextContents(), ['11сесій', '11активних днів', '8ігор', '5.5 годСередня сесія']);
    assert.match(await text('.ys-favourite'), /^Гра року: <b>Zelda<\/b> with .* · 33 год$/, 'a title is text, not markup');
    assert.equal(await page.locator('.ys-cal i:not(.blank)').count(), 365);
    assert.equal(await page.locator('.ys-rank').count(), 6);
    await page.locator('#stats-all-games').click();
    assert.equal(await page.locator('.ys-rank').count(), 8);

    // months: the busiest one is chosen first, a click chooses another
    assert.match(await text('#stats-month-detail'), /^Тра: 34\.0 год · 4 сесії · Найбільше часу пішло на/);
    assert.equal(await page.locator('.ys-bar[aria-pressed="true"]').getAttribute('data-stats-month'), '4');
    await page.locator('[data-stats-month="1"]').click();
    assert.match(await text('#stats-month-detail'), /^Лют: 8\.0 год · 2 сесії/);
    const records = await page.locator('.ys-side .ys-panel').first().textContent();
    assert.match(records, /Найдовша серія3 дні/);
    assert.match(records, /Nintendo Switch33 год/);

    // the calendar: pointer and keyboard
    await page.locator('.ys-cal i[data-day="131"]').hover();
    assert.match(await text('#stats-day-detail'), /12 травня · 20\.0 год · <b>Zelda/);
    await page.mouse.move(5, 5);
    assert.equal(await text('#stats-day-detail'), '');
    await page.locator('.ys-cal').focus();
    await page.keyboard.press('ArrowUp');
    assert.match(await text('#stats-day-detail'), /30 грудня · Без ігор$/);
    await page.keyboard.press('ArrowLeft');
    assert.match(await text('#stats-day-detail'), /23 грудня/);

    await page.locator('.ys-favourite').click();
    assert.equal(await page.locator('#detail-modal').isVisible(), true);
    await page.evaluate(() => closeDetail());

    // pace and backlog appear once games have HLTB times
    assert.equal(await page.locator('.ys-pace').count(), 0);
    await page.evaluate(() => { games[0].hltb = { mainStoryMinutes: 3600 }; renderStatsPage(); });
    assert.match(await text('.ys-pace'), /Темп і беклог.*Найближче до фінішу/s);
    assert.equal(await page.locator('.ys-pace button.ys-line').count(), 1);

    // another year, and a year with no sessions
    await page.locator('#stats-year-select').selectOption('2024');
    assert.equal(await text('.ys-total'), '1.0 год');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'stats-year-select');
    await page.locator('#stats-year-select').selectOption(String(new Date().getFullYear()));
    assert.match(await text('#year-recap'), /За цей рік сесій ще немає/);
    await page.locator('#stats-year-select').selectOption('2025');

    for (const language of ['uk', 'en']) for (const scale of ['0.9', '1.2']) for (const width of [620, 900, 1280, 2200]) {
      await page.setViewportSize({ width, height: 900 });
      const fit = await page.evaluate(([language, scale]) => {
        applyLanguage(language); applyUiScale(scale); renderStatsPage();
        const root = document.querySelector('.ys'), box = root.getBoundingClientRect();
        const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        const actions = document.querySelector('.ys-hero-actions').getBoundingClientRect();
        return {
          page: document.documentElement.scrollWidth <= innerWidth,
          panels: [...root.querySelectorAll('.ys-panel')].filter(node => node.scrollWidth > node.clientWidth + 1 || node.getBoundingClientRect().right > box.right + 1).map(node => node.querySelector('h3').textContent),
          hero: ![...document.querySelectorAll('.ys-hero-info > *')].some(node => { const range = document.createRange(); range.selectNodeContents(node); return hit(range.getBoundingClientRect(), actions); }),
        };
      }, [language, scale]);
      assert.deepEqual(fit, { page: true, panels: [], hero: true }, `${language} ${scale} ${width}`);
    }
    assert.match(await text('#year-recap'), /Year calendar.*Longest streak3 days/s);
    assert.doesNotMatch((await text('#year-recap')).replace(/Zelda.*?row/g, ''), /[а-яіїє]/i, 'nothing stays in Ukrainian');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
