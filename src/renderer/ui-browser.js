// The launcher's Browser page. Main owns the tabs and draws each page as a
// view over #browser-viewport; this file draws everything around it and
// tells main where that area is. The view sits above all HTML, so it is
// hidden whenever a dialog opens or the page is left.
(function exposeBrowserUi(global) {
  global.BROWSER_COPY = [
    ['Браузер', 'Browser'], ['Нова вкладка', 'New tab'], ['Нова вкладка (Ctrl+T)', 'New tab (Ctrl+T)'], ['Вкладки браузера', 'Browser tabs'],
    ['Назад', 'Back'], ['Вперед', 'Forward'], ['Оновити', 'Reload'], ['Зупинити', 'Stop'], ['Адреса або пошук', 'Address or search'],
    ['Додати в закладки (Ctrl+D)', 'Bookmark (Ctrl+D)'], ['Змінити закладку', 'Edit bookmark'], ['Картинка в картинці', 'Picture in picture'],
    ['Меню браузера', 'Browser menu'],
    ['VPN вимкнено', 'VPN is off'], ['VPN: Франція', 'VPN: France'], ['VPN підключається…', 'VPN is connecting…'], ['VPN не працює', 'VPN is not working'],
    ['Сайти, що відкриваються у вікні Chrome, ідуть без VPN.', 'Sites that open in a Chrome window do not use the VPN.'],
    ['Сторінки не відкриваються, щоб не показати твою адресу.', 'Pages stay closed so your address is not shown.'],
    ['Увійди в PRG Account і натисни VPN ще раз.', 'Sign in to PRG Account and press VPN again.'],
    ['У Windows немає клієнта OpenSSH. Додай його в «Додаткові компоненти».', 'Windows has no OpenSSH client. Add it in Optional features.'],
    ['Сервер не схожий на твій, тому з’єднання зупинено.', 'The server does not look like yours, so the connection was stopped.'],
    ['Натисни VPN, щоб спробувати ще раз або вимкнути його.', 'Press VPN to try again or turn it off.'],
    ['Спробувати ще раз', 'Try again'], ['Вимкнути VPN', 'Turn VPN off'],
    ['Блокування реклами', 'Ad blocking'], ['Пошук на сторінці', 'Find on page'],
    ['Наступний збіг', 'Next match'], ['Попередній збіг', 'Previous match'], ['Закрити пошук', 'Close find'], ['Закладки', 'Bookmarks'],
    ['Тут з’являться закладки. Натисни ☆ в адресному рядку, щоб додати сторінку.', 'Bookmarks show up here. Press ☆ in the address bar to add a page.'],
    ['Закладки ігор', 'Game bookmarks'], ['Відкрити', 'Open'], ['Відкрити в новій вкладці', 'Open in new tab'], ['Змінити', 'Edit'], ['Видалити', 'Delete'],
    ['Закладка', 'Bookmark'], ['Назва', 'Name'], ['Адреса', 'Address'], ['Гра', 'Game'], ['Без гри', 'No game'], ['Зберегти', 'Save'], ['Скасувати', 'Cancel'],
    ['Закладки гри показуються першими, поки вона запущена.', 'A game’s bookmarks come first while it is running.'],
    ['Адреса має починатися з http:// або https://', 'The address must start with http:// or https://'],
    ['Введи адресу або запит в адресний рядок угорі.', 'Type an address or a search in the bar above.'],
    ['Не вдалося відкрити сторінку:', 'Could not open the page:'], ['Сторінка не відповідає.', 'The page stopped responding.'],
    ['Відпусти, щоб відкрити вкладку в окремому вікні', 'Release to open the tab in a separate window'],
    ['Окремі вікна', 'Separate windows'], ['Показати вікно', 'Show the window'],
    ['Реклама блокується', 'Ads are blocked'], ['Заблоковано', 'Blocked'], ['Не блокувати рекламу на цьому сайті', 'Allow ads on this site'],
    ['Блокувати рекламу на цьому сайті', 'Block ads on this site'], ['Вимкнути блокування реклами', 'Turn ad blocking off'],
    ['Увімкнути блокування реклами', 'Turn ad blocking on'], ['Блокування реклами вимкнено', 'Ad blocking is off'],
    ['Реклама на цьому сайті не блокується', 'Ads are not blocked on this site'], ['Списки фільтрів ще завантажуються', 'Filter lists are still loading'],
    ['Відновити закриту вкладку', 'Reopen closed tab'], ['Перенести вкладку в окреме вікно', 'Move the tab to a separate window'],
    ['Відкрити в системному браузері', 'Open in system browser'],
    ['Відкрити у вікні {browser}', 'Open in a {browser} window'],
    ['Завжди відкривати цей сайт у {browser}', 'Always open this site in {browser}'],
    ['Відкривати цей сайт у лаунчері', 'Open this site in the launcher'], ['Копіювати адресу сторінки', 'Copy page address'],
    ['Збільшити', 'Zoom in'], ['Зменшити', 'Zoom out'], ['Масштаб 100%', 'Zoom 100%'], ['Масштаб', 'Zoom'],
    ['Вийти з усіх сайтів і очистити дані браузера', 'Sign out of all sites and clear browser data'],
    ['Вийти з усіх сайтів у вбудованому браузері? Cookies, входи й кеш сайтів буде видалено. Закладки залишаться.', 'Sign out of all sites in the built-in browser? Cookies, sign-ins and the site cache will be removed. Bookmarks stay.'],
    ['Вимкнути звук', 'Mute'], ['Увімкнути звук', 'Unmute'], ['Закрити вкладку', 'Close tab'], ['Ігри', 'Games'],
  ];

  function createBrowserUi({ api, t, getLanguage, getUser, getDb, fb, profileStorage, getGames, getRunningGame, isDialogOpen, setMainPage, now = () => Date.now() }) {
    const bookmarks = global.PRGBookmarks;
    const $ = id => document.getElementById(id);
    const page = $('page-browser');
    if (!page) return null;
    const tabsEl = $('browser-tabs'), viewport = $('browser-viewport'), address = $('browser-address');
    let state = { tabs: [], activeId: null, separate: [], adblock: { enabled: true, ready: false }, vpn: { enabled: false, status: 'off', error: '', country: '' }, canReopen: false, fullscreen: false };
    let started = false, editing = false, drag = null, lastReport = '', reportQueued = false, wasActive = false;
    let list = [], unsubscribe = null, pushTimer = null, pushing = false, syncUid = null;
    let findOpen = false, editingBookmark = null;

    const active = () => state.tabs.find(tab => tab.id === state.activeId) || null;
    const pageActive = () => page.classList.contains('active');

    // ── Where the page goes ────────────────────────────────────────────
    function viewRect() {
      if (!pageActive() || document.hidden || isDialogOpen() || drag?.detaching) return null;
      const box = viewport.getBoundingClientRect();
      return box.width > 0 && box.height > 0 ? { x: box.left, y: box.top, width: box.width, height: box.height } : null;
    }
    function dropZone() {
      const target = pageActive() ? tabsEl : document.querySelector('.main-tabs');
      const box = target?.getBoundingClientRect();
      return box ? { x: box.left, y: box.top, width: box.width, height: box.height } : null;
    }
    // Nothing reaches main before the page is first opened, so the browser
    // (its session, tabs and filter lists) never starts with the launcher.
    function report(reason = '') {
      if (!started || !api?.browserSetViewport) return;
      const rect = viewRect(), zone = dropZone();
      const key = JSON.stringify([rect, zone]);
      if (key === lastReport && !reason) return;
      lastReport = key;
      api.browserSetViewport({ rect, zone, reason });
    }
    function queueReport() {
      if (reportQueued) return;
      reportQueued = true;
      requestAnimationFrame(() => { reportQueued = false; report(); });
    }

    function pageChanged() {
      const isActive = pageActive();
      if (isActive === wasActive) return;
      wasActive = isActive;
      document.body.classList.toggle('browser-mode', isActive);
      if (isActive) {
        start();
        api?.browserSetLanguage?.(getLanguage());
        renderBookmarks();
        requestAnimationFrame(() => report());
      } else {
        closeFind();
        report('leave');
      }
    }

    function start() {
      if (started || !api?.browserGetState) return;
      started = true;
      api.browserGetState().then(apply).catch(error => console.warn('[Browser] State unavailable', error));
    }

    // ── Rendering ──────────────────────────────────────────────────────
    function hostOf(url) {
      try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
    }
    // The letter shown without a favicon: the site's name, or the title for
    // an address like 192.168.1.20 where the host starts with a digit.
    function letterOf(url, title = '') {
      const host = hostOf(url);
      const source = /^[\d[]/.test(host) || !host ? String(title || host) : host;
      return (source.trim().charAt(0) || '•').toUpperCase();
    }
    function icon(tab, className = 'browser-favicon') {
      if (tab.favicon) {
        const img = document.createElement('img');
        img.className = className; img.alt = ''; img.src = tab.favicon; img.draggable = false;
        return img;
      }
      const letter = document.createElement('span');
      letter.className = 'browser-letter'; letter.setAttribute('aria-hidden', 'true');
      letter.textContent = letterOf(tab.url, tab.title);
      return letter;
    }

    function apply(next) {
      if (!next || !Array.isArray(next.tabs)) return;
      state = next;
      if (!drag) renderTabs();
      renderToolbar();
      renderFind();
      renderStatus();
      renderStart();
      queueReport();
    }

    function renderTabs() {
      const fragment = document.createDocumentFragment();
      for (const tab of state.tabs) {
        const item = document.createElement('div');
        item.className = 'browser-tab' + (tab.id === state.activeId ? ' active' : '') + (tab.loading ? ' loading' : '');
        item.setAttribute('role', 'tab');
        item.setAttribute('aria-selected', String(tab.id === state.activeId));
        item.tabIndex = tab.id === state.activeId ? 0 : -1;
        item.dataset.tabId = tab.id;
        const title = tab.title || hostOf(tab.url) || t('Нова вкладка');
        item.title = title;
        item.append(icon(tab));
        const label = document.createElement('span');
        label.className = 'browser-tab-title'; label.textContent = title;
        item.append(label);
        if (tab.audible || tab.muted) {
          const sound = document.createElement('button');
          sound.type = 'button'; sound.className = 'browser-tab-sound'; sound.textContent = tab.muted ? '🔇' : '🔊';
          sound.setAttribute('aria-label', t(tab.muted ? 'Увімкнути звук' : 'Вимкнути звук'));
          sound.dataset.action = 'mute';
          item.append(sound);
        }
        const close = document.createElement('button');
        close.type = 'button'; close.className = 'browser-tab-close'; close.textContent = '✕';
        close.setAttribute('aria-label', t('Закрити вкладку')); close.dataset.action = 'close';
        item.append(close);
        fragment.append(item);
      }
      tabsEl.querySelectorAll('.browser-tab').forEach(node => node.remove());
      tabsEl.insertBefore(fragment, $('browser-newtab'));
      const separate = $('browser-separate');
      separate.replaceChildren();
      separate.hidden = !state.separate?.length;
      for (const tab of state.separate || []) {
        const chip = document.createElement('button');
        chip.type = 'button'; chip.className = 'browser-separate-chip'; chip.dataset.windowId = tab.id;
        chip.title = t('Показати вікно'); chip.textContent = '⧉ ' + (tab.title || hostOf(tab.url) || t('Нова вкладка'));
        separate.append(chip);
      }
    }

    function renderToolbar() {
      const tab = active();
      $('browser-back').disabled = !tab?.canBack;
      $('browser-forward').disabled = !tab?.canForward;
      const reload = $('browser-reload');
      reload.textContent = tab?.loading ? '✕' : '⟳';
      reload.setAttribute('aria-label', t(tab?.loading ? 'Зупинити' : 'Оновити'));
      reload.title = reload.getAttribute('aria-label');
      reload.disabled = !tab;
      if (!editing) address.value = tab?.url || '';
      const zoom = $('browser-zoom');
      zoom.hidden = !tab || tab.zoom === 100;
      zoom.textContent = (tab?.zoom || 100) + '%';
      const saved = tab?.url ? bookmarks.findByUrl(list, tab.url) : null;
      const star = $('browser-star');
      star.textContent = saved ? '★' : '☆';
      star.classList.toggle('active', Boolean(saved));
      star.disabled = !tab?.url;
      star.title = t(saved ? 'Змінити закладку' : 'Додати в закладки (Ctrl+D)');
      star.setAttribute('aria-label', star.title);
      const shield = $('browser-shield');
      const filtered = Boolean(tab?.adFiltered);
      shield.classList.toggle('active', filtered);
      shield.classList.toggle('off', !state.adblock.enabled || Boolean(tab?.adAllowed));
      shield.textContent = filtered && tab.blocked ? `🛡 ${tab.blocked > 999 ? '999+' : tab.blocked}` : '🛡';
      shield.title = !state.adblock.enabled ? t('Блокування реклами вимкнено')
        : tab?.adAllowed ? t('Реклама на цьому сайті не блокується')
          : !state.adblock.ready ? t('Списки фільтрів ще завантажуються')
            : `${t('Реклама блокується')}${tab?.blocked ? ` · ${t('Заблоковано')}: ${tab.blocked}` : ''}`;
      shield.setAttribute('aria-label', shield.title);
      $('browser-pip').disabled = !tab?.url;
      const vpn = state.vpn || { status: 'off' }, button = $('browser-vpn');
      for (const name of ['on', 'connecting', 'error']) button.classList.toggle(name, vpn.status === name);
      button.textContent = vpn.status === 'on' ? `VPN ${vpn.country}` : vpn.status === 'connecting' ? 'VPN…' : vpn.status === 'error' ? 'VPN !' : 'VPN';
      button.setAttribute('aria-pressed', String(Boolean(vpn.enabled)));
      const title = t(vpn.status === 'on' ? 'VPN: Франція' : vpn.status === 'connecting' ? 'VPN підключається…' : vpn.status === 'error' ? 'VPN не працює' : 'VPN вимкнено');
      button.title = vpn.status === 'on' ? `${title}\n${t('Сайти, що відкриваються у вікні Chrome, ідуть без VPN.')}` : title;
      button.setAttribute('aria-label', title);
    }

    // Why there are no pages while the VPN is wanted but not there.
    function vpnMessage() {
      const vpn = state.vpn;
      if (!vpn?.enabled || vpn.status === 'on') return '';
      if (vpn.status === 'connecting') return `${t('VPN підключається…')} ${t('Сторінки не відкриваються, щоб не показати твою адресу.')}`;
      return `${t('VPN не працює')}. ${t({
        login: 'Увійди в PRG Account і натисни VPN ще раз.', 'no-ssh': 'У Windows немає клієнта OpenSSH. Додай його в «Додаткові компоненти».',
        server: 'Сервер не схожий на твій, тому з’єднання зупинено.',
      }[vpn.error] || 'Натисни VPN, щоб спробувати ще раз або вимкнути його.')}`;
    }

    // One click turns it on or off; after a failure it asks which.
    async function vpnClick() {
      const vpn = state.vpn;
      if (vpn?.enabled) {
        const choice = vpn.status === 'error' ? await api.browserChoose([{ id: 'retry', label: t('Спробувати ще раз') }, { id: 'off', label: t('Вимкнути VPN') }]) : 'off';
        if (choice === 'off') return api.browserSetVpn(false);
        if (choice !== 'retry') return;
      }
      // Only this PC's first connection needs the sign-in.
      let token = '';
      try { token = await getUser()?.getIdToken?.() || ''; } catch { /* offline: a known PC connects without it */ }
      return api.browserSetVpn(true, token);
    }

    function renderStatus() {
      const tab = active(), status = $('browser-status');
      const message = vpnMessage() || (tab?.crashed ? t('Сторінка не відповідає.') : tab?.error ? `${t('Не вдалося відкрити сторінку:')} ${tab.error}` : '');
      status.hidden = !message;
      $('browser-status-reload').hidden = Boolean(vpnMessage());
      $('browser-status-text').textContent = message;
    }

    function renderStart() {
      const tab = active();
      const blank = !tab || !tab.url;
      $('browser-start').hidden = !blank;
      if (!blank) return;
      const grid = $('browser-start-grid');
      grid.replaceChildren();
      const game = getRunningGame();
      const live = bookmarks.visible(list);
      const ordered = [...live.filter(item => game && item.gameId === game.id), ...live.filter(item => !item.gameId)];
      for (const item of ordered.slice(0, 24)) {
        const tile = document.createElement('button');
        tile.type = 'button'; tile.className = 'browser-tile'; tile.dataset.bookmarkId = item.id; tile.title = item.url;
        const mark = document.createElement('span');
        mark.className = 'browser-tile-mark'; mark.textContent = (item.title.charAt(0) || '•').toUpperCase();
        const name = document.createElement('span');
        name.className = 'browser-tile-title'; name.textContent = item.title;
        const host = document.createElement('span');
        host.className = 'browser-tile-host'; host.textContent = hostOf(item.url);
        tile.append(mark, name, host);
        grid.append(tile);
      }
      $('browser-start-empty').hidden = ordered.length > 0;
    }

    function chip(item) {
      const node = document.createElement('button');
      node.type = 'button'; node.className = 'browser-bookmark'; node.dataset.bookmarkId = item.id;
      node.title = `${item.title}\n${item.url}`; node.draggable = true;
      const mark = document.createElement('span');
      mark.className = 'browser-letter'; mark.setAttribute('aria-hidden', 'true');
      mark.textContent = letterOf(item.url, item.title);
      const label = document.createElement('span');
      label.textContent = item.title;
      node.append(mark, label);
      return node;
    }

    function renderBookmarks() {
      const bar = $('browser-bookmarks');
      if (!bar) return;
      bar.replaceChildren();
      const live = bookmarks.visible(list);
      const game = getRunningGame();
      const forGame = game ? live.filter(item => item.gameId === game.id) : [];
      if (forGame.length) {
        const group = document.createElement('div');
        group.className = 'browser-bookmark-game';
        const label = document.createElement('span');
        label.className = 'browser-bookmark-game-title'; label.textContent = '🎮 ' + game.title;
        group.append(label, ...forGame.map(chip));
        bar.append(group);
      }
      const general = live.filter(item => !item.gameId);
      bar.append(...general.map(chip));
      const others = live.filter(item => item.gameId && item.gameId !== game?.id);
      if (others.length) {
        const more = document.createElement('button');
        more.type = 'button'; more.className = 'browser-bookmark more'; more.id = 'browser-game-bookmarks';
        more.textContent = t('Закладки ігор') + ' ▾';
        bar.append(more);
      }
      if (!live.length) {
        const empty = document.createElement('span');
        empty.className = 'browser-bookmarks-empty';
        empty.textContent = t('Тут з’являться закладки. Натисни ☆ в адресному рядку, щоб додати сторінку.');
        bar.append(empty);
      }
      renderToolbar();
      renderStart();
      queueReport();
    }

    // ── Find on page ───────────────────────────────────────────────────
    function openFind() {
      const tab = active();
      if (!tab?.url) return;
      findOpen = true;
      $('browser-findbar').hidden = false;
      const input = $('browser-find-input');
      input.focus(); input.select();
      if (input.value) api.browserFind(tab.id, input.value, { forward: true, findNext: false });
      queueReport();
    }
    function closeFind() {
      if (!findOpen) return;
      findOpen = false;
      $('browser-findbar').hidden = true;
      const tab = active();
      if (tab) api?.browserStopFind?.(tab.id);
      queueReport();
    }
    function renderFind() {
      const tab = active();
      $('browser-find-count').textContent = findOpen && tab?.find ? `${tab.find.active}/${tab.find.matches}` : '';
    }

    // ── Bookmarks: edit and sync ───────────────────────────────────────
    function setList(next, { push = true } = {}) {
      list = bookmarks.normalize(next);
      try { profileStorage.writeJSON('gv-browser-bookmarks-v1', list); } catch (error) { console.warn('[Browser] Bookmarks not stored', error); }
      if (push) { try { profileStorage.write('gv-browser-bookmarks-pending-v1', '1'); } catch { /* storage full */ } schedulePush(); }
      renderBookmarks();
    }

    function loadLocal() {
      list = bookmarks.normalize(profileStorage.readJSON('gv-browser-bookmarks-v1', []));
      renderBookmarks();
    }

    function bookmarkRef(uid) {
      const imports = fb();
      return imports && getDb() ? imports.doc(getDb(), 'users', uid, 'profile', 'browser') : null;
    }

    function schedulePush() {
      clearTimeout(pushTimer);
      pushTimer = setTimeout(push, 1200);
    }

    // The merge runs inside a transaction, so an edit on the other PC in the
    // same moment is merged in instead of overwritten.
    async function push() {
      const user = getUser();
      const ref = user ? bookmarkRef(user.uid) : null;
      if (!ref || pushing || syncUid !== user.uid) return;
      if (profileStorage.read('gv-browser-bookmarks-pending-v1', '') !== '1') return;
      pushing = true;
      const sent = JSON.stringify(list);
      try {
        const merged = await fb().runTransaction(getDb(), async transaction => {
          const snapshot = await transaction.get(ref);
          const remote = snapshot.exists() ? snapshot.data()?.bookmarks : [];
          const result = bookmarks.merge(list, remote, now());
          transaction.set(ref, { schema: bookmarks.SCHEMA, bookmarks: result, ts: now() });
          return result;
        });
        if (getUser()?.uid !== user.uid) return;
        const changedMeanwhile = JSON.stringify(list) !== sent;
        list = bookmarks.merge(list, merged, now());
        profileStorage.writeJSON('gv-browser-bookmarks-v1', list);
        if (changedMeanwhile) schedulePush(); else profileStorage.remove('gv-browser-bookmarks-pending-v1');
        renderBookmarks();
      } catch (error) {
        console.warn('[Browser] Bookmarks not synced yet', error?.code || error?.message);
        clearTimeout(pushTimer);
        pushTimer = setTimeout(push, 30000);
      } finally { pushing = false; }
    }

    function setUser(user) {
      if (unsubscribe) { unsubscribe(); unsubscribe = null; }
      clearTimeout(pushTimer);
      syncUid = user?.uid || null;
      loadLocal();
      const ref = user ? bookmarkRef(user.uid) : null;
      if (!ref) return;
      unsubscribe = fb().onSnapshot(ref, snapshot => {
        if (getUser()?.uid !== user.uid || snapshot.metadata?.hasPendingWrites) return;
        const remote = snapshot.exists() ? snapshot.data()?.bookmarks : [];
        const merged = bookmarks.merge(list, remote, now());
        if (!bookmarks.same(merged, list)) setList(merged, { push: false });
        if (!bookmarks.same(merged, remote)) { try { profileStorage.write('gv-browser-bookmarks-pending-v1', '1'); } catch { /* storage full */ } }
        if (profileStorage.read('gv-browser-bookmarks-pending-v1', '') === '1') schedulePush();
      }, error => console.warn('[Browser] Bookmarks snapshot unavailable', error?.code || error?.message));
    }

    function fillGameSelect(selected) {
      const select = $('browser-bookmark-game');
      select.replaceChildren();
      const none = document.createElement('option');
      none.value = ''; none.textContent = t('Без гри');
      select.append(none);
      const running = getRunningGame();
      const games = [...getGames()].filter(game => game?.id).sort((a, b) => (b.id === running?.id) - (a.id === running?.id) || String(a.title).localeCompare(String(b.title)));
      for (const game of games) {
        const option = document.createElement('option');
        option.value = game.id; option.textContent = game.title || game.id;
        select.append(option);
      }
      select.value = selected && games.some(game => game.id === selected) ? selected : '';
    }

    function openBookmarkModal(item) {
      editingBookmark = item?.id || null;
      const tab = active();
      $('browser-bookmark-title').value = item?.title || tab?.title || '';
      $('browser-bookmark-url').value = item?.url || tab?.url || '';
      fillGameSelect(item ? item.gameId : getRunningGame()?.id);
      $('browser-bookmark-delete').hidden = !item;
      $('browser-bookmark-error').textContent = '';
      $('browser-bookmark-modal').classList.remove('hidden');
      queueReport();
      setTimeout(() => $('browser-bookmark-title').focus(), 0);
    }

    function closeBookmarkModal() {
      $('browser-bookmark-modal').classList.add('hidden');
      editingBookmark = null;
      queueReport();
    }

    function saveBookmark() {
      const url = bookmarks.webUrl($('browser-bookmark-url').value);
      if (!url) { $('browser-bookmark-error').textContent = t('Адреса має починатися з http:// або https://'); return; }
      const values = { title: $('browser-bookmark-title').value, url, gameId: $('browser-bookmark-game').value || null };
      setList(editingBookmark ? bookmarks.update(list, editingBookmark, values, now()) : bookmarks.add(list, values, now()).list);
      closeBookmarkModal();
    }

    function toggleBookmark() {
      const tab = active();
      if (!tab?.url) return;
      openBookmarkModal(bookmarks.findByUrl(list, tab.url));
    }

    function openUrl(url, newTab) {
      if (!pageActive()) setMainPage('browser');
      api.browserOpen({ url, newTab: Boolean(newTab) });
    }

    async function bookmarkMenu(item) {
      const choice = await api.browserChoose([
        { id: 'open', label: t('Відкрити') }, { id: 'tab', label: t('Відкрити в новій вкладці') }, { type: 'separator' },
        { id: 'edit', label: t('Змінити') }, { id: 'delete', label: t('Видалити') },
      ]);
      if (choice === 'open') openUrl(item.url, false);
      else if (choice === 'tab') openUrl(item.url, true);
      else if (choice === 'edit') openBookmarkModal(item);
      else if (choice === 'delete') setList(bookmarks.remove(list, item.id, now()));
    }

    async function gameBookmarksMenu() {
      const live = bookmarks.visible(list).filter(item => item.gameId && item.gameId !== getRunningGame()?.id);
      const games = new Map(getGames().map(game => [game.id, game.title]));
      const groups = new Map();
      for (const item of live) { const key = item.gameId; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(item); }
      const items = [];
      for (const [gameId, entries] of groups) {
        if (items.length) items.push({ type: 'separator' });
        items.push({ id: '', label: '🎮 ' + (games.get(gameId) || t('Гра')), enabled: false });
        for (const item of entries) items.push({ id: item.id, label: '   ' + item.title });
      }
      const choice = await api.browserChoose(items);
      const item = live.find(entry => entry.id === choice);
      if (item) openUrl(item.url, false);
    }

    // ── Menus ──────────────────────────────────────────────────────────
    async function shieldMenu() {
      const tab = active();
      const items = [];
      if (tab?.url && state.adblock.enabled) items.push({ id: tab.adAllowed ? 'block' : 'allow', label: t(tab.adAllowed ? 'Блокувати рекламу на цьому сайті' : 'Не блокувати рекламу на цьому сайті') });
      items.push({ id: 'toggle', label: t(state.adblock.enabled ? 'Вимкнути блокування реклами' : 'Увімкнути блокування реклами') });
      const choice = await api.browserChoose(items);
      if (choice === 'allow' || choice === 'block') api.browserSetAdAllowed(tab.id, choice === 'allow');
      else if (choice === 'toggle') api.browserSetAdblock(!state.adblock.enabled);
    }

    async function mainMenu() {
      const tab = active();
      const choice = await api.browserChoose([
        { id: 'new', label: t('Нова вкладка') },
        { id: 'reopen', label: t('Відновити закриту вкладку'), enabled: state.canReopen },
        { id: 'detach', label: t('Перенести вкладку в окреме вікно'), enabled: Boolean(tab) },
        { type: 'separator' },
        { id: 'zoomIn', label: `${t('Збільшити')}`, enabled: Boolean(tab?.url) },
        { id: 'zoomOut', label: `${t('Зменшити')}`, enabled: Boolean(tab?.url) },
        { id: 'zoomReset', label: `${t('Масштаб 100%')} (${tab?.zoom || 100}%)`, enabled: Boolean(tab?.url) },
        { type: 'separator' },
        { id: 'copyUrl', label: t('Копіювати адресу сторінки'), enabled: Boolean(tab?.url) },
        { id: 'external', label: t('Відкрити в системному браузері'), enabled: Boolean(tab?.url) },
        // Video with DRM (MyAEW and the like) plays only in Chrome or Edge.
        ...(state.appBrowser ? [
          { id: 'appWindow', label: t('Відкрити у вікні {browser}').replace('{browser}', state.appBrowser), enabled: Boolean(tab?.url) },
          tab?.appSite
            ? { id: 'appNever', label: t('Відкривати цей сайт у лаунчері') }
            : { id: 'appAlways', label: t('Завжди відкривати цей сайт у {browser}').replace('{browser}', state.appBrowser), enabled: Boolean(tab?.url) },
        ] : []),
        { type: 'separator' },
        { id: 'clear', label: t('Вийти з усіх сайтів і очистити дані браузера') },
      ]);
      if (!choice) return;
      if (choice === 'new') newTab();
      else if (choice === 'reopen') api.browserAction(null, 'reopenClosed');
      else if (choice === 'clear') { if (confirm(t('Вийти з усіх сайтів у вбудованому браузері? Cookies, входи й кеш сайтів буде видалено. Закладки залишаться.'))) api.browserClearSiteData(); }
      else if (tab) api.browserAction(tab.id, choice);
    }

    function newTab() {
      if (!pageActive()) setMainPage('browser');
      api.browserNewTab().then(() => setTimeout(() => { address.focus(); address.select(); }, 30));
    }

    // ── Tab dragging: reorder in the strip, or drop outside to detach ──
    function onPointerDown(event) {
      const item = event.target.closest('.browser-tab');
      if (!item || event.button !== 0 || event.target.closest('button')) return;
      drag = { id: item.dataset.tabId, startX: event.clientX, startY: event.clientY, moved: false, detaching: false, item, pointer: event.pointerId };
      item.setPointerCapture(event.pointerId);
    }
    function onPointerMove(event) {
      if (!drag || event.pointerId !== drag.pointer) return;
      const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      drag.moved = true;
      drag.item.classList.add('dragging');
      const strip = tabsEl.getBoundingClientRect();
      const outside = event.clientY < strip.top - 40 || event.clientY > strip.bottom + 40 || event.clientX < 0 || event.clientY < 0 || event.clientX > innerWidth || event.clientY > innerHeight;
      if (outside !== drag.detaching) {
        drag.detaching = outside;
        document.body.classList.toggle('browser-detaching', outside);
        report();
      }
      if (outside) return;
      const others = [...tabsEl.querySelectorAll('.browser-tab')].filter(node => node !== drag.item);
      const before = others.find(node => { const box = node.getBoundingClientRect(); return event.clientX < box.left + box.width / 2; });
      tabsEl.insertBefore(drag.item, before || $('browser-newtab'));
    }
    function onPointerUp(event) {
      if (!drag || event.pointerId !== drag.pointer) return;
      const current = drag;
      drag = null;
      current.item.classList.remove('dragging');
      document.body.classList.remove('browser-detaching');
      if (!current.moved) { api.browserActivate(current.id); return; }
      if (current.detaching) api.browserDetach(current.id, { x: event.screenX, y: event.screenY });
      else {
        const index = [...tabsEl.querySelectorAll('.browser-tab')].indexOf(current.item);
        api.browserMove(current.id, index);
      }
      renderTabs();
      report();
    }

    // ── Events ─────────────────────────────────────────────────────────
    tabsEl.addEventListener('pointerdown', onPointerDown);
    tabsEl.addEventListener('pointermove', onPointerMove);
    tabsEl.addEventListener('pointerup', onPointerUp);
    tabsEl.addEventListener('pointercancel', onPointerUp);
    tabsEl.addEventListener('click', event => {
      const item = event.target.closest('.browser-tab');
      const button = event.target.closest('button[data-action]');
      if (item && button) { event.stopPropagation(); api.browserAction(item.dataset.tabId, button.dataset.action); return; }
      if (event.target.closest('#browser-newtab')) newTab();
      const windowChip = event.target.closest('[data-window-id]');
      if (windowChip) api.browserFocusWindow(windowChip.dataset.windowId);
    });
    tabsEl.addEventListener('auxclick', event => {
      const item = event.target.closest('.browser-tab');
      if (item && event.button === 1) { event.preventDefault(); api.browserAction(item.dataset.tabId, 'close'); }
    });
    tabsEl.addEventListener('dblclick', event => { if (event.target === tabsEl) newTab(); });
    tabsEl.addEventListener('contextmenu', event => {
      const item = event.target.closest('.browser-tab');
      if (!item) return;
      event.preventDefault();
      api.browserTabMenu(item.dataset.tabId);
    });
    tabsEl.addEventListener('keydown', event => {
      const item = event.target.closest('.browser-tab');
      if (!item) return;
      const tabs = [...tabsEl.querySelectorAll('.browser-tab')];
      const index = tabs.indexOf(item);
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
        api.browserActivate(next.dataset.tabId).then(() => tabsEl.querySelector(`[data-tab-id="${next.dataset.tabId}"]`)?.focus());
      } else if (event.key === 'Delete') { event.preventDefault(); api.browserAction(item.dataset.tabId, 'close'); }
      else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); api.browserActivate(item.dataset.tabId); }
    });

    $('browser-back').onclick = () => { const tab = active(); if (tab) api.browserAction(tab.id, 'back'); };
    $('browser-forward').onclick = () => { const tab = active(); if (tab) api.browserAction(tab.id, 'forward'); };
    $('browser-reload').onclick = () => { const tab = active(); if (tab) api.browserAction(tab.id, tab.loading ? 'stop' : 'reload'); };
    $('browser-status-reload').onclick = () => { const tab = active(); if (tab) api.browserAction(tab.id, 'reload'); };
    $('browser-zoom').onclick = () => { const tab = active(); if (tab) api.browserAction(tab.id, 'zoomReset'); };
    $('browser-pip').onclick = () => { const tab = active(); if (tab) api.browserAction(tab.id, 'pip'); };
    $('browser-star').onclick = toggleBookmark;
    $('browser-shield').onclick = shieldMenu;
    $('browser-vpn').onclick = vpnClick;
    $('browser-menu').onclick = mainMenu;
    $('browser-form').addEventListener('submit', event => {
      event.preventDefault();
      const value = address.value.trim();
      if (!value) return;
      const tab = active();
      (tab ? api.browserNavigate(tab.id, value) : api.browserOpen({ url: value, newTab: true })).then(() => address.blur());
    });
    // select() also focuses, so it runs only while the address still has focus.
    address.addEventListener('focus', () => { editing = true; requestAnimationFrame(() => { if (document.activeElement === address) address.select(); }); });
    address.addEventListener('blur', () => { editing = false; address.value = active()?.url || ''; });
    address.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); address.value = active()?.url || ''; address.blur(); }
    });

    const findInput = $('browser-find-input');
    findInput.addEventListener('input', () => { const tab = active(); if (tab) api.browserFind(tab.id, findInput.value, { forward: true, findNext: false }); });
    findInput.addEventListener('keydown', event => {
      const tab = active();
      if (event.key === 'Enter' && tab && findInput.value) { event.preventDefault(); api.browserFind(tab.id, findInput.value, { forward: !event.shiftKey, findNext: true }); }
      else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeFind(); }
    });
    $('browser-find-next').onclick = () => { const tab = active(); if (tab && findInput.value) api.browserFind(tab.id, findInput.value, { forward: true, findNext: true }); };
    $('browser-find-prev').onclick = () => { const tab = active(); if (tab && findInput.value) api.browserFind(tab.id, findInput.value, { forward: false, findNext: true }); };
    $('browser-find-close').onclick = closeFind;

    const bar = $('browser-bookmarks');
    const bookmarkOf = node => bookmarks.visible(list).find(item => item.id === node?.dataset.bookmarkId);
    bar.addEventListener('click', event => {
      if (event.target.closest('#browser-game-bookmarks')) { gameBookmarksMenu(); return; }
      const item = bookmarkOf(event.target.closest('[data-bookmark-id]'));
      if (item) openUrl(item.url, event.ctrlKey || event.metaKey);
    });
    bar.addEventListener('auxclick', event => {
      const item = bookmarkOf(event.target.closest('[data-bookmark-id]'));
      if (item && event.button === 1) { event.preventDefault(); openUrl(item.url, true); }
    });
    bar.addEventListener('contextmenu', event => {
      const item = bookmarkOf(event.target.closest('[data-bookmark-id]'));
      if (!item) return;
      event.preventDefault();
      bookmarkMenu(item);
    });
    bar.addEventListener('dragstart', event => {
      const node = event.target.closest('[data-bookmark-id]');
      if (!node) return;
      event.dataTransfer.setData('application/x-prg-bookmark', node.dataset.bookmarkId);
      event.dataTransfer.effectAllowed = 'move';
    });
    bar.addEventListener('dragover', event => { if (event.dataTransfer.types.includes('application/x-prg-bookmark')) event.preventDefault(); });
    bar.addEventListener('drop', event => {
      const id = event.dataTransfer.getData('application/x-prg-bookmark');
      if (!id) return;
      event.preventDefault();
      const target = event.target.closest('[data-bookmark-id]');
      const before = target && target.dataset.bookmarkId !== id ? target.dataset.bookmarkId : null;
      setList(bookmarks.move(list, id, before, now()));
    });
    $('browser-start-grid').addEventListener('click', event => {
      const item = bookmarkOf(event.target.closest('[data-bookmark-id]'));
      if (item) openUrl(item.url, false);
    });

    $('browser-bookmark-form').addEventListener('submit', event => { event.preventDefault(); saveBookmark(); });
    $('browser-bookmark-cancel').onclick = closeBookmarkModal;
    $('browser-bookmark-delete').onclick = () => { if (editingBookmark) setList(bookmarks.remove(list, editingBookmark, now())); closeBookmarkModal(); };
    $('browser-bookmark-modal').addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); closeBookmarkModal(); } });
    $('browser-bookmark-modal').addEventListener('click', event => { if (event.target.id === 'browser-bookmark-modal') closeBookmarkModal(); });

    // Keys while the launcher's own toolbar has focus; main handles the
    // same keys while the page has focus.
    document.addEventListener('keydown', event => {
      if (!pageActive() || isDialogOpen() || event.defaultPrevented) return;
      const ctrl = event.ctrlKey || event.metaKey, key = event.key.toLowerCase(), tab = active();
      let handled = true;
      if (ctrl && key === 't' && event.shiftKey) api.browserAction(null, 'reopenClosed');
      else if (ctrl && key === 't') newTab();
      else if (ctrl && key === 'w') { if (tab) api.browserAction(tab.id, 'close'); }
      else if ((ctrl && key === 'l') || key === 'f6') { address.focus(); address.select(); }
      else if (ctrl && key === 'f') openFind();
      else if (ctrl && key === 'd') toggleBookmark();
      else if (ctrl && key === 'tab' && state.tabs.length > 1) {
        const index = state.tabs.findIndex(item => item.id === state.activeId);
        api.browserActivate(state.tabs[(index + (event.shiftKey ? -1 : 1) + state.tabs.length) % state.tabs.length].id);
      } else if ((ctrl && key === 'r') || key === 'f5') { if (tab) api.browserAction(tab.id, ctrl && event.shiftKey ? 'hardReload' : 'reload'); }
      else if (event.altKey && key === 'arrowleft') { if (tab) api.browserAction(tab.id, 'back'); }
      else if (event.altKey && key === 'arrowright') { if (tab) api.browserAction(tab.id, 'forward'); }
      else handled = false;
      if (handled) event.preventDefault();
    });

    api?.onBrowserState?.(apply);
    api?.onBrowserCommand?.(command => {
      if (command === 'focusAddress') { if (!pageActive()) setMainPage('browser'); address.focus(); address.select(); }
      else if (command === 'find') openFind();
      else if (command === 'bookmark') toggleBookmark();
    });
    api?.onBrowserShowPage?.(() => setMainPage('browser'));
    api?.onBrowserFullscreen?.(on => document.body.classList.toggle('browser-fullscreen', Boolean(on)));

    new MutationObserver(pageChanged).observe(page, { attributes: true, attributeFilter: ['class'] });
    // Any dialog that opens or closes changes the answer to "is the page visible".
    new MutationObserver(() => { if (pageActive()) queueReport(); }).observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'hidden'], subtree: true });
    new MutationObserver(() => { api?.browserSetLanguage?.(getLanguage()); renderBookmarks(); renderTabs(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    new ResizeObserver(() => { if (pageActive()) queueReport(); }).observe(viewport);
    window.addEventListener('resize', () => { if (pageActive()) queueReport(); });
    document.addEventListener('visibilitychange', () => { if (pageActive()) report(document.hidden ? 'hidden' : ''); });
    loadLocal();
    pageChanged();

    return { setUser, refreshGame: renderBookmarks, openUrl, _state: () => state, _list: () => list };
  }

  global.createBrowserUi = createBrowserUi;
})(window);
