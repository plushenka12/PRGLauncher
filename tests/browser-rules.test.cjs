const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/main/browser-rules.js');

test('the address bar opens addresses and searches everything else', () => {
  const search = text => rules.SEARCH_URL + encodeURIComponent(text);
  assert.equal(rules.resolveInput('https://poe.ninja/builds'), 'https://poe.ninja/builds');
  assert.equal(rules.resolveInput('  poe.ninja  '), 'https://poe.ninja/');
  assert.equal(rules.resolveInput('www.youtube.com/watch?v=abc'), 'https://www.youtube.com/watch?v=abc');
  assert.equal(rules.resolveInput('localhost:8096'), 'http://localhost:8096/');
  assert.equal(rules.resolveInput('192.168.1.20:8096/web'), 'http://192.168.1.20:8096/web');
  assert.equal(rules.resolveInput('jellyfin.home.lan:8920'), 'https://jellyfin.home.lan:8920/');
  assert.equal(rules.resolveInput('path of exile build'), search('path of exile build'));
  assert.equal(rules.resolveInput('aew'), search('aew'));
  // Other schemes are searched, never opened.
  for (const text of ['javascript:alert(1)', 'file:///C:/Windows/win.ini', 'chrome://settings', 'data:text/html,hi', 'ms-msdt:/id']) {
    assert.equal(rules.resolveInput(text), search(text), text);
  }
  assert.equal(rules.resolveInput(''), null);
  assert.equal(rules.resolveInput('   '), null);
  assert.equal(rules.resolveInput('https://' + 'a'.repeat(5000)), null);
});

test('a tab shows only web pages', () => {
  assert.equal(rules.isAllowedTabNavigation('https://www.twitch.tv/'), true);
  assert.equal(rules.isAllowedTabNavigation('http://localhost:8096/'), true);
  assert.equal(rules.isAllowedTabNavigation('about:blank'), true);
  for (const url of ['file:///C:/', 'javascript:1', 'chrome://gpu', 'devtools://x', 'steam://run/1', 'data:text/html,x', '', null]) {
    assert.equal(rules.isAllowedTabNavigation(url), false, String(url));
  }
});

test('ad exceptions match a site and its subdomains only', () => {
  assert.equal(rules.hostOf('https://www.youtube.com/watch'), 'youtube.com');
  assert.equal(rules.hostMatches('m.youtube.com', ['youtube.com']), true);
  assert.equal(rules.hostMatches('youtube.com', ['youtube.com']), true);
  assert.equal(rules.hostMatches('notyoutube.com', ['youtube.com']), false);
  assert.equal(rules.hostMatches('', ['youtube.com']), false);
  assert.deepEqual(rules.cleanAdSettings(null), { enabled: true, allowed: ['youtube.com', 'youtu.be'], appSites: ['myaew.com'] });
  assert.deepEqual(rules.cleanAdSettings({ enabled: false, allowed: ['HTTPS://Fandom.com/wiki', 'bad host', 'x'], appSites: [] }), { enabled: false, allowed: ['fandom.com'], appSites: [] });
});

test('pages see a Chrome user agent and get only the permissions watching needs', () => {
  const electron = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) PRGLauncher/1.3.6 Chrome/152.0.7977.169 Electron/44.11.6 Safari/537.36';
  assert.equal(rules.chromeUserAgent(electron), 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36');
  const dev = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) prg-launcher/1.3.6 Chrome/152.0.7977.169 Electron/44.11.6 Safari/537.36';
  assert.equal(rules.chromeUserAgent(dev), 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36');
  for (const permission of ['fullscreen', 'clipboard-sanitized-write', 'pointerLock']) assert.equal(rules.allowBrowserPermission(permission), true, permission);
  for (const permission of ['media', 'geolocation', 'notifications', 'midi', 'midiSysex', 'hid', 'usb', 'serial', 'display-capture', 'openExternal', 'clipboard-read', 'idle-detection']) {
    assert.equal(rules.allowBrowserPermission(permission), false, permission);
  }
});

test('client hints name Google Chrome, so Google lets the user sign in', () => {
  const hints = rules.chromeClientHints('152.0.7977.169', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) prg-launcher/1.3.6 Chrome/152.0.7977.169 Electron/44.11.6 Safari/537.36');
  assert.equal(hints.userAgent, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36');
  assert.deepEqual(hints.userAgentMetadata.brands.map(item => item.brand + ' ' + item.version), ['Google Chrome 152', 'Chromium 152', 'Not_A Brand 24']);
  assert.deepEqual(hints.userAgentMetadata.fullVersionList.map(item => item.version), ['152.0.7977.169', '152.0.7977.169', '24.0.0.0']);
  assert.equal(hints.userAgentMetadata.platform, 'Windows');
  assert.equal(hints.userAgentMetadata.mobile, false);
  assert.equal(rules.chromeClientHints('bad', '').userAgentMetadata.fullVersion, '152.0.0.0');
});

test('only Google sign-in hosts are shown the plain Electron browser', () => {
  for (const url of ['https://accounts.google.com/v3/signin/identifier?x=1', 'https://accounts.youtube.com/accounts/SetSID']) assert.equal(rules.isGoogleSignIn(url), true, url);
  for (const url of ['https://www.youtube.com/', 'https://accounts.google.com.evil.example/', 'http://accounts.google.com/', 'https://myaccount.google.com/']) {
    assert.equal(rules.isGoogleSignIn(url), false, url);
  }
});

test('DRM sites open in the installed Chrome, else Edge, in the launcher profile', () => {
  const env = { ProgramFiles: 'C:\\PF', 'ProgramFiles(x86)': 'C:\\PF86', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' };
  const has = list => file => list.includes(file);
  assert.deepEqual(rules.findAppBrowser(has(['C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe']), env), { name: 'Chrome', path: 'C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe' });
  assert.equal(rules.findAppBrowser(has(['C:\\PF86\\Microsoft\\Edge\\Application\\msedge.exe']), env).name, 'Edge');
  assert.equal(rules.findAppBrowser(() => false, env), null);
  const args = rules.appBrowserArgs('https://myaew.com/video/1', 'C:\\data\\browser-app-profile', { x: 10.4, y: 20, width: 1280, height: 800 });
  assert.deepEqual(args, ['--app=https://myaew.com/video/1', '--user-data-dir=C:\\data\\browser-app-profile', '--no-first-run', '--no-default-browser-check', '--window-position=10,20', '--window-size=1280,800']);
  assert.equal(args.some(arg => /remote-debugging/.test(arg)), false);
});

test('saved tabs keep only web pages, and bounds stay inside the window', () => {
  const saved = rules.cleanSavedTabs({ tabs: [{ url: 'https://a.example/', title: ' A\n tab ' }, { url: 'file:///C:/x' }, { url: 'https://b.example/' }], active: 7 });
  assert.deepEqual(saved, { tabs: [{ url: 'https://a.example/', title: 'A tab' }, { url: 'https://b.example/', title: 'b.example' }], active: 0 });
  assert.deepEqual(rules.cleanSavedTabs('garbage'), { tabs: [], active: 0 });
  const content = { width: 1280, height: 800 };
  assert.deepEqual(rules.viewBounds({ x: 0.4, y: 150.6, width: 1280.2, height: 700 }, content), { x: 0, y: 151, width: 1280, height: 649 });
  assert.equal(rules.viewBounds({ x: 10, y: 10, width: 20, height: 500 }, content), null, 'too narrow');
  assert.equal(rules.viewBounds({ x: 'x', y: 0, width: 10, height: 10 }, content), null);
  assert.equal(rules.viewBounds(null, content), null);
});
