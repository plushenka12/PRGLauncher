// The year recap as a tall picture for a phone (1080×1920), drawn in the
// browser. Used by the launcher and by the guest site; nothing is uploaded.
(function exposeRecapImage(global) {
  const W = 1080, H = 1920, M = 84;
  const FONT = 'Manrope, Inter, "Segoe UI", system-ui, sans-serif';

  // A cover that its server does not allow to be read is left out, so the
  // picture can still be saved.
  function loadCover(url) {
    if (!/^https:\/\//.test(String(url || ''))) return Promise.resolve(null);
    return new Promise(resolve => {
      const image = new Image();
      const timer = setTimeout(() => resolve(null), 8000);
      image.crossOrigin = 'anonymous';
      image.onload = () => { clearTimeout(timer); resolve(image); };
      image.onerror = () => { clearTimeout(timer); resolve(null); };
      // A distinct address: the page may have cached the same picture without
      // the permission to read it.
      image.src = `${url}${url.includes('?') ? '&' : '?'}prg=recap`;
    });
  }

  function wrap(ctx, text, width, lines) {
    const result = [];
    let line = '';
    for (const word of String(text || '—').split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (!line || ctx.measureText(next).width <= width) line = next; else { result.push(line); line = word; }
    }
    result.push(line);
    const shown = result.slice(0, lines);
    if (result.length > lines) shown[lines - 1] += '…';
    return shown.map(value => { while (ctx.measureText(value).width > width && value.length > 2) value = `${value.slice(0, -2)}…`; return value; });
  }

  function cover(ctx, image, x, y, width, height, radius) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    ctx.clip();
    if (image) {
      const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
      ctx.drawImage(image, x + (width - image.naturalWidth * scale) / 2, y + (height - image.naturalHeight * scale) / 2, image.naturalWidth * scale, image.naturalHeight * scale);
    } else { ctx.fillStyle = '#1b3340'; ctx.fillRect(x, y, width, height); }
    ctx.restore();
  }

  // data: { year, title, hours, labels, stats: [[value, label]…], top: [{title, cover, time}…], months: [ms × 12], footer }
  async function draw(data) {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    await document.fonts?.ready;
    const covers = await Promise.all(data.top.slice(0, 5).map(item => loadCover(item.cover)));
    const text = (value, x, y, size, color, weight = 700, align = 'left') => { ctx.font = `${weight} ${size}px ${FONT}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(value, x, y); };

    ctx.fillStyle = '#0b1218'; ctx.fillRect(0, 0, W, H);
    cover(ctx, covers[0], 0, 0, W, 860, 0);
    const fade = ctx.createLinearGradient(0, 0, 0, 870);
    fade.addColorStop(0, 'rgba(11,18,24,.62)'); fade.addColorStop(0.35, 'rgba(11,18,24,.12)'); fade.addColorStop(0.72, 'rgba(11,18,24,.82)'); fade.addColorStop(1, '#0b1218');
    ctx.fillStyle = fade; ctx.fillRect(0, 0, W, 872);

    text(String(data.year), M, 150, 76, '#a8e8b9', 800);
    text(data.title, M, 206, 36, '#f2f7f2', 700);
    const best = data.top[0];
    ctx.font = `800 70px ${FONT}`;
    const name = wrap(ctx, best?.title, W - 2 * M, 2);
    text(data.labels.gameOfYear, M, 702 - (name.length - 1) * 78, 32, '#a8e8b9');
    name.forEach((line, index) => text(line, M, 778 - (name.length - 1 - index) * 78, 70, '#f2f7f2', 800));
    text(best ? best.time : '', M, 838, 40, '#cfe0da');

    data.stats.slice(0, 4).forEach(([value, label], index) => {
      const x = M + (index % 2) * ((W - 2 * M) / 2), y = 960 + Math.floor(index / 2) * 150;
      text(String(value), x, y, 66, '#f2f7f2', 800);
      text(label, x, y + 46, 30, '#b8c8c4', 600);
    });

    data.top.slice(1, 5).forEach((item, index) => {
      const y = 1236 + index * 108;
      cover(ctx, covers[index + 1], M, y, 152, 86, 14);
      ctx.font = `700 34px ${FONT}`;
      text(wrap(ctx, item.title, W - 2 * M - 152 - 28 - 190, 1)[0], M + 180, y + 55, 34, '#f2f7f2');
      text(item.time, W - M, y + 55, 34, '#a8e8b9', 800, 'right');
    });

    const peak = Math.max(1, ...data.months), step = (W - 2 * M) / 12;
    data.months.forEach((value, index) => {
      const height = Math.max(6, Math.round(value / peak * 96));
      ctx.fillStyle = value === peak ? '#a8e8b9' : '#3d5d63';
      ctx.beginPath(); ctx.roundRect(M + index * step + 6, 1798 - height, step - 12, height, 8); ctx.fill();
    });
    text(data.footer, W / 2, 1866, 28, '#b8c8c4', 600, 'center');
    return new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('No picture'))), 'image/png'));
  }

  // The share sheet on a phone that takes files, otherwise a download.
  async function share(data) {
    const file = new File([await draw(data)], `PRG-Recap-${data.year}.png`, { type: 'image/png' });
    try {
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: `PRG Recap ${data.year}` }); return 'shared'; }
    } catch (error) { if (error?.name === 'AbortError') return 'cancelled'; }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    return 'saved';
  }

  // One year of the published dashboard as the picture's data.
  function fromYear(recap, { hours, labels, title, footer }) {
    const games = Array.isArray(recap?.games) ? recap.games : [];
    return {
      year: recap.year, title, footer, labels,
      stats: [[hours(recap.playtime || 0), labels.played], [String(recap.sessions || 0), labels.sessions], [String(recap.activeDays || 0), labels.days], [String(games.length), labels.games]],
      top: games.slice(0, 5).map(game => ({ title: game.title, cover: game.cover, time: hours(game.playtime || 0) })),
      months: Array.from({ length: 12 }, (_, index) => Math.max(0, Number(recap.monthly?.[index]) || 0)),
    };
  }

  global.PRGRecapImage = { draw, share, fromYear };
})(window);
