// Where the main window opens when Windows starts the launcher at sign-in:
// on the primary monitor, on one chosen monitor, or nowhere (tray only).
const WINDOW_SIZE = { width: 1280, height: 800 }
// A monitor may wake up after sign-in; until then the window waits elsewhere.
const LATE_DISPLAY_MS = 2 * 60 * 1000

function describe(display) {
  const { x, y, width, height } = display.bounds
  return { id: String(display.id), label: String(display.label || ''), x, y, width, height }
}

function sanitizeConfig(value) {
  if (value?.mode === 'tray') return { mode: 'tray' }
  const saved = value?.display
  if (value?.mode !== 'display' || !saved || !/^-?\d+$/.test(String(saved.id))) return { mode: 'primary' }
  const numbers = ['x', 'y', 'width', 'height'].map(key => Number(saved[key]))
  if (numbers.some(number => !Number.isFinite(number))) return { mode: 'primary' }
  const [x, y, width, height] = numbers
  return { mode: 'display', display: { id: String(saved.id), label: String(saved.label || '').slice(0, 100), x, y, width, height } }
}

// Windows may give a monitor a new id after another cable or port. Its model
// name then finds it, and its place tells two equal monitors apart.
function findDisplay(saved, displays) {
  const byId = displays.find(display => String(display.id) === saved.id)
  if (byId) return byId
  const samePlace = display => display.bounds.x === saved.x && display.bounds.y === saved.y
  if (!saved.label) return displays.find(display => !display.label && samePlace(display)) || null
  const sameModel = displays.filter(display => display.label === saved.label)
  return sameModel.length === 1 ? sameModel[0] : sameModel.find(samePlace) || null
}

function centeredBounds(area) {
  const width = Math.min(WINDOW_SIZE.width, area.width), height = Math.min(WINDOW_SIZE.height, area.height)
  return { x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), width, height }
}

// Which side of the primary monitor a monitor is on, to tell them apart.
function sideOf(display, primary) {
  if (display.id === primary.id) return 'primary'
  const a = display.bounds, b = primary.bounds
  if (a.x + a.width <= b.x) return 'left'
  if (a.x >= b.x + b.width) return 'right'
  if (a.y + a.height <= b.y) return 'above'
  return a.y >= b.y + b.height ? 'below' : ''
}

function createStartupWindow({ fs, file, screen, writeJson, getWindow, now = Date.now, log = console }) {
  let config = null
  let waiting = null

  function load() {
    if (config) return config
    try { config = sanitizeConfig(JSON.parse(fs.readFileSync(file(), 'utf8'))) } catch { config = { mode: 'primary' } }
    return config
  }

  function place(display) {
    const win = getWindow()
    if (!win || win.isDestroyed()) return
    if (win.isMaximized()) win.unmaximize()
    const bounds = centeredBounds(display.workArea)
    win.setBounds(bounds)
    // Between monitors with different scaling Windows resizes the window as it
    // crosses over; the second call gives it the intended size.
    win.setBounds(bounds)
  }

  function target() {
    const { mode, display } = load()
    return mode === 'display' ? findDisplay(display, screen.getAllDisplays()) : screen.getPrimaryDisplay()
  }

  function stopWaiting() {
    if (!waiting) return
    screen.removeListener('display-added', waiting.check)
    screen.removeListener('display-metrics-changed', waiting.check)
    waiting.win.removeListener('will-move', stopWaiting)
    waiting.win.removeListener('will-resize', stopWaiting)
    waiting = null
  }

  // The chosen monitor is not there yet: move over once it appears, unless
  // the user has already moved the window.
  function waitForDisplay(win) {
    const until = now() + LATE_DISPLAY_MS
    waiting = { win, check: () => {
      if (now() > until || win.isDestroyed()) return stopWaiting()
      const display = target()
      if (!display) return
      stopWaiting()
      place(display)
    } }
    screen.on('display-added', waiting.check)
    screen.on('display-metrics-changed', waiting.check)
    win.on('will-move', stopWaiting)
    win.on('will-resize', stopWaiting)
  }

  // Called once, when the window of a launcher started at sign-in is ready.
  function showAtLogin() {
    const win = getWindow()
    if (!win || win.isDestroyed() || load().mode === 'tray') return false
    const display = target()
    place(display || screen.getPrimaryDisplay())
    win.show()
    if (!display) waitForDisplay(win)
    return true
  }

  function getState() {
    const { mode, display: saved } = load()
    const primary = screen.getPrimaryDisplay()
    const displays = screen.getAllDisplays()
    const found = mode === 'display' ? findDisplay(saved, displays) : null
    const options = displays.map(display => ({
      id: String(display.id), label: String(display.label || ''), side: sideOf(display, primary), connected: true,
      width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor),
    }))
    if (mode === 'display' && !found) options.push({ id: saved.id, label: saved.label, side: '', connected: false, width: 0, height: 0 })
    return { value: mode === 'display' ? (found ? String(found.id) : saved.id) : mode, displays: options }
  }

  function set(value) {
    const current = load()
    let next = current
    if (value === 'tray' || value === 'primary') next = { mode: value }
    else {
      const display = screen.getAllDisplays().find(item => String(item.id) === String(value))
      if (display) next = { mode: 'display', display: describe(display) }
    }
    if (next !== current) {
      stopWaiting()
      config = next
      try { writeJson(file(), next) } catch (error) { log.warn('[Startup] Could not save:', error.message) }
    }
    return getState()
  }

  // "Show it there now", so the choice can be checked without a restart.
  function preview() {
    const display = target()
    const win = getWindow()
    if (!display || !win || win.isDestroyed() || load().mode === 'tray') return false
    stopWaiting()
    place(display)
    return true
  }

  return { showAtLogin, getState, set, preview }
}

module.exports = { createStartupWindow, sanitizeConfig, findDisplay, centeredBounds, sideOf }
