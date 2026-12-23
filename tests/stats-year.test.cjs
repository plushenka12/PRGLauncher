const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const context = { window: {} };
vm.runInNewContext(fs.readFileSync('src/renderer/stats-year.js', 'utf8'), context);
vm.runInNewContext(fs.readFileSync('web-dashboard/stats-view.js', 'utf8'), context);
const { buildYearStats } = context.window.createYearStats();

test('annual overview excludes sessions from other years', () => {
  const games = [
    { id: 'old', sessions: [{ start: '2025-03-01T10:00:00', dur: 8 * 3600000 }] },
    { id: 'new', sessions: [{ start: '2026-04-01T10:00:00', dur: 2 * 3600000 }, { start: '2026-04-02T10:00:00', dur: 3600000 }] },
  ];
  const stats = buildYearStats(games, 2026);
  assert.equal(stats.sessions.length, 2);
  assert.equal(stats.yearMs, 3 * 3600000);
  assert.equal(stats.longest.game.id, 'new');
  assert.equal(stats.recurring.game.id, 'new');
  assert.equal(stats.recurring.count, 2);
  assert.equal(stats.months[3], 3 * 3600000);
  assert.equal(stats.activeDays.size, 2);
});

test('empty year has no invented favorite or longest session', () => {
  const stats = buildYearStats([{ id: 'old', sessions: [{ start: '2025-01-01T10:00:00', dur: 1000 }] }], 2026);
  assert.equal(stats.yearGames.length, 0);
  assert.equal(stats.longest, null);
  assert.equal(stats.recurring, null);
});

test('the calendar covers every day, compares days and finds the longest streak', () => {
  const { buildYearCalendar } = context.window.createStatsUi();
  const hour = 3600000, game = { id: 'a' }, other = { id: 'b' };
  const session = (month, day, dur, of = game) => ({ start: new Date(2024, month, day, 20).getTime(), dur, game: of });
  const sessions = [session(1, 28, hour), session(1, 29, hour), session(2, 1, 9 * hour, other), session(2, 1, hour), session(5, 3, 2 * hour)];
  const calendar = buildYearCalendar(sessions, 2024, new Date(2024, 5, 10).getTime());
  assert.equal(calendar.days.length, 366);
  assert.equal(calendar.offset, 0, '1 January 2024 was a Monday');
  assert.equal(calendar.streak, 3, 'across 29 February');
  const march = calendar.days[60];
  assert.equal(new Date(march.at).getMonth(), 2);
  assert.equal(march.ms, 10 * hour);
  assert.equal(march.count, 2);
  assert.deepEqual([...march.games].map(item => item.id), ['b', 'a'], 'the longest first');
  assert.equal(march.level, 3);
  assert.equal(calendar.days[0].level, 0);
  assert.equal(calendar.days[0].future, false);
  assert.equal(calendar.days[365].future, true);
  assert.equal(calendar.weekdays.reduce((sum, ms) => sum + ms, 0), 14 * hour);
  assert.equal(calendar.weekdays[4], 10 * hour, '1 March 2024 was a Friday');
  assert.equal(buildYearCalendar([], 2026).streak, 0);
});
