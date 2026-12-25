const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createVpn, sshArgs, SERVER, HOST_KEY, READY } = require('../src/main/browser-vpn.js');
const { createHandler, addKey } = require('../server/vpn-key.js');

const KEY = `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI${'A'.repeat(43)}`;
const until = async check => { for (let i = 0; i < 400 && !check(); i++) await new Promise(resolve => setTimeout(resolve, 5)); assert.ok(check(), check.toString()); };

function setup({ saved = null, register = async () => 'ok' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prg-vpn-'));
  const tools = path.join(dir, 'System32', 'OpenSSH');
  fs.mkdirSync(tools, { recursive: true });
  fs.writeFileSync(path.join(tools, 'ssh.exe'), '');
  const own = path.join(dir, 'vpn');
  if (saved) { fs.mkdirSync(own); fs.writeFileSync(path.join(own, 'state.json'), JSON.stringify(saved)); fs.writeFileSync(path.join(own, 'id_ed25519'), 'private'); fs.writeFileSync(path.join(own, 'id_ed25519.pub'), `${KEY}\n`); }
  const events = [], tunnels = [];
  let port = 5000;
  const spawn = (file, args) => {
    const child = new EventEmitter();
    if (file.endsWith('ssh-keygen.exe')) {
      const target = args[args.indexOf('-f') + 1];
      fs.writeFileSync(target, 'private'); fs.writeFileSync(`${target}.pub`, `${KEY}\n`);
      setImmediate(() => child.emit('exit', 0));
      return child;
    }
    Object.assign(child, { stdin: new EventEmitter(), stdout: new EventEmitter(), stderr: new EventEmitter(), args, kill() { child.killed = true; } });
    child.end = (problem = '') => { child.stderr.emit('data', problem); child.emit('exit', 255); };
    child.up = () => child.stdout.emit('data', `${READY}\n`);
    events.push('tunnel');
    tunnels.push(child);
    return child;
  };
  const vpn = createVpn({
    spawn, fs, path, dir: own, env: { SystemRoot: dir }, writeJsonAtomic: (file, value) => fs.writeFileSync(file, JSON.stringify(value)),
    registerKey: async (...args) => { events.push(['register', ...args]); return register(...args); },
    setProxy: async value => { events.push(['proxy', value]); }, findPort: async () => ++port, retryMs: [1], log: { warn() {} },
  });
  return { vpn, events, tunnels, own };
}

test('the first connection sets the route, registers this PC and then opens the tunnel', async () => {
  const { vpn, events, tunnels, own } = setup();
  assert.equal(vpn.state().status, 'off');
  vpn.enable('demo.token');
  await until(() => tunnels.length === 1);
  assert.deepEqual(events, [['proxy', 5001], ['register', KEY, 'demo.token'], 'tunnel']);
  assert.equal(vpn.state().status, 'connecting', 'not on before the server answers');
  tunnels[0].up();
  assert.deepEqual(vpn.state(), { enabled: true, status: 'on', error: '', country: 'FR' });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(own, 'state.json'), 'utf8')), { enabled: true, registered: true });
  assert.doesNotMatch(fs.readFileSync(path.join(own, 'state.json'), 'utf8'), /demo\.token/);
  assert.equal(fs.readFileSync(path.join(own, 'known_hosts'), 'utf8'), `[${SERVER.host}]:${SERVER.port} ${HOST_KEY}\n`);
  vpn.disable();
  await vpn.ready();
  assert.equal(tunnels[0].killed, true);
  assert.deepEqual(events.at(-1), ['proxy', 0]);
});

test('a dropped tunnel reconnects and never returns to the direct route', async () => {
  const { vpn, events, tunnels } = setup({ saved: { enabled: true, registered: true } });
  assert.equal(vpn.state().status, 'connecting', 'saved as on');
  vpn.start();
  await until(() => tunnels.length === 1);
  tunnels[0].up();
  tunnels[0].end('Connection closed by remote host.');
  assert.equal(vpn.state().status, 'connecting');
  await until(() => tunnels.length === 2);
  tunnels[1].up();
  assert.equal(vpn.state().status, 'on');
  assert.ok(events.filter(Array.isArray).every(([name, value]) => name === 'proxy' && value > 0), JSON.stringify(events));
  vpn.shutdown();
});

test('an unknown key registers again only with a sign-in, and a wrong server is refused', async () => {
  const known = setup({ saved: { enabled: true, registered: true } });
  known.vpn.start();
  await until(() => known.tunnels.length === 1);
  known.tunnels[0].end('prgvpn@host: Permission denied (publickey).');
  assert.deepEqual([known.vpn.state().status, known.vpn.state().error], ['error', 'login']);

  known.vpn.enable('demo.token');
  await until(() => known.tunnels.length === 2);
  known.tunnels[1].end('Permission denied (publickey).');
  await until(() => known.tunnels.length === 3);
  known.tunnels[2].end('Permission denied (publickey).');
  assert.deepEqual([known.vpn.state().status, known.vpn.state().error], ['error', 'failed'], 'no endless registering');

  const other = setup({ saved: { enabled: true, registered: true } });
  other.vpn.start();
  await until(() => other.tunnels.length === 1);
  other.tunnels[0].end('Host key verification failed.');
  assert.equal(other.vpn.state().error, 'server');

  const refused = setup({ register: async () => 'login' });
  refused.vpn.enable('demo.stranger');
  await until(() => refused.vpn.state().status === 'error');
  assert.equal(refused.vpn.state().error, 'login');
  assert.equal(refused.tunnels.length, 0);
});

test('switching off while connecting leaves nothing running', async () => {
  const { vpn, tunnels, events } = setup();
  vpn.enable('demo.token');
  vpn.disable();
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(tunnels.length, 0);
  assert.deepEqual(events, [['proxy', 0]]);
  assert.equal(vpn.state().status, 'off');
});

test('ssh listens on this PC only and trusts only the known server', () => {
  const args = sshArgs({ server: SERVER, port: 5001, keyFile: 'C:\\a b\\key', hostsFile: 'C:\\a b\\known_hosts' });
  assert.equal(args[args.indexOf('-D') + 1], '127.0.0.1:5001');
  for (const option of ['StrictHostKeyChecking=yes', 'BatchMode=yes', 'IdentitiesOnly=yes', 'UserKnownHostsFile="C:/a b/known_hosts"']) assert.ok(args.includes(option), option);
});

test('only the owner can register a key, and only a plain ed25519 key', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'prg-vpn-key-')), 'vpn-keys');
  const users = { 'demo.owner': 'Qf6BCLccnvfJv5JEjROoxYlwhSv1', 'demo.other': 'someone' };
  const handler = createHandler({ file, fetchJson: async (_, options) => { const id = users[JSON.parse(options.body).idToken]; return { ok: Boolean(id), json: async () => ({ users: [{ localId: id }] }) }; } });
  const post = async (key, token) => (await handler({ httpMethod: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify({ key }) })).statusCode;
  assert.equal((await handler({ httpMethod: 'GET', headers: {}, body: '' })).statusCode, 405);
  for (const bad of [undefined, '', `command="sh" ${KEY}`, `${KEY} note`, `${KEY}\n${KEY}`, 'ssh-rsa AAAA']) assert.equal(await post(bad, 'demo.owner'), 400, String(bad));
  assert.equal(await post(KEY), 401);
  assert.equal(await post(KEY, 'demo.unknown'), 401);
  assert.equal(await post(KEY, 'demo.other'), 403);
  assert.equal(fs.existsSync(file), false);
  assert.equal(await post(KEY, 'demo.owner'), 200);
  assert.equal(await post(KEY, 'demo.owner'), 200);
  assert.equal(fs.readFileSync(file, 'utf8'), `${KEY}\n`);
  let text = 'garbage\n';
  for (let i = 0; i < 12; i++) text = addKey(text, KEY.slice(0, -2) + String(i).padStart(2, '0'));
  assert.deepEqual([text.trim().split('\n').length, text.includes('garbage')], [8, false]);
});

test('the server lets the VPN user forward connections and nothing else', () => {
  const read = name => fs.readFileSync(path.join(__dirname, '..', 'server', name), 'utf8');
  const sshd = read('sshd-prgvpn.conf');
  assert.match(sshd, /^Match User prgvpn$/m);
  for (const rule of ['AuthorizedKeysFile none', 'AllowTcpForwarding local', 'AllowAgentForwarding no', 'PermitTTY no', 'PermitTunnel no']) assert.ok(sshd.includes(rule), rule);
  assert.ok(sshd.includes(`echo ${READY};`));
  assert.match(read('prg-vpn-keys'), /restrict,port-forwarding /);
  for (const range of ['127.0.0.0/8', '10.0.0.0/8', '169.254.0.0/16', 'fc00::/7']) assert.ok(read('prg-vpn-firewall').includes(range), range);
});
