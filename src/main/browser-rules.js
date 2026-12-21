// Pure rules for the built-in browser: what the address bar opens, which
// pages a tab may show, what a site may ask for, and where ads stay allowed.
// Everything a page sends is untrusted; these helpers never throw on it.

const SEARCH_URL = 'https://www.google.com/search?q='
const MAX_URL = 4096
const MAX_TITLE = 300

// YouTube Premium has no ads to block, and blocking there breaks the player.
const DEFAULT_AD_ALLOWED = ['youtube.com', 'youtu.be']

function parseUrl(value) {
  try { return new URL(String(value || '')) } catch { return null }
}

function isWebUrl(value) {
  const url = parseUrl(value)
  return Boolean(url) && (url.protocol === 'https:' || url.protocol === 'http:') && String(value).length <= MAX_URL
}

// Top-level pages a tab may show. about:blank is the empty new tab.
function isAllowedTabNavigation(value) {
  return value === 'about:blank' || isWebUrl(value)
}

// Address bar text: an address opens as-is, a bare host gets https, anything
// else is a search.
function resolveInput(text) {
  const value = String(text ?? '').trim()
  // Too long to be a real address or query: never open a cut-off one.
  if (!value || value.length > MAX_URL) return null
  if (/^https?:\/\//i.test(value)) return isWebUrl(value) ? new URL(value).href : null
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^(localhost|[\w-]+(\.[\w-]+)+):\d+/i.test(value)) {
    // Another scheme (javascript:, file:, chrome:) is searched, never opened.
    return SEARCH_URL + encodeURIComponent(value)
  }
  const looksLikeHost = !/\s/.test(value) && (
    /^localhost(:\d+)?(\/|$)/i.test(value) ||
    /^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/|$)/.test(value) ||
    /^([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?(\/|\?|#|$)/i.test(value)
  )
  if (looksLikeHost) {
    const local = /^(localhost|(\d{1,3}\.){3}\d{1,3})/i.test(value)
    const candidate = (local ? 'http://' : 'https://') + value
    if (isWebUrl(candidate)) return new URL(candidate).href
  }
  return SEARCH_URL + encodeURIComponent(value)
}

function hostOf(value) {
  const url = parseUrl(value)
  return url && (url.protocol === 'https:' || url.protocol === 'http:') ? url.hostname.toLowerCase().replace(/^www\./, '') : ''
}

// "youtube.com" covers youtube.com and m.youtube.com, never notyoutube.com.
function hostMatches(host, domains) {
  const value = String(host || '').toLowerCase()
  if (!value) return false
  return domains.some(domain => value === domain || value.endsWith('.' + domain))
}

function cleanDomain(value) {
  const text = String(value || '').trim().toLowerCase()
  const host = hostOf(text.includes('://') ? text : 'https://' + text)
  return /^[a-z0-9.-]{1,253}$/.test(host) && host.includes('.') ? host : ''
}

// What a page sees of the browser is what Chrome on Windows shows. Electron
// adds the app (prg-launcher/1.3.6) and itself to the user agent; Chrome has
// neither and gives only the major version (Chrome/152.0.0.0).
function chromeUserAgent(userAgent) {
  return String(userAgent || '')
    .replace(/\(KHTML, like Gecko\)(\s+(?!Chrome\/)\S+\/\S+)+/, '(KHTML, like Gecko)')
    .replace(/\sElectron\/\S+/g, '')
    .replace(/Chrome\/(\d+)[\d.]*/, 'Chrome/$1.0.0.0')
}

// Google refuses to sign in when the client hints (navigator.userAgentData
// and the sec-ch-ua headers) name only Chromium: that is how it tells an
// embedded browser from Chrome. These are the hints of Google Chrome of the
// same version, set per page through the DevTools protocol.
function chromeClientHints(fullVersion, userAgent) {
  const full = /^\d+(\.\d+){3}$/.test(String(fullVersion)) ? String(fullVersion) : '152.0.0.0'
  const major = full.split('.')[0]
  const brands = [
    { brand: 'Google Chrome', version: major },
    { brand: 'Chromium', version: major },
    { brand: 'Not_A Brand', version: '24' },
  ]
  return {
    userAgent: chromeUserAgent(userAgent),
    userAgentMetadata: {
      brands,
      fullVersionList: brands.map(item => ({ brand: item.brand, version: item.version === '24' ? '24.0.0.0' : full })),
      fullVersion: full, platform: 'Windows', platformVersion: '19.0.0', architecture: 'x86',
      model: '', mobile: false, bitness: '64', wow64: false,
    },
  }
}

// Google's sign-in refuses any browser that claims to be something its
// engine is not: Chrome's user agent or brands, or Firefox's. Electron as it
// is, with its own user agent and client hints, is let through (Electron
// browsers Orca, Ostia, Meru and Freedom measured this in late 2026). So
// these hosts alone see the plain Electron browser.
const SIGN_IN_HOSTS = new Set(['accounts.google.com', 'accounts.youtube.com'])

function isGoogleSignIn(value) {
  const url = parseUrl(value)
  return Boolean(url) && url.protocol === 'https:' && SIGN_IN_HOSTS.has(url.hostname)
}

// Sites get only what watching and signing in need. No camera, microphone,
// location, notifications, MIDI, USB or screen capture.
const ALLOWED_PERMISSIONS = new Set([
  'fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'storage-access', 'top-level-storage-access',
])

function allowBrowserPermission(permission) {
  return ALLOWED_PERMISSIONS.has(String(permission))
}

function cleanTitle(value, fallback = '') {
  const title = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  return (title || fallback).slice(0, MAX_TITLE)
}

// Saved tabs from browser-tabs.json; anything unexpected is dropped.
function cleanSavedTabs(value) {
  const list = Array.isArray(value?.tabs) ? value.tabs : []
  const tabs = []
  for (const tab of list.slice(0, 40)) {
    if (!isWebUrl(tab?.url)) continue
    tabs.push({ url: tab.url, title: cleanTitle(tab.title, hostOf(tab.url)) })
  }
  const active = Number.isInteger(value?.active) && value.active >= 0 && value.active < tabs.length ? value.active : 0
  return { tabs, active }
}

// Sites whose video needs Widevine DRM, which Electron does not have. They
// open in a window of the installed Chrome or Edge instead (see below).
const DEFAULT_APP_SITES = ['myaew.com']

function cleanDomains(list, fallback) {
  return Array.isArray(list) ? [...new Set(list.map(cleanDomain).filter(Boolean))].slice(0, 200) : [...fallback]
}

function cleanAdSettings(value) {
  return {
    enabled: value?.enabled !== false,
    allowed: cleanDomains(value?.allowed, DEFAULT_AD_ALLOWED),
    appSites: cleanDomains(value?.appSites, DEFAULT_APP_SITES),
  }
}

// The installed Chrome, else Edge (always on Windows 11). Only these two
// play Widevine video and let Google accounts in.
function findAppBrowser(exists, env = {}) {
  const roots = {
    chrome: [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA],
    edge: [env['ProgramFiles(x86)'], env.ProgramFiles],
  }
  const candidates = [
    ...roots.chrome.filter(Boolean).map(root => ({ name: 'Chrome', path: `${root}\\Google\\Chrome\\Application\\chrome.exe` })),
    ...roots.edge.filter(Boolean).map(root => ({ name: 'Edge', path: `${root}\\Microsoft\\Edge\\Application\\msedge.exe` })),
  ]
  return candidates.find(item => exists(item.path)) || null
}

// An app-style window (no address bar) in the launcher's own profile of that
// browser, so the user's own browser profile is never touched. No remote
// debugging: Google treats a debuggable browser as automated.
function appBrowserArgs(url, profileDir, bounds) {
  const args = [`--app=${url}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check']
  if (bounds && [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) {
    args.push(`--window-position=${Math.round(bounds.x)},${Math.round(bounds.y)}`, `--window-size=${Math.round(bounds.width)},${Math.round(bounds.height)}`)
  }
  return args
}

// The renderer reports where the page area is, in its CSS pixels. Bounds
// are whole pixels inside the window, or nothing when the area is empty.
function viewBounds(rect, content) {
  if (!rect || !content) return null
  const numbers = ['x', 'y', 'width', 'height'].map(key => Number(rect[key]))
  if (numbers.some(value => !Number.isFinite(value))) return null
  let [x, y, width, height] = numbers.map(Math.round)
  x = Math.max(0, Math.min(x, content.width))
  y = Math.max(0, Math.min(y, content.height))
  width = Math.max(0, Math.min(width, content.width - x))
  height = Math.max(0, Math.min(height, content.height - y))
  return width >= 40 && height >= 40 ? { x, y, width, height } : null
}

module.exports = {
  SEARCH_URL, DEFAULT_AD_ALLOWED, isWebUrl, isAllowedTabNavigation, resolveInput, hostOf, hostMatches, cleanDomain,
  chromeUserAgent, chromeClientHints, isGoogleSignIn, findAppBrowser, appBrowserArgs, allowBrowserPermission, cleanTitle, cleanSavedTabs, cleanAdSettings, viewBounds,
}
