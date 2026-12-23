// The guest site's year recap: the launcher's statistics page drawn from the
// published snapshot, with the owner's public reviews under it.
(function exposeRecap(global) {
  const MONTHS = ['Січ', 'Лют', 'Бер', 'Кві', 'Тра', 'Чер', 'Лип', 'Сер', 'Вер', 'Жов', 'Лис', 'Гру'];
  const num = value => Math.max(0, Number(value) || 0);
  const hours = ms => num(ms) < 3600000 ? `${Math.round(num(ms) / 60000)} хв` : `${(num(ms) / 3600000).toFixed(1).replace('.', ',')} год`;
  const hoursShort = ms => num(ms) < 36000000 ? hours(ms) : `${Math.round(num(ms) / 3600000)} год`;
  const plural = (one, few, many) => count => {
    const last = count % 10, teen = count % 100 > 10 && count % 100 < 15;
    return `${count} ${!teen && last === 1 ? one : !teen && last >= 2 && last <= 4 ? few : many}`;
  };
  const sessionText = plural('сесія', 'сесії', 'сесій');
  const weekday = (index, style) => new Date(2024, 0, 1 + index).toLocaleDateString('uk-UA', { weekday: style });
  const weekdays = style => Array.from({ length: 7 }, (_, index) => weekday(index, style));
  let selected = Number(new URLSearchParams(location.search).get('year')) || null;

  // One entry per played day. The snapshot keeps the last 365 played days, so
  // an older year may be cut: then there is no calendar rather than a wrong one.
  function yearDays(dashboard, year, firstPlayedAt) {
    const all = (Array.isArray(dashboard.activity) ? dashboard.activity : []).filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day?.date));
    const days = all.filter(day => Number(day.date.slice(0, 4)) === year);
    if (!days.length) return null;
    const oldest = all.reduce((first, day) => day.date < first ? day.date : first, all[0].date);
    if (all.length >= 365 && new Date(`${oldest}T00:00:00`).getTime() > num(firstPlayedAt)) return null;
    return days.map(day => { const [y, m, d] = day.date.split('-').map(Number); return { start: new Date(y, m - 1, d, 12).getTime(), dur: num(day.playtime) }; });
  }

  function renderReviews(dashboard, openGame) {
    const { el } = global.createStatsUi();
    const reviews = (Array.isArray(dashboard.publicReviews) ? dashboard.publicReviews : []).filter(review => typeof review?.markdown === 'string' && review.markdown.trim()).sort((a, b) => num(b.updatedAt) - num(a.updatedAt));
    document.getElementById('reviews-section').hidden = !reviews.length;
    document.getElementById('reviews-list').replaceChildren(...reviews.map(review => {
      const text = review.markdown.replace(/^\s*[-*]\s+/gm, '').replace(/[#*`>[\]]/g, '').replace(/\s+/g, ' ').trim();
      const node = el('button', 'review-card', el('span', 'ys-art', global.PRGLibrary.coverEl(review)), el('span', '', el('b', '', String(review.title || 'Гра')), review.rating ? el('small', '', `★ ${num(review.rating)}`) : '', el('em', '', text.length > 130 ? `${text.slice(0, 130)}…` : text)));
      node.type = 'button';
      node.dataset.review = String(review.gameId || '');
      node.onclick = () => openGame(review);
      return node;
    }));
  }

  // False when there is nothing published to show.
  function render(dashboard) {
    const root = document.getElementById('year-recap');
    const ui = global.createStatsUi();
    const openGame = game => global.PRGLibrary.openGame(game);
    const years = Object.keys(dashboard?.yearly || {}).map(Number).filter(Boolean).sort((a, b) => b - a);
    if (!dashboard || (!years.length && !dashboard.publicReviews?.length)) return false;
    document.getElementById('updated').textContent = `Оновлено ${new Date(dashboard.updatedAt || Date.now()).toLocaleString('uk-UA', { dateStyle: 'medium', timeStyle: 'short' })}`;
    renderReviews(dashboard, openGame);
    if (!years.includes(selected)) selected = years.includes(new Date().getFullYear()) ? new Date().getFullYear() : years[0];
    const recap = dashboard.yearly?.[selected];
    const yearGames = (Array.isArray(recap?.games) ? recap.games : []).filter(game => game && typeof game.title === 'string').map(game => ({ game, ms: num(game.playtime), count: num(game.sessions) }));
    if (!yearGames.length) { root.replaceChildren(ui.el('p', 'library-empty', 'Ігрових сесій поки немає.')); return true; }
    const longest = yearGames.reduce((best, item) => num(item.game.longestSession) > num(best.game.longestSession) ? item : best);
    const recurring = yearGames.reduce((best, item) => item.count > best.count ? item : best);
    const byTitle = title => yearGames.find(item => item.game.title === title)?.game;
    const months = MONTHS.map((_, index) => num(recap.monthly?.[index]));
    const days = yearDays(dashboard, selected, recap.firstPlayedAt);
    const year = selected;
    ui.render(root, {
      year, years, count: num(recap.sessions), activeDays: num(recap.activeDays), streak: num(recap.longestStreak), yearGames, yearMs: num(recap.playtime), months, recurring,
      longest: num(longest.game.longestSession) ? { game: longest.game, dur: longest.game.longestSession } : null,
      recent: (Array.isArray(dashboard.recentSessions) ? dashboard.recentSessions : []).filter(session => session && new Date(session.start).getFullYear() === year && byTitle(session.title)).map(session => ({ game: byTitle(session.title), start: session.start, dur: num(session.duration) })),
      calendar: days && ui.buildYearCalendar(days, year)
    }, {
      t: text => text === 'Твій рік у іграх' ? 'Мій рік у іграх' : text, hours, hoursShort, sessionText,
      date: ts => new Date(ts).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' }),
      gameText: plural('гра', 'гри', 'ігор'), daysText: plural('день', 'дні', 'днів'),
      monthText: index => `${MONTHS[index]}: ${hours(months[index])}`,
      dayText: day => `${new Date(day.at).toLocaleDateString('uk-UA', { weekday: 'short', day: 'numeric', month: 'long' })} · ${day.count ? hours(day.ms) : 'Без ігор'}`,
      monthNames: MONTHS, weekdayNames: weekdays('long'), weekdayShort: weekdays('short'),
      coverEl: game => global.PRGLibrary.coverEl(game), heroImage: global.PRGLibrary.coverUrl(yearGames[0].game.cover) || '', openGame,
      onYear: value => { selected = Number(value); render(dashboard); document.getElementById('stats-year-select')?.focus({ preventScroll: true }); },
      onPicture: async button => {
        button.disabled = true;
        try { await global.PRGRecapImage.share(global.PRGRecapImage.fromYear({ ...recap, year }, { hours, title: 'Мій рік у іграх', footer: location.host, labels: { gameOfYear: 'Гра року', played: 'награно', sessions: 'сесій', days: 'активних днів', games: 'ігор зіграно' } })); }
        catch { global.PRGLibrary.toast('Не вдалося створити картинку'); }
        finally { button.disabled = false; }
      }
    });
    fitHero(root.querySelector('.ys-hero > img'));
    return true;
  }

  // A small store picture would be stretched over the whole banner: it stays
  // whole on the right, over a blurred copy of itself.
  function fitHero(image) {
    if (!image) return;
    const check = () => {
      if (!image.naturalWidth || image.naturalWidth >= 1000 || !image.isConnected || image.nextElementSibling?.matches('.hero-whole')) return;
      const whole = image.cloneNode();
      whole.className = 'hero-whole';
      image.classList.add('hero-blur');
      image.after(whole);
    };
    if (image.complete) check(); else image.addEventListener('load', check, { once: true });
  }

  global.PRGRecap = { render };
})(window);
