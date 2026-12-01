const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createRequire } = require('node:module');

const executablePath = process.env.PRG_TEST_BROWSER;
const ROOT = path.join(__dirname, '..', 'web-dashboard');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const statuses = ['Playing', 'Backlog', 'Completed', 'QuickPlay'];
const dashboard = {
  updatedAt: 1764500000000, publicLibraryEnabled: true, publicReviews: [], platforms: { PC: 1 }, status: {}, recentSessions: [],
  yearly: { 2026: { year: 2026, playtime: 3600000, sessions: 2, activeDays: 1, longestStreak: 1, monthly: Array(12).fill(0), games: [] } },
  publicLibrary: Array.from({ length: 40 }, (_, i) => ({ gameId: `demo-${i}`, title: i === 1 ? 'A demo game with a remarkably long title – Nintendo Switch 2 Edition' : `Demo game ${i}`, cover: null, platform: i % 2 ? 'PC' : 'Nintendo Switch 2', status: statuses[i % 4], rating: i % 3 ? 8 : null, playtime: i * 5400000, sessions: i })),
};

// The Firebase SDK is replaced; window.__mode chooses what the server "answers".
const STUB = {
  'firebase-app.js': 'export const initializeApp = () => ({});',
  'firebase-firestore.js': `export const getFirestore = () => ({}); export const doc = () => ({});
    const data = ${JSON.stringify(dashboard)};
    const answer = { live: { exists: () => true, data: () => data, metadata: { fromCache: false } }, gone: { exists: () => false, metadata: { fromCache: false } }, offline: { exists: () => false, metadata: { fromCache: true } } };
    const mode = () => new URLSearchParams(location.search).get('mode') || 'live';
    export const onSnapshot = (ref, apply, failed) => { window.__answer = name => name === 'denied' ? failed({ code: 'permission-denied' }) : apply(answer[name]); if (mode() !== 'wait') window.__answer(mode()); };
    export const getDoc = async () => answer[mode()] || answer.offline;`,
};

async function withSite(run) {
  const server = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://x').pathname;
    const file = path.join(ROOT, name === '/' ? 'index.html' : path.basename(name));
    if (!fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { chromium } = createRequire(__filename)('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true });
  try { await run(browser, `http://127.0.0.1:${server.address().port}/`); } finally { await browser.close(); await new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }); }
}
async function openPhone(browser, width = 375) {
  const context = await browser.newContext({ viewport: { width, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.route('https://www.gstatic.com/**', route => route.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: STUB[path.basename(new URL(route.request().url()).pathname)] || '' }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  return { context, page, errors };
}
const detailHidden = hidden => `document.getElementById('library-detail').hidden === ${hidden}`;

test('the app manifest and service worker match the site', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    const png = fs.readFileSync(path.join(ROOT, icon.src));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes, icon.src);
  }
  const site = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const version = /firebasejs\/([\d.]+)\//.exec(site)[1];
  assert.ok(sw.includes(`firebasejs/${version}/`), 'the cached Firebase modules are the ones the page imports');
  for (const file of /const SHELL = \[(.*?)\]/.exec(sw)[1].match(/'\.\/[^']+'/g)) assert.ok(fs.existsSync(path.join(ROOT, file.slice(1, -1))), file);
  assert.match(sw, /url\.origin === self\.location\.origin/);
  assert.doesNotMatch(sw, /firestore\.googleapis|netlify\/functions/, 'data requests are not intercepted');
});

test('the library fits phones and the Back button closes a game', { skip: !executablePath }, async () => {
  await withSite(async (browser, base) => {
    for (const width of [320, 375, 430, 768]) {
      const { context, page, errors } = await openPhone(browser, width);
      await page.goto(`${base}?u=demo`);
      await page.waitForFunction(() => document.querySelectorAll('#library-games .library-card').length === 40);
      const layout = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - innerWidth,
        columns: getComputedStyle(document.getElementById('library-games')).gridTemplateColumns.split(' ').length,
        small: [...document.querySelectorAll('.prg-tabbar > *, .library-chips button, .library-mobile-row > *')].filter(node => node.getBoundingClientRect().height < 40).map(node => node.id || node.textContent),
        tabbar: Math.round(document.querySelector('.prg-tabbar').getBoundingClientRect().bottom) - innerHeight,
      }));
      assert.ok(layout.overflow <= 0, `${width}: overflow ${layout.overflow}`);
      assert.ok(layout.columns >= 2, `${width}: ${layout.columns} column(s)`);
      assert.deepEqual(layout.small, [], `${width}: touch targets`);
      assert.equal(layout.tabbar, 0, `${width}: the tab bar is at the bottom`);
      assert.equal(await page.locator('#library-now-row button').count(), 10);
      await page.selectOption('#library-mobile-platform', 'PC');
      await page.waitForFunction(() => document.querySelectorAll('#library-games .library-card').length === 20);
      await page.selectOption('#library-mobile-platform', 'all');

      await page.locator('#library-games [data-game="1"]').click();
      await page.waitForFunction(detailHidden(false));
      assert.match(page.url(), /#game=demo-1$/);
      await page.goBack();
      await page.waitForFunction(detailHidden(true));
      assert.doesNotMatch(page.url(), /#game=/);
      await page.locator('#library-games [data-game="1"]').click();
      await page.locator('#library-close').click();
      await page.waitForFunction(() => !location.hash);
      assert.equal(await page.evaluate(detailHidden(true)), true);
      assert.deepEqual(errors, []);
      await context.close();
    }
  });
});

test('a shared game link opens the game and a live update keeps it open', { skip: !executablePath }, async () => {
  await withSite(async (browser, base) => {
    const { page, errors } = await openPhone(browser);
    await page.goto(`${base}?u=demo#game=demo-6`);
    await page.waitForFunction(detailHidden(false));
    assert.equal(await page.locator('#library-detail-title').textContent(), 'Demo game 6');
    await page.evaluate(() => window.__answer('live'));
    assert.equal(await page.evaluate(detailHidden(false)), true);
    await page.locator('#library-close').click();
    await page.waitForFunction(() => document.getElementById('library-detail').hidden && !location.hash);
    assert.deepEqual(errors, []);
  });
});

test('the saved copy shows without a network and goes when publication is withdrawn', { skip: !executablePath }, async () => {
  await withSite(async (browser, base) => {
    const { page, errors } = await openPhone(browser);
    const cards = () => page.locator('#library-games .library-card').count();
    const saved = () => page.evaluate(() => Boolean(localStorage.getItem('prg-guest-v1:demo')));
    await page.goto(`${base}?u=demo`);
    await page.waitForFunction(() => document.querySelectorAll('.library-card').length === 40);
    await page.goto(`${base}?u=demo&mode=wait`);
    await page.waitForFunction(() => typeof window.__answer === 'function');
    assert.equal(await cards(), 40, 'shown before the server answers');
    assert.match(await page.locator('#library-updated').textContent(), /Збережена копія/);
    await page.evaluate(() => window.__answer('offline'));
    assert.equal(await cards(), 40, 'no network is not a withdrawal');
    assert.equal(await saved(), true);
    await page.evaluate(() => window.__answer('live'));
    assert.doesNotMatch(await page.locator('#library-updated').textContent(), /Збережена копія/);
    for (const answer of ['gone', 'denied']) {
      await page.evaluate(() => window.__answer('live'));
      assert.equal(await saved(), true);
      await page.evaluate(name => window.__answer(name), answer);
      assert.equal(await cards(), 0, answer);
      assert.equal(await saved(), false, answer);
    }
    await page.goto(`${base}?u=other&mode=offline`);
    await page.waitForFunction(() => /недоступна/.test(document.getElementById('library-games').textContent));
    assert.deepEqual(errors, []);
  });
});
