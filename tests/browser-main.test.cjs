const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createBrowser, PARTITION } = require('../src/main/browser.js');

// A small stand-in for the Electron pieces the browser uses.
function fakeElectron() {
  const appEvents = new EventEmitter();
  let nextContentsId = 1;
  const created = { views: [], windows: [], menus: [], dialogs: [], opened: [], preloads: [] };
  class Contents extends EventEmitter {
    constructor() {
      super();
      this.id = nextContentsId++;
      this.url = '';
      this.destroyed = false;
      this.loads = [];
      this.scripts = [];
      this.muted = false;
      this.zoomFactor = 1;
      this.history = { back: false, forward: false };
      this.navigationHistory = {
        canGoBack: () => this.history.back, canGoForward: () => this.history.forward,
        goBack: () => this.loads.push('back'), goForward: () => this.loads.push('forward'),
      };
      this.pipResult = 'none';
      const frame = { executeJavaScript: async (code, gesture) => { this.scripts.push({ code, gesture }); return code.includes('exitPictureInPicture') ? 'ok' : this.pipResult; } };
      this.mainFrame = { ...frame, framesInSubtree: [frame] };
    }
    loadURL(url) { this.url = url; this.loads.push(url); return Promise.resolve(); }
    loadFile(file) { this.file = file; return Promise.resolve(); }
    getURL() { return this.url; }
    getUserAgent() { return this.agent || "Chrome"; }
    setUserAgent(value) { this.agent = value; }
    getTitle() { return ''; }
    isDestroyed() { return this.destroyed; }
    close() { this.destroyed = true; }
    setWindowOpenHandler(handler) { this.openHandler = handler; }
    send(channel, payload) { (this.sent ||= []).push([channel, payload]); }
    reload() { this.loads.push('reload'); }
    reloadIgnoringCache() { this.loads.push('hard-reload'); }
    stop() {}
    isAudioMuted() { return this.muted; }
    setAudioMuted(value) { this.muted = value; }
    getZoomFactor() { return this.zoomFactor; }
    setZoomFactor(value) { this.zoomFactor = value; }
    findInPage(text, options) { this.found = { text, options }; }
    stopFindInPage() { this.found = null; }
    executeJavaScript(code) { this.scripts.push({ code }); return Promise.resolve(); }
  }
  class View {
    constructor(options) {
      this.options = options; this.webContents = new Contents(); this.visible = true; created.views.push(this);
      if (options?.webPreferences?.partition === PARTITION) {
        const contents = this.webContents;
        contents.session = browserSession;
        contents.debugger = {
          attached: false, commands: [],
          isAttached() { return this.attached; }, attach() { this.attached = true; }, detach() { this.attached = false; },
          sendCommand(method, params) { this.commands.push({ method, params, before: contents.loads.length }); return Promise.resolve({}); },
        };
        appEvents.emit('web-contents-created', {}, contents);
      }
    }
    setBounds(bounds) { this.bounds = bounds; }
    setVisible(value) { this.visible = value; }
    setBackgroundColor() {}
  }
  class Win extends EventEmitter {
    constructor(options = {}) {
      super();
      this.options = options;
      this.webContents = new Contents();
      this.webContents.mainFrame = {};
      this.contentView = {
        children: [],
        addChildView: view => { if (!this.contentView.children.includes(view)) this.contentView.children.push(view); },
        removeChildView: view => { this.contentView.children = this.contentView.children.filter(item => item !== view); },
      };
      this.bounds = { x: 100, y: 100, width: options.width || 1280, height: options.height || 800 };
      this.destroyed = false; this.top = false; this.fullscreen = false;
      created.windows.push(this);
    }
    getContentBounds() { return this.bounds; }
    getBounds() { return this.bounds; }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; this.emit('closed'); }
    close() { this.destroy(); }
    loadFile(file) { this.file = file; }
    show() { this.shown = true; }
    focus() {}
    isVisible() { return true; }
    isMinimized() { return false; }
    restore() {}
    setFullScreen(value) { this.fullscreen = value; }
    setAlwaysOnTop(value) { this.top = value; }
    isAlwaysOnTop() { return this.top; }
    isMaximized() { return false; }
    setTitle(title) { this.title = title; }
  }
  const handlers = {};
  const browserSession = {
    ua: 'Mozilla/5.0 Chrome/152.0.0.0 Electron/44.11.6 Safari/537.36',
    getUserAgent() { return this.ua; }, setUserAgent(ua) { this.ua = ua; },
    setPermissionRequestHandler(handler) { this.request = handler; }, setPermissionCheckHandler(handler) { this.check = handler; },
    webRequest: { onBeforeRequest: (_, handler) => { browserSession.beforeRequest = handler; }, onHeadersReceived: (_, handler) => { browserSession.headers = handler; }, onBeforeSendHeaders: (filter, handler) => { browserSession.sendHeaders = { filter, handler }; } },
    registerPreloadScript: options => { created.preloads.push(options); return 'preload-1'; },
    fetch: async () => ({ ok: false, headers: { get: () => '' } }),
    clearStorageData: async () => { browserSession.cleared = true; }, clearCache: async () => {},
  };
  const electron = {
    app: appEvents,
    BrowserWindow: Win, WebContentsView: View,
    Menu: { buildFromTemplate: template => ({ popup: options => { created.menus.push(template); options?.callback?.(); } }) },
    session: { fromPartition: name => { assert.equal(name, PARTITION); return browserSession; } },
    shell: { openExternal: url => created.opened.push(url) },
    dialog: { showMessageBox: async (...args) => { created.dialogs.push(args.at(-1)); return { response: 1 }; } },
    clipboard: { writeText: text => { created.clipboard = text; } },
    screen: { getCursorScreenPoint: () => ({ x: 600, y: 400 }), getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) },
    ipcMain: { handle: (channel, handler) => { handlers[channel] = handler; } },
    net: { fetch: async () => ({}) },
  };
  return { electron, created, handlers, browserSession, Win };
}

function setup({ savedTabs = null, engine = null, vpnOptions = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prg-browser-'));
  // A fake installed Chrome, and a record of what was started.
  const chrome = path.join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe');
  fs.mkdirSync(path.dirname(chrome), { recursive: true });
  fs.writeFileSync(chrome, '');
  const spawned = [];
  if (savedTabs) fs.writeFileSync(path.join(dir, 'browser-tabs.json'), JSON.stringify(savedTabs));
  const fake = fakeElectron();
  const main = new fake.Win();
  const mainHandlers = {};
  const blocker = engine || { config: {}, onBeforeRequest: (details, callback) => callback({ cancel: details.url.includes('/ads/') }), onHeadersReceived: (_, callback) => callback({}), onInjectCosmeticFilters: () => 'styles' };
  const browser = createBrowser({
    electron: fake.electron, getMainWindow: () => main, userDataDir: dir, fs, path,
    chromeHtml: path.join(dir, 'browser-window.html'), chromePreload: path.join(dir, 'chrome-preload.js'), icon: 'icon.ico',
    attachNavigationGuard: () => {}, writeJsonAtomic: (file, value) => fs.writeFileSync(file, JSON.stringify(value)),
    loadEngine: async () => blocker, log: { warn() {} },
    vpnOptions, env: { ProgramFiles: dir }, spawn: (file, args, options) => { spawned.push({ file, args, options }); return { on() {}, unref() {} }; },
  });
  browser.registerIpc((channel, handler) => { mainHandlers[channel] = handler; });
  const fromMain = { sender: main.webContents, senderFrame: main.webContents.mainFrame };
  const call = (channel, ...args) => mainHandlers[channel](fromMain, ...args);
  return { ...fake, main, browser, call, mainHandlers, dir, spawned, chrome };
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const rect = { x: 0, y: 150, width: 1280, height: 650 };

test('with the VPN saved as on, no page loads before the tunnel is up', async () => {
  const tunnel = new EventEmitter();
  Object.assign(tunnel, { stdin: new EventEmitter(), stdout: new EventEmitter(), stderr: new EventEmitter(), kill() {} });
  let started = false;
  const system = fs.mkdtempSync(path.join(os.tmpdir(), 'prg-ssh-'));
  fs.mkdirSync(path.join(system, 'System32', 'OpenSSH'), { recursive: true });
  fs.writeFileSync(path.join(system, 'System32', 'OpenSSH', 'ssh.exe'), '');
  const vpnDir = path.join(system, 'vpn');
  fs.mkdirSync(vpnDir);
  fs.writeFileSync(path.join(vpnDir, 'state.json'), '{"enabled":true,"registered":true}');
  fs.writeFileSync(path.join(vpnDir, 'id_ed25519'), 'demo');
  fs.writeFileSync(path.join(vpnDir, 'id_ed25519.pub'), `ssh-ed25519 ${'A'.repeat(68)}`);
  const { browser, created, call, browserSession } = setup({
    savedTabs: { tabs: [{ url: 'https://poe.ninja/', title: 'poe' }], active: 0 },
    vpnOptions: { dir: vpnDir, env: { SystemRoot: system }, findPort: async () => 5001, spawn: () => { started = true; return tunnel; } },
  });
  const proxies = [];
  browserSession.setProxy = async config => { proxies.push(config); };
  browserSession.closeAllConnections = async () => {};
  await call('browser:getState');
  await call('browser:activate', browser._internals.order()[0]);
  for (let i = 0; i < 200 && !started; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(started);
  const { webContents } = created.views[0];
  assert.deepEqual(webContents.loads, [], 'waiting');
  assert.deepEqual(proxies, [{ mode: 'fixed_servers', proxyRules: 'socks5://127.0.0.1:5001' }], 'no direct fallback');
  tunnel.stdout.emit('data', 'prg-vpn-ready\n');
  await tick();
  assert.deepEqual(webContents.loads, ['https://poe.ninja/']);
  tunnel.emit('exit', 255);
  await call('browser:open', { url: 'https://example.com/' });
  assert.equal(webContents.loads.length, 1, 'a page opened during a dropout waits too');
  browser.shutdown();
});

test('pages get their own session with no bridge, and only web pages load', async () => {
  const { created, call, browserSession } = setup();
  await call('browser:getState');
  await call('browser:open', { url: 'poe.ninja', newTab: true });
  const view = created.views.at(-1);
  assert.equal(view.options.webPreferences.partition, PARTITION);
  assert.equal(view.options.webPreferences.preload, undefined, 'no preload bridge');
  assert.equal(view.options.webPreferences.sandbox, true);
  assert.equal(view.options.webPreferences.nodeIntegration, false);
  assert.equal(view.options.webPreferences.contextIsolation, true);
  assert.deepEqual(view.webContents.loads, ['https://poe.ninja/']);
  assert.doesNotMatch(browserSession.ua, /Electron/);

  for (const url of ['file:///C:/Windows/', 'javascript:alert(1)', 'chrome://settings', 'steam://run/1']) {
    let stopped = false;
    view.webContents.emit('will-navigate', { url, preventDefault: () => { stopped = true; } });
    assert.equal(stopped, true, url);
  }
  let stopped = false;
  view.webContents.emit('will-navigate', { url: 'https://www.twitch.tv/', preventDefault: () => { stopped = true; } });
  assert.equal(stopped, false);
});

test('links open launcher tabs; only sign-in popups become windows', async () => {
  const { created, call } = setup();
  await call('browser:getState');
  await call('browser:open', { url: 'https://example.com/', newTab: true });
  const contents = created.views.at(-1).webContents;
  const before = (await call('browser:getState')).tabs.length;
  assert.deepEqual(contents.openHandler({ url: 'https://example.com/next', disposition: 'foreground-tab' }), { action: 'deny' });
  assert.equal((await call('browser:getState')).tabs.length, before + 1);
  const popup = contents.openHandler({ url: 'https://accounts.example/login', disposition: 'new-window' });
  assert.equal(popup.action, 'allow');
  assert.equal(popup.overrideBrowserWindowOptions.webPreferences.preload, undefined);
  assert.equal(popup.overrideBrowserWindowOptions.webPreferences.sandbox, true);
  assert.equal(popup.overrideBrowserWindowOptions.webPreferences.partition, PARTITION);
  assert.deepEqual(contents.openHandler({ url: 'file:///C:/', disposition: 'new-window' }), { action: 'deny' });
  assert.deepEqual(contents.openHandler({ url: 'javascript:1', disposition: 'foreground-tab' }), { action: 'deny' });
});

test('sites get fullscreen but no camera, and external apps need a yes', async () => {
  const { call, browserSession, created } = setup();
  await call('browser:getState');
  const ask = (permission, details = {}) => new Promise(resolve => browserSession.request({ getURL: () => 'https://site.example/' }, permission, resolve, details));
  assert.equal(await ask('fullscreen'), true);
  assert.equal(await ask('media'), false);
  assert.equal(await ask('geolocation'), false);
  assert.equal(await ask('notifications'), false);
  assert.equal(await ask('openExternal', { externalURL: 'ms-msdt:/id PCWDiagnostic' }), false);
  assert.equal(created.dialogs.length, 0, 'a dangerous scheme is refused without asking');
  assert.equal(await ask('openExternal', { externalURL: 'steam://store/238960' }), false, 'the fake dialog answers Cancel');
  assert.equal(created.dialogs.length, 1);
  assert.equal(browserSession.check(null, 'media'), false);
});

test('leaving the page sends a playing video to picture-in-picture first', async () => {
  const { created, call, main } = setup();
  await call('browser:getState');
  await call('browser:open', { url: 'https://www.twitch.tv/somebody', newTab: true });
  await call('browser:setViewport', { rect, zone: { x: 0, y: 100, width: 1280, height: 40 } });
  const view = created.views.at(-1);
  assert.equal(main.contentView.children.includes(view), true);
  assert.deepEqual(view.bounds, { x: 0, y: 150, width: 1280, height: 650 });
  assert.equal(view.visible, true);
  view.webContents.pipResult = 'ok';
  const order = [];
  const original = view.setVisible.bind(view);
  view.setVisible = value => { order.push(`visible:${value}`); original(value); };
  const frame = view.webContents.mainFrame.framesInSubtree[0];
  const run = frame.executeJavaScript;
  frame.executeJavaScript = async (code, gesture) => { order.push(code.includes('requestPictureInPicture') ? 'pip' : 'other'); assert.equal(gesture, true); return run(code, gesture); };
  await call('browser:setViewport', { rect: null, reason: 'leave' });
  assert.deepEqual(order.slice(0, 2), ['pip', 'visible:false']);
  // Coming back closes the automatic PiP window.
  await call('browser:setViewport', { rect });
  await tick();
  assert.ok(view.webContents.scripts.some(entry => entry.code.includes('exitPictureInPicture')));
  // A dialog over the page hides it without PiP.
  order.length = 0;
  await call('browser:setViewport', { rect: null, reason: '' });
  assert.deepEqual(order, ['visible:false']);
});

test('a full-screen video stays full screen instead of going picture-in-picture', async () => {
  const { created, call, main } = setup();
  await call('browser:getState');
  await call('browser:open', { url: 'https://www.youtube.com/watch?v=1', newTab: true });
  await call('browser:setViewport', { rect });
  const view = created.views.at(-1);
  view.webContents.pipResult = 'ok';
  const pipCalls = () => view.webContents.scripts.filter(entry => entry.code.includes('requestPictureInPicture')).length;
  view.webContents.emit('enter-html-full-screen');
  assert.equal(main.fullscreen, true);
  // The video covers the launcher's page, so Chromium reports it as hidden.
  await call('browser:setViewport', { rect: null, reason: 'hidden' });
  assert.equal(pipCalls(), 0);
  assert.equal(view.visible, true);
  assert.deepEqual(view.bounds, { x: 0, y: 0, width: 1280, height: 800 });
  view.webContents.emit('leave-html-full-screen');
  assert.equal(main.fullscreen, false);
  assert.deepEqual(view.bounds, { x: 0, y: 150, width: 1280, height: 650 }, 'back in its place');
  // Out of full screen, a hidden launcher still sends the video to PiP.
  await call('browser:setViewport', { rect: null, reason: 'hidden' });
  assert.equal(pipCalls(), 1);
  assert.equal(view.visible, false);
});

test('a tab moves to its own window and back without reloading', async () => {
  const { created, call, main, handlers, electron } = setup();
  await call('browser:getState');
  await call('browser:open', { url: 'https://jellyfin.example/web', newTab: true });
  await call('browser:setViewport', { rect, zone: { x: 0, y: 96, width: 1280, height: 38 } });
  const state = await call('browser:getState');
  const id = state.activeId;
  const view = created.views.at(-1);
  assert.equal(await call('browser:detach', id, { x: 500, y: 300 }), true);
  const win = created.windows.at(-1);
  assert.notEqual(win, main);
  assert.equal(win.options.webPreferences.sandbox, true);
  assert.equal(win.contentView.children.includes(view), true);
  assert.equal(main.contentView.children.includes(view), false);
  assert.equal((await call('browser:getState')).tabs.some(tab => tab.id === id), false);
  assert.deepEqual((await call('browser:getState')).separate.map(tab => tab.id), [id]);

  // Only that window's toolbar may drive it.
  const fromWindow = { sender: win.webContents, senderFrame: win.webContents.mainFrame };
  assert.throws(() => handlers['browserwin:attach']({ sender: main.webContents, senderFrame: main.webContents.mainFrame }), /not available/);
  assert.throws(() => handlers['browserwin:navigate']({ sender: {}, senderFrame: {} }, 'x'), /not available/);
  assert.equal(await handlers['browserwin:pin'](fromWindow, true), true);

  // Moved somewhere else it stays a window; dropped on the launcher's tab
  // strip (content at 100,100; strip at y 96..134) it comes back, same page.
  win.emit('moved');
  assert.equal(win.destroyed, false);
  electron.screen.getCursorScreenPoint = () => ({ x: 300, y: 215 });
  win.emit('moved');
  assert.equal(win.destroyed, true);
  assert.equal(main.contentView.children.includes(view), true);
  assert.equal((await call('browser:getState')).activeId, id);
  assert.deepEqual(view.webContents.loads, ['https://jellyfin.example/web'], 'never reloaded');
  assert.equal(view.webContents.destroyed, false);
});

test('closing a tab’s own window closes the tab', async () => {
  const { created, call } = setup();
  await call('browser:getState');
  await call('browser:open', { url: 'https://a.example/', newTab: true });
  const { activeId } = await call('browser:getState');
  await call('browser:detach', activeId, { x: 10, y: 10 });
  const win = created.windows.at(-1), view = created.views.at(-1);
  win.close();
  assert.equal(view.webContents.destroyed, true);
  assert.equal((await call('browser:getState')).separate.length, 0);
});

test('saved tabs come back without loading until shown', async () => {
  const { created, call, dir } = setup({ savedTabs: { tabs: [{ url: 'https://one.example/', title: 'One' }, { url: 'file:///C:/' }, { url: 'https://two.example/', title: 'Two' }], active: 1 } });
  const state = await call('browser:getState');
  assert.deepEqual(state.tabs.map(tab => tab.title), ['One', 'Two']);
  assert.equal(created.views.length, 0, 'nothing loads before the page is shown');
  await call('browser:setViewport', { rect });
  await call('browser:activate', state.tabs[1].id);
  assert.equal(created.views.length, 1);
  assert.deepEqual(created.views[0].webContents.loads, ['https://two.example/']);
  await call('browser:close', state.tabs[0].id);
  await new Promise(resolve => setTimeout(resolve, 900));
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'browser-tabs.json'), 'utf8'));
  assert.deepEqual(saved.tabs.map(tab => tab.url), ['https://two.example/']);
  await call('browser:action', null, 'reopenClosed');
  assert.deepEqual((await call('browser:getState')).tabs.map(tab => tab.url), ['https://two.example/', 'https://one.example/']);
});

test('ads are blocked, except on allowed sites like YouTube', async () => {
  const { call, browserSession, created, handlers } = setup();
  await call('browser:getState');
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(created.preloads.length, 1, 'cosmetic filtering preload registered once');
  const ask = details => new Promise(resolve => browserSession.beforeRequest(details, resolve));
  const fandom = { getURL: () => 'https://poe.fandom.com/wiki/Builds' };
  assert.deepEqual(await ask({ url: 'https://cdn.example/ads/banner.js', resourceType: 'script', webContentsId: 99, webContents: fandom }), { cancel: true });
  assert.deepEqual(await ask({ url: 'https://cdn.example/app.js', resourceType: 'script', webContentsId: 99, webContents: fandom }), { cancel: false });
  const youtube = { getURL: () => 'https://www.youtube.com/watch?v=x' };
  assert.deepEqual(await ask({ url: 'https://cdn.example/ads/banner.js', resourceType: 'script', webContentsId: 98, webContents: youtube }), {});
  assert.deepEqual(await ask({ url: 'https://poe.fandom.com/', resourceType: 'mainFrame', webContentsId: 99, webContents: fandom }), {});
  const signIn = { getURL: () => 'https://accounts.google.com/v3/signin/identifier' };
  assert.deepEqual(await ask({ url: 'https://cdn.example/ads/banner.js', resourceType: 'xhr', webContentsId: 97, webContents: signIn }), {}, 'Google sign-in is never filtered');
  // Styles go only to this session's pages.
  const cosmetic = handlers['@ghostery/adblocker/inject-cosmetic-filters'];
  assert.equal(await cosmetic({ sender: { session: {}, getURL: () => 'https://poe.fandom.com/' } }, 'https://poe.fandom.com/'), undefined);
  assert.equal(await cosmetic({ sender: { session: browserSession, getURL: () => 'https://poe.fandom.com/' } }, 'https://poe.fandom.com/'), 'styles');
  assert.equal(await cosmetic({ sender: { session: browserSession, getURL: () => 'https://youtube.com/' } }, 'https://youtube.com/'), undefined);
  // Turning blocking off lets everything through.
  await call('browser:setAdblock', false);
  assert.deepEqual(await ask({ url: 'https://cdn.example/ads/banner.js', resourceType: 'script', webContentsId: 99, webContents: fandom }), {});
});

test('page shortcuts work while the page has focus', async () => {
  const { created, call, main } = setup();
  await call('browser:getState');
  await call('browser:open', { url: 'https://a.example/', newTab: true });
  const contents = created.views.at(-1).webContents;
  const press = (key, extra = {}) => { let prevented = false; contents.emit('before-input-event', { preventDefault: () => { prevented = true; } }, { type: 'keyDown', key, ...extra }); return prevented; };
  assert.equal(press('f', { control: true }), true);
  assert.deepEqual(main.webContents.sent.at(-1), ['browser:command', 'find']);
  assert.equal(press('l', { control: true }), true);
  assert.equal(press('=', { control: true }), true);
  assert.equal(contents.zoomFactor, 1.1);
  assert.equal(press('0', { control: true }), true);
  assert.equal(contents.zoomFactor, 1);
  const tabs = (await call('browser:getState')).tabs.length;
  assert.equal(press('t', { control: true }), true);
  assert.equal((await call('browser:getState')).tabs.length, tabs + 1);
  assert.equal(press('a'), false, 'ordinary typing reaches the page');
});

test('every page says Google Chrome in its client hints before its first request', async () => {
  const { created, call } = setup();
  await call('browser:getState');
  await call('browser:open', { url: 'https://www.youtube.com/', newTab: true });
  const contents = created.views.at(-1).webContents;
  assert.equal(contents.debugger.attached, true);
  const [command] = contents.debugger.commands;
  assert.equal(command.method, 'Emulation.setUserAgentOverride');
  assert.equal(command.before, 0, 'set before the page loads');
  assert.equal(command.params.userAgentMetadata.brands[0].brand, 'Google Chrome');
  assert.doesNotMatch(command.params.userAgent, /Electron|prg-launcher/i);
});

test('Google sign-in sees plain Electron, set before it loads, and Chrome again after', async () => {
  const { created, call, browserSession } = setup();
  await call('browser:getState');
  await call('browser:open', { url: 'https://www.youtube.com/', newTab: true });
  const contents = created.views.at(-1).webContents;
  assert.equal(contents.getUserAgent(), browserSession.ua);
  assert.equal(contents.debugger.attached, true);

  let stopped = false;
  contents.emit('will-navigate', { url: 'https://accounts.google.com/ServiceLogin', isMainFrame: true, preventDefault: () => { stopped = true; } });
  assert.equal(stopped, true, 'held until the page is plain Electron');
  await tick();
  assert.equal(contents.debugger.attached, false, 'no Chrome hints on sign-in');
  assert.match(contents.getUserAgent(), /Electron\//);
  assert.equal(contents.loads.at(-1), 'https://accounts.google.com/ServiceLogin');

  stopped = false;
  contents.emit('will-navigate', { url: 'https://accounts.youtube.com/accounts/SetSID', isMainFrame: true, preventDefault: () => { stopped = true; } });
  assert.equal(stopped, false, 'within sign-in nothing changes');

  contents.emit('will-redirect', { url: 'https://www.youtube.com/', isMainFrame: true, preventDefault: () => { stopped = true; } });
  assert.equal(stopped, true);
  await tick();
  assert.equal(contents.debugger.attached, true);
  assert.equal(contents.debugger.commands.at(-1).params.userAgentMetadata.brands[0].brand, 'Google Chrome');
  assert.doesNotMatch(contents.getUserAgent(), /Electron/);

  await call('browser:open', { url: 'https://accounts.google.com/', newTab: true });
  const direct = created.views.at(-1).webContents;
  assert.equal(direct.debugger.attached, false);
  assert.match(direct.getUserAgent(), /Electron\//);
});

test('MyAEW and other DRM sites open in a Chrome window, never as a launcher tab', async () => {
  const { created, call, spawned, chrome, dir, browser } = setup();
  await call('browser:getState');
  const before = created.views.length;
  await call('browser:open', { url: 'https://myaew.com/video/1', newTab: true });
  assert.equal(created.views.length, before, 'no launcher tab');
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].file, chrome);
  assert.ok(spawned[0].args.includes('--app=https://myaew.com/video/1'));
  assert.ok(spawned[0].args.includes('--user-data-dir=' + path.join(dir, 'browser-app-profile')));
  assert.equal(spawned[0].options.detached, true);

  await call('browser:open', { url: 'https://poe.ninja/', newTab: true });
  const contents = created.views.at(-1).webContents;
  let stopped = false;
  contents.emit('will-navigate', { url: 'https://www.myaew.com/watch', isMainFrame: true, preventDefault: () => { stopped = true; } });
  assert.equal(stopped, true);
  assert.equal(spawned.at(-1).args[0], '--app=https://www.myaew.com/watch');

  // Any site can be sent there for good, and brought back.
  const tab = [...browser._internals.tabs.values()].find(item => item.url === 'https://poe.ninja/');
  const state = await call('browser:getState');
  assert.equal(state.appBrowser, 'Chrome');
  await call('browser:action', tab.id, 'appAlways');
  assert.ok(browser._internals.adSettings().appSites.includes('poe.ninja'));
  assert.equal(browser._internals.tabs.has(tab.id), false, 'its launcher tab closes');
  assert.equal(spawned.at(-1).args[0], '--app=https://poe.ninja/');
});

test('"back to tab" in picture-in-picture brings the launcher back on that tab', async () => {
  const { created, call, main } = setup();
  await call('browser:getState');
  await call('browser:open', { url: 'https://www.twitch.tv/', newTab: true });
  await call('browser:open', { url: 'https://poe.ninja/', newTab: true });
  const twitch = created.views.find(view => view.webContents.url === 'https://www.twitch.tv/').webContents;
  main.minimized = true;
  main.sent = [];
  twitch.emit('console-message', { message: 'something else' });
  assert.equal(main.sent.some(([channel]) => channel === 'browser:showPage'), false);
  twitch.emit('console-message', { message: '__prg_pip_back_to_tab__' });
  const state = await call('browser:getState');
  assert.equal(state.tabs.find(tab => tab.id === state.activeId).url, 'https://www.twitch.tv/');
  assert.ok(main.webContents.sent.some(([channel]) => channel === 'browser:showPage'));
});
