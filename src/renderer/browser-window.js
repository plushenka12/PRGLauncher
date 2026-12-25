// Toolbar of a browser tab in its own window. The page itself is a separate
// view below this toolbar that main places in the rectangle reported here.
(function browserWindow() {
  const api = window.prgBrowserWindow;
  const $ = id => document.getElementById(id);
  const EN = new Map([
    ['Назад', 'Back'], ['Вперед', 'Forward'], ['Оновити', 'Reload'], ['Зупинити', 'Stop'], ['Адреса або пошук', 'Address or search'],
    ['Поверх усіх вікон', 'Always on top'], ['Повернути в лаунчер', 'Back to the launcher'], ['Згорнути', 'Minimize'],
    ['Розгорнути', 'Maximize'], ['Закрити вкладку', 'Close tab'], ['Введи адресу або запит угорі.', 'Type an address or a search above.'],
    ['Перетягни на вкладки лаунчера, щоб повернути', 'Drag onto the launcher tabs to put it back'], ['Нова вкладка', 'New tab'],
    ['Сторінка не відповідає.', 'The page stopped responding.'], ['Не вдалося відкрити сторінку:', 'Could not open the page:'],
  ]);
  let language = 'uk', current = null, editing = false;
  const sources = new WeakMap();

  document.documentElement.dataset.theme = localStorage.getItem('gv-theme') || 'neon';
  const scale = ['0.9', '1', '1.1', '1.2'].includes(localStorage.getItem('gv-ui-scale')) ? localStorage.getItem('gv-ui-scale') : '1';
  document.documentElement.style.zoom = scale;
  document.documentElement.style.setProperty('--app-scale', scale);
  if (localStorage.getItem('gv-language') === 'en') language = 'en';

  const t = text => language === 'en' ? EN.get(text) || text : text;
  function translate() {
    document.documentElement.lang = language;
    document.querySelectorAll('[title],[aria-label],[placeholder]').forEach(node => {
      const saved = sources.get(node) || {};
      for (const name of ['title', 'aria-label', 'placeholder']) {
        if (!node.hasAttribute(name)) continue;
        saved[name] = saved[name] || node.getAttribute(name);
        node.setAttribute(name, t(saved[name]));
      }
      sources.set(node, saved);
    });
    const empty = $('bw-empty');
    empty.dataset.source = empty.dataset.source || empty.textContent;
    empty.textContent = t(empty.dataset.source);
  }

  function letter(tab) {
    let host = '';
    try { host = new URL(tab.url).hostname.replace(/^www\./, ''); } catch { /* blank tab */ }
    const source = /^[\d[]/.test(host) || !host ? String(tab.title || host) : host;
    return (source.trim().charAt(0) || '•').toUpperCase();
  }

  function render(state) {
    if (!state?.tab) return;
    if (state.language && state.language !== language) { language = state.language; translate(); }
    const tab = current = state.tab;
    const title = tab.title || t('Нова вкладка');
    $('bw-title').textContent = title;
    document.title = title;
    $('bw-favicon').hidden = !tab.favicon;
    if (tab.favicon) $('bw-favicon').src = tab.favicon;
    $('bw-letter').hidden = Boolean(tab.favicon);
    $('bw-letter').textContent = letter(tab);
    $('bw-audio').hidden = !tab.audible && !tab.muted;
    $('bw-audio').textContent = tab.muted ? '🔇' : '🔊';
    $('bw-back').disabled = !tab.canBack;
    $('bw-forward').disabled = !tab.canForward;
    $('bw-reload').textContent = tab.loading ? '✕' : '⟳';
    $('bw-reload').setAttribute('aria-label', t(tab.loading ? 'Зупинити' : 'Оновити'));
    if (!editing) $('bw-address').value = tab.url || '';
    $('bw-pin').setAttribute('aria-pressed', String(Boolean(state.pinned)));
    $('bw-pin').classList.toggle('active', Boolean(state.pinned));
    const vpn = state.vpn || { status: 'off' }, mark = $('bw-vpn');
    mark.hidden = !vpn.enabled;
    mark.className = `browser-vpn-mark ${vpn.status}`;
    mark.textContent = vpn.status === 'on' ? `VPN ${vpn.country}` : vpn.status === 'connecting' ? 'VPN…' : 'VPN !';
    $('bw-max').textContent = state.maximized ? '❐' : '□';
    $('bw-empty').hidden = Boolean(tab.url);
    const status = $('bw-status');
    const message = tab.crashed ? t('Сторінка не відповідає.') : tab.error ? `${t('Не вдалося відкрити сторінку:')} ${tab.error}` : '';
    status.hidden = !message;
    status.textContent = message;
    reportViewport();
  }

  let lastRect = '';
  function reportViewport() {
    const box = $('bw-viewport').getBoundingClientRect();
    const rect = { x: box.left, y: box.top, width: box.width, height: box.height };
    const key = JSON.stringify(rect);
    if (key === lastRect) return;
    lastRect = key;
    api.setViewport(rect);
  }

  $('bw-form').addEventListener('submit', event => {
    event.preventDefault();
    const value = $('bw-address').value.trim();
    if (value) { api.navigate(value); $('bw-address').blur(); }
  });
  $('bw-address').addEventListener('focus', () => { editing = true; $('bw-address').select(); });
  $('bw-address').addEventListener('blur', () => { editing = false; if (current) $('bw-address').value = current.url || ''; });
  $('bw-address').addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); $('bw-address').value = current?.url || ''; $('bw-address').blur(); }
  });
  $('bw-back').onclick = () => api.action('back');
  $('bw-forward').onclick = () => api.action('forward');
  $('bw-reload').onclick = () => api.action(current?.loading ? 'stop' : 'reload');
  $('bw-pin').onclick = () => api.pin($('bw-pin').getAttribute('aria-pressed') !== 'true');
  $('bw-attach').onclick = () => api.attach();
  $('bw-min').onclick = () => api.windowAction('minimize');
  $('bw-max').onclick = () => api.windowAction('maximize');
  $('bw-close').onclick = () => api.windowAction('close');
  $('bw-audio').onclick = () => api.action('mute');
  document.addEventListener('keydown', event => {
    const ctrl = event.ctrlKey || event.metaKey, key = event.key.toLowerCase();
    if ((ctrl && key === 'l') || key === 'f6') { event.preventDefault(); $('bw-address').focus(); }
    else if ((ctrl && key === 'r') || key === 'f5') { event.preventDefault(); api.action('reload'); }
    else if (ctrl && key === 'w') { event.preventDefault(); api.windowAction('close'); }
    else if (event.altKey && key === 'arrowleft') { event.preventDefault(); api.action('back'); }
    else if (event.altKey && key === 'arrowright') { event.preventDefault(); api.action('forward'); }
  });
  api.onCommand(command => { if (command === 'focusAddress') $('bw-address').focus(); });
  api.onState(render);
  new ResizeObserver(reportViewport).observe($('bw-viewport'));
  window.addEventListener('resize', reportViewport);
  translate();
  api.getState().then(render);
})();
