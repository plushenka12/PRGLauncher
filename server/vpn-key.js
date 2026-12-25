// Lets the owner's launcher register its own tunnel key for the built-in
// browser's VPN. The private key never leaves that PC. Only this server runs
// it (it keeps a file), so it is not one of the Netlify functions. sshd reads
// the file through server/prg-vpn-keys, which allows nothing but forwarding.
const fs = require('node:fs');

const OWNER_UID = 'Qf6BCLccnvfJv5JEjROoxYlwhSv1';
const MAX_KEYS = 8;
const KEY = /^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]{43}$/;
const reply = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(data) });

// The newest keys stay: a ninth PC replaces the one registered first.
function addKey(text, key) {
  const keys = String(text || '').split('\n').filter(line => KEY.test(line) && line !== key);
  return [...keys, key].slice(-MAX_KEYS).join('\n') + '\n';
}

function createHandler({ file = process.env.VPN_KEYS_FILE || '/var/lib/prglauncher/vpn-keys', fetchJson = globalThis.fetch } = {}) {
  return async event => {
    if (event.httpMethod !== 'POST') return reply(405, { error: 'METHOD_NOT_ALLOWED' });
    let key;
    try { key = JSON.parse(event.body || '{}').key; } catch { /* refused below */ }
    if (typeof key !== 'string' || !KEY.test(key)) return reply(400, { error: 'INVALID_KEY' });
    const token = String(event.headers.authorization || '').match(/^Bearer ([A-Za-z0-9._-]+)$/)?.[1];
    if (!token) return reply(401, { error: 'LOGIN_REQUIRED' });
    try {
      // Firebase validates the token; never trust a UID supplied by the client.
      const firebaseKey = process.env.FIREBASE_WEB_API_KEY || 'AIzaSyBL-IHjUiSlmJ2N_caWx_MWAI8v2RL4Rpw';
      const response = await fetchJson(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseKey)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: token }), signal: AbortSignal.timeout(12000), redirect: 'error',
      });
      const account = response.ok ? await response.json() : null;
      if (!account?.users?.length) return reply(401, { error: 'LOGIN_REQUIRED' });
      if (account.users[0]?.localId !== OWNER_UID) return reply(403, { error: 'ACCESS_DENIED' });
    } catch { return reply(401, { error: 'LOGIN_REQUIRED' }); }
    try {
      let current = '';
      try { current = fs.readFileSync(file, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      fs.writeFileSync(`${file}.new`, addKey(current, key), { mode: 0o644 });
      fs.renameSync(`${file}.new`, file);
      return reply(200, { ok: true });
    } catch { return reply(500, { error: 'SERVER_ERROR' }); }
  };
}

module.exports = { createHandler, addKey, handler: createHandler() };
