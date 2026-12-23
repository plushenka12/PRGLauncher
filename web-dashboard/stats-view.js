// The year in games: art and totals, a calendar of days, the top games, months,
// weekdays and records. Used by the launcher's statistics page and by the guest
// site's recap. Every title written to the page is set as text.
(function exposeStatsUi(global) {
  const TOP_ROWS = 6;

  const el = (tag, className, ...children) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children.filter(child => child !== null && child !== undefined && child !== false && child !== ''));
    return node;
  };
  const button = (className, onClick, ...children) => {
    const node = el('button', className, ...children);
    node.type = 'button';
    node.onclick = onClick;
    return node;
  };
  const panel = (title, aside, ...children) => el('section', 'ys-panel', el('div', 'ys-head', el('h3', '', title), aside), ...children);
  const line = (label, value, onClick) => onClick
    ? button('ys-line', onClick, el('b', '', label), el('span', '', value))
    : el('div', 'ys-line', el('span', '', label), el('b', '', value));

  // Every day of the year with its play time. The level (0-4) compares a day
  // with the year's other days, so one very long day does not dim the rest.
  function buildYearCalendar(sessions, year, now = Date.now()) {
    const key = date => `${date.getMonth()}-${date.getDate()}`;
    const totals = new Map();
    const weekdays = Array.from({ length: 7 }, () => 0);
    for (const session of sessions || []) {
      const date = new Date(session.start), ms = Math.max(0, Number(session.dur) || 0);
      const day = totals.get(key(date)) || { ms: 0, count: 0, games: new Map() };
      day.ms += ms;
      day.count += 1;
      day.games.set(session.game, (day.games.get(session.game) || 0) + ms);
      totals.set(key(date), day);
      weekdays[(date.getDay() + 6) % 7] += ms;
    }
    const sorted = [...totals.values()].map(day => day.ms).sort((a, b) => a - b);
    const limits = [0.25, 0.5, 0.8].map(part => sorted[Math.floor(sorted.length * part)]);
    const days = [];
    let run = 0, streak = 0;
    for (const date = new Date(year, 0, 1); date.getFullYear() === year; date.setDate(date.getDate() + 1)) {
      const day = totals.get(key(date));
      run = day ? run + 1 : 0;
      streak = Math.max(streak, run);
      days.push({
        at: date.getTime(), ms: day?.ms || 0, count: day?.count || 0,
        games: day ? [...day.games].sort((a, b) => b[1] - a[1]).map(([game]) => game) : [],
        level: day ? 1 + limits.filter(limit => day.ms > limit).length : 0,
        future: !day && date.getTime() > now
      });
    }
    return { days, weekdays, streak, offset: (new Date(year, 0, 1).getDay() + 6) % 7 };
  }

  const activeDaysWord = count => {
    const last = count % 10, teen = count % 100 > 10 && count % 100 < 15;
    return !teen && last === 1 ? 'активний день' : !teen && last >= 2 && last <= 4 ? 'активні дні' : 'активних днів';
  };

  // Columns with the chosen one highlighted and labelled.
  function columns(items, { selected, format, onPick }) {
    const max = Math.max(1, ...items.map(item => item.value));
    const box = el('div', 'ys-bars');
    items.forEach((item, index) => {
      const bar = el('i');
      bar.style.height = `${item.value ? Math.max(3, item.value / max * 100) : 1.5}%`;
      const parts = [el('span', 'ys-bar-value', format(item.value)), el('span', 'ys-bar-plot', bar), el('span', 'ys-bar-label', item.label)];
      const node = onPick ? button('ys-bar', () => pick(index), ...parts) : el('div', 'ys-bar', ...parts);
      node.title = `${item.name || item.label}: ${format(item.value)}`;
      if (onPick) { node.dataset.statsMonth = index; node.setAttribute('aria-label', node.title); }
      box.append(node);
    });
    const mark = index => [...box.children].forEach((node, i) => {
      node.classList.toggle('selected', i === index);
      if (onPick) node.setAttribute('aria-pressed', String(i === index));
    });
    const pick = index => { mark(index); onPick(index); };
    mark(selected);
    if (!onPick) { box.setAttribute('role', 'img'); box.setAttribute('aria-label', items.map(item => `${item.name || item.label}: ${format(item.value)}`).join(', ')); }
    return box;
  }

  function calendar(data, { t, monthNames, dayText }) {
    const { days, offset } = data.calendar;
    const summary = el('span', 'ys-day', '');
    summary.id = 'stats-day-detail';
    summary.setAttribute('aria-live', 'polite');
    const legend = el('span', 'ys-legend', t('менше'), ...[0, 1, 2, 3, 4].map(level => el('i', `l${level}`)), t('більше'));
    legend.setAttribute('aria-hidden', 'true');
    const months = el('div', 'ys-cal-months');
    months.setAttribute('aria-hidden', 'true');
    const grid = el('div', 'ys-cal');
    grid.tabIndex = 0;
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', t('Календар року'));
    for (let i = 0; i < offset; i++) grid.append(el('i', 'blank'));
    const cells = days.map((day, index) => {
      const cell = el('i', day.future ? 'future' : `l${day.level}`);
      cell.dataset.day = index;
      grid.append(cell);
      const date = new Date(day.at);
      if (date.getDate() === 1) {
        const label = el('span', '', monthNames[date.getMonth()]);
        label.style.gridColumn = Math.floor((offset + index) / 7) + 1;
        months.append(label);
      }
      return cell;
    });
    const last = Math.max(0, days.reduce((found, day, index) => day.future ? found : index, 0));
    let current = -1;
    const show = index => {
      cells[current]?.classList.remove('current');
      current = index;
      if (index >= 0) cells[index].classList.add('current');
      summary.textContent = index >= 0 ? dayText(days[index]) : '';
    };
    grid.onmouseover = event => { const index = event.target.dataset?.day; if (index !== undefined && !days[index].future) show(Number(index)); };
    grid.onmouseleave = () => { if (document.activeElement !== grid) show(-1); };
    grid.onfocus = () => { if (current < 0 && grid.matches(':focus-visible')) show(last); };
    grid.onblur = () => show(-1);
    grid.onkeydown = event => {
      const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      show(Math.min(last, Math.max(0, (current < 0 ? last : current) + step)));
    };
    const scroll = el('div', 'ys-cal-scroll', months, grid);
    scroll.style.setProperty('--weeks', String(Math.ceil((offset + days.length) / 7)));
    // On a narrow window the calendar scrolls: start at the latest weeks.
    global.requestAnimationFrame?.(() => { const at = cells[last]; if (at && scroll.scrollWidth > scroll.clientWidth) scroll.scrollLeft = at.offsetLeft - scroll.clientWidth + 40; });
    return panel(t('Календар року'), el('span', 'ys-aside', summary, legend), scroll);
  }

  function render(root, data, options) {
    const { t, hours, hoursShort, date, sessionText, gameText, dayText, daysText, monthText, monthNames, weekdayNames, weekdayShort, coverEl, heroImage, openGame, onYear, onPicture } = options;
    // The site knows each day's total but not every session, so the counts and
    // the month's text come ready; without a full calendar its parts are left out.
    const { year, years, count, activeDays, yearGames, yearMs, months, longest, recurring, recent, calendar: days } = data;
    const top = yearGames[0];
    const art = game => el('span', 'ys-art', coverEl(game));

    const select = el('select', 'filter-select', ...years.map(item => { const option = el('option', '', String(item)); option.value = item; option.selected = item === year; return option; }));
    select.id = 'stats-year-select';
    select.setAttribute('aria-label', t('Рік recap'));
    select.onchange = () => onYear(select.value);
    const picture = button('btn btn-ghost btn-sm', () => onPicture(picture), t('Картинка рекапу'));
    picture.id = 'stats-picture-btn';

    const hero = el('section', 'ys-hero');
    if (heroImage) { const image = el('img'); image.src = heroImage; image.alt = ''; image.onerror = () => { if (top.game.cover && image.src !== top.game.cover) image.src = top.game.cover; else image.remove(); }; hero.append(image); }
    const total = (count, text) => el('div', '', el('b', '', String(count)), el('span', '', text));
    const word = text => text.replace(/^\S+\s/, '');
    const favourite = button('ys-favourite', () => openGame(top.game), `${t('Гра року')}: `, el('b', '', top.game.title), ` · ${hoursShort(top.ms)}`);
    favourite.dataset.statsGame = top.game.id;
    hero.append(el('div', 'ys-hero-actions', select, picture), el('div', 'ys-hero-info',
      el('h2', '', t('Твій рік у іграх')), el('div', 'ys-total', hoursShort(yearMs)), favourite,
      el('div', 'ys-totals', total(count, word(sessionText(count))), total(activeDays, t(activeDaysWord(activeDays))), total(yearGames.length, word(gameText(yearGames.length))), total(hours(yearMs / Math.max(1, count)), t('Середня сесія')))));

    const rows = el('div', 'ys-ranks');
    const drawRows = all => rows.replaceChildren(...yearGames.slice(0, all ? undefined : TOP_ROWS).map(({ game, ms, count: played }, index) => {
      const fill = el('i');
      fill.style.width = `${Math.max(2, ms / (top.ms || 1) * 100)}%`;
      const row = button('ys-rank', () => openGame(game), el('span', 'ys-place', String(index + 1)), art(game), el('span', 'ys-rank-main', el('b', '', game.title), el('span', 'ys-track', fill)), el('span', 'ys-rank-time', hoursShort(ms)));
      row.dataset.statsGame = game.id;
      row.title = `${game.title}: ${hours(ms)} · ${sessionText(played)}`;
      return row;
    }));
    drawRows(false);
    let all = null;
    if (yearGames.length > TOP_ROWS) {
      const label = open => open ? t('Показати менше') : `${t('Усі')} ${yearGames.length}`;
      all = button('detail-link', () => { const open = all.getAttribute('aria-expanded') !== 'true'; all.setAttribute('aria-expanded', String(open)); all.textContent = label(open); drawRows(open); }, label(false));
      all.id = 'stats-all-games';
      all.setAttribute('aria-expanded', 'false');
    }

    const monthDetail = el('div', 'ys-note');
    monthDetail.id = 'stats-month-detail';
    monthDetail.setAttribute('aria-live', 'polite');
    const showMonth = index => { monthDetail.textContent = monthText(index); };
    const peak = months.indexOf(Math.max(...months));
    showMonth(peak);
    const weekdays = days?.weekdays || [], bestDay = weekdays.indexOf(Math.max(...weekdays));

    const record = (title, game, detail) => { const node = button('ys-record', () => openGame(game), art(game), el('span', '', el('small', '', title), el('b', '', game.title), el('small', '', detail))); node.dataset.statsGame = game.id; return node; };
    const platforms = new Map();
    yearGames.forEach(({ game, ms }) => platforms.set(game.platform || 'Other', (platforms.get(game.platform || 'Other') || 0) + ms));

    root.replaceChildren(el('div', 'ys', hero, days && calendar(data, { t, monthNames, dayText }), el('div', 'ys-cols',
      el('div', 'ys-col',
        panel(t('Топ ігор за часом'), all, rows),
        recent.length > 0 && panel(t('Останні сесії'), null, ...recent.slice(0, 5).map(session => line(session.game.title, `${date(session.start)} · ${hours(session.dur)}`, () => openGame(session.game))))),
      el('div', 'ys-col',
        panel(t('Активність по місяцях'), null, columns(months.map((value, index) => ({ value, label: monthNames[index] })), { selected: peak, format: hoursShort, onPick: showMonth }), monthDetail),
        days && panel(t('Дні тижня'), null, columns(weekdays.map((value, index) => ({ value, label: weekdayShort[index], name: weekdayNames[index] })), { selected: bestDay, format: hoursShort }))),
      el('div', 'ys-col ys-side',
        panel(t('Рекорди року'), null,
          longest && record(t('Найдовша сесія'), longest.game, `${hours(longest.dur)} ${t('без перерви')}`),
          recurring && record(t('Найчастіше повертався'), recurring.game, sessionText(recurring.count)),
          line(t('Найдовша серія'), daysText(data.streak ?? days.streak)),
          days && line(t('Найкращий день тижня'), weekdayNames[bestDay]),
          ...(platforms.size > 1 ? [...platforms].sort((a, b) => b[1] - a[1]).map(([name, ms]) => line(t(name), hoursShort(ms))) : []))))));
  }

  global.createStatsUi = () => ({ render, panel, line, el, buildYearCalendar });
})(window);
