// Browser bookmarks: a small list synced between the owner's PCs in
// users/{uid}/profile/browser. Each bookmark merges on its own: the newer
// edit wins, and a deletion is kept as a tombstone so it reaches the other
// PC instead of coming back. Sign-ins and cookies are never part of this.
(function exposeBrowserBookmarks(global) {
  const SCHEMA = 1;
  const MAX_ITEMS = 300;
  const TOMBSTONE_MS = 180 * 24 * 60 * 60 * 1000;

  function webUrl(value) {
    try {
      const url = new URL(String(value || '').trim());
      return (url.protocol === 'https:' || url.protocol === 'http:') && url.href.length <= 2048 ? url.href : '';
    } catch { return ''; }
  }

  function cleanText(value, max) {
    return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }

  function hostTitle(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
  }

  // One stored item, or null when it cannot be trusted.
  function cleanItem(item) {
    const id = typeof item?.id === 'string' && /^b_[a-z0-9_-]{4,40}$/i.test(item.id) ? item.id : '';
    const updatedAt = Number(item?.updatedAt);
    if (!id || !Number.isFinite(updatedAt) || updatedAt <= 0) return null;
    if (item.deleted === true) return { id, deleted: true, updatedAt };
    const url = webUrl(item.url);
    if (!url) return null;
    const gameId = typeof item.gameId === 'string' && item.gameId && item.gameId.length <= 600 ? item.gameId : null;
    const pos = Number.isFinite(Number(item.pos)) ? Number(item.pos) : updatedAt;
    const createdAt = Number.isFinite(Number(item.createdAt)) && Number(item.createdAt) > 0 ? Number(item.createdAt) : updatedAt;
    return { id, title: cleanText(item.title, 200) || hostTitle(url), url, gameId, pos, createdAt, updatedAt };
  }

  function normalize(list) {
    const byId = new Map();
    for (const raw of Array.isArray(list) ? list.slice(0, MAX_ITEMS * 2) : []) {
      const item = cleanItem(raw);
      if (item) byId.set(item.id, pick(byId.get(item.id), item));
    }
    return [...byId.values()].sort(compare).slice(0, MAX_ITEMS * 2);
  }

  // The newer edit wins; on the same moment a deletion wins, then the larger
  // value, so both PCs settle on the same answer.
  function pick(a, b) {
    if (!a) return b;
    if (!b) return a;
    if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
    if (Boolean(a.deleted) !== Boolean(b.deleted)) return a.deleted ? a : b;
    return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
  }

  function compare(a, b) {
    if (Boolean(a.deleted) !== Boolean(b.deleted)) return a.deleted ? 1 : -1;
    return (a.pos ?? 0) - (b.pos ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.id.localeCompare(b.id);
  }

  function merge(local, remote, now = Date.now()) {
    const byId = new Map();
    for (const item of [...normalize(local), ...normalize(remote)]) byId.set(item.id, pick(byId.get(item.id), item));
    return [...byId.values()].filter(item => !item.deleted || now - item.updatedAt < TOMBSTONE_MS).sort(compare);
  }

  function same(a, b) {
    return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
  }

  function newId(random = Math.random) {
    return 'b_' + Date.now().toString(36) + random().toString(36).slice(2, 10);
  }

  const visible = list => normalize(list).filter(item => !item.deleted);

  function add(list, { title, url, gameId = null }, now = Date.now(), id = newId()) {
    const target = webUrl(url);
    if (!target) return { list: normalize(list), item: null };
    const live = visible(list);
    if (live.length >= MAX_ITEMS) return { list: normalize(list), item: null };
    const pos = live.reduce((max, item) => Math.max(max, item.pos), 0) + 1;
    const item = cleanItem({ id, title, url: target, gameId, pos, createdAt: now, updatedAt: now });
    return { list: merge(list, [item], now), item };
  }

  function update(list, id, patch, now = Date.now()) {
    const current = visible(list).find(item => item.id === id);
    if (!current) return normalize(list);
    const next = cleanItem({ ...current, ...patch, id, updatedAt: Math.max(now, current.updatedAt + 1) });
    return next ? merge(list, [next], now) : normalize(list);
  }

  function remove(list, id, now = Date.now()) {
    const current = normalize(list).find(item => item.id === id);
    if (!current || current.deleted) return normalize(list);
    return merge(list, [{ id, deleted: true, updatedAt: Math.max(now, current.updatedAt + 1) }], now);
  }

  // Moves a bookmark to sit before another one (or to the end).
  function move(list, id, beforeId, now = Date.now()) {
    const live = visible(list);
    const item = live.find(entry => entry.id === id);
    if (!item || id === beforeId) return normalize(list);
    const rest = live.filter(entry => entry.id !== id);
    const index = beforeId ? rest.findIndex(entry => entry.id === beforeId) : rest.length;
    const at = index < 0 ? rest.length : index;
    const before = rest[at - 1]?.pos, after = rest[at]?.pos;
    const pos = before === undefined && after === undefined ? 1 : before === undefined ? after - 1 : after === undefined ? before + 1 : (before + after) / 2;
    return update(list, id, { pos }, now);
  }

  const findByUrl = (list, url) => visible(list).find(item => item.url === webUrl(url)) || null;

  global.PRGBookmarks = { SCHEMA, MAX_ITEMS, webUrl, normalize, merge, same, add, update, remove, move, visible, findByUrl, newId };
})(typeof window !== 'undefined' ? window : globalThis);
