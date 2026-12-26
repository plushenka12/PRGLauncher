// The built-in browser: tabs shown in the launcher's Browser page, a tab
// pulled out into its own window and dropped back, picture-in-picture when
// the page is left, ad blocking, and saved tabs.
//
// Pages live in their own persistent session ("persist:prg-browser") with
// no preload bridge, so a site can never reach window.launcher or any IPC
// channel. Sign-ins stay in that session on this PC and are never synced.
const {
  isWebUrl, isAllowedTabNavigation, resolveInput, hostOf, hostMatches, chromeUserAgent, chromeClientHints, isGoogleSignIn, findAppBrowser, appBrowserArgs,
  allowBrowserPermission, cleanTitle, cleanSavedTabs, cleanAdSettings, viewBounds,
} = require('./browser-rules')
const { createAdblock, loadGhosteryEngine, ghosteryPreloadPath } = require('./browser-adblock')
const { createVpn } = require('./browser-vpn')

const PARTITION = 'persist:prg-browser'
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]
const MAX_TABS = 40
const FAVICON_MAX_BYTES = 128 * 1024
// External apps a page may open after asking; never file:, ms-* handlers or scripts.
const EXTERNAL_SCHEMES = new Set(['steam:', 'mailto:', 'discord:', 'spotify:', 'tg:', 'com.epicgames.launcher:', 'battlenet:', 'zoommtg:'])

const COPY = {
  uk: {
    newTab: 'Нова вкладка', openLinkTab: 'Відкрити посилання в новій вкладці', openLinkWindow: 'Відкрити посилання в окремому вікні',
    copyLink: 'Копіювати адресу посилання', openImage: 'Відкрити зображення в новій вкладці', copyImage: 'Копіювати зображення',
    copyImageUrl: 'Копіювати адресу зображення', pip: 'Картинка в картинці', copy: 'Копіювати', cut: 'Вирізати', paste: 'Вставити',
    selectAll: 'Виділити все', search: 'Шукати в Google', back: 'Назад', forward: 'Вперед', reload: 'Оновити',
    external: 'Відкрити в системному браузері', appWindow: 'Відкрити у вікні {browser}', copyPage: 'Копіювати адресу сторінки', duplicate: 'Дублювати',
    mute: 'Вимкнути звук вкладки', unmute: 'Увімкнути звук вкладки', detach: 'Перенести в окреме вікно',
    closeOthers: 'Закрити інші вкладки', closeRight: 'Закрити вкладки праворуч', close: 'Закрити вкладку', reopen: 'Відновити закриту вкладку',
    openApp: 'Відкрити зовнішній застосунок?', openAppDetail: 'Сторінка {host} хоче відкрити {scheme}', openAppYes: 'Відкрити', cancel: 'Скасувати',
  },
  en: {
    newTab: 'New tab', openLinkTab: 'Open link in new tab', openLinkWindow: 'Open link in a separate window',
    copyLink: 'Copy link address', openImage: 'Open image in new tab', copyImage: 'Copy image',
    copyImageUrl: 'Copy image address', pip: 'Picture in picture', copy: 'Copy', cut: 'Cut', paste: 'Paste',
    selectAll: 'Select all', search: 'Search Google for', back: 'Back', forward: 'Forward', reload: 'Reload',
    external: 'Open in system browser', appWindow: 'Open in a {browser} window', copyPage: 'Copy page address', duplicate: 'Duplicate',
    mute: 'Mute tab', unmute: 'Unmute tab', detach: 'Move to a separate window',
    closeOthers: 'Close other tabs', closeRight: 'Close tabs to the right', close: 'Close tab', reopen: 'Reopen closed tab',
    openApp: 'Open an external app?', openAppDetail: '{host} wants to open {scheme}', openAppYes: 'Open', cancel: 'Cancel',
  },
}

// Runs in every frame of the page, with a user gesture: the largest playing
// video goes picture-in-picture.
// "Back to tab" in the picture-in-picture window leaves the video playing,
// while closing it pauses the video. Only the first says so, through the
// console, and main brings the tab back into view.
const PIP_BACK = '__prg_pip_back_to_tab__'
const WATCH_PIP = `video => {
  if (!video.__prgPipWatch) {
    video.__prgPipWatch = true;
    video.addEventListener('leavepictureinpicture', () => setTimeout(() => { if (!video.paused) console.debug('${PIP_BACK}'); }, 50));
  }
  return video.requestPictureInPicture().then(() => 'ok', () => 'failed');
}`
const PIP_SCRIPT = `(() => {
  if (document.pictureInPictureElement) return 'already';
  const videos = [...document.querySelectorAll('video')].filter(v => !v.paused && !v.ended && v.readyState >= 2 && !v.disablePictureInPicture);
  if (!videos.length) return 'none';
  videos.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
  return (${WATCH_PIP})(videos[0]);
})()`
const PIP_ANY_SCRIPT = `(() => {
  const video = [...document.querySelectorAll('video')].filter(v => v.readyState >= 1 && !v.disablePictureInPicture).sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  return video ? (${WATCH_PIP})(video) : 'none';
})()`
const EXIT_PIP_SCRIPT = `document.pictureInPictureElement ? document.exitPictureInPicture().then(() => 'ok', () => 'failed') : 'none'`

function createBrowser({
  electron, getMainWindow, userDataDir, fs, path, chromeHtml, chromePreload, icon,
  spawn = require('child_process').spawn, env = process.env,
  attachNavigationGuard, writeJsonAtomic, loadEngine = loadGhosteryEngine, log = console,
  registerVpnKey = async () => 'login', vpnOptions = {},
}) {
  const { BrowserWindow, WebContentsView, Menu, session, shell, dialog, clipboard, screen, ipcMain, net } = electron
  const tabsFile = path.join(userDataDir, 'browser-tabs.json')
  const settingsFile = path.join(userDataDir, 'browser-settings.json')
  const tabs = new Map()
  let order = []
  let activeId = null
  let nextId = 1
  let browserSession = null
  let adblock = null
  let language = 'uk'
  let mainRect = null
  let dropZone = null
  let mainVisible = false
  let fullscreenId = null
  let viewportToken = 0
  let started = false
  let stateQueued = false
  let saveTimer = null
  const closed = []
  const topUrls = new Map()
  const favicons = new Map()
  let adSettings = cleanAdSettings(readJson(settingsFile))
  let adblockPreload = null
  let chromeAgent = ''
  let electronAgent = ''
  const identities = new WeakMap()
  let popupUrl = ''
  const pages = new Set()
  const waiting = new Map() // page -> address to load once the tunnel is up
  const vpn = createVpn({
    spawn, fs, path, dir: path.join(userDataDir, 'browser-vpn'), env, writeJsonAtomic, log, registerKey: registerVpnKey,
    setProxy: setVpnProxy, onChange: vpnChanged, ...vpnOptions,
  })

  const copy = key => (COPY[language] || COPY.uk)[key] || COPY.uk[key] || key

  function readJson(file) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
  }

  // ── VPN ─────────────────────────────────────────────────────────────────
  // port 0: the usual connection. The proxy has no direct fallback, and WebRTC
  // may not go around it. Open connections are closed so none stays outside.
  async function setVpnProxy(port) {
    const target = ensureSession()
    for (const contents of pages) limitWebRtc(contents)
    await target.setProxy(port ? { mode: 'fixed_servers', proxyRules: `socks5://127.0.0.1:${port}` } : { mode: 'system' })
    await target.closeAllConnections()
  }

  function limitWebRtc(contents) {
    if (contents.isDestroyed()) return
    try { contents.setWebRTCIPHandlingPolicy?.(vpn.state().enabled ? 'disable_non_proxied_udp' : 'default') } catch (error) { log.warn('[Browser] WebRTC policy not set', error?.message) }
  }

  // Pages opened while there was no tunnel load once it is there (or once the
  // VPN is off); so do pages that failed because it had dropped.
  function vpnChanged({ status }) {
    queueState()
    if (status !== 'on' && status !== 'off') return
    vpn.ready().then(() => {
      if (vpn.state().status !== status) return
      for (const tab of tabs.values()) {
        const contents = tab.view?.webContents
        if (contents && /PROXY|SOCKS|TUNNEL/.test(tab.error) && !waiting.has(contents)) waiting.set(contents, tab.url)
      }
      const held = [...waiting]
      waiting.clear()
      for (const [contents, url] of held) if (!contents.isDestroyed()) contents.loadURL(url).catch(() => {})
    }).catch(() => {})
  }

  // ── Session ─────────────────────────────────────────────────────────────
  function ensureSession() {
    if (browserSession) return browserSession
    browserSession = session.fromPartition(PARTITION)
    electronAgent = browserSession.getUserAgent()
    chromeAgent = chromeUserAgent(electronAgent)
    browserSession.setUserAgent(chromeAgent)
    // Every page of this session, popups included, is set up as soon as it
    // exists, before its first request.
    electron.app?.on?.('web-contents-created', (_, contents) => {
      if (contents.session !== browserSession) return
      pages.add(contents)
      contents.once('destroyed', () => { pages.delete(contents); waiting.delete(contents) })
      limitWebRtc(contents)
      // A sign-in popup is created right after the open handler saw its URL.
      setIdentity(contents, popupUrl)
      popupUrl = ''
    })
    browserSession.setPermissionRequestHandler((contents, permission, callback, details) => {
      if (permission === 'openExternal') return askOpenExternal(contents, details?.externalURL).then(callback, () => callback(false))
      callback(allowBrowserPermission(permission))
    })
    browserSession.setPermissionCheckHandler((_, permission) => allowBrowserPermission(permission))
    adblock = createAdblock({
      session: browserSession, ipcMain, fs, cacheFile: path.join(userDataDir, 'adblock-engine.bin'),
      fetch: (url, options) => net.fetch(url, options), loadEngine, log,
      getSettings: () => adSettings,
      topUrlOf: details => topUrls.get(details.webContentsId) || details.webContents?.getURL?.() || '',
      onBlocked: contentsId => {
        const tab = tabByContentsId(contentsId)
        if (tab) { tab.blocked++; queueState() }
      },
    })
    if (adSettings.enabled) startAdblock()
    vpn.start()
    return browserSession
  }

  function startAdblock() {
    adblock.start().then(ready => {
      if (!ready) return
      if (!adblockPreload) adblockPreload = browserSession.registerPreloadScript({ type: 'frame', filePath: ghosteryPreloadPath() })
      queueState()
    })
  }

  async function askOpenExternal(contents, externalUrl) {
    let url
    try { url = new URL(String(externalUrl || '')) } catch { return false }
    if (!EXTERNAL_SCHEMES.has(url.protocol)) return false
    const owner = BrowserWindow.fromWebContents?.(contents) || getMainWindow()
    const host = hostOf(contents?.getURL?.()) || 'page'
    const options = {
      type: 'question', buttons: [copy('openAppYes'), copy('cancel')], defaultId: 1, cancelId: 1,
      message: copy('openApp'), detail: copy('openAppDetail').replace('{host}', host).replace('{scheme}', url.protocol.slice(0, -1)),
    }
    const { response } = owner && !owner.isDestroyed() ? await dialog.showMessageBox(owner, options) : await dialog.showMessageBox(options)
    return response === 0
  }

  // ── Tabs ────────────────────────────────────────────────────────────────
  function tabByContentsId(id) {
    for (const tab of tabs.values()) if (tab.view && !tab.view.webContents.isDestroyed() && tab.view.webContents.id === id) return tab
    return null
  }

  function makeTab(url = '', title = '') {
    const tab = {
      id: 't' + nextId++, url: isWebUrl(url) ? url : '', title: cleanTitle(title), favicon: '', view: null, window: null,
      loading: false, error: '', crashed: false, blocked: 0, audible: false, autoPip: false, find: null,
    }
    tabs.set(tab.id, tab)
    return tab
  }

  function createView(tab) {
    if (tab.view) return tab.view
    ensureSession()
    const view = new WebContentsView({
      webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, safeDialogs: true, spellcheck: false },
    })
    view.setBackgroundColor('#ffffff')
    tab.view = view
    wireContents(tab, view.webContents)
    return view
  }

  function wireContents(tab, contents) {
    const update = () => { syncNavigation(tab); queueState() }
    contents.on('did-start-loading', () => { tab.loading = true; queueState() })
    contents.on('did-stop-loading', () => { tab.loading = false; update(); scheduleSave() })
    contents.on('did-start-navigation', (event, legacyUrl, _inPlace, legacyMain) => {
      const url = event?.url ?? legacyUrl
      const isMain = event?.isMainFrame ?? legacyMain
      if (isMain && !event?.isSameDocument) { topUrls.set(contents.id, url); tab.blocked = 0; tab.error = ''; tab.crashed = false }
    })
    contents.on('did-navigate', () => { update(); scheduleSave() })
    contents.on('did-navigate-in-page', (_, __, isMain) => { if (isMain !== false) { update(); scheduleSave() } })
    contents.on('page-title-updated', (_, title) => { tab.title = cleanTitle(title); queueState(); scheduleSave(); updateWindowTitle(tab) })
    contents.on('page-favicon-updated', (_, list) => loadFavicon(tab, Array.isArray(list) ? list[0] : ''))
    contents.on('audio-state-changed', event => { tab.audible = Boolean(event?.audible); queueState() })
    contents.on('console-message', (event, _level, legacyMessage) => {
      if ((event?.message ?? legacyMessage) === PIP_BACK) showTab(tab)
    })
    contents.on('did-fail-load', (_, code, description, _url, isMain) => {
      if (isMain && code !== -3) { tab.error = String(description || code).slice(0, 120); tab.loading = false; queueState() }
    })
    contents.on('render-process-gone', () => { tab.crashed = true; tab.loading = false; queueState() })
    contents.on('found-in-page', (_, result) => {
      if (!tab.find) return
      tab.find = { ...tab.find, matches: Number(result?.matches) || 0, active: Number(result?.activeMatchOrdinal) || 0 }
      queueState()
    })
    contents.on('zoom-changed', (_, direction) => zoom(tab, direction === 'in' ? 1 : -1))
    contents.on('enter-html-full-screen', () => setHtmlFullscreen(tab, true))
    contents.on('leave-html-full-screen', () => setHtmlFullscreen(tab, false))
    contents.on('context-menu', (_, params) => showPageMenu(tab, params))
    contents.on('before-input-event', (event, input) => { if (handleShortcut(tab, input)) event.preventDefault() })
    guardContents(contents, tab)
  }

  // Pages see Google Chrome. Google's sign-in pages see the browser as it is:
  // Google rejects any claimed browser that is not the engine behind it, and
  // lets plain Electron through (see browser-rules). Chrome's client hints are
  // set through the DevTools protocol, which is detached on sign-in pages. The
  // commands apply before the next navigation; on a new page they are answered
  // only once it loads, so nothing waits for them.
  function setIdentity(contents, url) {
    const want = isGoogleSignIn(url) ? 'electron' : 'chrome'
    if (identities.get(contents) === want) return
    identities.set(contents, want)
    try {
      const client = contents.debugger
      if (want === 'electron') {
        if (client?.isAttached()) client.detach()
        contents.setUserAgent(electronAgent)
        return
      }
      contents.setUserAgent(chromeAgent)
      if (!client) return
      if (!client.isAttached()) client.attach('1.3')
      client.sendCommand('Emulation.setUserAgentOverride', chromeClientHints(process.versions.chrome, chromeAgent))
        .catch(error => log.warn('[Browser] Client hints not set', error?.message))
    } catch (error) {
      log.warn('[Browser] Identity not set', error?.message)
    }
  }

  function loadPage(contents, url) {
    setIdentity(contents, url)
    const { enabled, status } = vpn.state()
    // With the VPN wanted, a page waits for the tunnel.
    if (enabled && status !== 'on') { waiting.set(contents, url); return }
    waiting.delete(contents)
    contents.loadURL(url).catch(() => {})
  }

  // A page may only show web addresses; anything else is stopped. Links that
  // open a tab become a launcher tab; sign-in popups stay real popups.
  function guardContents(contents, tab) {
    const block = event => {
      if (!isAllowedTabNavigation(event?.url)) {
        event.preventDefault()
        log.warn('[Browser] Blocked navigation', String(event?.url).slice(0, 120))
        return
      }
      if (event?.isMainFrame === false) return
      // A DRM site goes to its Chrome window; this page stays where it is.
      if (isAppSite(event.url)) {
        event.preventDefault()
        openAppWindow(event.url)
        return
      }
      // Into or out of Google sign-in: switch who the page is, then go there.
      if (!identities.has(contents)) return
      const want = isGoogleSignIn(event.url) ? 'electron' : 'chrome'
      if (identities.get(contents) === want) return
      event.preventDefault()
      const url = event.url
      setImmediate(() => { if (!contents.isDestroyed()) loadPage(contents, url) })
    }
    contents.on('will-navigate', block)
    contents.on('will-redirect', block)
    contents.on('will-frame-navigate', event => { if (!event.isMainFrame && !/^(https?:|about:|data:|blob:)/.test(String(event.url))) event.preventDefault() })
    contents.setWindowOpenHandler(({ url, disposition }) => {
      if (!isWebUrl(url) && url !== 'about:blank') return { action: 'deny' }
      if (disposition === 'new-window') {
        popupUrl = url
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            autoHideMenuBar: true, backgroundColor: '#ffffff', icon,
            webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true },
          },
        }
      }
      if (isAppSite(url)) openAppWindow(url)
      else if (isWebUrl(url)) openTab(url, { activate: disposition !== 'background-tab', after: tab && !tab.window ? tab.id : null })
      return { action: 'deny' }
    })
    contents.on('did-create-window', popup => {
      popup.webContents.on('context-menu', (_, params) => showPageMenu(null, params, popup.webContents, popup))
      guardContents(popup.webContents, tab)
    })
  }

  function syncNavigation(tab) {
    const contents = tab.view?.webContents
    if (!contents || contents.isDestroyed()) return
    const url = contents.getURL()
    tab.url = isWebUrl(url) ? url : (url === 'about:blank' ? '' : tab.url)
    if (!tab.title || tab.title === hostOf(tab.url)) tab.title = cleanTitle(contents.getTitle(), hostOf(tab.url))
  }

  async function loadFavicon(tab, url) {
    if (!isWebUrl(url)) return
    if (favicons.has(url)) { tab.favicon = favicons.get(url); queueState(); return }
    try {
      const response = await browserSession.fetch(url, { cache: 'force-cache' })
      const type = String(response.headers.get('content-type') || '').split(';')[0].trim()
      if (!response.ok || !/^image\/(png|x-icon|vnd\.microsoft\.icon|svg\+xml|jpeg|gif|webp)$/.test(type)) return
      const bytes = Buffer.from(await response.arrayBuffer())
      if (bytes.length > FAVICON_MAX_BYTES) return
      const data = `data:${type};base64,${bytes.toString('base64')}`
      if (favicons.size > 150) favicons.delete(favicons.keys().next().value)
      favicons.set(url, data)
      tab.favicon = data
      queueState()
    } catch { /* keep the letter icon */ }
  }

  function openTab(url, { activate = true, after = null } = {}) {
    if (isAppSite(url)) { openAppWindow(url); return null }
    if (tabs.size >= MAX_TABS) return null
    const target = isWebUrl(url) ? url : ''
    const tab = makeTab(target)
    const index = after && order.includes(after) ? order.indexOf(after) + 1 : order.length
    order.splice(index, 0, tab.id)
    if (target) loadPage(createView(tab).webContents, target)
    if (activate || !activeId) setActive(tab.id)
    queueState()
    scheduleSave()
    return tab
  }

  function navigate(tab, text) {
    const url = resolveInput(text)
    if (!url) return false
    if (isAppSite(url)) return openAppWindow(url)
    tab.error = ''
    tab.url = url
    loadPage(createView(tab).webContents, url)
    placeView(tab)
    queueState()
    return true
  }

  // A tab in its own window keeps its page there; others follow the launcher.
  function placeView(tab) {
    if (!tab.window || tab.window.isDestroyed()) return layout()
    if (tab.view && !tab.window.contentView.children.includes(tab.view)) tab.window.contentView.addChildView(tab.view)
    layoutWindow(tab)
  }

  function setActive(id) {
    if (!order.includes(id)) return
    const previous = tabs.get(activeId)
    if (previous && previous.id !== id) stopFind(previous)
    activeId = id
    const tab = tabs.get(id)
    if (tab.url && !tab.view) loadPage(createView(tab).webContents, tab.url)
    layout()
    queueState()
    scheduleSave()
  }

  function closeTab(id) {
    const tab = tabs.get(id)
    if (!tab) return
    if (tab.url) { closed.push({ url: tab.url, title: tab.title }); if (closed.length > 20) closed.shift() }
    if (fullscreenId === id) setHtmlFullscreen(tab, false)
    const index = order.indexOf(id)
    if (index >= 0) order.splice(index, 1)
    if (activeId === id) activeId = order[Math.min(index, order.length - 1)] || null
    destroyTab(tab)
    layout()
    queueState()
    scheduleSave()
  }

  function destroyTab(tab) {
    tabs.delete(tab.id)
    const view = tab.view
    tab.view = null
    if (view) {
      detachView(view)
      topUrls.delete(view.webContents.id)
      if (!view.webContents.isDestroyed()) view.webContents.close()
    }
    if (tab.window && !tab.window.isDestroyed()) { tab.window.__prgClosingTab = true; tab.window.destroy() }
    tab.window = null
  }

  function detachView(view) {
    const main = getMainWindow()
    try { main?.contentView?.removeChildView(view) } catch { /* not attached */ }
    for (const tab of tabs.values()) {
      if (tab.window && !tab.window.isDestroyed()) { try { tab.window.contentView.removeChildView(view) } catch { /* elsewhere */ } }
    }
  }

  // ── Layout in the launcher window ──────────────────────────────────────
  function layout() {
    const main = getMainWindow()
    if (!main || main.isDestroyed()) return
    for (const id of order) {
      const tab = tabs.get(id)
      if (!tab?.view) continue
      const show = id === activeId && mainVisible && Boolean(mainRect) && !tab.window
      if (show) {
        if (!main.contentView.children.includes(tab.view)) main.contentView.addChildView(tab.view)
        const content = main.getContentBounds()
        const bounds = fullscreenId === id ? { x: 0, y: 0, width: content.width, height: content.height } : viewBounds(mainRect, content)
        if (bounds) { tab.view.setBounds(bounds); tab.view.setVisible(true) } else tab.view.setVisible(false)
      } else if (main.contentView.children.includes(tab.view)) {
        tab.view.setVisible(false)
      }
    }
  }

  // rect: where the page area is (or null: the page is hidden). reason
  // "leave" means the user went to another page, "hidden" that the launcher's
  // own page stopped being visible; a playing video then goes PiP.
  async function setViewport({ rect = null, zone = null, reason = '' } = {}) {
    dropZone = zone && ['x', 'y', 'width', 'height'].every(key => Number.isFinite(Number(zone[key]))) ? zone : dropZone
    const wasVisible = mainVisible && Boolean(mainRect)
    const tab = tabs.get(activeId)
    // A full-screen video covers the launcher's page, which Chromium then
    // reports as hidden. Nobody left: minimizing has its own window event.
    if (!rect && reason === 'hidden' && tab && !tab.window && fullscreenId === tab.id) return
    const leaving = wasVisible && !rect && (reason === 'leave' || reason === 'hidden') && tab && !tab.window
    const token = ++viewportToken
    if (leaving) await withTimeout(pictureInPicture(tab, true), 700)
    if (token !== viewportToken) return
    mainRect = rect
    mainVisible = Boolean(rect)
    if (!wasVisible && mainVisible && tab?.autoPip) exitPictureInPicture(tab)
    layout()
  }

  function withTimeout(promise, ms) {
    return Promise.race([promise, new Promise(resolve => setTimeout(() => resolve('timeout'), ms))])
  }

  function onMainWindowHidden() {
    const tab = tabs.get(activeId)
    if (mainVisible && tab) pictureInPicture(tab, true)
  }

  function onMainWindowShown() {
    const tab = tabs.get(activeId)
    if (mainVisible && tab?.autoPip) exitPictureInPicture(tab)
  }

  // ── Picture in picture ─────────────────────────────────────────────────
  async function runInFrames(tab, script) {
    const contents = tab.view?.webContents
    if (!contents || contents.isDestroyed()) return 'none'
    const frames = contents.mainFrame?.framesInSubtree || [contents.mainFrame]
    for (const frame of frames) {
      try {
        const result = await frame.executeJavaScript(script, true)
        if (result === 'ok' || result === 'already') return result
      } catch { /* a frame that is gone or blocks scripts */ }
    }
    return 'none'
  }

  async function pictureInPicture(tab, automatic = false) {
    const result = await runInFrames(tab, automatic ? PIP_SCRIPT : PIP_ANY_SCRIPT)
    if (result === 'ok' && automatic) tab.autoPip = true
    return result
  }

  async function exitPictureInPicture(tab) {
    tab.autoPip = false
    return runInFrames(tab, EXIT_PIP_SCRIPT)
  }

  // ── Full screen video ──────────────────────────────────────────────────
  function setHtmlFullscreen(tab, on) {
    const owner = tab.window && !tab.window.isDestroyed() ? tab.window : getMainWindow()
    if (!owner || owner.isDestroyed()) return
    if (on) {
      fullscreenId = tab.id
      owner.setFullScreen(true)
    } else if (fullscreenId === tab.id) {
      fullscreenId = null
      owner.setFullScreen(false)
    }
    if (tab.window) layoutWindow(tab)
    else layout()
    getMainWindow()?.webContents.send('browser:fullscreen', Boolean(fullscreenId) && !tab.window)
  }

  // ── Separate windows ───────────────────────────────────────────────────
  function detach(id, point) {
    const tab = tabs.get(id)
    if (!tab || tab.window || !order.includes(id)) return false
    if (fullscreenId === id) setHtmlFullscreen(tab, false)
    const index = order.indexOf(id)
    order.splice(index, 1)
    if (activeId === id) activeId = order[Math.min(index, order.length - 1)] || null
    if (tab.url && !tab.view) loadPage(createView(tab).webContents, tab.url)
    if (tab.view) detachView(tab.view)
    const cursor = Number.isFinite(point?.x) && Number.isFinite(point?.y) ? point : screen.getCursorScreenPoint()
    const display = screen.getDisplayNearestPoint(cursor).workArea
    const width = Math.min(1100, display.width), height = Math.min(720, display.height)
    const x = Math.round(Math.max(display.x, Math.min(cursor.x - 160, display.x + display.width - width)))
    const y = Math.round(Math.max(display.y, Math.min(cursor.y - 18, display.y + display.height - height)))
    const win = new BrowserWindow({
      x, y, width, height, minWidth: 480, minHeight: 320, frame: false, show: false, backgroundColor: '#0d0d1a', icon,
      title: tab.title || copy('newTab'),
      webPreferences: { preload: chromePreload, contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    tab.window = win
    tab.windowRect = null
    attachNavigationGuard(win.webContents, chromeHtml)
    win.loadFile(chromeHtml)
    win.once('ready-to-show', () => win.show())
    if (tab.view) { win.contentView.addChildView(tab.view); layoutWindow(tab) }
    win.on('resize', () => layoutWindow(tab))
    win.on('enter-full-screen', () => layoutWindow(tab))
    win.on('leave-full-screen', () => layoutWindow(tab))
    win.on('moved', () => { if (isOverDropZone(screen.getCursorScreenPoint())) attach(tab.id) })
    win.on('app-command', (_, command) => appCommand(tab, command))
    win.on('closed', () => {
      if (win.__prgAttaching || win.__prgClosingTab) return
      tab.window = null
      destroyTab(tab)
      queueState()
      scheduleSave()
    })
    layout()
    queueState()
    scheduleSave()
    return true
  }

  function layoutWindow(tab) {
    const win = tab.window
    if (!win || win.isDestroyed() || !tab.view) return
    const content = win.getContentBounds()
    const rect = fullscreenId === tab.id ? { x: 0, y: 0, width: content.width, height: content.height } : (tab.windowRect || { x: 0, y: 44, width: content.width, height: content.height - 44 })
    const bounds = viewBounds(rect, content)
    if (bounds) { tab.view.setBounds(bounds); tab.view.setVisible(true) } else tab.view.setVisible(false)
  }

  function isOverDropZone(point) {
    const main = getMainWindow()
    if (!main || main.isDestroyed() || !main.isVisible() || main.isMinimized() || !dropZone) return false
    const content = main.getContentBounds()
    const left = content.x + Number(dropZone.x) - 12, top = content.y + Number(dropZone.y) - 12
    return point.x >= left && point.x <= left + Number(dropZone.width) + 24 && point.y >= top && point.y <= top + Number(dropZone.height) + 24
  }

  function attach(id) {
    const tab = tabs.get(id)
    if (!tab?.window) return false
    const win = tab.window
    win.__prgAttaching = true
    if (fullscreenId === id) { fullscreenId = null }
    if (tab.view) { try { win.contentView.removeChildView(tab.view) } catch { /* already gone */ } }
    tab.window = null
    if (!win.isDestroyed()) win.destroy()
    order.push(id)
    activeId = id
    const main = getMainWindow()
    if (main && !main.isDestroyed()) {
      if (main.isMinimized()) main.restore()
      main.show()
      main.focus()
      main.webContents.send('browser:showPage')
    }
    layout()
    queueState()
    scheduleSave()
    return true
  }

  // Brings a tab into view: its own window, or the launcher on that tab.
  function showTab(tab) {
    if (!tabs.has(tab.id)) return
    tab.autoPip = false
    if (tab.window && !tab.window.isDestroyed()) {
      if (tab.window.isMinimized()) tab.window.restore()
      tab.window.show()
      tab.window.focus()
      return
    }
    const main = getMainWindow()
    if (!main || main.isDestroyed()) return
    if (activeId !== tab.id) setActive(tab.id)
    if (main.isMinimized()) main.restore()
    main.show()
    main.focus()
    main.webContents.send('browser:showPage')
    queueState()
  }

  function updateWindowTitle(tab) {
    if (tab.window && !tab.window.isDestroyed()) tab.window.setTitle(tab.title || copy('newTab'))
  }

  function windowTab(event) {
    for (const tab of tabs.values()) {
      if (tab.window && !tab.window.isDestroyed() && event?.sender === tab.window.webContents && event.senderFrame === tab.window.webContents.mainFrame) return tab
    }
    return null
  }

  // ── Actions ────────────────────────────────────────────────────────────
  function zoom(tab, direction) {
    const contents = tab.view?.webContents
    if (!contents || contents.isDestroyed()) return
    const current = contents.getZoomFactor()
    let index = ZOOM_STEPS.findIndex(step => step >= current - 0.001)
    if (index < 0) index = ZOOM_STEPS.length - 1
    const next = direction === 0 ? 1 : ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, index + direction))]
    contents.setZoomFactor(next)
    queueState()
  }

  function startFind(tab, text, { forward = true, findNext = false } = {}) {
    const contents = tab.view?.webContents
    const query = String(text || '').slice(0, 200)
    if (!contents || contents.isDestroyed()) return
    if (!query) { stopFind(tab); return }
    tab.find = { text: query, matches: tab.find?.matches || 0, active: tab.find?.active || 0 }
    contents.findInPage(query, { forward: forward !== false, findNext: Boolean(findNext) })
  }

  function stopFind(tab) {
    if (!tab?.find) return
    tab.find = null
    const contents = tab.view?.webContents
    if (contents && !contents.isDestroyed()) contents.stopFindInPage('clearSelection')
    queueState()
  }

  // ── Sites that need Chrome (DRM video) ─────────────────────────────────
  function appBrowser() {
    return findAppBrowser(file => { try { return fs.existsSync(file) } catch { return false } }, env)
  }

  function isAppSite(url) {
    return isWebUrl(url) && hostMatches(hostOf(url), adSettings.appSites)
  }

  // Opens the page in a Chrome/Edge window over the launcher. Without either
  // browser it goes to the system browser.
  function openAppWindow(url) {
    if (!isWebUrl(url)) return false
    const found = appBrowser()
    if (!found) { shell.openExternal(url); return true }
    const main = getMainWindow()
    const bounds = main && !main.isDestroyed() ? main.getBounds() : null
    try {
      const child = spawn(found.path, appBrowserArgs(url, path.join(userDataDir, 'browser-app-profile'), bounds), { detached: true, stdio: 'ignore', windowsHide: false })
      child.on?.('error', error => log.warn('[Browser] App window failed', error?.message))
      child.unref?.()
    } catch (error) {
      log.warn('[Browser] App window failed', error?.message)
      shell.openExternal(url)
    }
    return true
  }

  function setAppSite(tab, always) {
    const host = hostOf(tab.url)
    if (!host) return
    const rest = adSettings.appSites.filter(domain => !hostMatches(host, [domain]))
    adSettings = { ...adSettings, appSites: always ? [...rest, host] : rest }
    writeJsonAtomic(settingsFile, adSettings)
    if (always) { openAppWindow(tab.url); if (!tab.window) closeTab(tab.id) }
    queueState()
  }

  function action(tab, name) {
    const contents = tab.view?.webContents
    const live = contents && !contents.isDestroyed()
    const history = live ? contents.navigationHistory : null
    switch (name) {
      case 'back': if (history?.canGoBack()) history.goBack(); break
      case 'forward': if (history?.canGoForward()) history.goForward(); break
      case 'reload': if (live) { tab.crashed = false; tab.error = ''; contents.reload() } else if (tab.url) navigate(tab, tab.url); break
      case 'hardReload': if (live) contents.reloadIgnoringCache(); break
      case 'stop': if (live) contents.stop(); break
      case 'zoomIn': zoom(tab, 1); break
      case 'zoomOut': zoom(tab, -1); break
      case 'zoomReset': zoom(tab, 0); break
      case 'mute': if (live) { contents.setAudioMuted(!contents.isAudioMuted()); queueState() } break
      case 'pip': pictureInPicture(tab); break
      case 'external': if (isWebUrl(tab.url)) shell.openExternal(tab.url); break
      case 'appWindow': openAppWindow(tab.url); break
      case 'appAlways': setAppSite(tab, true); break
      case 'appNever': setAppSite(tab, false); break
      case 'copyUrl': if (tab.url) clipboard.writeText(tab.url); break
      case 'duplicate': if (tab.url) openTab(tab.url, { after: tab.window ? null : tab.id }); break
      case 'detach': detach(tab.id); break
      case 'close': closeTab(tab.id); break
      default: return false
    }
    return true
  }

  function appCommand(tab, command) {
    if (!tab) return
    if (command === 'browser-backward') action(tab, 'back')
    if (command === 'browser-forward') action(tab, 'forward')
    if (command === 'browser-refresh') action(tab, 'reload')
  }

  function reopenClosed() {
    const last = closed.pop()
    if (last) openTab(last.url)
  }

  function cycle(step) {
    if (order.length < 2) return
    const index = order.indexOf(activeId)
    setActive(order[(index + step + order.length) % order.length])
  }

  function tellRenderer(tab, command) {
    if (tab?.window && !tab.window.isDestroyed()) tab.window.webContents.send('browserwin:command', command)
    else getMainWindow()?.webContents.send('browser:command', command)
  }

  // Keys pressed while the page has focus. The same keys work from the
  // launcher's toolbar through the renderer.
  function handleShortcut(tab, input) {
    if (input.type !== 'keyDown') return false
    const ctrl = input.control || input.meta
    const key = String(input.key || '').toLowerCase()
    if (key === 'escape' && fullscreenId === tab.id) { tab.view?.webContents.executeJavaScript('document.exitFullscreen && document.exitFullscreen()').catch(() => {}); return true }
    if (input.alt && !ctrl && key === 'arrowleft') return action(tab, 'back')
    if (input.alt && !ctrl && key === 'arrowright') return action(tab, 'forward')
    if (key === 'f5') return action(tab, ctrl ? 'hardReload' : 'reload')
    if (key === 'f6' || (input.alt && key === 'd')) { tellRenderer(tab, 'focusAddress'); return true }
    if (!ctrl) return false
    if (key === 'r') return action(tab, input.shift ? 'hardReload' : 'reload')
    if (key === 'l') { tellRenderer(tab, 'focusAddress'); return true }
    if (key === 'f') { tellRenderer(tab, 'find'); return true }
    if (key === 'd') { tellRenderer(tab, 'bookmark'); return true }
    if (key === '=' || key === '+') return action(tab, 'zoomIn')
    if (key === '-') return action(tab, 'zoomOut')
    if (key === '0') return action(tab, 'zoomReset')
    if (tab.window) {
      if (key === 'w') { tab.window.close(); return true }
      return false
    }
    if (key === 't' && input.shift) { reopenClosed(); return true }
    if (key === 't') { openTab(''); tellRenderer(tab, 'focusAddress'); return true }
    if (key === 'w') { closeTab(tab.id); return true }
    if (key === 'tab') { cycle(input.shift ? -1 : 1); return true }
    if (/^[1-9]$/.test(key)) { const target = key === '9' ? order[order.length - 1] : order[Number(key) - 1]; if (target) setActive(target); return true }
    return false
  }

  // ── Menus ──────────────────────────────────────────────────────────────
  function showPageMenu(tab, params, contents = tab?.view?.webContents, owner = tab?.window || getMainWindow()) {
    if (!contents || contents.isDestroyed()) return
    const items = []
    const link = isWebUrl(params.linkURL) ? params.linkURL : ''
    const source = isWebUrl(params.srcURL) ? params.srcURL : ''
    if (link) {
      items.push({ label: copy('openLinkTab'), click: () => openTab(link, { activate: false, after: tab && !tab.window ? tab.id : null }) })
      items.push({ label: copy('openLinkWindow'), click: () => { const opened = openTab(link, { activate: false }); if (opened) detach(opened.id) } })
      items.push({ label: copy('copyLink'), click: () => clipboard.writeText(link) }, { type: 'separator' })
    }
    if (params.mediaType === 'image' && source) {
      items.push({ label: copy('openImage'), click: () => openTab(source, { activate: false }) })
      items.push({ label: copy('copyImage'), click: () => contents.copyImageAt(params.x, params.y) })
      items.push({ label: copy('copyImageUrl'), click: () => clipboard.writeText(source) }, { type: 'separator' })
    }
    if (params.mediaType === 'video' && tab) items.push({ label: copy('pip'), click: () => pictureInPicture(tab) }, { type: 'separator' })
    if (params.isEditable) {
      items.push({ label: copy('cut'), role: 'cut', enabled: params.editFlags?.canCut !== false })
      items.push({ label: copy('copy'), role: 'copy', enabled: params.editFlags?.canCopy !== false })
      items.push({ label: copy('paste'), role: 'paste', enabled: params.editFlags?.canPaste !== false })
      items.push({ label: copy('selectAll'), role: 'selectAll' }, { type: 'separator' })
    } else if (params.selectionText) {
      const text = String(params.selectionText).trim().slice(0, 200)
      items.push({ label: copy('copy'), role: 'copy' })
      items.push({ label: `${copy('search')} «${text.length > 32 ? text.slice(0, 32) + '…' : text}»`, click: () => openTab(resolveInput(text), { after: tab && !tab.window ? tab.id : null }) }, { type: 'separator' })
    }
    if (tab) {
      const history = contents.navigationHistory
      items.push({ label: copy('back'), enabled: history.canGoBack(), click: () => action(tab, 'back') })
      items.push({ label: copy('forward'), enabled: history.canGoForward(), click: () => action(tab, 'forward') })
      items.push({ label: copy('reload'), click: () => action(tab, 'reload') }, { type: 'separator' })
      items.push({ label: copy('copyPage'), enabled: Boolean(tab.url), click: () => action(tab, 'copyUrl') })
      items.push({ label: copy('external'), enabled: Boolean(tab.url), click: () => action(tab, 'external') })
      const found = appBrowser()
      if (found) items.push({ label: copy('appWindow').replace('{browser}', found.name), enabled: Boolean(tab.url), click: () => action(tab, 'appWindow') })
    }
    if (!items.length) return
    while (items[items.length - 1]?.type === 'separator') items.pop()
    Menu.buildFromTemplate(items).popup({ window: owner && !owner.isDestroyed() ? owner : undefined })
  }

  function showTabMenu(tab, owner) {
    const index = order.indexOf(tab.id)
    const muted = tab.view && !tab.view.webContents.isDestroyed() && tab.view.webContents.isAudioMuted()
    Menu.buildFromTemplate([
      { label: copy('reload'), click: () => action(tab, 'reload') },
      { label: copy('duplicate'), enabled: Boolean(tab.url), click: () => action(tab, 'duplicate') },
      { label: copy(muted ? 'unmute' : 'mute'), enabled: Boolean(tab.view), click: () => action(tab, 'mute') },
      { label: copy('detach'), click: () => detach(tab.id) },
      { type: 'separator' },
      { label: copy('reopen'), enabled: closed.length > 0, click: reopenClosed },
      { label: copy('closeRight'), enabled: index >= 0 && index < order.length - 1, click: () => order.slice(index + 1).forEach(closeTab) },
      { label: copy('closeOthers'), enabled: order.length > 1, click: () => order.filter(id => id !== tab.id).forEach(closeTab) },
      { label: copy('close'), click: () => closeTab(tab.id) },
    ]).popup({ window: owner })
  }

  // A small native menu for the renderer's own items (bookmarks): it opens
  // above the page, which HTML menus cannot. Resolves to the chosen id.
  function popupChoice(owner, items) {
    const list = Array.isArray(items) ? items.slice(0, 40) : []
    return new Promise(resolve => {
      let chosen = null
      const template = list.map(item => item?.type === 'separator' ? { type: 'separator' } : {
        label: cleanTitle(item?.label, '…').slice(0, 120), enabled: item?.enabled !== false,
        click: () => { chosen = String(item?.id || '').slice(0, 60) },
      })
      if (!template.length) return resolve(null)
      Menu.buildFromTemplate(template).popup({ window: owner, callback: () => setImmediate(() => resolve(chosen)) })
    })
  }

  // ── State ──────────────────────────────────────────────────────────────
  function tabState(tab) {
    const contents = tab.view && !tab.view.webContents.isDestroyed() ? tab.view.webContents : null
    return {
      id: tab.id, url: tab.url, title: tab.title, favicon: tab.favicon, loading: tab.loading, error: tab.error, crashed: tab.crashed,
      canBack: Boolean(contents?.navigationHistory.canGoBack()), canForward: Boolean(contents?.navigationHistory.canGoForward()),
      audible: tab.audible, muted: Boolean(contents?.isAudioMuted()), zoom: Math.round((contents?.getZoomFactor() || 1) * 100),
      blocked: tab.blocked, find: tab.find ? { matches: tab.find.matches, active: tab.find.active } : null,
      adFiltered: Boolean(adblock?.filters(tab.url)), adAllowed: hostMatches(hostOf(tab.url), adSettings.allowed),
      appSite: isAppSite(tab.url),
    }
  }

  function state() {
    return {
      tabs: order.map(id => tabState(tabs.get(id))),
      activeId,
      separate: [...tabs.values()].filter(tab => tab.window).map(tab => ({ id: tab.id, title: tab.title, url: tab.url })),
      adblock: { enabled: adSettings.enabled, ready: Boolean(adblock?.ready()) },
      canReopen: closed.length > 0,
      appBrowser: appBrowser()?.name || '',
      vpn: vpn.state(),
      fullscreen: Boolean(fullscreenId) && !tabs.get(fullscreenId)?.window,
    }
  }

  function queueState() {
    if (stateQueued) return
    stateQueued = true
    setImmediate(() => {
      stateQueued = false
      const main = getMainWindow()
      if (main && !main.isDestroyed()) main.webContents.send('browser:state', state())
      for (const tab of tabs.values()) {
        if (tab.window && !tab.window.isDestroyed()) tab.window.webContents.send('browserwin:state', { tab: tabState(tab), vpn: vpn.state(), language, pinned: tab.window.isAlwaysOnTop(), maximized: tab.window.isMaximized() })
      }
    })
  }

  function scheduleSave() {
    if (!started) return
    clearTimeout(saveTimer)
    saveTimer = setTimeout(saveNow, 800)
  }

  function saveNow() {
    clearTimeout(saveTimer)
    saveTimer = null
    if (!started) return
    const list = [...order, ...[...tabs.values()].filter(tab => tab.window).map(tab => tab.id)].map(id => tabs.get(id)).filter(tab => isWebUrl(tab?.url))
    const active = list.findIndex(tab => tab.id === activeId)
    try { writeJsonAtomic(tabsFile, { tabs: list.map(tab => ({ url: tab.url, title: tab.title })), active: Math.max(0, active) }) } catch (error) { log.warn('[Browser] Could not save tabs', error?.message) }
  }

  // Saved tabs come back without loading; a tab loads when it is shown.
  function start() {
    if (started) return
    started = true
    const saved = cleanSavedTabs(readJson(tabsFile))
    // Pages that open in Chrome are not brought back as launcher tabs.
    for (const item of saved.tabs) if (!isAppSite(item.url)) order.push(makeTab(item.url, item.title).id)
    activeId = order[saved.active] || order[0] || null
    if (!order.length) openTab('')
    ensureSession()
  }

  function setAdblock(enabled) {
    adSettings = { ...adSettings, enabled: enabled === true }
    writeJsonAtomic(settingsFile, adSettings)
    ensureSession()
    if (adSettings.enabled) startAdblock()
    queueState()
  }

  function setAdAllowed(tab, allowed) {
    const host = hostOf(tab.url)
    if (!host) return false
    const rest = adSettings.allowed.filter(domain => !hostMatches(host, [domain]))
    adSettings = { ...adSettings, allowed: allowed ? [...rest, host] : rest }
    writeJsonAtomic(settingsFile, adSettings)
    action(tab, 'reload')
    queueState()
    return true
  }

  async function clearSiteData() {
    const target = ensureSession()
    await target.clearStorageData()
    await target.clearCache()
    favicons.clear()
    for (const tab of tabs.values()) if (tab.view && !tab.view.webContents.isDestroyed()) tab.view.webContents.reload()
    return true
  }

  function setLanguage(value) {
    language = value === 'en' ? 'en' : 'uk'
    queueState()
  }

  function setVpn(enabled, token) {
    ensureSession()
    if (enabled === true) vpn.enable(typeof token === 'string' && token.length <= 10000 ? token : '')
    else vpn.disable()
    queueState()
  }

  function shutdown() {
    saveNow()
    vpn.shutdown()
    for (const tab of [...tabs.values()]) {
      if (tab.window && !tab.window.isDestroyed()) { tab.window.__prgClosingTab = true; tab.window.destroy() }
    }
  }

  // ── IPC ────────────────────────────────────────────────────────────────
  // Launcher channels go through the launcher's own sender guard. Channels
  // of a separate window answer only that window's top frame.
  function registerIpc(handleFromMain) {
    const known = id => { const tab = tabs.get(String(id || '')); return tab && !tab.window ? tab : null }
    handleFromMain('browser:getState', () => { start(); return state() })
    handleFromMain('browser:setViewport', (_, payload) => { start(); return setViewport({ rect: payload?.rect || null, zone: payload?.zone || null, reason: String(payload?.reason || '') }) })
    handleFromMain('browser:newTab', (_, url) => { start(); return openTab(isWebUrl(url) ? url : '')?.id || null })
    handleFromMain('browser:open', (_, payload) => {
      start()
      const url = resolveInput(payload?.url)
      if (!url) return false
      const tab = known(activeId)
      if (payload?.newTab || !tab) return Boolean(openTab(url))
      return navigate(tab, url)
    })
    handleFromMain('browser:navigate', (_, id, text) => { const tab = known(id); return tab ? navigate(tab, text) : false })
    handleFromMain('browser:activate', (_, id) => { if (known(id)) setActive(String(id)) })
    handleFromMain('browser:close', (_, id) => { if (known(id)) closeTab(String(id)) })
    handleFromMain('browser:move', (_, id, index) => {
      const from = order.indexOf(String(id))
      if (from < 0 || !Number.isInteger(index)) return
      order.splice(from, 1)
      order.splice(Math.max(0, Math.min(order.length, index)), 0, String(id))
      queueState(); scheduleSave()
    })
    handleFromMain('browser:action', (_, id, name) => {
      if (name === 'reopenClosed') { reopenClosed(); return true }
      const tab = known(id)
      return tab ? action(tab, String(name)) : false
    })
    handleFromMain('browser:detach', (_, id, point) => detach(String(id), { x: Number(point?.x), y: Number(point?.y) }))
    handleFromMain('browser:focusWindow', (_, id) => {
      const tab = tabs.get(String(id || ''))
      if (!tab?.window || tab.window.isDestroyed()) return false
      if (tab.window.isMinimized()) tab.window.restore()
      tab.window.show(); tab.window.focus()
      return true
    })
    handleFromMain('browser:find', (_, id, text, options) => { const tab = known(id); if (tab) startFind(tab, text, options) })
    handleFromMain('browser:stopFind', (_, id) => { const tab = known(id); if (tab) stopFind(tab) })
    handleFromMain('browser:tabMenu', (_, id) => { const tab = known(id); if (tab) showTabMenu(tab, getMainWindow()) })
    handleFromMain('browser:choose', (_, items) => popupChoice(getMainWindow(), items))
    handleFromMain('browser:setLanguage', (_, value) => setLanguage(value))
    handleFromMain('browser:setAdblock', (_, enabled) => setAdblock(enabled))
    handleFromMain('browser:setAdAllowed', (_, id, allowed) => { const tab = known(id); return tab ? setAdAllowed(tab, allowed === true) : false })
    handleFromMain('browser:setVpn', (_, enabled, token) => { start(); setVpn(enabled, token) })
    handleFromMain('browser:clearSiteData', () => clearSiteData())

    const fromWindow = (channel, handler) => ipcMain.handle(channel, (event, ...args) => {
      const tab = windowTab(event)
      if (!tab) throw new Error(`${channel} is not available to this window`)
      return handler(tab, ...args)
    })
    fromWindow('browserwin:getState', tab => ({ tab: tabState(tab), vpn: vpn.state(), language, pinned: tab.window.isAlwaysOnTop(), maximized: tab.window.isMaximized() }))
    fromWindow('browserwin:navigate', (tab, text) => navigate(tab, text))
    fromWindow('browserwin:action', (tab, name) => {
      if (name === 'detach' || name === 'duplicate' && !tab.url) return false
      return action(tab, String(name))
    })
    fromWindow('browserwin:setViewport', (tab, rect) => { tab.windowRect = rect || null; layoutWindow(tab) })
    fromWindow('browserwin:attach', tab => attach(tab.id))
    fromWindow('browserwin:pin', (tab, on) => { tab.window.setAlwaysOnTop(on === true, 'floating'); queueState(); return tab.window.isAlwaysOnTop() })
    fromWindow('browserwin:window', (tab, name) => {
      const win = tab.window
      if (name === 'minimize') win.minimize()
      else if (name === 'maximize') { if (win.isMaximized()) win.unmaximize(); else win.maximize(); queueState() }
      else if (name === 'close') win.close()
    })
  }

  return {
    registerIpc, start, state, shutdown, onResume: () => { if (browserSession) vpn.refresh() }, onMainWindowHidden, onMainWindowShown, appCommand: command => { if (mainVisible) appCommand(tabs.get(activeId), command) },
    // For tests.
    _internals: { tabs, order: () => order, activeId: () => activeId, openTab, closeTab, detach, attach, setViewport, handleShortcut, isOverDropZone, guardContents, setAdAllowed, adSettings: () => adSettings },
  }
}

module.exports = { createBrowser, PARTITION, EXTERNAL_SCHEMES }
