/**
 * Texturas procedurales (CanvasTexture) del Mundo Expediente: papel, mecanografía, atlas del dado, cuero, madera,
 * corcho, adoquín mojado, cielo nocturno y los sprites suaves (resplandor, niebla, sombra, símbolos). Los lienzos se
 * dibujan una sola vez y se reutilizan; cada llamada devuelve una textura nueva que el llamador registra con `own`.
 */
import type * as ThreeNs from 'three';
import { EX } from './world-palette.ts';
import { css, rand, type Three } from './world-kit.ts';

const canvases = new Map<string, HTMLCanvasElement>();

/** Lienzo 2D cacheado por nombre; `draw` solo corre la primera vez. */
function cached(name: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const hit = canvases.get(name);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  if (!g) throw new Error('canvas 2d no disponible');
  draw(g);
  canvases.set(name, cv);
  return cv;
}

/** Textura sRGB a partir de un lienzo; `repeat` activa el envoltorio en ambos ejes. */
function tex(THREE: Three, cv: HTMLCanvasElement, repeat = false): ThreeNs.CanvasTexture {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  return t;
}

/** Mancha de acuarela: elipse difusa en (x, y). */
function wash(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string, alpha: number): void {
  g.save();
  g.translate(x, y);
  g.scale(rx, ry);
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  grad.addColorStop(0, color.replace('A', String(alpha)));
  grad.addColorStop(1, color.replace('A', '0'));
  g.fillStyle = grad;
  g.beginPath();
  g.arc(0, 0, 1, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/** Papel de carpeta: fondo claro con fibras y manchas leves (se tiñe con el color del material o de la instancia). */
export function paperTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('paper', 128, 128, (g) => {
    g.fillStyle = '#e8dcbc';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 40; i += 1) wash(g, rand(i) * 128, rand(i + 50) * 128, 10 + rand(i + 9) * 26, 8 + rand(i + 3) * 18, 'rgba(120,84,40,A)', 0.05 + rand(i + 7) * 0.05);
    for (let i = 0; i < 420; i += 1) {
      g.strokeStyle = rand(i + 5) > 0.5 ? 'rgba(110,76,36,0.10)' : 'rgba(255,255,240,0.14)';
      g.lineWidth = 0.7;
      const x = rand(i) * 128;
      const y = rand(i + 77) * 128;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rand(i + 3) - 0.5) * 9, y + (rand(i + 8) - 0.5) * 9);
      g.stroke();
    }
    g.strokeStyle = 'rgba(70,46,20,0.22)';
    g.lineWidth = 3;
    g.strokeRect(0, 0, 128, 128);
  });
  return tex(THREE, cv, true);
}

/** Hoja mecanografiada (vertical, repetible): líneas de «palabras» en tinta, margen rojo y alguna tachadura. */
export function typedTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('typed', 128, 256, (g) => {
    g.fillStyle = '#efe4c4';
    g.fillRect(0, 0, 128, 256);
    wash(g, 40, 60, 60, 80, 'rgba(150,110,50,A)', 0.12);
    wash(g, 100, 200, 50, 60, 'rgba(150,110,50,A)', 0.1);
    g.fillStyle = 'rgba(180,70,60,0.55)';
    g.fillRect(14, 0, 1, 256);
    for (let l = 0; l < 26; l += 1) {
      let x = 20 + (l % 7 === 0 ? 8 : 0);
      while (x < 116) {
        const len = 4 + Math.floor(rand(l * 13 + x) * 16);
        if (x + len > 118) break;
        g.fillStyle = `rgba(42,29,16,${0.55 + rand(l + x * 3) * 0.35})`;
        g.fillRect(x, 6 + l * 9.5, len, 2.4);
        x += len + 3 + Math.floor(rand(x + l) * 3);
      }
      if (l % 9 === 4) {
        g.fillStyle = 'rgba(180,60,50,0.7)';
        g.fillRect(24, 6 + l * 9.5 + 1, 52, 1.2);
      }
    }
  });
  return tex(THREE, cv, true);
}

/** Atlas 3×2 de las caras del dado (marfil con puntos de tinta; el uno es rojo vino). Orden de `DIE_FACES`. */
export function dieAtlas(THREE: Three): ThreeNs.CanvasTexture {
  const cell = 96;
  const cv = cached('die', cell * 3, cell * 2, (g) => {
    const faces = [3, 4, 1, 6, 2, 5];
    const grid: Record<number, readonly [number, number][]> = {
      1: [[0.5, 0.5]],
      2: [[0.26, 0.26], [0.74, 0.74]],
      3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]],
      4: [[0.26, 0.26], [0.74, 0.26], [0.26, 0.74], [0.74, 0.74]],
      5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
      6: [[0.26, 0.24], [0.74, 0.24], [0.26, 0.5], [0.74, 0.5], [0.26, 0.76], [0.74, 0.76]],
    };
    faces.forEach((n, f) => {
      const ox = (f % 3) * cell;
      const oy = Math.floor(f / 3) * cell;
      const base = g.createLinearGradient(ox, oy, ox + cell, oy + cell);
      base.addColorStop(0, '#f2e8cc');
      base.addColorStop(1, '#d9ccaa');
      g.fillStyle = base;
      g.fillRect(ox, oy, cell, cell);
      for (let i = 0; i < 26; i += 1) wash(g, ox + rand(i + f * 40) * cell, oy + rand(i + f * 60 + 9) * cell, 6 + rand(i) * 12, 5 + rand(i + 4) * 10, 'rgba(120,84,40,A)', 0.07);
      for (const [px, py] of grid[n]) {
        const x = ox + px * cell;
        const y = oy + py * cell;
        const r = n === 1 ? 15 : 9.5;
        const pip = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r);
        pip.addColorStop(0, n === 1 ? '#d8645a' : '#4a3520');
        pip.addColorStop(1, n === 1 ? '#8f2a26' : '#1d130a');
        g.fillStyle = pip;
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
      }
    });
  });
  return tex(THREE, cv);
}

/** Cuero verde de secante con grano, costuras ocre y alguna mancha de tinta. */
export function leatherTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('leather', 128, 128, (g) => {
    g.fillStyle = '#1d3a38';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 500; i += 1) {
      g.fillStyle = rand(i + 1) > 0.5 ? 'rgba(255,255,230,0.05)' : 'rgba(0,12,10,0.16)';
      g.fillRect(rand(i) * 128, rand(i + 70) * 128, 1 + rand(i + 3) * 2, 1 + rand(i + 9) * 2);
    }
    wash(g, 38, 84, 18, 11, 'rgba(10,8,30,A)', 0.4);
    wash(g, 96, 30, 11, 8, 'rgba(10,8,30,A)', 0.3);
    g.setLineDash([5, 4]);
    g.strokeStyle = 'rgba(232,176,72,0.55)';
    g.lineWidth = 1.2;
    g.strokeRect(5, 5, 118, 118);
  });
  return tex(THREE, cv, true);
}

/** Madera de nogal oscuro con vetas horizontales. */
export function woodTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('wood', 128, 128, (g) => {
    g.fillStyle = '#5a3d29';
    g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 1) {
      g.fillStyle = `rgba(${rand(y) > 0.5 ? '20,10,4' : '170,120,70'},${0.05 + rand(y + 40) * 0.12})`;
      g.fillRect(0, y, 128, 1 + Math.floor(rand(y + 9) * 2));
    }
    for (let i = 0; i < 14; i += 1) wash(g, rand(i) * 128, rand(i + 20) * 128, 14 + rand(i) * 30, 2 + rand(i + 5) * 4, 'rgba(20,10,4,A)', 0.35);
  });
  return tex(THREE, cv, true);
}

/** Lienzo de corcho (grano de tablón). */
function corkCanvas(): HTMLCanvasElement {
  return cached('cork', 128, 128, (g) => {
    g.fillStyle = '#9a7242';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 900; i += 1) {
      g.fillStyle = rand(i + 2) > 0.5 ? 'rgba(60,36,14,0.28)' : 'rgba(230,190,130,0.28)';
      g.beginPath();
      g.arc(rand(i) * 128, rand(i + 90) * 128, 0.6 + rand(i + 5) * 1.6, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/** Tablón de pistas: corcho con notas y polaroids pegadas (los hilos son geometría aparte). */
export function boardTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('board', 256, 192, (g) => {
    g.drawImage(corkCanvas(), 0, 0, 256, 192);
    const noteInk = ['#e8dcbc', '#efe3a0', '#d9c79b', '#e8cfcf'];
    for (let i = 0; i < 9; i += 1) {
      const x = 12 + (i % 3) * 78 + rand(i) * 10;
      const y = 10 + Math.floor(i / 3) * 58 + rand(i + 9) * 8;
      g.save();
      g.translate(x + 28, y + 20);
      g.rotate((rand(i + 4) - 0.5) * 0.28);
      const polaroid = i % 3 === 1;
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.fillRect(-25, -17, 54, 42);
      g.fillStyle = polaroid ? '#efe9dc' : noteInk[i % 4];
      g.fillRect(-27, -19, 54, polaroid ? 46 : 38);
      if (polaroid) {
        const sky = g.createLinearGradient(0, -16, 0, 12);
        sky.addColorStop(0, '#24424f');
        sky.addColorStop(1, '#6a5a44');
        g.fillStyle = sky;
        g.fillRect(-23, -15, 46, 34);
        g.fillStyle = 'rgba(8,16,24,0.85)';
        g.fillRect(-14, -4, 9, 23);
        g.fillRect(2, -9, 11, 28);
      } else {
        for (let l = 0; l < 5; l += 1) {
          g.fillStyle = 'rgba(42,29,16,0.7)';
          g.fillRect(-22, -13 + l * 7, 14 + Math.floor(rand(i * 9 + l) * 30), 2);
        }
      }
      g.restore();
    }
  });
  return tex(THREE, cv);
}

/** Adoquín mojado: hileras de piedras irregulares, juntas oscuras y reflejos tenues de farola. */
export function cobbleTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('cobble', 256, 256, (g) => {
    g.fillStyle = '#070f16';
    g.fillRect(0, 0, 256, 256);
    const rows = 12;
    const rh = 256 / rows;
    for (let r = 0; r < rows; r += 1) {
      let x = -((r % 2) * 11) - rand(r) * 8;
      let k = 0;
      while (x < 256) {
        const w = 18 + rand(r * 31 + k) * 14;
        const tone = 26 + Math.floor(rand(r * 57 + k * 3) * 22);
        g.fillStyle = `rgb(${tone - 6},${tone + 8},${tone + 14})`;
        g.beginPath();
        g.roundRect(x + 1.2, r * rh + 1.2, w - 2.4, rh - 2.4, 5);
        g.fill();
        g.fillStyle = `rgba(150,190,210,${0.04 + rand(r + k * 9) * 0.07})`;
        g.fillRect(x + 4, r * rh + 3, w * 0.45, 2);
        x += w;
        k += 1;
      }
    }
    for (let i = 0; i < 14; i += 1) wash(g, rand(i) * 256, rand(i + 31) * 256, 20 + rand(i) * 40, 10 + rand(i + 8) * 18, 'rgba(120,170,200,A)', 0.06);
    for (let i = 0; i < 9; i += 1) wash(g, rand(i + 70) * 256, rand(i + 61) * 256, 2 + rand(i) * 4, 1.5, 'rgba(232,176,72,A)', 0.5);
  });
  return tex(THREE, cv, true);
}

/** Cielo equirectangular: noche profunda, luna, estrellas, nubes de acuarela y calima ocre sobre el puerto. */
export function skyTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('sky', 1024, 512, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#04090f');
    grad.addColorStop(0.2, '#08141d');
    grad.addColorStop(0.38, '#102a37');
    grad.addColorStop(0.5, css(EX.haze));
    grad.addColorStop(1, css(EX.haze));
    g.fillStyle = grad;
    g.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 70; i += 1) wash(g, rand(i) * 1024, 40 + rand(i + 12) * 190, 60 + rand(i + 5) * 150, 10 + rand(i + 3) * 26, rand(i + 8) > 0.5 ? 'rgba(90,140,160,A)' : 'rgba(120,80,110,A)', 0.04 + rand(i + 6) * 0.05);
    for (let i = 0; i < 6; i += 1) wash(g, rand(i + 400) * 1024, 235, 140 + rand(i) * 90, 22, 'rgba(232,176,72,A)', 0.1);
    for (let i = 0; i < 230; i += 1) {
      const a = 0.25 + rand(i + 2) * 0.6;
      g.fillStyle = `rgba(240,231,211,${a})`;
      const s = rand(i + 7) > 0.93 ? 1.8 : 1;
      g.fillRect(rand(i + 300) * 1024, 6 + rand(i + 17) * 190, s, s);
    }
    wash(g, 190, 120, 90, 60, 'rgba(200,220,235,A)', 0.2);
    const moon = g.createRadialGradient(188, 118, 2, 190, 120, 24);
    moon.addColorStop(0, '#f6f0dc');
    moon.addColorStop(1, '#cfd6cc');
    g.fillStyle = moon;
    g.beginPath();
    g.arc(190, 120, 22, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 6; i += 1) wash(g, 182 + rand(i) * 18, 112 + rand(i + 5) * 16, 4 + rand(i + 9) * 4, 3 + rand(i + 2) * 3, 'rgba(110,120,120,A)', 0.35);
  });
  return tex(THREE, cv);
}

/** Resplandor radial suave (blanco → transparente): halos de farola, humo y charcos de luz. */
export function glowTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('glow', 128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0.14)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
  return tex(THREE, cv);
}

/** Sombra de contacto: mancha negra difusa. */
export function blobTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('blob', 64, 64, (g) => {
    const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,0.75)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.35)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  });
  return tex(THREE, cv);
}

/** Banco de niebla: nube de manchas blancas translúcidas con borde difuso. */
export function mistTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('mist', 256, 256, (g) => {
    for (let i = 0; i < 38; i += 1) {
      const a = rand(i) * Math.PI * 2;
      const r = rand(i + 40) * 70;
      wash(g, 128 + Math.cos(a) * r, 128 + Math.sin(a) * r * 0.7, 30 + rand(i + 9) * 50, 22 + rand(i + 3) * 34, 'rgba(255,255,255,A)', 0.1 + rand(i + 6) * 0.1);
    }
  });
  return tex(THREE, cv);
}

/** Anillo fino con degradado (halo de la torre activa). */
export function ringTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('ring', 128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 34, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.7, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
  return tex(THREE, cv);
}

/** Glifo para sprites sobre la torre: `?` (duda) o `!` (fallo), en un sello redondo de papel. */
export function glyphTexture(THREE: Three, glyph: '?' | '!'): ThreeNs.CanvasTexture {
  const cv = cached(`glyph${glyph}`, 96, 96, (g) => {
    const wine = glyph === '!';
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath();
    g.arc(50, 52, 38, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = wine ? '#8f2a26' : '#efe3c0';
    g.beginPath();
    g.arc(48, 48, 38, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = wine ? '#f0e7d3' : '#6b4a1a';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(48, 48, 32, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = wine ? '#f0e7d3' : '#8f2a26';
    g.font = 'bold 56px "Playfair Display Variable", Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(glyph, 48, 52);
  });
  return tex(THREE, cv);
}

/** Sello de goma de «FALLO»: círculo doble de tinta roja con una cruz, para estamparlo sobre la pila. */
export function stampTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('stamp', 128, 128, (g) => {
    g.strokeStyle = 'rgba(180,40,36,0.9)';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(64, 64, 56, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 2;
    g.beginPath();
    g.arc(64, 64, 47, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 9;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(38, 38);
    g.lineTo(90, 90);
    g.moveTo(90, 38);
    g.lineTo(38, 90);
    g.stroke();
    for (let i = 0; i < 160; i += 1) {
      g.clearRect(rand(i) * 128, rand(i + 30) * 128, 1 + rand(i + 4) * 3, 1 + rand(i + 8) * 2);
    }
  });
  return tex(THREE, cv);
}

/** Alfombra del despacho: granate con cenefa ocre y rombos, desgastada. */
export function rugTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('rug', 256, 160, (g) => {
    g.fillStyle = '#5a1f22';
    g.fillRect(0, 0, 256, 160);
    g.strokeStyle = 'rgba(232,176,72,0.75)';
    g.lineWidth = 4;
    g.strokeRect(8, 8, 240, 144);
    g.strokeStyle = 'rgba(232,176,72,0.4)';
    g.lineWidth = 1.5;
    g.strokeRect(18, 18, 220, 124);
    for (let i = 0; i < 6; i += 1) {
      const x = 40 + i * 35;
      g.fillStyle = i % 2 ? 'rgba(232,176,72,0.55)' : 'rgba(79,179,184,0.45)';
      g.beginPath();
      g.moveTo(x, 80);
      g.lineTo(x + 14, 62);
      g.lineTo(x + 28, 80);
      g.lineTo(x + 14, 98);
      g.closePath();
      g.fill();
    }
    for (let i = 0; i < 700; i += 1) {
      g.fillStyle = rand(i + 1) > 0.5 ? 'rgba(255,230,200,0.05)' : 'rgba(0,0,0,0.12)';
      g.fillRect(rand(i) * 256, rand(i + 70) * 160, 2, 1);
    }
    wash(g, 150, 100, 50, 30, 'rgba(0,0,0,A)', 0.2);
  });
  return tex(THREE, cv);
}

/** Plano de la ciudad plegado sobre la mesa de un proyecto: calles, manzanas, un río y una cruz roja. */
export function mapTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('map', 128, 96, (g) => {
    g.fillStyle = '#d8c89c';
    g.fillRect(0, 0, 128, 96);
    g.fillStyle = 'rgba(79,150,170,0.5)';
    g.beginPath();
    g.moveTo(0, 70);
    g.bezierCurveTo(40, 50, 70, 90, 128, 60);
    g.lineTo(128, 74);
    g.bezierCurveTo(70, 104, 40, 64, 0, 84);
    g.fill();
    g.strokeStyle = 'rgba(60,40,20,0.55)';
    g.lineWidth = 1;
    for (let i = 0; i < 9; i += 1) {
      g.beginPath();
      g.moveTo(rand(i) * 128, 0);
      g.lineTo(rand(i + 5) * 128, 96);
      g.stroke();
      g.beginPath();
      g.moveTo(0, rand(i + 9) * 60);
      g.lineTo(128, rand(i + 13) * 60);
      g.stroke();
    }
    g.strokeStyle = 'rgba(180,40,36,0.9)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(76, 22);
    g.lineTo(90, 36);
    g.moveTo(90, 22);
    g.lineTo(76, 36);
    g.stroke();
    g.strokeStyle = 'rgba(80,50,20,0.5)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(64, 0);
    g.lineTo(64, 96);
    g.stroke();
  });
  return tex(THREE, cv);
}
