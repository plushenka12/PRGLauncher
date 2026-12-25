// The built-in browser's VPN: Windows' own ssh keeps a tunnel to the owner's
// server and the browser session sends everything through it (SOCKS5, names
// are resolved on the server too). Only that session: the launcher, Steam and
// games keep the direct connection.
//
// While it is wanted, the session has no direct route. If the tunnel drops,
// pages fail to load until it is back; the real address is never used instead.
//
// Each PC makes its own key; the public half is registered on the server with
// the owner's PRG Account. There that key can forward connections and nothing else.
const nodeNet = require('node:net')

const SERVER = { host: '145.241.163.181', port: 2222, user: 'prgvpn', country: 'FR' }
// The server's public identity: a tunnel to anything else is refused.
const HOST_KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEljtntkGT/Lfa7rU7pE0wMVC+C/EkQcZeDkrC0Fz5+B'
const READY = 'prg-vpn-ready'
const PUBLIC_KEY = /^ssh-ed25519 [A-Za-z0-9+/]{68}/
const RETRY_MS = [1000, 2000, 5000, 10000, 30000]
const CONNECT_TIMEOUT_MS = 25000

function sshArgs({ server, port, keyFile, hostsFile }) {
  const quoted = file => `"${file.replace(/\\/g, '/')}"`
  const options = [
    'BatchMode=yes', 'IdentitiesOnly=yes', 'IdentityAgent=none', 'PreferredAuthentications=publickey', 'StrictHostKeyChecking=yes', 'HostKeyAlgorithms=ssh-ed25519',
    `UserKnownHostsFile=${quoted(hostsFile)}`, 'GlobalKnownHostsFile=none', 'UpdateHostKeys=no', 'ExitOnForwardFailure=yes',
    'ConnectTimeout=12', 'ServerAliveInterval=15', 'ServerAliveCountMax=2',
  ]
  return ['-F', 'none', '-T', '-i', keyFile, ...options.flatMap(option => ['-o', option]), '-D', `127.0.0.1:${port}`, '-p', String(server.port), `${server.user}@${server.host}`]
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = nodeNet.createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)) })
  })
}

function createVpn({
  spawn, fs, path, dir, env = process.env, writeJsonAtomic, registerKey, setProxy, onChange = () => {}, log = console,
  server = SERVER, hostKey = HOST_KEY, findPort = freePort, retryMs = RETRY_MS,
}) {
  const stateFile = path.join(dir, 'state.json')
  const keyFile = path.join(dir, 'id_ed25519')
  const hostsFile = path.join(dir, 'known_hosts')
  const tool = name => path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', name)
  let saved = {}
  try { saved = JSON.parse(fs.readFileSync(stateFile, 'utf8')) || {} } catch { /* first use */ }
  let wanted = saved.enabled === true
  let registered = saved.registered === true
  let status = wanted ? 'connecting' : 'off'
  let error = ''
  let child = null
  let timer = null
  let attempts = 0
  let run = 0 // every switch starts a new run; an older one stops itself
  let gate = Promise.resolve(true)

  function save() {
    try { fs.mkdirSync(dir, { recursive: true }); writeJsonAtomic(stateFile, { enabled: wanted, registered }) } catch (reason) { log.warn('[VPN] Could not save', reason?.message) }
  }
  function set(next, code = '') {
    if (status === next && error === code) return
    status = next; error = code
    onChange(state())
  }
  const state = () => ({ enabled: wanted, status, error, country: server.country })

  function stop() {
    clearTimeout(timer); timer = null
    const old = child
    child = null
    try { old?.kill() } catch { /* already gone */ }
  }

  function runTool(file, args) {
    return new Promise((resolve, reject) => {
      const made = spawn(file, args, { windowsHide: true, stdio: 'ignore' })
      made.on('error', reject)
      made.on('exit', code => code === 0 ? resolve() : reject(new Error(`exit ${code}`)))
    })
  }

  async function publicKey() {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(hostsFile, `[${server.host}]:${server.port} ${hostKey}\n`)
    if (!fs.existsSync(keyFile) || !fs.existsSync(`${keyFile}.pub`)) {
      registered = false
      for (const file of [keyFile, `${keyFile}.pub`]) fs.rmSync(file, { force: true })
      await runTool(tool('ssh-keygen.exe'), ['-q', '-t', 'ed25519', '-N', '', '-C', '', '-f', keyFile])
    }
    const key = PUBLIC_KEY.exec(fs.readFileSync(`${keyFile}.pub`, 'utf8'))?.[0]
    if (!key) throw new Error('BAD_KEY')
    return key
  }

  // Resolves once the session is sent into the tunnel's port, before the
  // tunnel itself is up: from then on nothing can go out directly.
  function connect(token = '') {
    const own = ++run
    const current = () => own === run && wanted
    stop()
    set('connecting')
    let port = 0
    gate = (async () => {
      port = await findPort()
      if (current()) await setProxy(port)
      return true
    })()
    gate.then(() => open(own, current, port, token), reason => {
      log.warn('[VPN] Proxy not set', reason?.message)
      if (current()) set('error', 'failed')
    })
  }

  async function open(own, current, port, token) {
    if (!current()) return
    if (!fs.existsSync(tool('ssh.exe'))) return set('error', 'no-ssh')
    try {
      const key = await publicKey()
      if (!current()) return
      if (!registered) {
        if (!token) return set('error', 'login')
        const result = await registerKey(key, token)
        if (!current()) return
        if (result === 'login') return set('error', 'login')
        if (result !== 'ok') return retry(current)
        registered = true
        save()
      }
    } catch (reason) {
      log.warn('[VPN] Key not ready', reason?.message)
      if (current()) set('error', 'failed')
      return
    }
    let output = '', problems = '', ended = false
    const tunnel = child = spawn(tool('ssh.exe'), sshArgs({ server, port, keyFile, hostsFile }), { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const late = setTimeout(() => tunnel.kill(), CONNECT_TIMEOUT_MS)
    tunnel.stdin?.on('error', () => {})
    tunnel.stdout.on('data', chunk => {
      if (output.includes(READY)) return
      output = (output + chunk).slice(-400)
      if (!output.includes(READY) || !current()) return
      clearTimeout(late)
      attempts = 0
      set('on')
    })
    tunnel.stderr.on('data', chunk => { problems = (problems + chunk).slice(-2000) })
    const finish = reason => {
      if (ended) return
      ended = true
      clearTimeout(late)
      if (child === tunnel) child = null
      if (!current()) return
      log.warn('[VPN] Tunnel ended', String(reason?.message || reason), problems.trim().split('\n').pop()?.slice(0, 160))
      if (/Host key verification failed|IDENTIFICATION HAS CHANGED/i.test(problems)) return set('error', 'server')
      if (/Permission denied/i.test(problems)) {
        // The server does not know this key (any more): register it again.
        registered = false
        save()
        if (token) return connectAgain(token)
        return set('error', 'login')
      }
      retry(current)
    }
    tunnel.on('error', finish)
    tunnel.on('exit', finish)
  }

  // One new registration per click; a second refusal is shown.
  function connectAgain(token) {
    if (attempts > 0) return set('error', 'failed')
    attempts++
    connect(token)
  }

  function retry(current) {
    set('connecting')
    const wait = retryMs[Math.min(attempts++, retryMs.length - 1)]
    timer = setTimeout(() => { if (current()) connect() }, wait)
    timer.unref?.()
  }

  function enable(token = '') {
    wanted = true
    attempts = 0
    save()
    connect(token)
  }

  function disable() {
    wanted = false
    run++
    stop()
    save()
    gate = Promise.resolve(setProxy(0)).then(() => true)
    gate.catch(reason => log.warn('[VPN] Proxy not cleared', reason?.message))
    set('off')
  }

  return {
    state, enable, disable,
    // Saved as on: the session goes into the tunnel before any page loads.
    start: () => { if (wanted) connect() },
    // Resolves once the session's route is set (into the tunnel, or back to normal).
    ready: () => gate,
    // After sleep the old connection is dead but not noticed yet.
    refresh: () => { if (wanted && status !== 'error') { attempts = 0; connect() } },
    shutdown: () => { run++; stop() },
  }
}

module.exports = { createVpn, sshArgs, SERVER, HOST_KEY, READY }
