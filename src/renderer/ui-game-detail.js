// Game-detail view adapter. It updates the existing modal through callbacks
// supplied by the renderer and keeps detail DOM composition out of app state.
(function exposeGameDetailUi(global) {
  const LOG_ROWS = 5;

  // Play time per calendar day for the days up to the latest session.
  function dailyPlay(sessions, days = 30) {
    const valid = (sessions || []).filter(session => Number(session.start || session.end) > 0 && Number(session.dur) > 0);
    if (!valid.length) return [];
    const dayOf = value => { const date = new Date(value); date.setHours(0, 0, 0, 0); return date; };
    const totals = new Map();
    let latest = 0;
    for (const session of valid) {
      const day = dayOf(session.start || session.end).getTime();
      totals.set(day, (totals.get(day) || 0) + session.dur);
      latest = Math.max(latest, day);
    }
    return Array.from({ length: days }, (_, index) => {
      const date = new Date(latest);
      date.setDate(date.getDate() - (days - 1 - index));
      return { at: date.getTime(), dur: totals.get(date.getTime()) || 0 };
    });
  }

  // The numbers, the day chart and the latest sessions: also refreshed when a
  // session starts or ends while the window is open.
  function renderGameStats(game, options) {
    const { activeGameId, activeStart, fmtDuration, fmtTime, fmtDate, fmtDateTime, translate } = options;
    const elapsed = activeGameId === game.id ? Date.now() - activeStart : 0;
    const total = (game.playtime || 0) + elapsed;
    const sessions = [...(game.sessions || [])].sort((a, b) => (b.start || b.end || 0) - (a.start || a.end || 0));
    const average = sessions.length ? sessions.reduce((sum, session) => sum + (session.dur || 0), 0) / sessions.length : 0;
    const playtime = document.getElementById('d-playtime');
    playtime.textContent = total ? fmtDuration(total) : '—';
    playtime.title = fmtTime(total);
    document.getElementById('d-sessions').textContent = sessions.length;
    document.getElementById('d-avg').textContent = average ? fmtDuration(average) : '—';
    document.getElementById('d-last').textContent = fmtDate(game.lastPlayed);

    const days = dailyPlay(sessions), top = Math.max(1, ...days.map(day => day.dur));
    const chart = document.getElementById('d-days');
    chart.hidden = days.filter(day => day.dur).length < 2;
    const bars = document.createElement('div');
    bars.className = 'session-bars';
    bars.setAttribute('aria-hidden', 'true');
    bars.append(...days.map(day => {
      const bar = document.createElement('i');
      const fill = document.createElement('b');
      fill.style.height = day.dur ? `${Math.max(6, day.dur / top * 100)}%` : '2px';
      bar.classList.toggle('empty', !day.dur);
      bar.title = `${fmtDate(day.at)} · ${day.dur ? fmtDuration(day.dur) : '—'}`;
      bar.append(fill);
      return bar;
    }));
    const axis = document.createElement('div');
    axis.className = 'session-axis';
    if (days.length) axis.append(...[days[0], days[days.length - 1]].map(day => { const label = document.createElement('span'); label.textContent = fmtDate(day.at); return label; }));
    chart.replaceChildren(bars, axis);

    const row = (className, date, duration) => {
      const node = document.createElement('div');
      node.className = className;
      const when = document.createElement('span'), time = document.createElement('span');
      when.className = 'session-date'; when.textContent = date;
      time.className = 'session-dur'; time.textContent = duration;
      node.append(when, time);
      return node;
    };
    document.getElementById('d-log').replaceChildren(...sessions.length
      ? sessions.slice(0, LOG_ROWS).map(session => row('session-row', fmtDateTime(session.start || session.end), fmtTime(session.dur || 0)))
      : [row('session-row', translate('No sessions yet'), '')]);
  }

  function renderGameDetail(game, options) {
    const {
      createStatusButton,
      renderGameSources, setRatingUI, renderHltbPanel, renderGameHistory,
      bannerImage = game.cover, keepNotes = false
    } = options;
    const banner = document.getElementById('d-cover-banner');
    [...banner.children].forEach(element => {
      if (!['detail-cover-overlay', 'detail-cover-info', 'detail-cover-actions'].some(name => element.classList.contains(name))) element.remove();
    });
    const addFallback = () => {
      const fallback = document.createElement('div');
      fallback.className = 'detail-cover-banner-fallback';
      fallback.textContent = game.title.slice(0, 2).toUpperCase();
      banner.insertBefore(fallback, banner.firstChild);
    };
    // Wide Steam hero art when Steam has it, else the library cover.
    if (bannerImage) {
      const image = document.createElement('img');
      image.src = bannerImage;
      image.alt = game.title;
      image.onerror = () => {
        if (bannerImage !== game.cover && game.cover) { image.onerror = () => { image.remove(); addFallback(); }; image.src = game.cover; return; }
        image.remove(); addFallback();
      };
      banner.insertBefore(image, banner.firstChild);
    } else addFallback();

    document.getElementById('d-title').textContent = game.title;
    document.getElementById('d-title').title = game.title;
    document.getElementById('d-badge').replaceChildren(createStatusButton(game, true));
    document.getElementById('d-platform').textContent = [game.platform, (game.genres || []).slice(0, 3).join(', ')].filter(Boolean).join(' · ');
    renderGameSources(game);
    setRatingUI(game.rating || 0);
    if (!keepNotes) document.getElementById('d-notes-input').value = game.notes || '';
    renderGameStats(game, options);
    renderHltbPanel(game);
    renderGameHistory(game);
  }

  // The card's art flies into the window's banner, and back when it closes.
  // Returns false when there is nothing to fly: no art, the card is off the
  // screen, or the system asks for less motion.
  function flyCover(card, banner, { reverse = false } = {}) {
    document.querySelector('.cover-flight')?.remove();
    const image = card?.querySelector('img');
    if (!banner || !image?.complete || !image.naturalWidth || global.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    const small = card.getBoundingClientRect(), large = banner.getBoundingClientRect ? banner.getBoundingClientRect() : banner;
    if (!small.width || !large.width || small.bottom <= 0 || small.top >= global.innerHeight) return false;
    const ghost = document.createElement('div');
    ghost.className = 'cover-flight';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.width = '100px';
    const picture = document.createElement('img');
    picture.src = image.currentSrc || image.src;
    picture.alt = '';
    ghost.append(picture);
    document.body.append(ghost);
    // The interface scale is a page zoom: how many screen pixels one CSS pixel is.
    const scale = ghost.getBoundingClientRect().width / 100 || 1;
    const frame = (box, radius) => ({ left: `${box.left / scale}px`, top: `${box.top / scale}px`, width: `${box.width / scale}px`, height: `${box.height / scale}px`, borderRadius: radius });
    const frames = [frame(small, '12px'), frame(large, '16px 16px 0 0')];
    if (reverse) frames.reverse();
    const duration = reverse ? 300 : 360;
    const flight = ghost.animate([{ ...frames[0], opacity: 1, easing: 'cubic-bezier(.22,1,.36,1)' }, { ...frames[1], opacity: 1, offset: 0.7 }, { ...frames[1], opacity: 0 }],
      { duration, fill: 'both' });
    // The banner's own art waits under the flying one, so it is never seen twice.
    if (!reverse) banner.querySelector('img')?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.65 }, { opacity: 1, offset: 0.7 }, { opacity: 1 }], { duration });
    flight.onfinish = flight.oncancel = () => ghost.remove();
    return true;
  }

  function scrollWheel(event, overlay) {
    if (overlay.classList.contains('hidden')) return;
    const body = overlay.querySelector('.detail-body');
    const canScroll = element => element && element.scrollHeight > element.clientHeight + 1;
    const target = canScroll(body) ? body : canScroll(overlay) ? overlay : null;
    if (!target) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? target.clientHeight : 1;
    const delta = event.deltaY * unit;
    if (!Number.isFinite(delta) || delta === 0) return;
    event.preventDefault();
    target.scrollTop = Math.max(0, Math.min(target.scrollTop + delta, target.scrollHeight - target.clientHeight));
  }

  function createFocusController() {
    let returnFocusTo = null;
    function open(overlay) {
      if (overlay.classList.contains('hidden') && !returnFocusTo) returnFocusTo = document.activeElement;
      overlay.classList.remove('hidden');
      overlay.querySelector('.detail-modal-inner')?.focus({ preventScroll: true });
    }
    function close(overlay, restoreFocus = true) {
      overlay.classList.add('hidden');
      if (!restoreFocus) return;
      const target = returnFocusTo?.isConnected ? returnFocusTo
        : document.querySelector('#game-grid .game-card, #add-game-btn');
      returnFocusTo = null;
      target?.focus({ preventScroll: true });
    }
    function onKeydown(event, overlay) {
      if (event.key !== 'Tab' || overlay.classList.contains('hidden')) return;
      const dialog = overlay.querySelector('.detail-modal-inner');
      const controls = [...overlay.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')]
        .filter(node => !node.disabled && node.getClientRects().length);
      if (!controls.length) { event.preventDefault(); dialog?.focus(); return; }
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) {
        event.preventDefault(); first.focus();
      }
    }
    return { open, close, onKeydown };
  }

  global.createGameDetailUi = () => ({ renderGameDetail, renderGameStats, dailyPlay, flyCover, scrollWheel, createFocusController });
})(window);
