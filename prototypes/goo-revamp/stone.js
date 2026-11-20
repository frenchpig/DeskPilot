/* Piedra pulida procedural: ruido de valor periódico en varias octavas más vetas finas, generada una vez como baldosa sin costuras y expuesta como variables CSS (data URL). */
const hash = (x, y, s) => { const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return n - Math.floor(n); };
const wrap = (n, p) => ((n % p) + p) % p;

/** Ruido de valor suave con periodo entero `p` en ambos ejes y semilla `s`. */
function vnoise(x, y, s, p) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(wrap(ix, p), wrap(iy, p), s), b = hash(wrap(ix + 1, p), wrap(iy, p), s), c = hash(wrap(ix, p), wrap(iy + 1, p), s), d = hash(wrap(ix + 1, p), wrap(iy + 1, p), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Baldosa de piedra de `size` px con la luminosidad base `l` (0..255) y una tinta fría (r,g,b). */
function slab(size, l, tint, seed) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = x / size * 4, fy = y / size * 4;
    const fbm = vnoise(fx, fy, seed, 4) * 0.5 + vnoise(fx * 2, fy * 2, seed + 1, 8) * 0.3 + vnoise(fx * 4, fy * 4, seed + 2, 16) * 0.2;
    const vein = Math.pow(1 - Math.abs(vnoise(fx, fy, seed + 5, 4) * 2 - 1), 22) * 0.45;
    const grain = (hash(x, y, seed) - 0.5) * 0.045;
    const v = l * (0.86 + fbm * 0.28 + grain) + vein * 30;
    const i = (y * size + x) * 4;
    img.data[i] = v * tint[0]; img.data[i + 1] = v * tint[1]; img.data[i + 2] = v * tint[2]; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}

/** Publica `--stone` (paneles), `--stone-deep` (campos hundidos) y `--stone-lift` (botones) en :root. */
export function installStone() {
  const root = document.documentElement.style;
  root.setProperty('--stone', `url(${slab(256, 30, [1, 1, 1.07], 3)})`);
  root.setProperty('--stone-deep', `url(${slab(192, 15, [0.95, 0.98, 1.1], 7)})`);
  root.setProperty('--stone-lift', `url(${slab(192, 46, [1, 1.02, 1.1], 11)})`);
}
