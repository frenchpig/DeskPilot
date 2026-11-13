/**
 * Recursos compartidos del Mundo Llama: texturas de lienzo (metal cepillado, rejilla de altavoz, vinilo), geometrías
 * unitarias y el estado de movimiento global. Se crean una sola vez por proceso (son diminutos) y no se liberan con
 * el árbol, de modo que torres, bandejas y reproductor los reutilizan sin duplicar memoria.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

export const LCD_GREEN = 0x5af87f;
export const AMBER = 0xfcc53f;
export const WARN = 0xff5a3c;

/** Estado de movimiento que `createLlamaFx` publica cada fotograma para piezas sin acceso al contexto. */
export const motion = { calm: false, error: false, busy: 0 };

/** Piezas que giran sobre su eje Y (vinilos de bandejas y plato del reproductor); `tickLlamaPlayer` las mueve. */
export const spinners: { obj: ThreeNs.Object3D; speed: number }[] = [];

/** Pseudoaleatorio determinista en [0,1). */
export function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Color numérico como cadena CSS. */
export function css(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

/** Lienzo 2D de tamaño dado. */
export function canvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d') as CanvasRenderingContext2D };
}

/** Textura sRGB a partir de un lienzo. */
function tex(THREE: Three, c: HTMLCanvasElement): ThreeNs.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Metal cepillado casi blanco (se tiñe con el color del material): vetas horizontales y un filo más claro. */
function metalTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = canvas(64, 64);
  g.fillStyle = '#d6dce2';
  g.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 1) {
    const dark = rand(y + 3) > 0.5;
    g.fillStyle = dark ? `rgba(20,30,40,${0.05 + rand(y) * 0.16})` : `rgba(255,255,255,${0.05 + rand(y + 9) * 0.14})`;
    g.fillRect(0, y, 64, 1);
  }
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillRect(0, 0, 64, 1);
  g.fillStyle = 'rgba(0,10,20,0.4)';
  g.fillRect(0, 63, 64, 1);
  return tex(THREE, c);
}

/** Rejilla de altavoz: tela oscura con puntos, aro metálico y tapa central. */
function grilleTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = canvas(96, 96);
  g.fillStyle = '#0c1215';
  g.fillRect(0, 0, 96, 96);
  g.fillStyle = '#5d7078';
  for (let y = 6; y < 96; y += 6) {
    for (let x = 6 + ((y / 6) % 2) * 3; x < 96; x += 6) {
      if (Math.hypot(x - 48, y - 48) < 40 && Math.hypot(x - 48, y - 48) > 11) g.fillRect(x, y, 2, 2);
    }
  }
  g.strokeStyle = '#9fb0b8';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(48, 48, 44, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#26333a';
  g.beginPath();
  g.arc(48, 48, 10, 0, Math.PI * 2);
  g.fill();
  return tex(THREE, c);
}

/** Vinilo: surcos concéntricos, destellos y etiqueta ámbar. */
function discTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = canvas(256, 256);
  g.fillStyle = '#0b1215';
  g.beginPath();
  g.arc(128, 128, 126, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(90,248,127,0.16)';
  for (let r = 46; r < 124; r += 5) {
    g.beginPath();
    g.arc(128, 128, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.fillStyle = 'rgba(200,255,220,0.13)';
  g.beginPath();
  g.moveTo(128, 128);
  g.arc(128, 128, 124, -0.5, 0.05);
  g.arc(128, 128, 124, Math.PI - 0.5, Math.PI + 0.05);
  g.fill();
  g.fillStyle = css(AMBER);
  g.beginPath();
  g.arc(128, 128, 38, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#0b1215';
  g.beginPath();
  g.arc(128, 128, 5, 0, Math.PI * 2);
  g.fill();
  return tex(THREE, c);
}

/** Recursos reutilizables del Mundo Llama. */
export interface LlamaKit {
  box: ThreeNs.BoxGeometry;
  cyl: ThreeNs.CylinderGeometry;
  circle: ThreeNs.CircleGeometry;
  sphere: ThreeNs.SphereGeometry;
  /** Anillo plano en XZ de radio exterior 0.5. */
  ring: ThreeNs.RingGeometry;
  metal: ThreeNs.CanvasTexture;
  grille: ThreeNs.CanvasTexture;
  disc: ThreeNs.CanvasTexture;
}

let cached: LlamaKit | null = null;

/** Kit compartido (se crea la primera vez y se reutiliza). */
export function llamaKit(THREE: Three): LlamaKit {
  cached ??= {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 20),
    circle: new THREE.CircleGeometry(0.5, 28),
    sphere: new THREE.SphereGeometry(0.5, 10, 8),
    ring: new THREE.RingGeometry(0.46, 0.5, 48).rotateX(-Math.PI / 2),
    metal: metalTexture(THREE),
    grille: grilleTexture(THREE),
    disc: discTexture(THREE),
  };
  return cached;
}
