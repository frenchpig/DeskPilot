/* Fondo de la piel Goo: gotas grandes de mercurio que derivan despacio, se funden y se separan, atraídas por el cursor. Se dibuja a media resolución y ~22 fps en un lienzo fijo. */
import { calm, motion as M } from './motion.config.js';
import { drawMercury, TONE } from './mercury.js';

/**
 * Crea el fondo animado.
 * @param {HTMLCanvasElement} cv Lienzo fijo a pantalla completa.
 * @returns {{setTone:(mood:string)=>void, redraw:()=>void, pointer:(x:number,y:number)=>void}}
 */
export function createBackground(cv) {
  const ctx = cv.getContext('2d'), B = M.bg;
  const drops = Array.from({ length: B.blobs }, (_, i) => ({ px: Math.random() * 6, py: Math.random() * 6, sx: 0.6 + Math.random() * 0.9, sy: 0.5 + Math.random() * 0.9, ax: 0.2 + Math.random() * 0.3, ay: 0.15 + Math.random() * 0.25, cx: 0.1 + (i / B.blobs) * 0.8, cy: 0.15 + ((i * 5) % B.blobs) / B.blobs * 0.75, r: 0.55 + Math.random() * 0.7 }));
  const cursor = { x: 0.7, y: 0.4, tx: 0.7, ty: 0.4 };
  let tone = TONE.idle, w = 0, h = 0, last = 0;

  const fit = () => {
    const cw = Math.min(1120, Math.round(innerWidth * B.scale)), ch = Math.min(900, Math.round(innerHeight * B.scale));
    if (cw === w && ch === h) return;
    w = cw; h = ch; cv.width = w; cv.height = h;
  };

  const draw = (t) => {
    fit();
    const u = Math.min(w, h) * 0.13;
    const blobs = drops.map((d) => ({ x: (d.cx + Math.sin(t * B.drift * 1000 * d.sx + d.px) * d.ax) * w, y: (d.cy + Math.cos(t * B.drift * 1000 * d.sy + d.py) * d.ay) * h, r: u * d.r }));
    blobs.push({ x: cursor.x * w, y: cursor.y * h, r: u * 0.55 });
    ctx.clearRect(0, 0, w, h);
    drawMercury(ctx, blobs, { w, h, dim: 0.5, tone, lens: [cursor.x * w, cursor.y * h], t });
  };

  const frame = (now) => {
    requestAnimationFrame(frame);
    if (document.hidden || calm() || now - last < 1000 / B.fps) return;
    last = now;
    cursor.x += (cursor.tx - cursor.x) * 0.06; cursor.y += (cursor.ty - cursor.y) * 0.06;
    draw(now / 1000);
  };
  requestAnimationFrame(frame);
  addEventListener('resize', () => draw(performance.now() / 1000));
  requestAnimationFrame(() => draw(2));

  return {
    setTone(mood) { tone = TONE[mood] ?? TONE.idle; draw(performance.now() / 1000); },
    redraw: () => draw(performance.now() / 1000),
    pointer(x, y) { cursor.tx = x / innerWidth; cursor.ty = y / innerHeight; },
  };
}
