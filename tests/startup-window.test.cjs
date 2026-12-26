const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createStartupWindow, sanitizeConfig, findDisplay } = require('../src/main/startup-window.js');

const display = (id, label, x, y, width = 1920, height = 1080) => ({
  id, label, bounds: { x, y, width, height }, workArea: { x, y, width, height: height - 40 }, size: { width, height }, scaleFactor: 1,
});
const main = display(1, 'Legion R25i-30', 0, 0);
const left = display(2, 'DELL', -1920, 0);
const below = display(3, 'DELL', -870, 1080);

function setup(t, { saved, displays = [main, left, below] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prg-startup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'startup-window.json');
  if (saved) fs.writeFileSync(file, typeof saved === 'string' ? saved : JSON.stringify(saved));
  const screen = Object.assign(new EventEmitter(), { list: displays, getAllDisplays() { return this.list; }, getPrimaryDisplay() { return this.list[0]; } });
  const win = Object.assign(new EventEmitter(), {
    bounds: null, shown: 0, isDestroyed: () => false, isMaximized: () => false, setBounds(bounds) { this.bounds = bounds; }, show() { this.shown += 1; },
  });
  const state = { clock: 0 };
  const startup = createStartupWindow({ fs, file: () => file, screen, writeJson: (name, value) => fs.writeFileSync(name, JSON.stringify(value)), getWindow: () => win, now: () => state.clock });
  return { startup, screen, win, file, state };
}

test('at sign-in the window opens at once, on the primary monitor by default', t => {
  const { startup, win } = setup(t);
  assert.equal(startup.showAtLogin(), true);
  assert.equal(win.shown, 1);
  assert.deepEqual(win.bounds, { x: 320, y: 120, width: 1280, height: 800 });
});

test('the chosen monitor is saved and used at the next sign-in', t => {
  const first = setup(t);
  assert.equal(first.startup.set('2').value, '2');
  assert.equal(first.win.bounds, null, 'choosing alone moves nothing');
  const { startup, win } = setup(t, { saved: fs.readFileSync(first.file, 'utf8') });
  startup.showAtLogin();
  assert.deepEqual(win.bounds, { x: -1600, y: 120, width: 1280, height: 800 });
  assert.deepEqual(startup.getState().displays.map(item => item.side), ['primary', 'left', 'below']);
});

test('"tray only" shows no window', t => {
  const { startup, win } = setup(t, { saved: { mode: 'tray' } });
  assert.equal(startup.showAtLogin(), false);
  assert.equal(startup.preview(), false);
  assert.equal(win.shown, 0);
});

test('a monitor that wakes up late gets the window, unless the user moved it', t => {
  const saved = { mode: 'display', display: { id: '2', label: 'DELL', x: -1920, y: 0, width: 1920, height: 1080 } };
  for (const moved of [false, true]) {
    const { startup, screen, win } = setup(t, { saved, displays: [main] });
    startup.showAtLogin();
    assert.equal(win.shown, 1, 'visible on the primary monitor meanwhile');
    assert.equal(win.bounds.x, 320);
    assert.deepEqual(startup.getState().displays.at(-1), { id: '2', label: 'DELL', side: '', connected: false, width: 0, height: 0 });
    if (moved) win.emit('will-move');
    screen.list = [main, left];
    screen.emit('display-added');
    assert.equal(win.bounds.x, moved ? 320 : -1600);
    assert.equal(screen.listenerCount('display-added') + win.listenerCount('will-move'), 0);
  }
  const late = setup(t, { saved, displays: [main] });
  late.startup.showAtLogin();
  late.state.clock = 3 * 60 * 1000;
  late.screen.list = [main, left];
  late.screen.emit('display-added');
  assert.equal(late.win.bounds.x, 320, 'much later it stays where it is');
});

test('a monitor with a new id is found by model, and equal models by place', () => {
  const saved = { id: '99', label: 'DELL', x: -870, y: 1080 };
  assert.equal(findDisplay(saved, [main, left, below]), below);
  assert.equal(findDisplay(saved, [main, left]), left, 'the only one of that model');
  assert.equal(findDisplay({ ...saved, x: 5 }, [main, left, below]), null, 'never a guess between two');
  assert.equal(findDisplay({ ...saved, label: 'LG' }, [main, left, below]), null);
});

test('a broken file or an unknown choice changes nothing', t => {
  assert.deepEqual(sanitizeConfig({ mode: 'display', display: { id: 'x' } }), { mode: 'primary' });
  const { startup, file } = setup(t, { saved: 'not json' });
  assert.equal(startup.getState().value, 'primary');
  assert.equal(startup.set('777').value, 'primary');
  assert.equal(fs.readFileSync(file, 'utf8'), 'not json');
});

test('the launcher uses it only for a start at sign-in', () => {
  const source = fs.readFileSync('src/main/index.js', 'utf8');
  assert.match(source, /if \(launchedAtLogin\) startupWindow\.showAtLogin\(\)\s+else mainWindow\.show\(\)/);
  assert.match(source, /args: \['--hidden'\]/);
  assert.match(fs.readFileSync('src/renderer/index.html', 'utf8'), /id="startup-display"/);
});
