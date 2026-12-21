const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/renderer/browser-bookmarks.js');
const B = globalThis.PRGBookmarks;

const ids = (list) => B.visible(list).map(item => item.title);

test('bookmarks are added, renamed, tagged with a game, moved and deleted', () => {
  let list = [];
  ({ list } = B.add(list, { title: 'poe.ninja', url: 'https://poe.ninja/', gameId: 'steam-238960' }, 1000, 'b_aaaa1'));
  ({ list } = B.add(list, { title: 'Jellyfin', url: 'http://192.168.1.20:8096/web/' }, 2000, 'b_bbbb2'));
  ({ list } = B.add(list, { title: '', url: 'https://www.twitch.tv/' }, 3000, 'b_cccc3'));
  assert.deepEqual(ids(list), ['poe.ninja', 'Jellyfin', 'twitch.tv']);
  assert.equal(B.findByUrl(list, 'https://poe.ninja').gameId, 'steam-238960');
  list = B.update(list, 'b_bbbb2', { title: 'Jellyfin вдома', gameId: null }, 4000);
  list = B.move(list, 'b_cccc3', 'b_aaaa1', 5000);
  assert.deepEqual(ids(list), ['twitch.tv', 'poe.ninja', 'Jellyfin вдома']);
  list = B.move(list, 'b_cccc3', null, 6000);
  assert.deepEqual(ids(list), ['poe.ninja', 'Jellyfin вдома', 'twitch.tv']);
  list = B.remove(list, 'b_aaaa1', 7000);
  assert.deepEqual(ids(list), ['Jellyfin вдома', 'twitch.tv']);
  assert.equal(list.find(item => item.id === 'b_aaaa1').deleted, true, 'a tombstone stays for the other PC');
});

test('only web addresses are kept; bad records are dropped', () => {
  for (const url of ['javascript:alert(1)', 'file:///C:/', 'data:text/html,x', '', 'not a url']) {
    assert.equal(B.add([], { title: 'x', url }, 1, 'b_bad01').item, null, url);
  }
  const list = B.normalize([
    { id: 'b_good1', title: '<img src=x onerror=1>', url: 'https://ok.example/', updatedAt: 5 },
    { id: 'evil', title: 'x', url: 'https://x.example/', updatedAt: 5 },
    { id: 'b_good2', title: 'x', url: 'javascript:1', updatedAt: 5 },
    { id: 'b_good3', title: 'x', url: 'https://x.example/', updatedAt: 'soon' },
    null, 'text',
  ]);
  assert.equal(list.length, 1);
  assert.equal(list[0].title, '<img src=x onerror=1>', 'kept as text; the UI never renders it as HTML');
});

test('two PCs editing at the same time settle on the same list', () => {
  let base = [];
  ({ list: base } = B.add(base, { title: 'Wiki', url: 'https://poewiki.net/' }, 1000, 'b_wiki1'));
  ({ list: base } = B.add(base, { title: 'Ninja', url: 'https://poe.ninja/' }, 1000, 'b_ninj1'));
  // Work PC renames the wiki and adds Twitch; home PC deletes the ninja.
  let work = B.update(base, 'b_wiki1', { title: 'PoE Wiki' }, 2000);
  ({ list: work } = B.add(work, { title: 'Twitch', url: 'https://twitch.tv/' }, 2100, 'b_twit1'));
  const home = B.remove(base, 'b_ninj1', 2050);
  const a = B.merge(work, home, 3000), b = B.merge(home, work, 3000);
  assert.deepEqual(a, b);
  assert.deepEqual(ids(a), ['PoE Wiki', 'Twitch']);
  // A deletion older than a later edit loses; a later deletion wins.
  const edited = B.update(base, 'b_ninj1', { title: 'Ninja builds' }, 2100);
  assert.deepEqual(ids(B.merge(home, edited, 3000)), ['Wiki', 'Ninja builds']);
  const deletedLater = B.remove(edited, 'b_ninj1', 2200);
  assert.deepEqual(ids(B.merge(edited, deletedLater, 3000)), ['Wiki']);
  // Tombstones are forgotten after half a year.
  const old = B.merge(home, [], 2050 + 181 * 24 * 60 * 60 * 1000);
  assert.equal(old.some(item => item.id === 'b_ninj1'), false);
  assert.equal(B.same(a, b), true);
});
