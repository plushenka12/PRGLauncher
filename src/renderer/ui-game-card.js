// Game-card view factory. It receives behavior callbacks from the renderer so
// this module owns DOM composition only, not application state or persistence.
(function exposeGameCardUi(global) {
  function createGameCard(game, options) {
    const {
      activeGameId, activeStart, coverEl, createStatusButton, fmtTime,
      fmtHours, sessionCountText, translate, isGuest, stopTimer,
      launchAndTrack, openDetail, openMenu
    } = options;
    const isActive = activeGameId === game.id;
    const card = document.createElement('div');
    card.className = `game-card${isActive ? ' is-playing' : ''}`;
    card.dataset.id = game.id;
    card.tabIndex = 0;
    card.setAttribute('role', 'article');
    card.setAttribute('aria-label', game.title || 'Game');
    card.addEventListener('click', () => openDetail(game.id, card));
    card.addEventListener('keydown', event => {
      if ((event.key === 'Enter' || event.key === ' ') && event.target === card) {
        event.preventDefault();
        openDetail(game.id, card);
      }
    });

    const coverDiv = document.createElement('div');
    coverDiv.className = 'card-cover';
    coverDiv.appendChild(coverEl(game));
    coverDiv.appendChild(createStatusButton(game));
    if (game.rating) {
      const rating = document.createElement('span');
      rating.className = 'card-rating';
      rating.textContent = '★ ' + game.rating;
      rating.setAttribute('aria-label', game.rating + '/10');
      coverDiv.appendChild(rating);
    }
    card.appendChild(coverDiv);

    // Title and play time lie over the art; they move up for the buttons.
    const info = document.createElement('div');
    info.className = 'card-info';
    const title = document.createElement('div');
    title.className = 'card-title';
    title.textContent = game.title;
    const meta = document.createElement('div');
    meta.className = 'card-meta';
    if (isActive) {
      const timer = document.createElement('span');
      timer.className = 'card-timer-badge';
      timer.textContent = fmtTime(Date.now() - activeStart);
      meta.append(`● ${translate('Зараз')} · `, timer);
    } else {
      const sessions = (game.sessions || []).length;
      meta.textContent = [
        game.playtime > 0 ? fmtHours(game.playtime) : '',
        sessions ? sessionCountText(sessions) : '',
        game.playtime > 0 || sessions ? '' : translate('Ще не грав'),
        game.platform && game.platform !== 'PC' ? game.platform : ''
      ].filter(Boolean).join(' · ');
    }
    meta.title = [meta.textContent, translate('Платформа гри: ') + (game.platform || 'PC')].join('\n');
    info.append(title, meta);
    card.appendChild(info);

    const actions = document.createElement('div');
    actions.className = 'card-actions';
    const primary = document.createElement('button');
    primary.type = 'button';
    primary.className = `card-btn ${isActive ? 'card-btn-pause' : 'card-btn-play'}`;
    primary.textContent = translate(isActive ? 'Пауза' : game.steamAppId || game.localExecutable ? 'Грати' : 'Таймер');
    primary.setAttribute('aria-label', translate(isActive ? 'Пауза' : game.steamAppId || game.localExecutable ? 'Грати' : 'Запустити таймер') + ': ' + game.title);
    primary.onclick = event => {
      event.stopPropagation();
      if (isActive) stopTimer(false);
      else if (!isGuest()) launchAndTrack(game.id);
    };
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'card-btn card-btn-more';
    more.setAttribute('aria-label', translate('Меню гри') + ': ' + game.title);
    more.setAttribute('aria-haspopup', 'menu');
    more.onclick = event => {
      event.stopPropagation();
      const box = more.getBoundingClientRect();
      if (!isGuest()) openMenu(game.id, box.left, box.bottom + 6, more);
    };
    actions.append(primary, more);
    card.appendChild(actions);
    return card;
  }

  global.createRendererUiTools = () => ({ createGameCard });
})(window);
