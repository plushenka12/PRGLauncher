const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const executablePath = process.env.PRG_TEST_BROWSER;

// The Browser page around the view main draws: tabs, toolbar, bookmarks,
// and where it tells main the page area is (or that it must hide).
test('the Browser page lays out, hides for dialogs and keeps bookmarks', { skip: !executablePath }, async () => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    for (const [lang, zoom] of [['uk', 0.9], ['uk', 1], ['en', 1.2]]) {
      const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route(/^https?:/, route => route.abort());
      await page.addInitScript(value => {
        localStorage.setItem('gv-language', value);
        const calls = window.browserCalls = [];
        window.viewports = [];
        window.nextChoice = null;
        const state = {
          tabs: [
            { id: 't1', url: 'https://poe.ninja/builds', title: 'poe.ninja builds', favicon: '', loading: false, canBack: true, canForward: false, audible: true, muted: false, zoom: 100, blocked: 12, adFiltered: true, adAllowed: false, find: null },
            { id: 't2', url: 'https://www.twitch.tv/', title: '<img src=x onerror=window.pwned=1>', favicon: '', loading: true, canBack: false, canForward: false, audible: false, muted: false, zoom: 125, blocked: 0, adFiltered: true, adAllowed: false, find: null },
          ],
          activeId: 't1', separate: [{ id: 't9', title: 'Jellyfin', url: 'http://192.168.1.20:8096/' }], adblock: { enabled: true, ready: true }, vpn: { enabled: false, status: 'off', error: '', country: 'FR' }, canReopen: true, fullscreen: false,
        };
        const record = name => (...args) => { calls.push([name, ...args]); return Promise.resolve(true); };
        window.launcher = {
          browserGetState: async () => JSON.parse(JSON.stringify(state)),
          browserSetViewport: async payload => { window.viewports.push(payload); },
          browserChoose: async items => { calls.push(['choose', items.map(item => item.id)]); return window.nextChoice; },
          onBrowserState: callback => { window.pushBrowserState = callback; },
          onBrowserCommand: callback => { window.browserCommand = callback; },
          onBrowserShowPage: () => {}, onBrowserFullscreen: () => {},
          browserSetLanguage: record('language'), browserNewTab: record('newTab'), browserOpen: record('open'), browserNavigate: record('navigate'),
          browserActivate: record('activate'), browserMove: record('move'), browserAction: record('action'), browserDetach: record('detach'),
          browserFocusWindow: record('focusWindow'), browserFind: record('find'), browserStopFind: record('stopFind'), browserTabMenu: record('tabMenu'),
          browserSetAdblock: record('setAdblock'), browserSetAdAllowed: record('setAdAllowed'), browserClearSiteData: record('clear'), browserSetVpn: record('setVpn'),
        };
      }, lang);
      await page.goto(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href);
      await page.waitForFunction(() => document.getElementById('login-overlay')?.style.display === 'flex', null, { timeout: 15000 });
      await page.evaluate(scale => {
        document.getElementById('login-overlay').style.display = 'none';
        applyUiScale(String(scale));
        currentUser = { uid: 'demo' };
        browserUi.setUser(currentUser);
        games = schema.migrateGames([{ id: 'poe', title: 'Path of Exile', status: 'Playing', platform: 'PC' }, { id: 'other', title: 'Hades', status: 'Backlog', platform: 'PC' }]);
      }, zoom);
      const label = `${lang} ${zoom}`;
      // Signing in and drawing bookmarks must not start the browser.
      await page.evaluate(() => { activeGameId = null; updateSessionBar(); applyLanguage(currentLanguage); });
      assert.equal(await page.evaluate(() => window.viewports.length), 0, 'no browser before the page is opened');
      const tabLabel = lang === 'en' ? 'Browser' : 'Браузер';
      assert.equal(await page.locator('.main-tab[data-page="browser"]').textContent(), tabLabel, label);
      await page.locator('.main-tab[data-page="browser"]').click();
      await page.waitForFunction(() => document.querySelectorAll('.browser-tab').length === 2);
      await page.waitForFunction(() => window.viewports.some(item => item.rect));

      // Tabs: titles are text, the active one is marked, the separate window shows.
      assert.equal(await page.evaluate(() => Boolean(document.querySelector('.browser-tab img[src="x"]') || window.pwned)), false, label);
      assert.equal(await page.locator('.browser-tab.active .browser-tab-title').textContent(), 'poe.ninja builds');
      assert.equal(await page.locator('.browser-separate-chip').count(), 1);
      assert.equal(await page.locator('#browser-address').inputValue(), 'https://poe.ninja/builds');
      assert.match(await page.locator('#browser-shield').textContent(), /12/);

      // VPN: one click with the sign-in, clear states, and the reason pages wait.
      const showVpn = vpn => page.evaluate(async value => { window.pushBrowserState({ ...await window.launcher.browserGetState(), vpn: { country: 'FR', error: '', ...value } }); }, vpn);
      const vpnButton = page.locator('#browser-vpn');
      assert.equal(await vpnButton.textContent(), 'VPN');
      await page.evaluate(() => { currentUser.getIdToken = async () => 'demo.token'; });
      await vpnButton.click();
      await page.waitForFunction(() => window.browserCalls.some(([name, on, token]) => name === 'setVpn' && on === true && token === 'demo.token'));
      await showVpn({ enabled: true, status: 'connecting' });
      assert.match(await page.locator('#browser-status-text').textContent(), lang === 'en' ? /connecting.*address is not shown/ : /підключається.*не показати твою адресу/);
      assert.equal(await page.locator('#browser-status-reload').isVisible(), false);
      await showVpn({ enabled: true, status: 'on' });
      assert.equal(await vpnButton.textContent(), 'VPN FR');
      assert.equal(await vpnButton.getAttribute('aria-label'), lang === 'en' ? 'VPN: France' : 'VPN: Франція');
      assert.equal(await page.locator('#browser-status').isVisible(), false);
      assert.equal(await page.evaluate(() => { const bar = document.querySelector('.browser-toolbar'); return bar.scrollWidth <= bar.clientWidth; }), true, `${label}: the toolbar fits`);
      await vpnButton.click();
      await page.waitForFunction(() => window.browserCalls.at(-1)[0] === 'setVpn' && window.browserCalls.at(-1)[1] === false);
      await showVpn({ enabled: true, status: 'error', error: 'login' });
      assert.match(await page.locator('#browser-status-text').textContent(), /PRG Account/);
      await page.evaluate(() => { window.nextChoice = 'off'; });
      await vpnButton.click();
      await page.waitForFunction(() => JSON.stringify(window.browserCalls.at(-1)) === '["setVpn",false]');
      await page.evaluate(() => { window.nextChoice = null; });
      await showVpn({ enabled: false, status: 'off' });
      await page.waitForFunction(() => { const box = document.getElementById('browser-viewport').getBoundingClientRect(); return window.viewports.at(-1).rect?.y === box.top; });

      // The page area fills the rest of the window, at every scale.
      const layout = await page.evaluate(() => {
        const rect = window.viewports.filter(item => item.rect).at(-1).rect;
        const box = document.getElementById('browser-viewport').getBoundingClientRect();
        return { rect, box: { x: box.left, y: box.top, width: box.width, height: box.height }, inner: { w: innerWidth, h: innerHeight }, scroll: document.scrollingElement.scrollHeight - innerHeight };
      });
      assert.deepEqual(layout.rect, layout.box, label);
      assert.ok(layout.rect.x >= 0 && layout.rect.y > 100 && layout.rect.x + layout.rect.width <= layout.inner.w + 1, `${label} ${JSON.stringify(layout)}`);
      assert.ok(Math.abs(layout.rect.y + layout.rect.height - layout.inner.h) <= 1, `${label}: reaches the bottom ${JSON.stringify(layout)}`);
      assert.ok(layout.scroll <= 1, `${label}: the page does not scroll`);

      // Tab clicks go to main.
      await page.locator('.browser-tab').nth(1).click();
      assert.deepEqual(await page.evaluate(() => window.browserCalls.findLast(call => call[0] === 'activate')), ['activate', 't2']);
      await page.locator('.browser-tab').nth(0).locator('.browser-tab-close').click({ force: true });
      assert.deepEqual(await page.evaluate(() => window.browserCalls.findLast(call => call[0] === 'action')), ['action', 't1', 'close']);

      // Ctrl+F finds in the page instead of jumping to the library search.
      await page.locator('#browser-address').focus();
      await page.keyboard.press('Control+f');
      assert.equal(await page.locator('#page-browser').evaluate(node => node.classList.contains('active')), true, label);
      assert.equal(await page.locator('#browser-findbar').isVisible(), true);
      await page.keyboard.type('ninja');
      assert.deepEqual(await page.evaluate(() => window.browserCalls.findLast(call => call[0] === 'find').slice(0, 3)), ['find', 't1', 'ninja']);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#browser-findbar').isVisible(), false);

      // A bookmark: the dialog hides the page view, saving brings it back.
      await page.locator('#browser-star').click();
      await page.waitForFunction(() => window.viewports.at(-1).rect === null);
      await page.locator('#browser-bookmark-title').fill('Ninja <b>builds</b>');
      await page.locator('#browser-bookmark-game').selectOption('poe');
      await page.locator('#browser-bookmark-save').click();
      await page.waitForFunction(() => window.viewports.at(-1).rect !== null);
      const saved = await page.evaluate(() => ({ list: profileStorage.readJSON('gv-browser-bookmarks-v1', []), pending: profileStorage.read('gv-browser-bookmarks-pending-v1', '') }));
      assert.equal(saved.list.length, 1);
      assert.equal(saved.list[0].gameId, 'poe');
      assert.equal(saved.pending, '1');
      assert.equal(await page.locator('#browser-star').textContent(), '★');
      // Not running: the game's bookmark waits in the game menu.
      assert.equal(await page.locator('.browser-bookmark-game').count(), 0);
      assert.equal(await page.locator('#browser-game-bookmarks').isVisible(), true);
      // Running: it comes first, under the game's name, as plain text.
      await page.evaluate(() => { activeGameId = 'poe'; updateSessionBar(); });
      assert.match(await page.locator('.browser-bookmark-game').textContent(), /Path of Exile/);
      assert.equal(await page.locator('.browser-bookmark-game .browser-bookmark span').last().textContent(), 'Ninja <b>builds</b>');
      assert.equal(await page.locator('.browser-bookmarks b').count(), 0);
      await page.evaluate(() => { window.nextChoice = 'tab'; });
      await page.locator('.browser-bookmark-game .browser-bookmark').click({ button: 'right' });
      await page.waitForFunction(() => window.browserCalls.some(call => call[0] === 'open'));
      assert.deepEqual(await page.evaluate(() => window.browserCalls.findLast(call => call[0] === 'open')), ['open', { url: 'https://poe.ninja/builds', newTab: true }]);

      // A blank tab shows the start page with the bookmarks.
      await page.evaluate(() => window.pushBrowserState({ tabs: [{ id: 't3', url: '', title: '', favicon: '', loading: false, canBack: false, canForward: false, audible: false, muted: false, zoom: 100, blocked: 0, adFiltered: false, adAllowed: false, find: null }], activeId: 't3', separate: [], adblock: { enabled: true, ready: true }, canReopen: false, fullscreen: false }));
      assert.equal(await page.locator('#browser-start').isVisible(), true);
      assert.equal(await page.locator('.browser-tile').count(), 1);
      assert.equal(await page.locator('.browser-tab-title').textContent(), lang === 'en' ? 'New tab' : 'Нова вкладка');

      // Leaving the page hides the view and asks for picture-in-picture.
      await page.locator('.main-tab[data-page="library"]').click();
      await page.waitForFunction(() => window.viewports.at(-1).reason === 'leave');
      assert.equal(await page.evaluate(() => window.viewports.at(-1).rect), null);
      assert.equal(await page.evaluate(() => document.body.classList.contains('browser-mode')), false);
      assert.deepEqual(errors, [], label);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
