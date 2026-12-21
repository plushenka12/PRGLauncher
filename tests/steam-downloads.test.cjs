const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createDownloadTracker, createSteamSampler, createSteamDownloads, parseSample, SAMPLER_SCRIPT } = require('../src/main/steam-downloads.js');

const GB = 1e9;
const at = clock => new Date(`2026-12-01T${clock}`).getTime();
const line = (clock, text) => `[2026-12-01 ${clock}] ${text}`;
const feed = (tracker, ...rows) => rows.forEach(([clock, text]) => tracker.feed(line(clock, text)));
const sample = (clock, written, extra = {}) => ({ pid: 7, startedAt: at('08:00:00'), written, at: at(clock), ...extra });
const start = (clock, done = 0, total = 30 * GB, id = 814000) => [
  [clock, `AppID ${id} state changed : Update Required,Update Queued,Update Running,`],
  [clock, `AppID ${id} App update changed : Running Update,Preallocating,`],
  [clock, `AppID ${id} update started : download ${done}/${total}, store 0/0, reuse 0/0, delta 0/0, stage ${done}/${total} `],
  [clock, `AppID ${id} App update changed : Running Update,`],
  [clock, `AppID ${id} App update changed : Running Update,Downloading,Staging,`],
];
const one = (tracker, clock) => tracker.snapshot(at(clock))[0];

test('progress, speed and time left follow the bytes Steam writes', () => {
  const tracker = createDownloadTracker();
  tracker.sample(sample('10:00:00', 5 * GB));
  feed(tracker, ...start('10:00:01'));
  assert.equal(tracker.needsSampling(), true);
  for (let second = 2; second <= 20; second += 2) tracker.sample(sample(`10:00:${String(second).padStart(2, '0')}`, 5 * GB + second * 0.15 * GB));
  const now = one(tracker, '10:00:20');
  assert.equal(now.phase, 'downloading');
  assert.equal(now.progress, 10, '3 of 30 GB');
  assert.equal(now.speed, 0.15 * GB);
  assert.equal(now.eta, 180);
  assert.equal(now.estimated, true);
});

test('a paused download resumes from the exact point in the log', () => {
  const tracker = createDownloadTracker();
  tracker.sample(sample('10:00:00', 0));
  feed(tracker, ...start('10:00:01'));
  tracker.sample(sample('10:00:10', 3 * GB));
  feed(tracker, ['10:00:11', 'AppID 814000 update canceled : Disabled (Suspended)'], ['10:00:11', 'AppID 814000 App update changed : Running Update,Stopping,'],
    ['10:00:12', 'AppID 814000 App update changed : None'], ['10:00:12', 'AppID 814000 state changed : Update Required,Update Queued,Update Started, (Suspended)']);
  const paused = one(tracker, '10:00:13');
  assert.deepEqual([paused.phase, paused.progress, paused.speed, paused.estimated], ['paused', 10, null, false]);
  assert.equal(tracker.needsSampling(), false, 'nothing is sampled while paused');
  feed(tracker, ...start('10:05:00', 3.6 * GB));
  tracker.sample(sample('10:05:02', 9 * GB));
  assert.equal(one(tracker, '10:05:02').progress, 12, 'what Steam wrote meanwhile does not count');
  tracker.sample(sample('10:05:12', 12 * GB));
  assert.equal(one(tracker, '10:05:12').progress, 22);
});

test('a compressed game shows its stage, not a made-up percentage', () => {
  // Guardians of the Galaxy: 30.8 GB to download, 81.2 GB to unpack. Written
  // bytes showed 1% while Steam said 7%.
  const tracker = createDownloadTracker();
  tracker.sample(sample('10:00:00', 0));
  feed(tracker, ...start('10:00:01', 0, 30.8 * GB, 1088850).map(([clock, text]) => [clock, text.replace(/stage 0\/\d+/, `stage 0/${81.2 * GB}`)]));
  for (let second = 2; second <= 20; second += 2) tracker.sample(sample(`10:00:${String(second).padStart(2, '0')}`, second * 0.1 * GB));
  const now = one(tracker, '10:00:20');
  assert.deepEqual([now.phase, now.progress, now.downloaded, now.speed, now.eta, now.estimated], ['downloading', null, null, null, null, true]);
});

test('a game pushed aside by another one waits in the queue', () => {
  const tracker = createDownloadTracker();
  feed(tracker, ...start('10:00:00'), ['10:00:30', 'AppID 814000 update canceled : Priority (Suspended)'], ['10:00:30', 'AppID 814000 state changed : Update Required,Update Queued,Update Started, (Suspended)']);
  assert.equal(one(tracker, '10:00:31').phase, 'queued');
});

test('a launcher opened mid-download works the progress out, or shows none', () => {
  const tracker = createDownloadTracker();
  feed(tracker, ['07:59:00', 'Loaded 1 apps'], ['08:30:00', 'AppID 5 update started : download 0/1000000000, store 0/0, reuse 0/0, delta 0/0, stage 0/1000000000 '], ['08:31:00', 'AppID 5 finished update, 1 mounted depots'], ...start('10:00:00'));
  tracker.sample(sample('10:03:00', 16 * GB));
  assert.equal(one(tracker, '10:03:00').progress, 50, 'the other app\'s 1 GB is taken off');
  const unknown = createDownloadTracker();
  feed(unknown, ...start('10:00:00'));
  unknown.sample(sample('10:03:00', 16 * GB));
  unknown.sample(sample('10:03:06', 17 * GB));
  const view = one(unknown, '10:03:06');
  assert.equal(view.progress, null, 'the log does not reach back to Steam\'s start');
  assert.ok(view.speed > 0, 'the speed is still known');
  assert.equal(view.eta, null);
});

test('steps of a partial update, its end, and the update flag', () => {
  const tracker = createDownloadTracker();
  feed(tracker, ['10:00:00', 'AppID 9 state changed : Update Required,Fully Installed,Update Queued,Update Running,']);
  assert.deepEqual([one(tracker, '10:00:00').phase, one(tracker, '10:00:00').update], ['preparing', true]);
  feed(tracker, ['10:00:01', 'AppID 9 update started : download 0/160598320, store 0/0, reuse 0/1564494662, delta 0/1302224102, stage 0/2235632682 ']);
  for (const [flags, phase] of [['Downloading,Staging,', 'downloading'], ['Staging,', 'unpacking'], ['', 'unpacking'], ['Verifying Staged,', 'verifying'], ['Committing,', 'installing']]) {
    feed(tracker, ['10:00:05', `AppID 9 App update changed : Running Update,${flags}`]);
    assert.equal(one(tracker, '10:00:05').phase, phase);
  }
  feed(tracker, ['10:00:09', 'AppID 9 state changed : Fully Installed,Update Queued,Update Running,'], ['10:00:09', 'AppID 9 finished update, 1 mounted depots (BuildID 1) : 1'], ['10:00:09', 'AppID 9 App update changed : None'], ['10:00:09', 'AppID 9 state changed : Fully Installed,']);
  assert.deepEqual([one(tracker, '10:00:10').phase, one(tracker, '10:00:10').progress], ['done', 100]);
  assert.equal(tracker.snapshot(at('10:01:00')).length, 0, 'shown as done only for a moment');
});

test('workshop items, redistributables, scheduled updates and removed games are not downloads', () => {
  const tracker = createDownloadTracker();
  feed(tracker, ...start('10:00:00', 0, GB, 228980), ['10:00:00', 'AppID 431960 state changed : Fully Installed,Update Queued,Update Running,App Running,'], ['10:00:00', 'AppID 431960 Workshop update changed : Running Update,Downloading,Staging,'],
    ['10:00:00', 'AppID 77 state changed : Update Required,Fully Installed, (Update delayed for 31658 secs)'], ...start('10:00:00', 0, GB, 88), ['10:00:02', 'AppID 88 state changed : Uninstalled,'], ['10:00:03', 'garbage'], ['10:00:03', 'AppID x state changed : Update Running']);
  tracker.feed('no timestamp');
  assert.deepEqual(tracker.snapshot(at('10:00:03')), []);
});

test('when Steam closes or restarts nothing is shown as running', () => {
  const tracker = createDownloadTracker();
  feed(tracker, ...start('10:00:00'));
  tracker.sample(null);
  assert.equal(one(tracker, '10:00:05').phase, 'queued');
  feed(tracker, ...start('10:01:00'), ['10:02:00', 'Client version: 1794536281']);
  assert.equal(one(tracker, '10:02:00').phase, 'queued');
  assert.equal(tracker.needsSampling(), false);
});

test('a restarted Steam counter never moves the progress back', () => {
  const tracker = createDownloadTracker();
  tracker.sample(sample('10:00:00', 0));
  feed(tracker, ...start('10:00:01'));
  tracker.sample(sample('10:00:10', 6 * GB));
  tracker.sample(sample('10:00:12', GB, { pid: 8, startedAt: at('10:00:11') }));
  assert.equal(one(tracker, '10:00:12').progress, 20);
  tracker.sample(sample('10:00:14', 100 * GB, { pid: 8, startedAt: at('10:00:11') }));
  assert.equal(one(tracker, '10:00:14').progress, 99, 'never 100 before Steam says so');
});

test('the counter helper is read-only, ends with the launcher and parses strictly', () => {
  assert.deepEqual(parseSample('12 1796105148402 31614334215', 5), { pid: 12, startedAt: 1796105148402, written: 31614334215, at: 5 });
  for (const bad of ['none', '', '1 2', '1 2 x', '-1 2 3']) assert.equal(parseSample(bad, 5), null);
  assert.match(SAMPLER_SCRIPT, /OpenProcess\(0x1000,/, 'limited query rights only');
  assert.match(SAMPLER_SCRIPT, /\$ErrorActionPreference = 'Stop'/, 'a closed pipe ends the loop');
  assert.doesNotMatch(SAMPLER_SCRIPT, /Write(Process|File)|Set-|Remove-|Stop-Process/);
});

test('a failing counter helper is tried three times, then left off', () => {
  let clock = 0;
  const children = [];
  const sampler = createSteamSampler({ now: () => clock, onSample: () => {}, spawn: () => { const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stdout.setEncoding = () => {}; child.kill = () => {}; children.push(child); return child; } });
  for (let turn = 0; turn < 6; turn += 1) { sampler.start(); children.at(-1).emit('exit', 1); sampler.start(); clock += 6000; }
  assert.equal(children.length, 3);
  sampler.stop();
  sampler.start();
  assert.equal(children.length, 4, 'a later download tries again');
});

function harness(t) {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'prg-dl-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'logs'));
  fs.mkdirSync(path.join(root, 'steamapps'));
  const log = path.join(root, 'logs', 'content_log.txt');
  const state = { clock: at('10:00:05'), tick: null, spawned: 0, killed: 0, changes: [], child: null };
  const downloads = createSteamDownloads({
    fs, getSteamPath: () => root, getLibraries: () => [root], now: () => state.clock, setTimer: task => { state.tick = task; return 1; }, clearTimer: () => {},
    onChange: list => state.changes.push(list),
    spawn: () => { state.spawned += 1; const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stdout.setEncoding = () => {}; child.kill = () => { state.killed += 1; }; state.child = child; return child; },
  });
  const manifest = (fields, id = 814000) => fs.writeFileSync(path.join(root, 'steamapps', `appmanifest_${id}.acf`), `"AppState"\n{\n"name" "ONE PIECE ODYSSEY"\n${Object.entries(fields).map(([key, value]) => `"${key}" "${value}"`).join('\n')}\n}`);
  const write = (...rows) => fs.appendFileSync(log, rows.map(([clock, text]) => `${line(clock, text)}\r\n`).join(''));
  return { downloads, state, manifest, write, log };
}

test('the live list replaces the manifest\'s stuck zero', t => {
  const { downloads, state, manifest, write } = harness(t);
  manifest({ StateFlags: 1026, BytesToDownload: 30 * GB, BytesDownloaded: 0, BytesToStage: 30 * GB, BytesStaged: 0 });
  write(...start('10:00:01'));
  downloads.start();
  assert.equal(state.spawned, 1, 'the counter runs only for a download');
  state.child.stdout.emit('data', `7 ${at('08:00:00')} 1000\r\n7 ${at('08:00:00')} `);
  state.clock += 8000;
  state.child.stdout.emit('data', `${3 * GB + 1000}\r\n`);
  assert.deepEqual([downloads.list()[0].progress, downloads.list()[0].name], [10, 'ONE PIECE ODYSSEY']);
  const live = downloads.decorate(814000, { state: 'downloading', progress: 0, downloaded: 0, total: 30 * GB });
  assert.deepEqual([live.progress, live.downloaded, live.phase], [10, 3 * GB, 'downloading']);
  assert.deepEqual(downloads.decorate(814000, { state: 'ready', progress: 100 }), { state: 'ready', progress: 100 }, 'an installed game stays playable while it updates');
  assert.equal(downloads.decorate(5, { state: 'downloading', progress: 0, downloaded: 0, total: 9 }).progress, null, 'an unwritten zero is not 0%');
  write(['10:00:20', 'AppID 814000 finished update, 1 mounted depots']);
  state.tick();
  assert.equal(downloads.list()[0].phase, 'done');
  assert.equal(state.killed, 1, 'the counter stops with the download');
  downloads.stop();
});

test('a paused download shows Steam\'s exact numbers; a stale one disappears', t => {
  const { downloads, state, manifest, write } = harness(t);
  manifest({ StateFlags: 1026, BytesToDownload: 100, BytesDownloaded: 37, BytesToStage: 200, BytesStaged: 80 });
  write(...start('10:00:01', 0, 100), ['10:00:03', 'AppID 814000 update canceled : Disabled (Suspended)'], ['10:00:03', 'AppID 814000 state changed : Update Required,Update Queued,Update Started, (Suspended)']);
  downloads.start();
  assert.deepEqual([downloads.list()[0].phase, downloads.list()[0].progress, downloads.list()[0].downloaded], ['paused', 37, 37], 'Steam\'s percentage counts downloaded bytes, not unpacked ones');
  manifest({ StateFlags: 4 });
  state.clock = at('10:01:00');
  state.tick();
  assert.deepEqual(downloads.list(), []);
  downloads.stop();
});

test('a half-written line and a new log file are read correctly', t => {
  const { downloads, state, manifest, write, log } = harness(t);
  manifest({ StateFlags: 1026 });
  const rows = start('10:00:01').map(([clock, text]) => `${line(clock, text)}\r\n`).join('');
  fs.writeFileSync(log, rows.slice(0, 40));
  downloads.start();
  assert.deepEqual(downloads.list(), []);
  fs.appendFileSync(log, rows.slice(40));
  state.tick();
  assert.equal(downloads.list()[0].phase, 'downloading');
  fs.writeFileSync(log, '');
  write(['10:00:06', 'AppID 814000 state changed : Uninstalled,']);
  state.tick();
  assert.deepEqual(downloads.list(), []);
  downloads.stop();
});

test('main process and preload wire the live downloads', () => {
  const main = fs.readFileSync('src/main/index.js', 'utf8');
  assert.match(main, /handleFromMain\('steam:getDownloads'/);
  assert.match(main, /if \(process\.platform === 'win32'\) steamDownloads\.start\(\)/);
  assert.match(main, /steamDownloads\.stop\(\)/, 'stopped on quit');
  assert.equal(main.match(/steamDownloads\.decorate\(/g).length, 2);
  assert.match(fs.readFileSync('src/preload/index.js', 'utf8'), /onSteamDownloads: \(callback\) => ipcRenderer\.on\('steam:downloads'/);
});
