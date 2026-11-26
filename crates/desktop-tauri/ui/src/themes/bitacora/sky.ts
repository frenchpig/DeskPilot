import { MOTION as M } from './motion.config.ts';

/** Estrella del cielo: posición relativa, tamaño, fase del titileo y tono (0 = cálido, 1 = frío). */
interface Star {
  x: number;
  y: number;
  r: number;
  ph: number;
  tone: number;
}

/** Control del cielo montado. */
export interface Sky {
  /** Repinta (tras cambiar movimiento, foco o tamaño) y arranca o detiene el bucle. */
  sync(): void;
  /** Quita el canvas y detiene el bucle. */
  stop(): void;
}

/**
 * Generador pseudoaleatorio determinista (mulberry32): el cielo es el mismo en cada arranque.
 *
 * @param seed semilla entera.
 * @returns función que devuelve un número en [0, 1).
 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Reparte las estrellas del cielo.
 *
 * @param count cantidad de estrellas.
 * @returns estrellas con posición relativa al lienzo.
 */
export function makeStars(count: number): Star[] {
  const rand = rng(1109);
  return Array.from({ length: count }, () => ({ x: rand(), y: rand(), r: 0.5 + rand() * 1.3, ph: rand() * 40, tone: rand() }));
}

/**
 * Pinta un fotograma del cielo: nebulosa, estrellas que titilan, un planeta con anillo y, si toca, una estrella fugaz.
 *
 * @param g contexto 2D del lienzo.
 * @param w ancho en píxeles del lienzo.
 * @param h alto en píxeles del lienzo.
 * @param stars estrellas a dibujar.
 * @param t tiempo en segundos (0 = cuadro estático).
 * @param alert 0..1, tinte rojo de la alerta por error.
 * @param shoot progreso 0..1 de la estrella fugaz, o -1 si no hay.
 */
export function paintSky(g: CanvasRenderingContext2D, w: number, h: number, stars: Star[], t: number, alert: number, shoot: number): void {
  g.fillStyle = '#080717';
  g.fillRect(0, 0, w, h);
  const neb = (cx: number, cy: number, rad: number, col: string): void => {
    const grad = g.createRadialGradient(cx * w, cy * h, 0, cx * w, cy * h, rad * Math.max(w, h));
    grad.addColorStop(0, col);
    grad.addColorStop(1, 'rgba(8,7,23,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  };
  neb(0.82, 0.1, 0.55, alert > 0 ? `rgba(${60 + 80 * alert},18,36,0.6)` : 'rgba(60,30,110,0.5)');
  neb(0.08, 0.95, 0.5, 'rgba(20,40,100,0.45)');
  neb(0.5, 1.05, 0.45, 'rgba(110,50,20,0.28)');
  for (const s of stars) {
    const tw = 0.55 + 0.45 * Math.sin(t * (0.8 + (s.ph % 1.7)) + s.ph);
    g.globalAlpha = 0.35 + 0.65 * tw;
    g.fillStyle = s.tone > 0.7 ? '#9fe6e6' : s.tone > 0.35 ? '#fff4d6' : '#ffd27a';
    g.beginPath();
    g.arc(s.x * w, s.y * h, s.r * (h / 900 + 0.4), 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
  const pr = M.sky.planetRadius * Math.max(w, h);
  const px = w * 0.9;
  const py = h * 0.14 + Math.sin(t * 0.05) * 2;
  const body = g.createRadialGradient(px - pr * 0.35, py - pr * 0.35, pr * 0.1, px, py, pr);
  body.addColorStop(0, '#9fd0c0');
  body.addColorStop(1, '#1c4a58');
  g.fillStyle = body;
  g.beginPath();
  g.arc(px, py, pr, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(250,202,75,0.55)';
  g.lineWidth = Math.max(1, pr * 0.1);
  g.beginPath();
  g.ellipse(px, py, pr * 1.8, pr * 0.45, -0.35, 0, Math.PI * 2);
  g.stroke();
  if (shoot >= 0) {
    const sx = w * (0.15 + 0.6 * shoot);
    const sy = h * (0.05 + 0.3 * shoot);
    const grad = g.createLinearGradient(sx, sy, sx - 90, sy - 36);
    grad.addColorStop(0, 'rgba(255,244,214,0.9)');
    grad.addColorStop(1, 'rgba(255,244,214,0)');
    g.strokeStyle = grad;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(sx - 90, sy - 36);
    g.stroke();
  }
}

/**
 * Monta el cielo estrellado: un canvas 2D fijo detrás de la interfaz, a escala reducida y con pocos fotogramas por segundo.
 * Con movimiento reducido o la ventana sin foco se pinta un solo cuadro y el bucle se detiene.
 *
 * @param root elemento raíz (`<html>`), donde se lee `data-st` y se marca `data-sky`.
 * @param live indica si el movimiento completo y el foco permiten animar.
 * @returns control del cielo.
 */
export function mountSky(root: HTMLElement, live: () => boolean): Sky {
  const canvas = document.createElement('canvas');
  canvas.className = 'fx-bt-sky';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  root.dataset.sky = 'on';
  const g = canvas.getContext('2d');
  const stars = makeStars(M.sky.stars);
  let raf = 0;
  let last = 0;
  let nextShoot = performance.now() + M.sky.shooting[0];
  let shootStart = -1;
  let alert = 0;

  const size = (): void => {
    const s = Math.min(devicePixelRatio || 1, 1.5) * M.sky.scale;
    canvas.width = Math.max(2, Math.round(innerWidth * s));
    canvas.height = Math.max(2, Math.round(innerHeight * s));
  };

  const frame = (now: number): void => {
    if (!g) return;
    const target = root.dataset.st === 'error' ? 1 : 0;
    alert += (target - alert) * 0.08;
    if (shootStart < 0 && now > nextShoot) shootStart = now;
    const progress = shootStart < 0 ? -1 : (now - shootStart) / 900;
    if (progress > 1) {
      shootStart = -1;
      const [lo, hi] = M.sky.shooting;
      nextShoot = now + lo + Math.random() * (hi - lo);
    }
    paintSky(g, canvas.width, canvas.height, stars, now / 1000, alert, progress >= 0 && progress <= 1 ? progress : -1);
  };

  const loop = (now: number): void => {
    raf = requestAnimationFrame(loop);
    if (now - last < 1000 / M.sky.fps) return;
    last = now;
    frame(now);
  };

  const sync = (): void => {
    cancelAnimationFrame(raf);
    raf = 0;
    size();
    if (!g) return;
    if (live()) raf = requestAnimationFrame(loop);
    else paintSky(g, canvas.width, canvas.height, stars, 0, root.dataset.st === 'error' ? 1 : 0, -1);
  };

  addEventListener('resize', sync);
  sync();
  return {
    sync,
    stop: () => {
      cancelAnimationFrame(raf);
      removeEventListener('resize', sync);
      canvas.remove();
      delete root.dataset.sky;
    },
  };
}
