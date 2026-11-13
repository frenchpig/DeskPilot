/**
 * Lienzos de la atmósfera del Mundo Verbos: mar de píxeles con olas, destellos de luna, cúpula de cielo con estrellas,
 * luna con cráteres, silueta de islas y barcos en el horizonte, nubes y espuma. Todo determinista y dibujado una vez.
 */
import { cached, hex, paint, rand } from './world-tex.ts';

/** Mar: azul profundo con teselas, rayas de ola claras y viñeta (suelo de 1024 px para 60 unidades). */
export function seaCanvas(base: number): HTMLCanvasElement {
  return cached(`sea:${base}`, () => {
    const { cv, g } = paint(1024, 1024);
    g.fillStyle = hex(base);
    g.fillRect(0, 0, 1024, 1024);
    for (let by = 0; by < 128; by += 1) {
      for (let bx = 0; bx < 128; bx += 1) {
        const v = rand(by * 131 + bx);
        if (v < 0.35) continue;
        g.fillStyle = v > 0.75 ? 'rgba(40,70,170,0.14)' : 'rgba(2,4,30,0.2)';
        g.fillRect(bx * 8, by * 8, 8, 8);
      }
    }
    for (let row = 0; row < 170; row += 1) {
      const y = row * 6;
      let x = Math.floor(rand(row * 3) * 40);
      while (x < 1024) {
        const len = 12 + Math.floor(rand(row * 17 + x) * 26);
        const tone = rand(row * 5 + x * 7);
        if (tone > 0.45) {
          g.fillStyle = tone > 0.9 ? 'rgba(120,170,255,0.55)' : `rgba(60,100,210,${0.22 + tone * 0.25})`;
          g.fillRect(x, y, len, 2);
          if (tone > 0.7) g.fillRect(x + 4, y + 2, Math.max(2, len - 10), 2);
        }
        x += len + 14 + Math.floor(rand(row + x) * 60);
      }
    }
    const vign = g.createRadialGradient(512, 512, 300, 512, 512, 724);
    vign.addColorStop(0, 'rgba(2,3,16,0)');
    vign.addColorStop(1, 'rgba(2,3,16,0.7)');
    g.fillStyle = vign;
    g.fillRect(0, 0, 1024, 1024);
    return cv;
  });
}

/** Capa de reflejos de ola, transparente y repetible, para animarla a pasos sobre el mar. */
export function waveCanvas(): HTMLCanvasElement {
  return cached('wave', () => {
    const { cv, g } = paint(128, 128);
    for (let i = 0; i < 46; i += 1) {
      const bright = rand(i + 70);
      g.fillStyle = bright > 0.8 ? 'rgba(190,225,255,0.9)' : `rgba(110,160,255,${0.28 + bright * 0.3})`;
      const w = 6 + Math.floor(rand(i + 3) * 14);
      const x = Math.floor(rand(i) * 120);
      const y = Math.floor(rand(i + 31) * 62) * 2;
      g.fillRect(x, y, w, 2);
      g.fillRect(x + 2, y + 2, Math.max(2, w - 5), 2);
    }
    return cv;
  });
}

/** Camino de la luna sobre el agua: columna de brillo que se ensancha hacia el espectador, con trazos de destello. */
export function glintCanvas(): HTMLCanvasElement {
  return cached('glint', () => {
    const { cv, g } = paint(64, 256);
    for (let y = 0; y < 256; y += 2) {
      const spread = 8 + (y / 256) * 20;
      const row = 1 - Math.abs(y / 256 - 0.5) * 0.3;
      for (let k = 0; k < 4; k += 1) {
        const w = 3 + Math.floor(rand(y * 7 + k) * 10);
        const x = 32 + (rand(y * 3 + k * 11) - 0.5) * 2 * spread;
        const a = (0.18 + rand(y + k) * 0.55) * row * (1 - Math.abs(x - 32) / (spread + 4));
        g.fillStyle = `rgba(210,225,255,${Math.max(0, a)})`;
        g.fillRect(Math.floor(x - w / 2), y, w, 2);
      }
    }
    return cv;
  });
}

/** Estela de espuma y brillo para cabos y cascos: bordes difusos arriba y abajo con rayas claras (repetible en U). */
export function foamCanvas(): HTMLCanvasElement {
  return cached('foam', () => {
    const { cv, g } = paint(64, 16);
    const grad = g.createLinearGradient(0, 0, 0, 16);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.5, 'rgba(210,235,255,0.5)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 16);
    g.fillStyle = 'rgba(255,255,255,0.95)';
    for (let i = 0; i < 6; i += 1) g.fillRect(Math.floor(rand(i + 4) * 56), 5 + Math.floor(rand(i) * 6), 4 + Math.floor(rand(i + 2) * 8), 2);
    return cv;
  });
}

/** Anillo de espuma alrededor de un casco o un pilote (repetible, el centro está vacío). */
export function ringCanvas(): HTMLCanvasElement {
  return cached('ring', () => {
    const { cv, g } = paint(64, 64);
    const grad = g.createRadialGradient(32, 32, 16, 32, 32, 31);
    grad.addColorStop(0, 'rgba(230,245,255,0)');
    grad.addColorStop(0.55, 'rgba(210,235,255,0.55)');
    grad.addColorStop(1, 'rgba(210,235,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return cv;
  });
}

/** Cúpula del cielo: del negro del cenit al violeta del horizonte, con estrellas de varios colores y la Vía Láctea. */
export function skyCanvas(horizon: number): HTMLCanvasElement {
  return cached(`sky:${horizon}`, () => {
    const W = 1024;
    const H = 512;
    const { cv, g } = paint(W, H);
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#02020c');
    grad.addColorStop(0.26, '#0a0a34');
    grad.addColorStop(0.42, '#1c1566');
    grad.addColorStop(0.5, '#4a2a8c');
    grad.addColorStop(0.512, hex(horizon));
    grad.addColorStop(1, hex(horizon));
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate(W * 0.3, H * 0.3);
    g.rotate(-0.5);
    const band = g.createLinearGradient(0, -34, 0, 34);
    band.addColorStop(0, 'rgba(140,120,255,0)');
    band.addColorStop(0.5, 'rgba(150,130,255,0.16)');
    band.addColorStop(1, 'rgba(140,120,255,0)');
    g.fillStyle = band;
    g.fillRect(-W, -34, W * 2, 68);
    g.restore();
    const tints = ['#ffffff', '#b8c4ff', '#7ff4ff', '#ffea6e', '#fe75e5'];
    for (let i = 0; i < 520; i += 1) {
      const y = Math.floor(rand(i + 7) ** 1.35 * H * 0.5);
      g.fillStyle = tints[Math.floor(rand(i + 11) * 5 * rand(i + 2)) % 5];
      g.globalAlpha = 0.35 + rand(i + 3) * 0.65;
      const s = rand(i + 5) > 0.93 ? 3 : 2;
      g.fillRect(Math.floor(rand(i) * W), y, s, s);
    }
    g.globalAlpha = 1;
    return cv;
  });
}

/** Luna llena de píxeles con mares y cráteres (64 × 64, fondo transparente). */
export function moonCanvas(): HTMLCanvasElement {
  return cached('moon', () => {
    const { cv, g } = paint(64, 64);
    for (let y = 0; y < 64; y += 2) {
      for (let x = 0; x < 64; x += 2) {
        const dx = x - 31;
        const dy = y - 31;
        const d = Math.hypot(dx, dy);
        if (d > 29) continue;
        const shade = 0.82 + (0.12 * (-dx - dy)) / 40 + (rand(x * 31 + y) - 0.5) * 0.05;
        g.fillStyle = `rgb(${Math.round(232 * shade)},${Math.round(228 * shade)},${Math.round(184 * shade)})`;
        g.fillRect(x, y, 2, 2);
      }
    }
    const craters: [number, number, number][] = [[22, 20, 7], [40, 30, 9], [26, 42, 5], [44, 46, 4], [15, 34, 3]];
    for (const [cx, cy, r] of craters) {
      for (let y = cy - r; y <= cy + r; y += 2) {
        for (let x = cx - r; x <= cx + r; x += 2) {
          if (Math.hypot(x - cx, y - cy) > r || Math.hypot(x - 31, y - 31) > 28) continue;
          g.fillStyle = 'rgba(150,146,104,0.75)';
          g.fillRect(x, y, 2, 2);
        }
      }
    }
    return cv;
  });
}

/** Brillo de halo de la luna: degradado radial blanco azulado (64 × 64). */
export function haloCanvas(): HTMLCanvasElement {
  return cached('halo', () => {
    const { cv, g } = paint(64, 64);
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.3, 'rgba(190,205,255,0.35)');
    grad.addColorStop(1, 'rgba(120,130,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return cv;
  });
}

/** Nube de píxeles violeta con el borde alto iluminado por la luna (transparente). */
export function cloudCanvas(): HTMLCanvasElement {
  return cached('cloud', () => {
    const { cv, g } = paint(128, 32);
    for (let x = 0; x < 128; x += 2) {
      const edge = 128 / 2 - Math.abs(x - 64);
      const h = Math.floor((6 + (edge / 64) * 14 + Math.sin(x * 0.35) * 3 + rand(x) * 2) / 2) * 2;
      const top = 30 - h;
      g.fillStyle = 'rgba(52,36,104,0.92)';
      g.fillRect(x, top, 2, h);
      g.fillStyle = 'rgba(176,176,238,0.9)';
      g.fillRect(x, top, 2, 2);
      g.fillStyle = 'rgba(112,100,196,0.8)';
      g.fillRect(x, top + 2, 2, 2);
    }
    return cv;
  });
}

/** Silueta circular del horizonte: islas, palmeras, mansión con ventanas, faro, rocas y mástiles (2048 × 160, transparente). */
export function horizonCanvas(): HTMLCanvasElement {
  return cached('horizon', () => {
    const W = 2048;
    const H = 160;
    const { cv, g } = paint(W, H);
    const ground = H - 24;
    const ink = '#07061c';
    const rim = '#2a1d6e';
    g.fillStyle = ink;
    for (let x = 0; x < W; x += 4) {
      const swell = Math.sin(x * 0.011) * 18 + Math.sin(x * 0.033 + 2) * 9 + Math.sin(x * 0.07) * 4;
      const island = Math.max(0, Math.sin(x * 0.0061 + 1.2)) ** 1.6;
      const top = ground - Math.max(0, 8 + swell + island * 44) * (island > 0.05 ? 1 : 0);
      if (top >= ground) continue;
      g.fillRect(x, top, 4, ground - top);
      g.fillStyle = rim;
      g.fillRect(x, top, 4, 2);
      g.fillStyle = ink;
    }
    const palms = [90, 260, 610, 720, 1130, 1480, 1560, 1790, 1920];
    for (const px of palms) {
      const base = ground - 14 - Math.floor(rand(px) * 24);
      g.fillStyle = ink;
      g.fillRect(px, base - 28, 3, 28);
      for (let f = 0; f < 6; f += 1) {
        const a = (f / 6) * Math.PI * 2;
        g.fillRect(px + 1 + Math.cos(a) * 9 - 2, base - 28 + Math.sin(a) * 4 - Math.abs(Math.sin(a)) * 3, 8, 2);
      }
    }
    // Mansión del gobernador con ventanas encendidas.
    const mx = 1010;
    const my = ground - 52;
    g.fillStyle = ink;
    g.fillRect(mx, my, 70, 40);
    g.fillRect(mx + 8, my - 14, 54, 14);
    g.fillRect(mx + 28, my - 28, 14, 14);
    g.fillRect(mx + 32, my - 40, 6, 12);
    g.fillStyle = '#ffd23e';
    for (const [wx, wy] of [[mx + 8, my + 6], [mx + 26, my + 6], [mx + 44, my + 6], [mx + 58, my + 6], [mx + 16, my + 22], [mx + 52, my + 22], [mx + 31, my - 22]]) g.fillRect(wx, wy, 4, 5);
    // Faro lejano.
    const lx = 410;
    g.fillStyle = ink;
    g.fillRect(lx, ground - 84, 10, 62);
    g.fillRect(lx - 3, ground - 90, 16, 7);
    g.fillStyle = '#fff0a0';
    g.fillRect(lx + 2, ground - 88, 6, 4);
    // Mástiles de naves fondeadas y rocas.
    for (const sx of [160, 840, 1300, 1700]) {
      g.fillStyle = ink;
      g.fillRect(sx, ground - 48, 3, 44);
      g.fillRect(sx - 18, ground - 40, 38, 3);
      g.fillRect(sx - 14, ground - 10, 30, 8);
      g.fillStyle = '#ffd23e';
      g.fillRect(sx + 6, ground - 26, 3, 3);
    }
    for (const rx of [520, 960, 1380, 1860]) {
      g.fillStyle = ink;
      g.beginPath();
      g.moveTo(rx, ground);
      g.lineTo(rx + 12, ground - 36 - rand(rx) * 20);
      g.lineTo(rx + 20, ground - 18);
      g.lineTo(rx + 34, ground - 44 - rand(rx + 1) * 18);
      g.lineTo(rx + 46, ground);
      g.fill();
    }
    g.fillStyle = ink;
    g.fillRect(0, ground, W, H - ground);
    return cv;
  });
}
