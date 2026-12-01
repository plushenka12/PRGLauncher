// Keeps the cloud's game and session documents read in this run, so a change
// does not read the whole library again (Firestore bills every document).
// Every document carries `ts`, the writer's clock. A refresh asks only for
// documents written since the previous read, minus a margin for clocks that
// differ between PCs. The whole library is still read at every start-up, every
// few hours, after a clock change and whenever the result looks incomplete.
(function exposeDocumentCache(global) {
  const HOUR = 3600000;

  function createDocumentCache({ now = Date.now, marginMs = HOUR, fullEveryMs = 6 * HOUR } = {}) {
    let state = null;

    function reset() { state = null; }

    // fetchAll() and fetchSince(ts) resolve [gameDocs, sessionDocs]; check(games,
    // sessions) throws when the documents do not form a complete library.
    async function read({ key, fetchAll, fetchSince, check = () => {}, full = false }) {
      const startedAt = now();
      const usable = !full && fetchSince && state && state.key === key && startedAt >= state.readAt && startedAt - state.fullAt < fullEveryMs;
      if (usable) {
        const previous = state;
        try {
          const changed = await fetchSince(previous.readAt - marginMs);
          const merged = previous.docs.map((docs, index) => { const next = new Map(docs); for (const item of changed[index]) next.set(item.id, item); return next; });
          const lists = merged.map(docs => [...docs.values()]);
          const result = check(...lists);
          if (state === previous) state = { key, readAt: startedAt, fullAt: previous.fullAt, docs: merged };
          return { lists, result, full: false, read: changed[0].length + changed[1].length };
        } catch { state = null; }
      }
      const fetched = await fetchAll();
      const lists = fetched.map(docs => [...docs]);
      const result = check(...lists);
      state = { key, readAt: startedAt, fullAt: startedAt, docs: lists.map(docs => new Map(docs.map(item => [item.id, item]))) };
      return { lists, result, full: true, read: lists[0].length + lists[1].length };
    }

    return { read, reset };
  }

  global.createDocumentCache = createDocumentCache;
})(typeof window !== 'undefined' ? window : globalThis);
