// Guest library: read-only rendering of the explicit publicLibrary projection.
(function exposeGuestLibrary(global) {
  const labels = { all: 'Усі ігри', Playing: 'Проходжу', Backlog: 'Беклог', Completed: 'Пройдено', QuickPlay: 'Короткі забіги' };
  const order = ['all', 'Playing', 'Backlog', 'Completed', 'QuickPlay'];
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const coverUrl = value => { try { const url = new URL(value); return url.protocol === 'https:' ? url.href : null; } catch { return null; } };
  const hours = ms => `${(Math.max(0, Number(ms) || 0) / 3600000).toLocaleString('uk-UA', { maximumFractionDigits: 1 })} год`;
  const number = value => (Number(value) || 0).toLocaleString('uk-UA');
  const sessionsText = value => { const n = Number(value) || 0, d = n % 10, h = n % 100; return `${number(n)} ${d === 1 && h !== 11 ? 'сесія' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'сесії' : 'сесій'}`; };
  // Cards load RAWG's small crop (about 7 times lighter); the game page and a
  // card whose crop is missing use the full cover.
  const smallCover = url => url && url.replace(/^https:\/\/media\.rawg\.io\/media\/(games|screenshots)\//, 'https://media.rawg.io/media/crop/600/400/$1/');
  const state = { dashboard: null, games: [], status: 'all', platform: 'all', layout: 'grid', sort: 'title', selected: null, trigger: null };
  let wired = false;

  function cover(game, className = 'library-cover') {
    const url = coverUrl(game.cover);
    const small = className === 'library-cover' ? smallCover(url) : url;
    return url ? `<img class="${className}" src="${esc(small)}"${small === url ? '' : ` data-full="${esc(url)}"`} alt="" loading="lazy" decoding="async">` : `<div class="${className} library-cover-placeholder" aria-hidden="true">${esc(game.title || 'Гра')}</div>`;
  }
  function normalizedGame(game) {
    if (!game || typeof game.title !== 'string' || !game.title.trim()) return null;
    return {
      gameId: String(game.gameId || '').slice(0, 100), title: game.title.slice(0, 200), cover: coverUrl(game.cover),
      status: Object.hasOwn(labels, game.status) ? game.status : 'Backlog',
      platform: typeof game.platform === 'string' ? game.platform.slice(0, 60) : null,
      platforms: Array.isArray(game.platforms) ? game.platforms.filter(item => typeof item === 'string').slice(0, 8) : [],
      rating: game.rating == null || !Number.isFinite(Number(game.rating)) ? null : Math.min(10, Math.max(0, Number(game.rating))),
      playtime: Math.max(0, Number(game.playtime) || 0), sessions: Math.max(0, Math.floor(Number(game.sessions) || 0)),
      hltbMainMinutes: game.hltbMainMinutes == null ? null : Math.max(0, Number(game.hltbMainMinutes) || 0)
    };
  }
  function filteredGames() {
    const query = $('library-search').value.trim().toLocaleLowerCase('uk');
    const games = state.games.filter(game => (state.status === 'all' || game.status === state.status) &&
      (state.platform === 'all' || game.platform === state.platform || game.platforms.includes(state.platform)) &&
      game.title.toLocaleLowerCase('uk').includes(query));
    if (state.sort === 'time') games.sort((a, b) => b.playtime - a.playtime || a.title.localeCompare(b.title, 'uk'));
    else if (state.sort === 'rating') games.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || a.title.localeCompare(b.title, 'uk'));
    else if (state.sort === 'status') games.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.title.localeCompare(b.title, 'uk'));
    else games.sort((a, b) => a.title.localeCompare(b.title, 'uk'));
    return games;
  }
  function renderNav() {
    $('library-status-nav').innerHTML = order.map(status => `<button type="button" data-status="${status}" class="${state.status === status ? 'active' : ''}"><span>${labels[status]}</span><b>${number(status === 'all' ? state.games.length : state.games.filter(game => game.status === status).length)}</b></button>`).join('');
    const platforms = [...new Set(state.games.flatMap(game => [game.platform, ...game.platforms]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'uk'));
    $('library-platform-nav').innerHTML = `<button type="button" data-platform="all" class="${state.platform === 'all' ? 'active' : ''}">Усі платформи</button>` + platforms.map(platform => `<button type="button" data-platform="${esc(platform)}" class="${state.platform === platform ? 'active' : ''}">${esc(platform)}</button>`).join('');
    const chips = $('library-mobile-statuses'), scrolled = chips.scrollLeft;
    chips.innerHTML = order.map(status => `<button type="button" data-status="${status}" class="${state.status === status ? 'active' : ''}" aria-pressed="${state.status === status}">${labels[status]} <b>${number(status === 'all' ? state.games.length : state.games.filter(game => game.status === status).length)}</b></button>`).join('');
    chips.scrollLeft = scrolled;
    const pick = $('library-mobile-platform');
    pick.innerHTML = '<option value="all">Усі платформи</option>' + platforms.map(platform => `<option value="${esc(platform)}">${esc(platform)}</option>`).join('');
    pick.value = state.platform;
  }
  function renderGames() {
    const games = filteredGames();
    $('library-count').textContent = `Показано ${number(games.length)} із ${number(state.games.length)}`;
    $('library-games').classList.toggle('list', state.layout === 'list');
    $('library-games').innerHTML = games.length ? games.map(game => {
      const index = state.games.indexOf(game);
      const rating = game.rating == null ? '—' : `${number(game.rating)} / 10`;
      return `<button class="library-card" type="button" data-game="${index}" aria-label="Деталі гри ${esc(game.title)}">${cover(game)}<h3>${esc(game.title)}</h3><div class="library-meta"><span>${esc(game.platform || 'Платформа не вказана')}<i> · ${sessionsText(game.sessions)}</i></span><strong>${rating}</strong></div><div class="library-bottom"><span>${labels[game.status]}</span><span>${hours(game.playtime)}</span></div></button>`;
    }).join('') : `<div class="library-empty">${state.games.length ? 'За цими фільтрами ігор немає. Спробуй інший пошук або статус.' : state.dashboard?.publicLibraryEnabled ? 'Бібліотека поки порожня.' : 'Власник ще не увімкнув публікацію бібліотеки в налаштуваннях PRGLauncher.'}</div>`;
    renderNav();
    renderNow();
  }
  // Phones: what is being played right now, above the whole library.
  function renderNow() {
    const playing = state.games.filter(game => game.status === 'Playing').sort((a, b) => b.playtime - a.playtime);
    const plain = state.status === 'all' && state.platform === 'all' && !$('library-search').value.trim();
    $('library-now').hidden = !plain || !playing.length;
    $('library-now-row').innerHTML = playing.map(game => `<button type="button" data-game="${state.games.indexOf(game)}" aria-label="Деталі гри ${esc(game.title)}">${cover(game)}<span>${esc(game.title)}</span><small>${hours(game.playtime)}</small></button>`).join('');
  }
  function renderSummary() {
    const metrics = [
      [state.games.length, 'ігор'], [state.games.filter(game => game.status === 'Completed').length, 'пройдено'],
      [state.games.filter(game => game.status === 'Playing').length, 'граю зараз'],
      [hours(state.games.reduce((sum, game) => sum + game.playtime, 0)), 'загальний час']
    ];
    $('library-overview').innerHTML = metrics.map(([value, label]) => `<div><strong>${esc(value)}</strong><span>${label}</span></div>`).join('');
    $('library-updated').textContent = state.dashboard?.updatedAt ? `${state.stale ? 'Збережена копія · оновлено' : 'Оновлено'} ${new Date(state.dashboard.updatedAt).toLocaleString('uk-UA', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Публічний гостьовий перегляд';
  }
  function reviewFor(game) {
    const reviews = Array.isArray(state.dashboard?.publicReviews) ? state.dashboard.publicReviews : [];
    return reviews.find(review => review?.gameId && review.gameId === game.gameId && typeof review.markdown === 'string' && review.markdown.trim() && review.markdown.length <= 3000);
  }
  function renderDetailOverview(game) {
    const ownMinutes = game.playtime / 60000, hltb = game.hltbMainMinutes;
    const yearly = Object.entries(state.dashboard?.yearly || {}).map(([year, item]) => {
      const match = (Array.isArray(item?.games) ? item.games : []).find(entry => entry?.gameId === game.gameId);
      return match ? { year, playtime: Number(match.playtime) || 0, sessions: Number(match.sessions) || 0 } : null;
    }).filter(Boolean).sort((a, b) => Number(b.year) - Number(a.year));
    $('library-detail-overview').innerHTML = `<div class="library-values"><div><small>Награно</small><strong>${hours(game.playtime)}</strong></div><div><small>Сесій</small><strong>${number(game.sessions)}</strong></div><div><small>Моя оцінка</small><strong>${game.rating == null ? '—' : `${number(game.rating)} / 10`}</strong></div></div><section><h3>Мій час і HLTB</h3><div class="library-compare"><span>Мій час</span><strong>${hours(game.playtime)}</strong></div><div class="library-compare"><span>HLTB · сюжет</span><strong>${hltb ? hours(hltb * 60000) : 'Немає даних'}</strong></div><p class="library-private-note">HLTB — орієнтир проходження, не ціль для таймера.</p></section><section><h3>Активність за роками</h3>${yearly.length ? yearly.map(item => `<div class="library-year-row"><span>${esc(item.year)} · ${sessionsText(item.sessions)}</span><strong>${hours(item.playtime)}</strong></div>`).join('') : '<p class="library-private-note">Ігрових сесій поки немає.</p>'}</section><section><h3>Платформи</h3><p>${esc([...new Set([game.platform, ...game.platforms].filter(Boolean))].join(' · ') || 'Не вказано')}</p></section>`;
  }
  function detailTab(tab) {
    const review = tab === 'review';
    $('library-detail-overview').hidden = review;
    $('library-detail-review').hidden = !review;
    for (const [id, active] of [['library-tab-overview', !review], ['library-tab-review', review]]) {
      $(id).classList.toggle('active', active); $(id).setAttribute('aria-selected', String(active));
    }
  }
  const gameHash = () => { try { return decodeURIComponent(/^#game=(.+)$/.exec(location.hash)?.[1] || ''); } catch { return ''; } };
  // An open game is a history entry, so the phone's Back button closes it and
  // a #game=<id> link opens it.
  function openDetail(index, trigger, { push = true, refresh = false } = {}) {
    const game = state.games[index]; if (!game) return;
    state.selected = game.gameId || null; state.selectedIndex = index; state.trigger = trigger;
    if (push && game.gameId && gameHash() !== game.gameId) try { history.pushState({ prgGame: game.gameId }, '', `#game=${encodeURIComponent(game.gameId)}`); } catch {}
    $('library-detail-art').innerHTML = cover(game, 'library-detail-cover');
    $('library-detail-title').textContent = game.title;
    $('library-detail-sub').textContent = `${game.platform || 'Платформа не вказана'} · ${labels[game.status]}`;
    renderDetailOverview(game);
    const review = reviewFor(game); $('library-tab-review').hidden = !review;
    $('library-detail-review').innerHTML = review ? global.PRGReviewMarkdown.render(review.markdown) : '';
    if (refresh) { if (!review && !$('library-detail-review').hidden) detailTab('overview'); return; }
    detailTab('overview'); $('library-detail').hidden = false; document.body.style.overflow = 'hidden';
    document.querySelector('.library-detail-panel').scrollTop = 0; $('library-close').focus({ preventScroll: true });
  }
  function hideDetail() { $('library-detail').hidden = true; document.body.style.overflow = ''; state.trigger?.focus?.({ preventScroll: true }); state.trigger = null; state.selected = null; state.selectedIndex = null; }
  function closeDetail() {
    hideDetail();
    try {
      if (history.state?.prgGame) history.back();
      else if (gameHash()) history.replaceState(null, '', location.pathname + location.search);
    } catch {}
  }
  function syncHash() {
    const id = gameHash();
    if (!id) { if (!$('library-detail').hidden) hideDetail(); return; }
    const index = state.games.findIndex(game => game.gameId === id);
    if (index >= 0 && ($('library-detail').hidden || state.selected !== id)) openDetail(index, null, { push: false });
  }
  function toast(text) { const node = $('prg-toast'); node.textContent = text; node.hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(() => { node.hidden = true; }, 2600); }
  function shareUrl(hash = '') {
    const u = new URLSearchParams(location.search).get('u');
    return `${location.origin}/${u && u !== OWNER ? `?u=${encodeURIComponent(u)}` : ''}${hash}`;
  }
  async function share(title, hash = '') {
    const url = shareUrl(hash);
    try { if (navigator.share) { await navigator.share({ title, url }); return; } } catch (error) { if (error?.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); toast('Посилання скопійовано'); } catch { toast(url); }
  }
  function setLayout(layout) {
    state.layout = layout; renderGames();
    document.querySelectorAll('#library [data-layout]').forEach(button => { const active = button.dataset.layout === layout; button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active)); });
    $('library-mobile-layout').textContent = layout === 'grid' ? 'Список' : 'Сітка';
  }
  function wire() {
    if (wired) return; wired = true;
    $('library-search').addEventListener('input', renderGames);
    for (const id of ['library-sort', 'library-mobile-sort']) $(id).addEventListener('change', event => { state.sort = event.target.value; $('library-sort').value = $('library-mobile-sort').value = state.sort; renderGames(); });
    $('library-mobile-platform').addEventListener('change', event => { state.platform = event.target.value; renderGames(); });
    for (const id of ['library-status-nav', 'library-platform-nav', 'library-mobile-statuses']) $(id).addEventListener('click', event => {
      const button = event.target.closest('button'); if (!button) return;
      if (button.dataset.status) state.status = button.dataset.status;
      if (button.dataset.platform) state.platform = button.dataset.platform;
      renderGames();
    });
    for (const id of ['library-games', 'library-now-row']) $(id).addEventListener('click', event => { const button = event.target.closest('[data-game]'); if (button) openDetail(Number(button.dataset.game), button); });
    document.addEventListener('error', event => { const image = event.target; if (image?.dataset?.full) { image.src = image.dataset.full; delete image.dataset.full; } }, true);
    // Friends choose what the owner plays next.
    $('library-random').addEventListener('click', event => {
      const pool = state.games.map((game, index) => ({ game, index })).filter(({ game, index }) => game.status === 'Backlog' && index !== state.lastRandom && (state.platform === 'all' || game.platform === state.platform || game.platforms.includes(state.platform)));
      if (!pool.length) { toast('У беклозі немає ігор для цього вибору'); return; }
      state.lastRandom = pool[Math.floor(Math.random() * pool.length)].index;
      openDetail(state.lastRandom, event.currentTarget);
    });
    $('library-share-game').addEventListener('click', () => { const game = state.games[state.selectedIndex]; if (game) share(game.title, game.gameId ? `#game=${encodeURIComponent(game.gameId)}` : ''); });
    global.addEventListener('popstate', syncHash);
    global.addEventListener('hashchange', syncHash);
    $('library').addEventListener('click', event => { const button = event.target.closest('[data-layout]'); if (button) setLayout(button.dataset.layout); });
    $('library-mobile-layout').addEventListener('click', () => setLayout(state.layout === 'grid' ? 'list' : 'grid'));
    $('library-close').addEventListener('click', closeDetail);
    $('library-detail').addEventListener('click', event => { if (event.target === $('library-detail')) closeDetail(); });
    $('library-tab-overview').addEventListener('click', () => detailTab('overview'));
    $('library-tab-review').addEventListener('click', () => detailTab('review'));
    document.addEventListener('keydown', event => { if ($('library-detail').hidden) return; if (event.key === 'Escape') closeDetail(); if (event.key === 'Tab') { const controls = [...$('library-detail').querySelectorAll('button:not([hidden]),a:not([hidden])')]; const first = controls[0], last = controls.at(-1); if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } } });
  }
  function render(dashboard, { stale = false } = {}) {
    state.dashboard = dashboard || null; state.stale = stale;
    state.games = dashboard?.publicLibraryEnabled === true && Array.isArray(dashboard.publicLibrary) ? dashboard.publicLibrary.map(normalizedGame).filter(Boolean) : [];
    wire(); renderSummary(); renderGames();
    if (!$('library-detail').hidden) {
      const index = state.games.findIndex((game, i) => (state.selected ? game.gameId === state.selected : i === state.selectedIndex));
      if (index >= 0) openDetail(index, state.trigger, { push: false, refresh: true }); else closeDetail();
    } else syncHash();
  }
  // The last published snapshot, kept so the installed app opens at once and
  // works offline. It is the same public document, and it is dropped when the
  // owner withdraws it.
  const OWNER = 'Qf6BCLccnvfJv5JEjROoxYlwhSv1';
  const profileId = () => { const params = new URLSearchParams(location.search); return params.get('u')||decodeURIComponent(location.pathname.match(/^\/u\/([^/]+)\/?$/)?.[1]||'')||OWNER; };
  const cacheKey = () => `prg-guest-v1:${profileId()}`;
  function remember(dashboard) { try { localStorage.setItem(cacheKey(), JSON.stringify(dashboard)); } catch {} }
  function recall() { try { const saved = JSON.parse(localStorage.getItem(cacheKey()) || 'null'); return saved && typeof saved === 'object' ? saved : null; } catch { return null; } }
  function forget() { try { localStorage.removeItem(cacheKey()); } catch {} }
  function boot() {
    const params = new URLSearchParams(location.search);
    const shareBox = $('prg-share'), closeShare = () => { shareBox.hidden = true; $('tab-share').focus({ preventScroll: true }); };
    $('tab-share').addEventListener('click', () => { const url = shareUrl(); $('prg-share-code').replaceChildren(global.PRGQr.svg(url, 'QR-код бібліотеки')); $('prg-share-link').textContent = url; shareBox.hidden = false; $('prg-share-send').focus({ preventScroll: true }); });
    $('prg-share-send').addEventListener('click', () => share('Моя бібліотека ігор'));
    $('prg-share-close').addEventListener('click', closeShare);
    shareBox.addEventListener('click', event => { if (event.target === shareBox) closeShare(); });
    document.addEventListener('keydown', event => { if (!shareBox.hidden && event.key === 'Escape') closeShare(); });
    if (params.get('view') !== 'recap' && !params.has('year')) { const saved = recall(); if (saved) render(saved, { stale: true }); }
    if ('serviceWorker' in navigator && global.isSecureContext && !location.pathname.startsWith('/u/')) navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  function fail() { state.dashboard = null; state.games = []; if (!$('library-detail').hidden) closeDetail(); wire(); $('library-overview').innerHTML = ''; $('library-count').textContent = ''; renderNow(); $('library-games').innerHTML = '<div class="library-empty">Бібліотека зараз недоступна. Перевір посилання або спробуй пізніше.</div>'; $('library-updated').textContent = 'Немає доступного публічного знімка'; }
  global.PRGLibrary = { render, fail, normalizedGame, profileId, remember, recall, forget, boot, toast };
})(window);
