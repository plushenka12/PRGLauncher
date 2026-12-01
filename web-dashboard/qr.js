// A small QR code encoder for links: byte mode, error correction level M,
// versions 1–10 (up to 213 bytes). Returns rows of booleans, true = dark.
(function exposeQr(global) {
  // Per version: codewords per block for error correction, then the blocks'
  // data sizes (level M).
  const EC = [null, [10, [16]], [16, [28]], [26, [44]], [18, [32, 32]], [24, [43, 43]], [16, [27, 27, 27, 27]], [18, [31, 31, 31, 31]], [22, [38, 38, 39, 39]], [22, [36, 36, 36, 37, 37]], [26, [43, 43, 43, 43, 44]]];
  const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

  const EXP = new Array(512), LOG = new Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 285; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const times = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

  function correction(data, count) {
    let generator = [1];
    for (let i = 0; i < count; i++) {
      const next = new Array(generator.length + 1).fill(0);
      generator.forEach((value, index) => { next[index] ^= value; next[index + 1] ^= times(value, EXP[i]); });
      generator = next;
    }
    const rest = [...data, ...new Array(count).fill(0)];
    for (let i = 0; i < data.length; i++) {
      const factor = rest[i];
      if (factor) generator.forEach((value, index) => { rest[i + index] ^= times(value, factor); });
    }
    return rest.slice(data.length);
  }

  function codewords(bytes, version) {
    const [count, blocks] = EC[version];
    const capacity = blocks.reduce((sum, size) => sum + size, 0);
    const bits = [];
    const push = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1); };
    push(4, 4);
    push(bytes.length, version < 10 ? 8 : 16);
    bytes.forEach(byte => push(byte, 8));
    for (let i = 0; i < 4 && bits.length < capacity * 8; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let pad = 0xEC; data.length < capacity; pad ^= 0xFD) data.push(pad);
    let offset = 0;
    const dataBlocks = blocks.map(size => data.slice(offset, offset += size));
    const ecBlocks = dataBlocks.map(block => correction(block, count));
    const result = [];
    for (let i = 0; i < Math.max(...blocks); i++) dataBlocks.forEach(block => { if (i < block.length) result.push(block[i]); });
    for (let i = 0; i < count; i++) ecBlocks.forEach(block => result.push(block[i]));
    return result;
  }

  const MASKS = [(r, c) => (r + c) % 2, r => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2, (r, c) => (r * c) % 2 + (r * c) % 3, (r, c) => ((r * c) % 2 + (r * c) % 3) % 2, (r, c) => ((r + c) % 2 + (r * c) % 3) % 2].map(rule => (r, c) => rule(r, c) === 0);
  const bch = (value, poly, length) => { let rest = value << length; const top = Math.floor(Math.log2(poly)); for (let i = Math.floor(Math.log2(rest || 1)); i >= top; i--) if ((rest >> i) & 1) rest ^= poly << (i - top); return (value << length) | rest; };

  function penalty(grid) {
    const size = grid.length;
    let score = 0, dark = 0;
    const lines = [...grid, ...grid.map((_, c) => grid.map(row => row[c]))];
    for (const line of lines) {
      let run = 1;
      for (let i = 1; i <= size; i++) { if (i < size && line[i] === line[i - 1]) run++; else { if (run >= 5) score += run - 2; run = 1; } }
      const text = line.map(Number).join('');
      for (const pattern of ['10111010000', '00001011101']) for (let at = text.indexOf(pattern); at >= 0; at = text.indexOf(pattern, at + 1)) score += 40;
    }
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (grid[r][c]) dark++;
      if (r && c && grid[r][c] === grid[r - 1][c] && grid[r][c] === grid[r][c - 1] && grid[r][c] === grid[r - 1][c - 1]) score += 3;
    }
    return score + Math.floor(Math.abs(dark / size / size - 0.5) * 20) * 10;
  }

  function encode(text) {
    const bytes = [...new TextEncoder().encode(String(text))];
    const version = EC.findIndex((entry, index) => entry && bytes.length + (index < 10 ? 2 : 3) <= entry[1].reduce((sum, size) => sum + size, 0));
    if (version < 1) throw new Error('The text is too long for a QR code');
    const size = version * 4 + 17;
    const grid = Array.from({ length: size }, () => new Array(size).fill(null));
    const set = (r, c, dark) => { if (r >= 0 && c >= 0 && r < size && c < size) grid[r][c] = Boolean(dark); };
    for (const [r, c] of [[0, 0], [0, size - 7], [size - 7, 0]]) for (let y = -1; y <= 7; y++) for (let x = -1; x <= 7; x++) set(r + y, c + x, y >= 0 && y <= 6 && x >= 0 && x <= 6 && (y === 0 || y === 6 || x === 0 || x === 6 || (y >= 2 && y <= 4 && x >= 2 && x <= 4)));
    for (const r of ALIGN[version]) for (const c of ALIGN[version]) if (grid[r][c] === null) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(r + y, c + x, Math.max(Math.abs(y), Math.abs(x)) !== 1);
    for (let i = 8; i < size - 8; i++) { if (grid[6][i] === null) set(6, i, i % 2 === 0); if (grid[i][6] === null) set(i, 6, i % 2 === 0); }
    const format = (value, target = grid) => {
      const bits = bch(value, 0x537, 10) ^ 0x5412;
      for (let i = 0; i < 15; i++) {
        const dark = Boolean((bits >> i) & 1);
        if (i < 6) target[i][8] = dark; else if (i < 8) target[i + 1][8] = dark; else target[size - 15 + i][8] = dark;
        if (i < 8) target[8][size - 1 - i] = dark; else if (i < 9) target[8][7] = dark; else target[8][14 - i] = dark;
      }
      target[size - 8][8] = true;
    };
    format(0);
    if (version >= 7) { const bits = bch(version, 0x1F25, 12); for (let i = 0; i < 18; i++) { const dark = (bits >> i) & 1; set(Math.floor(i / 3), size - 11 + i % 3, dark); set(size - 11 + i % 3, Math.floor(i / 3), dark); } }
    const free = [];
    for (let right = size - 1, up = true; right > 0; right -= 2, up = !up) {
      if (right === 6) right--;
      for (let i = 0; i < size; i++) for (const c of [right, right - 1]) { const r = up ? size - 1 - i : i; if (grid[r][c] === null) free.push([r, c]); }
    }
    const bits = codewords(bytes, version).flatMap(word => [7, 6, 5, 4, 3, 2, 1, 0].map(i => (word >> i) & 1));
    let best = null;
    MASKS.forEach((mask, index) => {
      const candidate = grid.map(row => [...row]);
      free.forEach(([r, c], i) => { candidate[r][c] = Boolean((bits[i] || 0) ^ (mask(r, c) ? 1 : 0)); });
      format(index, candidate); // level M is 00
      const score = penalty(candidate);
      if (!best || score < best.score) best = { score, grid: candidate };
    });
    return best.grid;
  }

  // Dark modules on white with the required quiet zone, as an SVG element.
  function svg(text, label = '') {
    const grid = encode(text), size = grid.length + 8, ns = 'http://www.w3.org/2000/svg';
    const root = document.createElementNS(ns, 'svg');
    root.setAttribute('viewBox', `0 0 ${size} ${size}`);
    root.setAttribute('role', 'img');
    root.setAttribute('aria-label', label);
    root.setAttribute('shape-rendering', 'crispEdges');
    const back = document.createElementNS(ns, 'rect');
    back.setAttribute('width', size); back.setAttribute('height', size); back.setAttribute('fill', '#fff');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', grid.flatMap((row, r) => row.map((dark, c) => (dark ? `M${c + 4} ${r + 4}h1v1h-1z` : ''))).join(''));
    path.setAttribute('fill', '#000');
    root.append(back, path);
    return root;
  }

  global.PRGQr = { encode, svg };
})(typeof window !== 'undefined' ? window : globalThis);
