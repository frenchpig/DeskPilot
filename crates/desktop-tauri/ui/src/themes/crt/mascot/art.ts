/**
 * Arte procedural de las mascotas CRT (terminal VT100, búho de fósforo, casete), portado del prototipo
 * `prototypes/crt-revamp/mascot-art.js`. Se dibuja en una rejilla de 24×26 «unidades»; la versión grande usa escala 2
 * (medias unidades) y añade detalle. Cada mascota expone `ground` (suelo, no salta), `body` (se deforma al cambiar de
 * canal) y `top` (flotantes sin deformar).
 */

/** Estados que dibuja el arte. */
export type ArtState = 'running' | 'waiting' | 'idle' | 'error';
/** Mascotas con arte propio. */
export type ArtKind = 'terminal' | 'owl' | 'cassette';

/** Parámetros de la pose de un fotograma. */
export interface Pose {
  st: ArtState;
  /** Segundos de la animación (0 con la pose congelada). */
  t: number;
  /** Fotograma entero (12 por segundo). */
  n: number;
  /** Escala de la rejilla. */
  s: number;
  /** Párpado: 0 abierto, 1 cerrado. */
  lid: number;
  /** Mirada, de -1 a 1. */
  gx: number;
  gy: number;
  /** Cuánto se ha acercado el puntero (0..1). */
  up: number;
  /** Alegría tras un toque (0..1). */
  happy: number;
  /** Respiración en unidades de la rejilla. */
  by: number;
  /** Salto del toque. */
  lift: number;
  shakeX: number;
}

/** Pincel sobre un canvas lógico; `ox`/`oy` desplazan todo lo que se pinta después. */
export interface Brush {
  s: number;
  ox: number;
  oy: number;
  q(v: number): number;
  alpha(a: number): void;
  px(x: number, y: number, c: string): void;
  r(x: number, y: number, w: number, h: number, c: string): void;
  d(x: number, y: number, c: string): void;
  line(x0: number, y0: number, x1: number, y1: number, c: string, th?: number): void;
  disc(cx: number, cy: number, rad: number, c: string, y0?: number, y1?: number): void;
  text(str: string, x: number, y: number, c: string): void;
  bm(rows: readonly string[], x: number, y: number, c: string): void;
}

/** Una mascota: tres capas que el controlador compone. */
export interface Art {
  ground(Z: Brush, P: Pose): void;
  body(Z: Brush, P: Pose): void;
  top(Z: Brush, P: Pose): void;
}

/** Paleta de fósforo ámbar del prototipo (con los acentos verde/rojo encendidos). */
export const C = { dark: '#3a2800', mid: '#b36b00', fg: '#ffb000', hi: '#ffcc66', ok: '#7dff7d', err: '#ff5a3c' } as const;
/** Color de los corazones y los fogonazos que salen al tocar la mascota. */
export const SPARK = { heart: '#ff5a3c', bang: '#ffcc66' } as const;

const GLASS = '#140c00';
const GLASS2 = '#0c0700';
const ERRG = '#2a0a05';
const errDim = (): string => '#8a2a18';

/** Fuente bitmap 3×5 con los signos que usan las mascotas (lo que falta se dibuja en blanco, como en el prototipo). */
const GLYPH: Readonly<Record<string, string>> = {
  0: '111101101101111', 1: '010110010010111', A: '111101111101101', E: '111100111100111', R: '111101110101101',
  Z: '111001010100111', ' ': '000000000000000', '?': '110001010000010', '>': '100010001010100',
};

export const HEART = ['.1.1.', '11111', '11111', '.111.', '..1..'] as const;
export const BANG = ['1', '1', '1', '.', '1'] as const;
const NOTE = ['..11', '..1.', '..1.', '11..', '11..'] as const;

/** Onda senoidal de `hz` ciclos por segundo con fase `ph` (en ciclos). */
export const wave = (t: number, hz: number, ph = 0): number => Math.sin((t * hz + ph) * Math.PI * 2);
const cyc = (t: number, hz: number): number => Math.floor(t * hz);
/** Ruido determinista en [0, 1) a partir de un número. */
export const hash = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const clamp = (v: number, a = -1, b = 1): number => Math.max(a, Math.min(b, v));

/**
 * Pincel en unidades de la rejilla sobre un canvas lógico escalado por `s`.
 *
 * @param g contexto 2D del canvas lógico.
 * @param s escala (1 = una unidad por píxel, 2 = media unidad).
 * @returns el pincel.
 */
export function brush(g: CanvasRenderingContext2D, s: number): Brush {
  const fill = (c: string): void => {
    g.fillStyle = c;
  };
  const z: Brush = {
    s,
    ox: 0,
    oy: 0,
    q: (v) => Math.round(v * s) / s,
    alpha: (a) => {
      g.globalAlpha = a;
    },
    px: (x, y, c) => {
      fill(c);
      g.fillRect(x, y, 1, 1);
    },
    r: (x, y, w, h, c) => {
      const X = Math.round((x + z.ox) * s);
      const Y = Math.round((y + z.oy) * s);
      fill(c);
      g.fillRect(X, Y, Math.max(1, Math.round((x + z.ox + w) * s) - X), Math.max(1, Math.round((y + z.oy + h) * s) - Y));
    },
    d: (x, y, c) => z.px(Math.round((x + z.ox) * s), Math.round((y + z.oy) * s), c),
    line: (x0, y0, x1, y1, c, th = 1) => {
      let ax = Math.round((x0 + z.ox) * s);
      let ay = Math.round((y0 + z.oy) * s);
      const bx = Math.round((x1 + z.ox) * s);
      const by = Math.round((y1 + z.oy) * s);
      const T = Math.max(1, Math.round(th * s));
      const dx = Math.abs(bx - ax);
      const dy = -Math.abs(by - ay);
      const sx = ax < bx ? 1 : -1;
      const sy = ay < by ? 1 : -1;
      let err = dx + dy;
      fill(c);
      for (let n = 0; n < 400; n++) {
        g.fillRect(ax, ay, T, T);
        if (ax === bx && ay === by) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; ax += sx; }
        if (e2 <= dx) { err += dx; ay += sy; }
      }
    },
    disc: (cx, cy, rad, c, y0 = -Infinity, y1 = Infinity) => {
      const X = (cx + z.ox) * s;
      const Y = (cy + z.oy) * s;
      const R = rad * s;
      fill(c);
      for (let j = Math.floor(Y - R); j <= Math.ceil(Y + R); j++) {
        const uy = (j + 0.5) / s - z.oy;
        if (uy < y0 || uy >= y1) continue;
        const dy = j + 0.5 - Y;
        if (Math.abs(dy) > R) continue;
        const hw = Math.sqrt(R * R - dy * dy);
        const a = Math.round(X - hw);
        const b = Math.round(X + hw);
        if (b > a) g.fillRect(a, j, b - a, 1);
      }
    },
    text: (str, x, y, c) => {
      [...str].forEach((ch, n) => {
        const bits = GLYPH[ch] ?? GLYPH[' '];
        for (let i = 0; i < 15; i++) if (bits[i] === '1') z.r(x + n * 4 + (i % 3), y + Math.floor(i / 3), 1, 1, c);
      });
    },
    bm: (rows, x, y, c) => rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '1') z.r(x + i, y + j, 1, 1, c); })),
  };
  return z;
}

/* ───────── piezas comunes ───────── */

function floor(Z: Brush, P: Pose, w: number): void {
  const w2 = Math.max(6, w - P.lift * 1.3);
  Z.r(12 - w2 / 2, 24, w2, 1, C.dark);
  Z.r(12 - w2 / 2 + 1, 24, w2 - 2, 1, C.mid);
  if (Z.s > 1) for (let i = 0; i < w2 - 2; i += 2) Z.r(12 - w2 / 2 + 1 + i, 24, 1, 0.5, C.dark);
}

type ArmPose = 'rest' | 'type' | 'raise' | 'flail' | 'pump' | 'sag';

/** Brazo corto. Lado 0 izquierda, 1 derecha. */
function arm(Z: Brush, side: 0 | 1, pose: ArmPose, P: Pose, y0 = 14): void {
  const t = P.t;
  const X = (x: number): number => (side ? 23 - x : x);
  let ex = 1;
  let ey = y0 + 5;
  if (pose === 'type') { ex = 5; ey = (cyc(t, 9) + side) % 2 ? 21 : 19.5; }
  else if (pose === 'raise') { ex = 1 + wave(t, 3) * 0.8; ey = 6.5 + wave(t, 3, 0.25) * 1.2; }
  else if (pose === 'flail') { const w = wave(t, 4.5, side * 0.5); ex = 1 + Math.abs(w) * 2; ey = 8 + (w + 1) * 5; }
  else if (pose === 'pump') { ey = 8 + (wave(t, 3.2, side * 0.5) + 1) * 4; }
  else if (pose === 'sag') { ey = y0 + 6; }
  Z.line(X(2), y0, X(ex), ey, C.dark, 2);
  Z.line(X(2), y0, X(ex), ey, C.mid, 1);
  Z.r(X(ex) - 1, ey - 1, 2, 2, C.hi);
}

function smoke(Z: Brush, P: Pose, x: number, y: number): void {
  for (let i = 0; i < 4; i++) {
    const ph = (P.t * 0.65 + i * 0.25) % 1;
    Z.alpha(0.8 * (1 - ph));
    Z.disc(x + wave(P.t, 0.7, i * 0.3) * 1.2 + i - 1.5, y - ph * 7, 0.8 + ph * 1.8, i % 2 ? C.mid : C.fg);
  }
  Z.alpha(1);
}

function sparks(Z: Brush, P: Pose, x: number, y: number, n = 3): void {
  for (let i = 0; i < n; i++) {
    const k = cyc(P.t, 14) + i * 7;
    if (hash(k) > 0.35) Z.r(x + (hash(k + 1) - 0.5) * 7, y + (hash(k + 2) - 0.5) * 5, 1, 1, hash(k + 3) > 0.5 ? C.err : C.hi);
  }
}

function zeds(Z: Brush, P: Pose, x: number, y: number): void {
  const ph = (P.t * 0.45) % 1;
  const ph2 = (P.t * 0.45 + 0.5) % 1;
  Z.alpha(Math.min(1, 2.5 * (1 - ph)));
  Z.text('Z', x + ph * 2, y - ph * 3, C.fg);
  Z.alpha(Math.min(1, 2.5 * (1 - ph2)));
  const zx = x + 4 + ph2 * 2;
  const zy = y + 2 - ph2 * 2;
  Z.r(zx, zy, 3, 1, C.mid); Z.d(zx + 2, zy + 1, C.mid); Z.r(zx + 1, zy + 1, 1, 1, C.mid); Z.r(zx, zy + 2, 3, 1, C.mid);
  Z.alpha(1);
}

const pairs = (Z: Brush, pts: ReadonlyArray<readonly [number, number]>, c: string): void => pts.forEach(([x, y]) => Z.r(x, y, 1, 1, c));

/** Cuatro poses de brazos según el estado. */
function armPoses(P: Pose): [ArmPose, ArmPose] {
  if (P.st === 'running') return ['type', 'type'];
  if (P.st === 'waiting') return ['rest', 'raise'];
  if (P.st === 'error') return ['flail', 'flail'];
  return P.up > 0.5 ? ['pump', 'rest'] : ['sag', 'sag'];
}

/* ───────── 1 · TERMINAL VT100 ───────── */

function termEye(Z: Brush, x: number, y: number, w: number, h: number, P: Pose, col: string, glass: string): void {
  const s = Z.s;
  if (P.lid >= 0.95) { Z.r(x, y + h - 1, w, 1, C.mid); return; }
  const lr = Math.round(P.lid * h * s) / s;
  const pw = w > 3 ? 2 : 1;
  Z.r(x, y, w, h, col);
  const ox = Z.q((w - pw) * (0.5 + 0.5 * P.gx));
  const oy = Z.q((h - pw) * (0.5 + 0.5 * P.gy));
  Z.r(x + ox, y + oy, pw, pw, C.dark);
  if (s > 1) Z.d(x + ox + 0.5, y + oy, col);
  if (lr > 0) Z.r(x, y, w, lr, glass);
  if (s > 1) ([[x, y], [x + w - 0.5, y], [x, y + h - 0.5], [x + w - 0.5, y + h - 0.5]] as const).forEach(([a, b]) => Z.d(a, b, glass));
}

function termX(Z: Brush, x: number, y: number, c: string): void {
  pairs(Z, [[x, y], [x + 2, y], [x + 1, y + 1], [x, y + 2], [x + 2, y + 2]], c);
}

function happyEye(Z: Brush, x: number, y: number, c: string, w = 3): void {
  Z.r(x, y + 2, 1, 1, c); Z.r(x + 1, y + 1, w - 2, 1, c); Z.r(x + w - 1, y + 2, 1, 1, c);
}

function terminalFace(Z: Brush, P: Pose, glass: string): void {
  const { st, t } = P;
  const run = st === 'running';
  const wait = st === 'waiting';
  const idle = st === 'idle';
  const err = st === 'error';
  const happy = P.happy > 0 && !err;
  const smile = (happy || P.up > 0.5) && !err && !wait;
  const ey = wait ? 10 : 11;
  const L = wait ? 7 : 8;
  const R = 13;
  const w = wait ? 4 : 3;
  const h = wait ? 4 : 3;
  const col = idle ? C.mid : C.hi;
  if (err) { termX(Z, 8, 11, C.err); termX(Z, 13, 11, C.err); }
  else if (happy) { happyEye(Z, L, ey, C.hi); happyEye(Z, R, ey, C.hi); }
  else { termEye(Z, L, ey, w, h, P, col, glass); termEye(Z, R, ey, w, h, P, col, glass); }
  if (err) pairs(Z, [[9, 16], [10, 15], [11, 16], [12, 15], [13, 16], [14, 15]], C.err);
  else if (smile || happy) pairs(Z, [[9, 14], [10, 15], [11, 15], [12, 15], [13, 15], [14, 14]], C.hi);
  else if (wait) { Z.r(11, 15, 2, 2, C.hi); if (Z.s > 1) Z.r(11.5, 15.5, 1, 1, glass); }
  else if (run) {
    for (let i = 0; i < 4; i++) Z.r(10 + i, 15, 1, 1, cyc(t, 10) % 4 === i ? C.hi : C.mid);
    const fill = 2 + (cyc(t, 3) % 9);
    for (let i = 0; i < 10; i++) Z.r(7 + i, 16, 1, 1, i < fill ? C.fg : C.dark);
  } else { Z.r(11, 15, 2, 1, C.mid); if (cyc(t, 1.6) % 2) Z.r(14, 15, 1, 2, C.hi); }
}

const terminal: Art = {
  ground(Z, P) {
    floor(Z, P, 18);
    Z.r(4, 21, 16, 3, C.dark); Z.r(5, 21, 14, 2, C.mid); Z.r(5, 21, 14, 1, C.fg);
    for (let i = 0; i < 6; i++) {
      const lit = P.st === 'running' && hash(cyc(P.t, 12) + i * 3) > 0.55;
      Z.r(6 + i * 2, 22, 1, 1, lit ? C.hi : C.dark);
    }
    if (P.st === 'running') Z.r(17, 22, 1, 1, C.hi);
  },
  body(Z, P) {
    const { st, t } = P;
    const run = st === 'running';
    const wait = st === 'waiting';
    const idle = st === 'idle';
    const err = st === 'error';
    const glass = err ? ERRG : GLASS;
    Z.oy = P.by;
    /* antenas: la punta va retrasada respecto al cuerpo (acción secundaria) */
    const sway = run ? wave(t - 0.1, 4) * 1.6 : err ? wave(t, 9) * 2 : wave(t - 0.15, 0.8) * 0.8;
    const tipL: [number, number] = wait ? [5.5, 0.5 + P.up] : idle ? [4 + sway * 0.3, 4.5] : err ? [4 + sway, 4] : [6.5 + sway, 1.5 + P.up * -0.5];
    const tipR: [number, number] = wait ? [17.5, 0.5 + P.up] : idle ? [19 - sway * 0.3, 4.5] : err ? [18, 3.5] : [17.5 + sway, 1.5];
    ([[8, 6, tipL], [15, 6, tipR]] as const).forEach(([bx, by, [tx, ty]], i) => {
      Z.line(bx, by, tx, ty, C.mid, 1);
      Z.r(tx - 1, ty - 1, 2, 2, err ? (i && P.n % 2 ? C.hi : C.err) : wait ? C.hi : C.fg);
    });
    /* carcasa */
    Z.r(3, 6, 18, 15, C.dark); Z.r(2, 7, 20, 13, C.dark);
    Z.r(4, 7, 16, 13, C.fg); Z.r(3, 8, 18, 11, C.fg);
    Z.r(4, 7, 16, 1, C.hi); Z.r(3, 8, 1, 9, C.hi);
    Z.r(20, 8, 1, 11, C.mid); Z.r(4, 19, 16, 1, C.mid);
    Z.r(5, 18, 3, 1, C.mid); Z.r(5, 19, 3, 0.5, C.dark);
    const led = run ? C.ok : wait ? (cyc(t, 3) % 2 ? C.hi : C.mid) : err ? (cyc(t, 8) % 2 ? C.err : C.dark) : (wave(t, 0.3) > 0 ? C.mid : C.dark);
    Z.r(17, 18, 1, 1, led); Z.r(18, 18, 1, 1, C.mid);
    /* pantalla */
    Z.r(5, 9, 14, 9, C.dark); Z.r(6, 10, 12, 7, glass);
    if (Z.s > 1) for (let j = 0; j < 7; j++) Z.r(6, 10.5 + j, 12, 0.5, err ? '#1a0603' : GLASS2);
    Z.r(6, 10, 2, 1, err ? '#3a120a' : C.dark);
    if (idle) ([[7, 11.5], [16, 10], [15, 15.5]] as const).forEach(([x, y], i) => { if (cyc(t, 1.5) % 3 === i) Z.r(x, y, 1, 1, C.mid); });
    if (err) for (let i = 0; i < 9; i++) { const k = cyc(t, 16) + i; Z.r(6 + Math.floor(hash(k) * 12), 10 + Math.floor(hash(k + 5) * 7), 1 + Math.floor(hash(k + 9) * 3), 1, hash(k + 2) > 0.6 ? C.err : '#5a1a0c'); }
    terminalFace(Z, P, glass);
    if (err) { Z.line(16, 6, 15, 9, C.dark, 1); Z.line(15, 9, 17, 12, C.dark, 1); Z.line(17, 12, 16, 15, C.dark, 1); }
    const [a0, a1] = armPoses(P);
    arm(Z, 0, a0, P); arm(Z, 1, a1, P);
  },
  top(Z, P) {
    const { st, t } = P;
    Z.oy = 0;
    if (st === 'running') {
      for (let i = 0; i < 3; i++) {
        const ph = (t * 0.8 + i / 3) % 1;
        Z.alpha(Math.min(1, (1 - ph) * 2));
        Z.text('01{}<>'[(cyc(t, 3) + i * 2) % 6], 10.5 + wave(t, 0.9, i / 3) * 1.1, 4 - ph * 4.5, C.fg);
      }
      Z.alpha(1);
    } else if (st === 'waiting') {
      const b = Math.abs(wave(t, 1.3)) * 1.6;
      Z.text('?', 10.5, 0 + (1.6 - b) * 0.5, C.hi);
      const ph = (t * 0.9) % 1;
      Z.alpha(0.6 * (1 - ph)); Z.r(10 - ph * 3, 0 - ph, 7 + ph * 6, 1, C.mid); Z.alpha(1);
    } else if (st === 'idle') zeds(Z, P, 15, 3);
    else { smoke(Z, P, 12, 5); sparks(Z, P, 12, 7, 4); }
  },
};

/* ───────── 2 · BÚHO DE FÓSFORO ───────── */

const OWL_ROWS: ReadonlyArray<readonly [number, number]> = [[8, 15], [6, 17], [5, 18], [4, 19], [4, 19], [4, 19], [4, 19], [4, 19], [5, 18], [5, 18], [6, 17], [6, 17], [7, 16], [8, 15], [9, 14]];
const BELLY: ReadonlyArray<readonly [number, number]> = [[16, 8], [16, 11], [16, 14], [19, 9.5], [19, 12.5], [19, 15.5]];

function owlEye(Z: Brush, cx: number, cy: number, P: Pose, rad: number): void {
  const st = P.st;
  const s = Z.s;
  Z.disc(cx, cy, rad + 1, C.mid);
  if (st === 'error') {
    Z.disc(cx, cy, rad, C.hi);
    Z.line(cx - 2, cy - 2, cx + 2, cy + 2, C.err, 1); Z.line(cx - 2, cy + 2, cx + 2, cy - 2, C.err, 1);
    return;
  }
  if (P.happy > 0 || (P.up > 0.5 && st !== 'idle')) {
    [1, 0, -1, -1, 0, 1].forEach((o, i) => Z.r(cx - 2.5 + i, cy - o + 0.5, 1, 1, C.dark));
    return;
  }
  if (P.lid >= 0.9) {
    Z.r(cx - 2, cy, 4, 1, C.hi); Z.r(cx - 2.5, cy + 1, 5, 1, C.dark); Z.r(cx - 3, cy, 1, 1, C.dark); Z.r(cx + 2, cy, 1, 1, C.dark);
    return;
  }
  const top = cy - rad + P.lid * rad * 2;
  Z.disc(cx, cy, rad, C.hi, top);
  const pr = st === 'waiting' ? 1.6 : 1.3;
  const off = rad - pr - 0.2;
  const px = cx + Z.q(clamp(P.gx) * off);
  const py = cy + Z.q(clamp(P.gy) * off * 0.8);
  Z.disc(px, py, pr, C.dark, top);
  if (s > 1 && py - 0.7 >= top) Z.d(px - 0.5, py - 0.7, C.hi);
  if (P.lid > 0.05) Z.r(cx - rad, top - 0.5, rad * 2, 0.5, C.dark);
}

interface Wing { to: [number, number]; sh: [number, number] }

function wingPose(side: number, P: Pose): Wing {
  const st = P.st;
  if (st === 'running') return { to: [7.5, 19], sh: [4, 14] };
  if (st === 'waiting') return side ? { to: [22.5 + wave(P.t, 3) * 0.6, 5 + wave(P.t, 3, 0.25)], sh: [20, 12] } : { to: [2, 19.5], sh: [3.5, 13] };
  if (st === 'error') return { to: [0.5 + wave(P.t, 6, side * 0.5) * 1.5, 8 + wave(P.t, 7, side * 0.5) * 1.5], sh: [3.5, 13] };
  return { to: [2.5, 19 - P.up * 4], sh: [3.5, 13] };
}

/** Ala: contorno oscuro y relleno; `back` la dibuja detrás del cuerpo (más gruesa). */
function wing(Z: Brush, side: number, P: Pose, back: boolean): void {
  const w = wingPose(side, P);
  const X = (x: number): number => (side ? 23 - x : x);
  Z.line(X(w.sh[0]), w.sh[1], X(w.to[0]), w.to[1], C.dark, back ? 3 : 2.5);
  Z.line(X(w.sh[0]), w.sh[1], X(w.to[0]), w.to[1], C.fg, back ? 2 : 1.5);
}

function owlBook(Z: Brush, t: number): void {
  Z.r(6, 15, 12, 7, C.dark); Z.r(7, 16, 5, 5, C.hi); Z.r(13, 16, 4, 5, C.hi); Z.r(12, 15, 1, 7, C.dark);
  const col = cyc(t, 5) % 4;
  [17, 19].forEach((y) => { Z.r(8, y, 3, 1, C.mid); Z.r(13, y, 3, 1, C.mid); });
  Z.r(8 + (col % 3), 17, 1, 1, C.dark); Z.r(13 + ((col + 1) % 3), 19, 1, 1, C.dark);
  if (cyc(t, 0.6) % 4 === 0) Z.r(12 - ((t * 0.6 * 3) % 1) * 4.5, 16, 1, 5, C.fg);
}

const owl: Art = {
  ground(Z) {
    Z.r(3, 24, 18, 1, C.mid); Z.r(3, 25, 18, 1, C.dark);
    Z.r(3, 24, 18, 0.5, C.fg);
    for (let x = 5; x < 20; x += 4) Z.r(x, 25, 1, 0.5, C.mid);
  },
  body(Z, P) {
    const { st, t } = P;
    const run = st === 'running';
    const wait = st === 'waiting';
    const idle = st === 'idle';
    const err = st === 'error';
    Z.oy = P.by;
    const ruff = err ? 1 : 0;
    const flash = err && cyc(t, 6) % 3 === 0;
    /* alas detrás */
    if (wait || err) [0, 1].forEach((sd) => { if (!(wait && !sd)) wing(Z, sd, P, true); });
    /* cuerpo */
    OWL_ROWS.forEach(([a, b], i) => { Z.r(a - 1 - ruff * (i % 2), 8 + i, b - a + 3 + ruff * 2, 1, C.dark); });
    Z.r(8, 7, 8, 1, C.dark);
    OWL_ROWS.forEach(([a, b], i) => {
      const y = 8 + i;
      const ja = a - ruff * (i % 2);
      const jb = b + ruff * ((i + 1) % 2);
      Z.r(ja, y, jb - ja + 1, 1, flash ? C.err : C.fg);
      if (i >= 2 && i <= 12) Z.r(jb - 1, y, 2, 1, flash ? errDim() : C.mid);
      if (i >= 1 && i <= 6) Z.r(ja, y, 1, 1, C.hi);
    });
    Z.r(8, 8, 8, 1, C.hi);
    /* vientre con plumas en chevron */
    if (!run) {
      Z.r(8, 15, 8, 6, C.hi); Z.r(9, 21, 6, 1, C.hi);
      BELLY.forEach(([y, x]) => { Z.d(x, y, C.mid); Z.d(x + 1, y + 1, C.mid); Z.d(x + 2, y, C.mid); });
      if (Z.s > 1) BELLY.forEach(([y, x]) => { Z.d(x + 0.5, y + 1, C.mid); Z.d(x + 1.5, y + 1, C.mid); });
    }
    /* ojos y pico */
    const rad = wait ? 3.3 : 3;
    owlEye(Z, 8.5, 12.5, P, rad); owlEye(Z, 15.5, 12.5, P, rad);
    Z.r(11, 13, 2, 1, C.hi);
    if (wait || err || P.happy > 0) { Z.r(11, 14, 2, err ? 2 : 1, C.dark); Z.r(11, err ? 16 : 15, 2, 1, C.fg); if (err) Z.r(11.5, 14.5, 1, 1, C.err); }
    else Z.r(11, 14, 2, 1, C.fg);
    /* penachos: la punta llega con retraso */
    const lag = wave(t - 0.12, run ? 3 : 0.8) * (idle ? 0.3 : 0.8);
    const tuft: [[number, number], [number, number]] = wait ? [[6, 3.5], [18, 3.5]] : err ? [[3.5 + wave(t, 9), 3], [20.5 - wave(t, 9), 3]] : idle ? [[4.5, 8], [19.5, 8]] : run ? [[5, 5.5 + lag], [19, 5.5 - lag]] : [[5.5 + lag, 4.5], [18.5 - lag, 4.5]];
    ([[8, 8, tuft[0]], [16, 8, tuft[1]]] as const).forEach(([bx, by, [tx, ty]]) => {
      Z.line(bx, by, tx, ty, C.dark, 2.5); Z.line(bx, by, tx, ty, C.fg, 1.5); Z.r(tx - 0.5, ty - 0.5, 1, 1, C.hi);
    });
    if (run) owlBook(Z, t);
    if (!wait && !err) [0, 1].forEach((sd) => wing(Z, sd, P, false));
    if (wait) wing(Z, 0, P, true);
    /* garras */
    Z.oy = 0;
    Z.r(9, 23, 2, 1, C.hi); Z.r(13, 23, 2, 1, C.hi);
    if (err) sparks(Z, P, 12, 24, 3);
  },
  top(Z, P) {
    const { st, t } = P;
    Z.oy = 0;
    if (st === 'running') {
      const n = cyc(t, 3) % 4;
      for (let i = 0; i < 3; i++) Z.r(10 + i * 2, 2 - (n === i ? 1 : 0), 1, 1, n >= i ? C.fg : C.mid);
    } else if (st === 'waiting') {
      const b = Math.abs(wave(t, 1.3)) * 1.6;
      Z.text('?', 10.5, 0 + (1.6 - b) * 0.5, C.hi);
    } else if (st === 'idle') zeds(Z, P, 17, 3);
    else {
      for (let i = 0; i < 4; i++) {
        const ph = (t * 0.8 + i * 0.25) % 1;
        Z.alpha(1 - ph); Z.r(3 + i * 5 + wave(t, 1, i) * 2, 6 + ph * 14, 2, 1, i % 2 ? C.fg : C.err);
      }
      Z.alpha(1); Z.bm(BANG, 11.5, 0, C.err);
    }
  },
};

/* ───────── 3 · CASETE ───────── */

function reel(Z: Brush, cx: number, cy: number, ang: number, P: Pose, errX: boolean): void {
  Z.disc(cx, cy, 2.7, C.mid); Z.disc(cx, cy, 1.9, C.hi);
  if (errX) { Z.line(cx - 2, cy - 2, cx + 2, cy + 2, C.err, 1); Z.line(cx - 2, cy + 2, cx + 2, cy - 2, C.err, 1); return; }
  const hx = cx + Z.q(clamp(P.gx) * 0.9);
  const hy = cy + Z.q(clamp(P.gy) * 0.7);
  for (let i = 0; i < 3; i++) {
    const a = ang + (i * Math.PI * 2) / 3;
    Z.line(hx, hy, hx + Math.cos(a) * 1.7, hy + Math.sin(a) * 1.7, C.dark, 0.5);
  }
  Z.disc(hx, hy, 0.8, C.dark);
  if (Z.s > 1) Z.d(hx - 0.5, hy - 0.5, C.hi);
  if (P.lid > 0.05) {
    const lh = P.lid * 5.4;
    Z.r(cx - 3, cy - 2.7, 6, lh, C.fg);
    Z.r(cx - 3, cy - 2.7 + lh, 6, 0.5, C.dark);
  }
}

const TAPE_HOOK: ReadonlyArray<readonly [number, number]> = [[12, 7], [12, 5.8], [12.2, 4.6], [13.2, 3.6], [14.6, 3], [15.8, 3.6], [16, 5], [15, 6.2]];

/** Cinta que sale por arriba como un mechón. */
function cassetteTape(Z: Brush, P: Pose): void {
  const { st, t } = P;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 7; i++) {
    const u = i / 7;
    let x = 12;
    let y = 7 - i * 0.85;
    if (st === 'waiting') { x = TAPE_HOOK[i][0]; y = TAPE_HOOK[i][1]; }
    else if (st === 'idle') { x = 12 + u * 4 + wave(t - u * 0.2, 0.5) * 0.5; y = 7 - Math.sin(u * 2.4) * 2.6 + u * u * 4; }
    else { x = 12 + wave(t - u * 0.12, st === 'running' ? 2.4 : 8) * u * (st === 'error' ? 3.4 : 2.2); }
    pts.push([x, y]);
  }
  for (let i = 0; i < 7; i++) Z.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], C.dark, 2);
  for (let i = 0; i < 7; i++) Z.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], i % 2 && Z.s > 1 ? C.fg : C.mid, 1);
  Z.r(pts[7][0] - 0.5, pts[7][1] - 0.5, 1, 1, C.hi);
}

const cassette: Art = {
  ground(Z, P) { floor(Z, P, 18); },
  body(Z, P) {
    const { st, t } = P;
    const run = st === 'running';
    const wait = st === 'waiting';
    const idle = st === 'idle';
    const err = st === 'error';
    Z.oy = P.by;
    cassetteTape(Z, P);
    /* carcasa */
    Z.r(3, 7, 18, 16, C.dark); Z.r(2, 8, 20, 14, C.dark);
    Z.r(4, 8, 16, 14, C.fg); Z.r(3, 9, 18, 12, C.fg);
    Z.r(4, 8, 16, 1, C.hi); Z.r(3, 9, 1, 10, C.hi); Z.r(20, 9, 1, 12, C.mid);
    ([[4, 9], [19, 9], [4, 20], [19, 20]] as const).forEach(([x, y]) => Z.d(x, y, C.dark));
    /* etiqueta */
    Z.r(5, 9, 14, 5, err ? ERRG : C.hi);
    if (run) for (let i = 0; i < 4; i++) { const h = 1 + Math.floor(hash(cyc(t, 9) + i * 4) * 4); Z.r(6.5 + i * 3, 13 - h, 2, h, C.dark); }
    else if (wait) { if (cyc(t, 2) % 2) { Z.r(10, 10, 2, 3, C.dark); Z.r(13, 10, 2, 3, C.dark); } }
    else if (idle) { Z.r(6, 10, 8, 1, C.mid); Z.r(6, 12, 10, 1, C.mid); Z.text('A', 15.5, 9, C.dark); }
    else if (cyc(t, 7) % 5) Z.text('ERR', 6.5, 9, C.err);
    /* ventana con carretes-ojo */
    Z.r(4, 14, 16, 6, C.dark);
    const ang = run ? t * 13 : wait ? 0.4 : idle ? t * 0.5 : cyc(t, 6) * 1.4 * (cyc(t, 1.2) % 3 ? 1 : -1);
    const happy = P.happy > 0 && !err;
    if (happy) [8.5, 15.5].forEach((cx) => { Z.disc(cx, 17, 2.7, C.mid); [1, 0, -1, -1, 0, 1].forEach((o, i) => Z.r(cx - 2.5 + i, 17 - o + 0.5, 1, 1, C.hi)); });
    else { reel(Z, 8.5, 17, ang, P, err); reel(Z, 15.5, 17, -ang, P, err); }
    /* boca en el trapecio */
    Z.r(6, 20, 12, 2, C.mid); Z.r(7, 20, 10, 1, C.fg);
    const sm = (happy || P.up > 0.5) && !err && !wait;
    if (err) pairs(Z, [[9, 21], [10, 20], [11, 21], [12, 20], [13, 21], [14, 20]], C.err);
    else if (sm || run) { Z.r(9, 20, 6, 1, C.dark); Z.r(10, 21, 4, 1, C.dark); if (run && cyc(t, 6) % 2) Z.r(11, 21, 2, 1, C.err); }
    else if (wait) Z.r(11, 20, 2, 2, C.dark);
    else Z.r(10, 21, 4, 1, C.dark);
    if (err) { Z.line(14, 8, 13, 11, C.dark, 1); Z.line(13, 11, 15, 13, C.dark, 1); }
    /* patas */
    const tap = run ? cyc(t, 6) % 2 : 0;
    Z.r(5, 22 - (tap ? 0 : 0.5), 4, 2, C.mid); Z.r(5, 22 - (tap ? 0 : 0.5), 4, 1, C.hi);
    Z.r(15, 22 - (tap ? 0.5 : 0), 4, 2, C.mid); Z.r(15, 22 - (tap ? 0.5 : 0), 4, 1, C.hi);
    /* cinta enredada al fallar */
    if (err) {
      const q: ReadonlyArray<readonly [number, number]> = [[11, 22], [8, 23.5], [12.5, 24.5], [17, 23.5], [14, 22.5], [10, 24.5]];
      for (let i = 0; i < q.length - 1; i++) Z.line(q[i][0] + wave(t, 7, i) * 0.4, q[i][1], q[i + 1][0], q[i + 1][1], i % 2 ? C.mid : C.fg, 1);
    }
    const pose: [ArmPose, ArmPose] = run ? ['rest', 'pump'] : armPoses(P);
    arm(Z, 0, pose[0], P, 15); arm(Z, 1, pose[1], P, 15);
  },
  top(Z, P) {
    const { st, t } = P;
    Z.oy = 0;
    if (st === 'running') {
      [0, 0.5].forEach((o, i) => {
        const ph = (t * 0.7 + o) % 1;
        Z.alpha(Math.min(1, (1 - ph) * 2)); Z.bm(NOTE, i ? 1 + ph * -0.5 : 19 + wave(t, 1.1) * 0.8, 6 - ph * 6, i ? C.hi : C.fg);
      });
      Z.alpha(1);
    } else if (st === 'waiting') {
      const b = Math.abs(wave(t, 1.3)) * 1.6;
      Z.text('?', 4, 0 + (1.6 - b) * 0.5, C.hi);
    } else if (st === 'idle') zeds(Z, P, 17, 1);
    else { smoke(Z, P, 12, 5); sparks(Z, P, 12, 8, 4); }
  },
};

/** Arte de cada mascota. */
export const ART: Readonly<Record<ArtKind, Art>> = { terminal, owl, cassette };
