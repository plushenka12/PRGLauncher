// Ad blocking for the built-in browser session only. The filter engine is
// Ghostery's (EasyList and friends), kept in userData and refreshed weekly.
// Sites on the allowed list (YouTube by default) are never touched.
const { hostOf, hostMatches, isGoogleSignIn } = require('./browser-rules')

const REFRESH_MS = 7 * 24 * 60 * 60 * 1000
const RETRY_MS = 10 * 60 * 1000
const COSMETIC_CHANNEL = '@ghostery/adblocker/inject-cosmetic-filters'
const OBSERVER_CHANNEL = '@ghostery/adblocker/is-mutation-observer-enabled'

function createAdblock({ session, ipcMain, fs, cacheFile, fetch, getSettings, topUrlOf, onBlocked = () => {}, loadEngine, now = Date.now, log = console }) {
  let blocker = null
  let loading = null
  let failedAt = 0
  let hooked = false

  // A page is filtered when blocking is on and its top page is not allowed.
  function filters(topUrl) {
    const settings = getSettings()
    // Google's sign-in fails when its own checks are blocked (Min browser hit
    // this with accounts.google.com/.../browserinfo), so sign-in is left alone.
    return Boolean(blocker) && settings.enabled && !isGoogleSignIn(topUrl) && !hostMatches(hostOf(topUrl), settings.allowed)
  }

  async function freshCache() {
    try {
      const stat = await fs.promises.stat(cacheFile)
      if (now() - stat.mtimeMs > REFRESH_MS) await fs.promises.unlink(cacheFile)
    } catch { /* no cache yet */ }
  }

  function hook() {
    if (hooked) return
    hooked = true
    session.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
      if (details.resourceType === 'mainFrame' || !filters(topUrlOf(details))) return callback({})
      try {
        blocker.onBeforeRequest(details, result => {
          if (result?.cancel || result?.redirectURL) onBlocked(details.webContentsId)
          callback(result || {})
        })
      } catch (error) { log.warn('[Adblock] Request check failed', error?.message); callback({}) }
    })
    session.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
      if (!filters(topUrlOf(details))) return callback({})
      try { blocker.onHeadersReceived(details, callback) } catch { callback({}) }
    })
    // The preload asks for page styles; only pages of this session get them.
    ipcMain.handle(COSMETIC_CHANNEL, (event, url, msg) => {
      if (event.sender?.session !== session || !filters(event.sender.getURL())) return undefined
      return blocker.onInjectCosmeticFilters(event, url, msg)
    })
    ipcMain.handle(OBSERVER_CHANNEL, event => event.sender?.session === session && Boolean(blocker?.config?.enableMutationObserver))
  }

  async function start() {
    if (blocker) return true
    if (loading) return loading
    if (failedAt && now() - failedAt < RETRY_MS) return false
    loading = (async () => {
      try {
        await freshCache()
        blocker = await loadEngine({
          fetch,
          caching: { path: cacheFile, read: file => fs.promises.readFile(file), write: (file, data) => fs.promises.writeFile(file, data) },
        })
        hook()
        return true
      } catch (error) {
        failedAt = now()
        log.warn('[Adblock] Filter lists unavailable', error?.message)
        return false
      } finally { loading = null }
    })()
    return loading
  }

  return { start, filters, ready: () => Boolean(blocker) }
}

function loadGhosteryEngine({ fetch, caching }) {
  const { ElectronBlocker } = require('@ghostery/adblocker-electron')
  return ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, caching)
}

// The page side of cosmetic filtering; it only asks the handler above.
function ghosteryPreloadPath() {
  return require.resolve('@ghostery/adblocker-electron-preload')
}

module.exports = { createAdblock, loadGhosteryEngine, ghosteryPreloadPath, COSMETIC_CHANNEL, OBSERVER_CHANNEL, REFRESH_MS }
