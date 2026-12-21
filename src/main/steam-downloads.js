const path = require('path')

// Live Steam downloads. Steam leaves BytesDownloaded in appmanifest_*.acf at
// its old value until a download pauses or ends, so two other sources are used:
//  - logs/content_log.txt: what each app is doing, and, whenever an update
//    starts or resumes, exactly how much of it is already on disk;
//  - the bytes steam.exe has written since then (read only while it works).
// Between those exact points the progress is an estimate.

const LINE = /^\[(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})\] (.*)$/
const STARTED = /^AppID (\d+) update started : download (\d+)\/(\d+), store (\d+)\/(\d+), .*stage (\d+)\/(\d+)/
const MOVING = new Set(['downloading', 'unpacking'])
const SPEED_WINDOW_MS = 12000
const LATE_SAMPLE_MS = 10000
const DONE_SHOWN_MS = 30000
// Below this download/unpack ratio a game counts as compressed.
const COMPRESSED_RATIO = 0.8
// Steamworks Common Redistributables: installed along with games.
const HIDDEN_APPS = new Set(['228980'])

function phaseOf(flags) {
  if (flags.includes('Stopping')) return 'stopping'
  if (flags.includes('Committing')) return 'installing'
  if (/Verifying/.test(flags)) return 'verifying'
  if (flags.includes('Downloading')) return 'downloading'
  if (flags.includes('Staging')) return 'unpacking'
  if (/Preallocating|Reconfiguring/.test(flags)) return 'preparing'
  return null // a bare "Running Update," between two steps
}

function createDownloadTracker() {
  const apps = new Map()
  const runs = []
  let firstLineAt = null
  let last = null // the latest steam.exe sample

  const entry = (id, at, kind = 'app') => {
    if (!apps.has(id)) apps.set(id, { id, kind, phase: 'queued', running: false, suspended: null, start: null, staged: null, firstSample: false, speeds: [], changedAt: at, doneAt: null, update: false })
    return apps.get(id)
  }

  function feed(line) {
    const match = LINE.exec(String(line))
    if (!match) return
    const at = new Date(...match.slice(1, 7).map((value, index) => Number(value) - (index === 1 ? 1 : 0))).getTime()
    if (firstLineAt === null) firstLineAt = at
    const text = match[7]
    if (text.startsWith('Client version')) {
      // Steam restarted: nothing runs until it says so again.
      for (const app of apps.values()) if (!app.doneAt) { app.running = false; app.phase = app.suspended === 'paused' ? 'paused' : 'queued'; app.speeds = [] }
      return
    }
    const started = STARTED.exec(text)
    if (started) {
      const [download, downloadTotal, , , staged, stageTotal] = started.slice(2).map(Number)
      const app = entry(started[1], at)
      Object.assign(app, { start: { at, download, downloadTotal, staged, stageTotal }, staged, firstSample: false, running: true, suspended: null, doneAt: null, changedAt: at, speeds: [] })
      for (const run of runs) if (run.id === app.id && run.end === null) run.end = staged
      runs.push({ id: app.id, at, staged, stageTotal, end: null })
      if (runs.length > 500) runs.shift()
      // Steam was already being sampled: count from this very moment.
      if (last && at - last.at < LATE_SAMPLE_MS && at >= last.at - LATE_SAMPLE_MS) app.firstSample = true
      return
    }
    const about = /^AppID (\d+) (.*)$/.exec(text)
    if (!about) return
    const [, id, what] = about
    const update = /^(App|Workshop) update changed : (.*)$/.exec(what)
    if (update) {
      const phase = phaseOf(update[2])
      const app = update[2] === 'None' ? apps.get(id) : entry(id, at)
      if (!app || app.doneAt) return
      if (update[1] === 'Workshop') app.kind = 'workshop'
      if (phase && phase !== app.phase) { app.phase = phase; app.changedAt = at }
      if (phase && phase !== 'stopping') app.running = true
      return
    }
    const canceled = /^update canceled : (.*)$/.exec(what)
    if (canceled) {
      const app = apps.get(id)
      // "Disabled": paused by the user; "Priority": another game went first.
      if (app) app.suspended = canceled[1].startsWith('Disabled') ? 'paused' : canceled[1].startsWith('Priority') ? 'queued' : 'stopped'
      return
    }
    if (what.startsWith('finished update')) {
      for (const run of runs) if (run.id === id && run.end === null) run.end = run.stageTotal
      const app = apps.get(id)
      if (app?.start) { app.doneAt = at; app.running = false; app.phase = 'done'; app.staged = app.start.stageTotal; app.speeds = []; app.changedAt = at }
      return
    }
    const state = /^state changed : ([^(]*)/.exec(what)
    if (!state) return
    const has = flag => state[1].split(',').map(part => part.trim()).includes(flag)
    if (has('Uninstalled') || has('Uninstalling')) { apps.delete(id); return }
    const existing = apps.get(id)
    if (existing?.doneAt) return
    if (has('Update Running')) {
      const app = entry(id, at, has('Update Required') ? 'app' : 'workshop')
      if (!app.running) { app.running = true; app.phase = 'preparing'; app.changedAt = at }
      app.suspended = null
      if (has('Update Required')) app.update = has('Fully Installed')
    } else if (has('Update Required') && (has('Update Queued') || has('Update Started'))) {
      const app = entry(id, at)
      app.running = false
      app.update = has('Fully Installed')
      app.phase = app.suspended || 'queued'
      app.changedAt = at
      app.speeds = []
    } else apps.delete(id)
  }

  // steam.exe was already working when sampling began: its counter covers
  // everything since the process started, so what other apps wrote comes off.
  function recover(app, sample) {
    if (firstLineAt === null || firstLineAt > sample.startedAt) return null
    const since = runs.filter(run => run.at >= sample.startedAt - 5000)
    const own = since.filter(run => run.id === app.id)
    // Small downloads drown in Steam's ordinary writes.
    if (!own.length || app.start.stageTotal < 2 * 1024 ** 3) return null
    let others = 0
    for (const run of since) {
      if (run.id === app.id) continue
      if (run.end !== null) others += Math.max(0, run.end - run.staged)
      else if (run.stageTotal > app.start.stageTotal * 0.02) return null
    }
    const value = own[0].staged + sample.written - others
    return Math.min(app.start.stageTotal, Math.max(app.start.staged, value))
  }

  // sample: { pid, startedAt, written, at }, or null when Steam is not running.
  function sample(next) {
    if (!next) {
      last = null
      for (const app of apps.values()) if (app.running) { app.running = false; app.phase = 'queued'; app.speeds = [] }
      return
    }
    const same = last && last.pid === next.pid && last.startedAt === next.startedAt && next.written >= last.written
    const delta = same ? next.written - last.written : 0
    const span = same ? next.at - last.at : 0
    const moving = [...apps.values()].filter(app => app.running && app.start && MOVING.has(app.phase))
    const left = moving.map(app => Math.max(1, app.start.stageTotal - (app.staged ?? app.start.staged)))
    const sum = left.reduce((total, value) => total + value, 0)
    moving.forEach((app, index) => {
      if (!app.firstSample) {
        // Whatever was written before this sample is not this run's.
        app.firstSample = true
        if (next.at - app.start.at > LATE_SAMPLE_MS) app.staged = recover(app, next)
        return
      }
      const share = delta * left[index] / sum
      if (app.staged !== null) app.staged = Math.min(app.start.stageTotal, app.staged + share)
      if (span > 0) app.speeds.push({ at: next.at, span, bytes: share })
      app.speeds = app.speeds.filter(item => next.at - item.at < SPEED_WINDOW_MS)
    })
    for (const app of apps.values()) if (!moving.includes(app)) app.speeds = []
    last = next
  }

  function view(app) {
    const { start } = app
    const total = start ? start.downloadTotal : null
    // Steam writes unpacked data; scaled back, that is the download speed.
    const ratio = start && start.stageTotal > start.staged ? Math.max(0, start.downloadTotal - start.download) / (start.stageTotal - start.staged) : 1
    // A compressed game unpacks far more than it downloads, and not in step
    // with the download (Guardians of the Galaxy: 30.8 GB in, 81.2 GB out),
    // so written bytes say nothing reliable about its progress.
    const compressed = ratio < COMPRESSED_RATIO
    const known = start && app.staged !== null && start.stageTotal > 0 && !compressed
    const fraction = known ? Math.min(1, app.staged / start.stageTotal) : null
    const time = app.speeds.reduce((all, item) => all + item.span, 0)
    const rate = time >= 4000 && !compressed ? app.speeds.reduce((all, item) => all + item.bytes, 0) * 1000 / time : null
    const done = app.phase === 'done'
    return {
      appId: app.id,
      phase: app.phase,
      update: app.update,
      progress: done ? 100 : fraction === null ? null : Math.min(99, Math.floor(fraction * 100)),
      downloaded: fraction === null || !total ? null : done ? total : Math.round(total * fraction),
      total: total || null,
      speed: rate === null || !MOVING.has(app.phase) ? null : Math.round(rate * ratio),
      eta: rate > 0 && known && MOVING.has(app.phase) ? Math.round((start.stageTotal - app.staged) / rate) : null,
      estimated: app.running && MOVING.has(app.phase),
    }
  }

  function snapshot(now) {
    const list = []
    for (const app of apps.values()) {
      if (app.doneAt && now - app.doneAt > DONE_SHOWN_MS) { apps.delete(app.id); continue }
      if (app.kind === 'workshop' || HIDDEN_APPS.has(app.id)) continue
      list.push({ ...view(app), changedAt: app.changedAt })
    }
    return list
  }

  return {
    feed, sample, snapshot,
    // Sampling starts with the preparation, before the first byte arrives.
    needsSampling: () => [...apps.values()].some(app => app.running),
    drop: id => apps.delete(String(id)),
  }
}

// Prints "<pid> <start, unix ms> <bytes written>" for steam.exe every 2 s, or
// "none". It stops by itself when the launcher is gone.
const SAMPLER_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type @'
using System; using System.Diagnostics; using System.Runtime.InteropServices;
public static class PrgSteamIo {
  [StructLayout(LayoutKind.Sequential)] public struct IO { public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes; }
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] static extern bool GetProcessIoCounters(IntPtr handle, out IO counters);
  [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr handle, out long created, out long exited, out long kernel, out long user);
  public static string Read() {
    foreach (var process in Process.GetProcessesByName("steam")) {
      IntPtr handle = OpenProcess(0x1000, false, process.Id);
      if (handle == IntPtr.Zero) continue;
      try {
        IO io; long created, exited, kernel, user;
        if (GetProcessIoCounters(handle, out io) && GetProcessTimes(handle, out created, out exited, out kernel, out user))
          return process.Id + " " + (created / 10000 - 11644473600000) + " " + io.WriteBytes;
      } finally { CloseHandle(handle); }
    }
    return "none";
  }
}
'@
while ($true) { [Console]::Out.WriteLine([PrgSteamIo]::Read()); [Console]::Out.Flush(); Start-Sleep -Seconds 2 }
`

function parseSample(line, at) {
  const match = /^(\d+) (\d+) (\d+)$/.exec(String(line).trim())
  return match ? { pid: Number(match[1]), startedAt: Number(match[2]), written: Number(match[3]), at } : null
}

function createSteamSampler({ spawn, onSample, log = () => {}, now = Date.now }) {
  let child = null
  let failures = 0
  let retryAt = 0
  return {
    start() {
      if (child || failures >= 3 || now() < retryAt) return
      let buffer = ''
      const encoded = Buffer.from(SAMPLER_SCRIPT, 'utf16le').toString('base64')
      const own = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
      child = own
      const ended = message => {
        if (child !== own) return
        child = null
        failures += 1
        retryAt = now() + 5000
        log('[Downloads] Steam counter stopped:', message)
      }
      own.stdout.setEncoding('utf8')
      own.stdout.on('data', chunk => {
        if (child !== own) return
        buffer += chunk
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop()
        for (const line of lines) {
          const parsed = parseSample(line, now())
          if (parsed) { failures = 0; onSample(parsed) } else if (line.trim() === 'none') onSample(null)
        }
      })
      own.on('exit', code => ended(`exit ${code}`))
      own.on('error', error => ended(error.message))
    },
    stop() { const own = child; child = null; failures = 0; retryAt = 0; own?.kill() },
    running: () => Boolean(child),
  }
}

const MAX_LOG_BYTES = 2 * 1024 * 1024

function createSteamDownloads({ fs, spawn, getSteamPath, getLibraries, onChange = () => {}, log = () => {}, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const tracker = createDownloadTracker()
  const sampler = createSteamSampler({ spawn, log, now, onSample: value => { readLog(); tracker.sample(value); publish() } })
  let file = null
  let position = 0
  let rest = Buffer.alloc(0)
  let list = []
  let signature = '[]'
  let timer = null
  let stopped = true
  const manifests = new Map()

  function readLog() {
    const steamPath = getSteamPath()
    if (!steamPath) return
    const current = path.join(steamPath, 'logs', 'content_log.txt')
    let handle
    try {
      handle = fs.openSync(current, 'r')
      const { size } = fs.fstatSync(handle)
      let skipPartial = false
      // First read, or Steam began a new log file.
      if (file !== current || size < position) {
        skipPartial = file !== current && size > MAX_LOG_BYTES
        position = skipPartial ? size - MAX_LOG_BYTES : 0
        rest = Buffer.alloc(0)
        file = current
      }
      if (size <= position) return
      const chunk = Buffer.alloc(size - position)
      const read = fs.readSync(handle, chunk, 0, chunk.length, position)
      position += read
      const data = Buffer.concat([rest, chunk.subarray(0, read)])
      const end = data.lastIndexOf(10)
      rest = data.subarray(end + 1)
      const lines = data.subarray(0, end + 1).toString('utf8').split(/\r?\n/)
      if (skipPartial) lines.shift()
      for (const line of lines) tracker.feed(line)
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'EBUSY') log('[Downloads] Steam log:', error.message)
    } finally {
      if (handle !== undefined) fs.closeSync(handle)
    }
  }

  function manifestOf(appId) {
    for (const library of getLibraries()) {
      const manifest = path.join(library, 'steamapps', `appmanifest_${appId}.acf`)
      let stat
      try { stat = fs.statSync(manifest) } catch { continue }
      const cached = manifests.get(manifest)
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached
      try {
        const data = fs.readFileSync(manifest, 'utf8')
        const number = key => { const match = new RegExp(`"${key}"\\s+"(\\d+)"`).exec(data); return match ? Number(match[1]) : null }
        const value = { mtimeMs: stat.mtimeMs, size: stat.size, name: (/"name"\s+"([^"]*)"/.exec(data) || [])[1] || '', flags: number('StateFlags'), downloaded: number('BytesDownloaded'), total: number('BytesToDownload'), staged: number('BytesStaged'), stageTotal: number('BytesToStage') }
        manifests.set(manifest, value)
        return value
      } catch { return null }
    }
    return null
  }

  function collect() {
    const at = now()
    const result = []
    for (const { changedAt, ...item } of tracker.snapshot(at)) {
      const manifest = manifestOf(item.appId)
      // The log may describe something long gone (Steam was killed, the game
      // was removed by hand). Steam's own record, once settled, decides.
      if (item.phase !== 'done' && at - changedAt > 20000 && (!manifest || (manifest.flags !== null && (manifest.flags & 2) === 0))) { tracker.drop(item.appId); continue }
      const still = item.phase === 'paused' || item.phase === 'queued' || item.phase === 'stopped'
      // Steam writes exact numbers when a download pauses.
      if (still && manifest?.stageTotal && manifest.mtimeMs >= changedAt - 5000) {
        // Steam's own percentage counts downloaded bytes, not unpacked ones.
        item.progress = manifest.total ? Math.min(99, Math.floor(manifest.downloaded / manifest.total * 100)) : Math.min(99, Math.floor(manifest.staged / manifest.stageTotal * 100))
        item.downloaded = manifest.downloaded
        item.total = manifest.total
      }
      result.push({ ...item, name: manifest?.name || '' })
    }
    const order = { downloading: 0, unpacking: 0, verifying: 1, installing: 1, preparing: 2, stopping: 3, queued: 4, paused: 5, stopped: 5, done: 6 }
    return result.sort((a, b) => order[a.phase] - order[b.phase])
  }

  function publish() {
    list = collect()
    if (tracker.needsSampling()) sampler.start(); else sampler.stop()
    const next = JSON.stringify(list)
    if (next === signature) return
    signature = next
    onChange(list)
  }

  function tick() {
    if (stopped) return
    try { readLog(); publish() } catch (error) { log('[Downloads]', error.message) }
    // One small stat and read; Steam's log rarely grows while it is idle.
    timer = setTimer(tick, list.length ? 2000 : 3000)
  }

  return {
    start() { if (!stopped) return; stopped = false; tick() },
    stop() { stopped = true; clearTimer(timer); sampler.stop() },
    list: () => list,
    // Adds the live numbers to a status read from Steam's files.
    decorate(appId, status) {
      if (status.state !== 'downloading') return status
      const live = list.find(item => item.appId === String(appId))
      // The manifest's zero only means that Steam has not written it yet.
      if (!live) return status.downloaded ? status : { ...status, progress: null }
      return { ...status, progress: live.progress, downloaded: live.downloaded, total: live.total ?? status.total, phase: live.phase, speed: live.speed, eta: live.eta, estimated: live.estimated }
    },
  }
}

module.exports = { createDownloadTracker, createSteamSampler, createSteamDownloads, parseSample, SAMPLER_SCRIPT }
