/**
 * Atmósfera y tráfico animado del Mundo Turbo: pantalla DOS en modo texto. Cielo de bandas con tramado y estrellas
 * parpadeantes, suelo punteado, ventanas flotantes de Turbo Vision con barra de selección que baja línea a línea, lluvia
 * de código por columnas, barras de progreso "Compilando", skyline de montón (heap) que cambia a saltos, ruido de celdas
 * y cursor de bloque gigante. Solo los 16 colores VGA y todo el movimiento a pasos (nada interpolado). Se crea una vez
 * por escena (modo Mundo) a través de `unix/world-fx.ts`.
 */
import type * as ThreeNs from 'three';
import type { TowerSkin, TowerSkinArgs, WiresFx, WiresArgs, WorldFx, WorldFxArgs } from '../unix/world-fx.ts';

type Three = typeof ThreeNs;

const VGA = { blue: 0x0000aa, lblue: 0x5555ff, cyan: 0x00aaaa, lcyan: 0x55ffff, green: 0x00aa00, lgreen: 0x55ff55, red: 0xaa0000, lred: 0xff5555, yellow: 0xffff55, white: 0xffffff, black: 0x000000 };
const WINDOWS = 6;
const WIN_LINES = 9;
const RAIN_COLS = 26;
const RAIN_LEN = 8;
const RAIN_TOP = 16;
const PROGRESS_CELLS = 24;
const HEAP_BARS = 48;
const HEAP_R = 34;
const NOISE_CELLS = 56;
const STEPS_PER_SEC = 8;
const NOISE_COLORS = [VGA.lcyan, VGA.yellow, VGA.lblue, VGA.white, VGA.lgreen];
const WIN_TITLES = ['RUN.PAS', 'COMPILE', 'DEBUG', 'WATCH', 'OUTPUT', 'HEAP'];

/** Pseudoaleatorio determinista en [0,1). */
function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Color numérico como cadena CSS. */
function css(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

/** Lienzo 2D de tamaño dado. */
function canvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d') as CanvasRenderingContext2D };
}

/** Textura de píxeles exactos: magnificación sin filtrar y color sRGB. */
function crisp(THREE: Three, c: HTMLCanvasElement): ThreeNs.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

/**
 * ¿Pinta negro el píxel del cielo? Cuatro franjas de 16 filas con densidad 100 %, 75 %, 50 % y 25 % (tramado clásico).
 *
 * @param x columna.
 * @param y fila.
 * @returns verdadero si el píxel es negro.
 */
function skyDark(x: number, y: number): boolean {
  if (y < 16) return true;
  if (y < 32) return !(x % 2 === 1 && y % 2 === 1);
  if (y < 48) return (x + y) % 2 === 0;
  return y < 64 && x % 2 === 0 && y % 2 === 0;
}

/** Cielo: negro tramado hacia azul VGA, estrellas de un píxel y tramado claro en el horizonte. */
function skyTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = canvas(128, 128);
  g.fillStyle = css(VGA.blue);
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = css(VGA.black);
  for (let y = 0; y < 64; y += 1) for (let x = 0; x < 128; x += 1) if (skyDark(x, y)) g.fillRect(x, y, 1, 1);
  const starColors = [VGA.white, VGA.lcyan, VGA.yellow];
  for (let i = 0; i < 70; i += 1) {
    g.fillStyle = css(starColors[i % 3]);
    g.fillRect(Math.floor(rand(i + 1) * 128), Math.floor(rand(i + 2) * 46), 1, 1);
  }
  g.fillStyle = css(VGA.lblue);
  for (let y = 125; y < 128; y += 1) for (let x = 0; x < 128; x += 1) if ((x + y) % 2 === 0) g.fillRect(x, y, 1, 1);
  return crisp(THREE, c);
}

/** Suelo: azul VGA con puntos claros dispersos (tramado de pantalla de texto). */
function floorTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = canvas(16, 16);
  g.fillStyle = css(VGA.blue);
  g.fillRect(0, 0, 16, 16);
  for (let i = 0; i < 5; i += 1) {
    g.fillStyle = css(i === 0 ? VGA.cyan : VGA.lblue);
    g.fillRect(Math.floor(rand(i + 4) * 16), Math.floor(rand(i + 9) * 16), 1, 1);
  }
  const tex = crisp(THREE, c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(30, 30);
  return tex;
}

/** Ventana de Turbo Vision: marco doble blanco, título, botón de cierre, barra lateral y líneas de código. */
function windowTexture(THREE: Three, seed: number): ThreeNs.CanvasTexture {
  const { c, g } = canvas(120, 90);
  const fill = (color: number, x: number, y: number, w: number, h: number): void => {
    g.fillStyle = css(color);
    g.fillRect(x, y, w, h);
  };
  fill(VGA.blue, 0, 0, 120, 90);
  for (const [x, y, w, h] of [[0, 0, 120, 2], [0, 88, 120, 2], [0, 0, 2, 90], [118, 0, 2, 90], [4, 4, 112, 1], [4, 85, 112, 1], [4, 4, 1, 82], [115, 4, 1, 82]]) fill(VGA.white, x, y, w, h);
  fill(VGA.lgreen, 8, 0, 8, 2);
  fill(VGA.blue, 36, 0, 48, 3);
  g.fillStyle = css(VGA.white);
  g.font = 'bold 9px monospace';
  g.fillText(WIN_TITLES[seed % WIN_TITLES.length], 40, 8);
  fill(VGA.cyan, 116, 8, 3, 74);
  fill(VGA.white, 116, 8 + (seed % 5) * 12, 3, 10);
  const inks = [VGA.white, VGA.lcyan, VGA.yellow, VGA.lgreen];
  for (let l = 0; l < WIN_LINES; l += 1) {
    let x = 9 + Math.floor(rand(seed * 17 + l) * 3) * 4;
    for (let w = 0; w < 4; w += 1) {
      const len = 5 + Math.floor(rand(seed * 31 + l * 7 + w) * 18);
      if (x + len > 112) break;
      fill(inks[Math.floor(rand(seed + l * 3 + w * 11) * 4)], x, 10 + l * 8, len, 3);
      x += len + 4;
    }
  }
  return crisp(THREE, c);
}

/**
 * @param args contexto de escena (three, escena, grupo, own, paleta, suelo y rejilla).
 * @returns animador por fotograma.
 */
export function createTurboFx({ THREE, scene, parent, own, floor }: WorldFxArgs): WorldFx {
  scene.background = own(skyTexture(THREE));
  const floorMat = floor.material as ThreeNs.MeshBasicMaterial;
  floorMat.map = own(floorTexture(THREE));
  floorMat.color.setHex(VGA.white);
  floorMat.needsUpdate = true;

  const root = new THREE.Group();
  parent.add(root);
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const flat = (color: number): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({ color, fog: false }));
  const instanced = (mat: ThreeNs.Material, n: number): ThreeNs.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(box, mat, n);
    mesh.frustumCulled = false;
    root.add(mesh);
    return own(mesh);
  };

  const stars = [VGA.white, VGA.lcyan, VGA.yellow].map((color, k) => {
    const arr = new Float32Array(30 * 3);
    for (let i = 0; i < 30; i += 1) {
      const a = rand(i * 3 + k) * Math.PI * 2;
      const el = 0.1 + rand(i * 5 + k + 40) * 1.2;
      arr.set([Math.cos(a) * Math.cos(el) * 68, Math.sin(el) * 68, Math.sin(a) * Math.cos(el) * 68], i * 3);
    }
    const geo = own(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const pts = new THREE.Points(geo, own(new THREE.PointsMaterial({ color, size: 3, sizeAttenuation: false, fog: false })));
    root.add(pts);
    return pts;
  });

  const winGeo = own(new THREE.PlaneGeometry(6, 4.5));
  const shadowMat = flat(VGA.black);
  const barMat = flat(VGA.cyan);
  const barGeo = own(new THREE.PlaneGeometry(4.9, 0.3));
  const wins = Array.from({ length: WINDOWS }, (_, i) => {
    const holder = new THREE.Group();
    const a = (i / WINDOWS) * Math.PI * 2 + 0.3;
    const r = 30 + rand(i + 3) * 6;
    holder.position.set(Math.cos(a) * r, 5 + rand(i + 5) * 5, Math.sin(a) * r);
    holder.lookAt(0, holder.position.y, 0);
    const mat = own(new THREE.MeshBasicMaterial({ map: own(windowTexture(THREE, i)), fog: false, side: THREE.DoubleSide }));
    const shadow = new THREE.Mesh(winGeo, shadowMat);
    shadow.position.set(0.35, -0.35, -0.02);
    const bar = new THREE.Mesh(barGeo, barMat);
    bar.position.set(-0.05, 0, 0.02);
    holder.add(shadow, new THREE.Mesh(winGeo, mat), bar);
    root.add(holder);
    return { holder, bar, base: holder.position.y, rate: 1.5 + rand(i + 8) * 2, phase: Math.floor(rand(i + 2) * WIN_LINES) };
  });

  const rain = instanced(flat(VGA.white), RAIN_COLS * RAIN_LEN);
  const columns = Array.from({ length: RAIN_COLS }, (_, i) => {
    const a = rand(i + 21) * Math.PI * 2;
    const r = 18 + rand(i + 22) * 12;
    return { x: Math.cos(a) * r, z: Math.sin(a) * r, rate: 3 + Math.floor(rand(i + 23) * 4), off: Math.floor(rand(i + 24) * 40) };
  });

  const progMat = flat(VGA.lgreen);
  const progress = instanced(progMat, PROGRESS_CELLS * 4);
  const progSides: [number, number, boolean][] = [[0, -27, true], [0, 27, true], [-27, 0, false], [27, 0, false]];

  const heap = instanced(flat(VGA.white), HEAP_BARS);
  const heapCaps = instanced(flat(VGA.white), HEAP_BARS);
  const heapQuats = Array.from({ length: HEAP_BARS }, (_, i) => new THREE.Quaternion().setFromAxisAngle(yAxis, -(i / HEAP_BARS) * Math.PI * 2));

  const noise = instanced(flat(VGA.white), NOISE_CELLS);
  const noiseCells = Array.from({ length: NOISE_CELLS }, (_, i) => ({ x: Math.round((rand(i + 61) - 0.5) * 28) * 2, z: Math.round((rand(i + 62) - 0.5) * 28) * 2 }));

  const cursor = new THREE.Mesh(box, flat(VGA.white));
  cursor.scale.set(2.2, 4.4, 0.6);
  cursor.position.set(-26, 2.2, -36);
  root.add(cursor);

  /** Repinta lluvia, progreso, selección y heap con el tono normal o el de fallo. */
  const paint = (error: boolean): void => {
    progMat.color.setHex(error ? VGA.lred : VGA.lgreen);
    barMat.color.setHex(error ? VGA.red : VGA.cyan);
    for (let i = 0; i < RAIN_COLS; i += 1) {
      for (let k = 0; k < RAIN_LEN; k += 1) {
        const head = k === 0 ? VGA.white : k < 3 ? (error ? VGA.lred : VGA.lgreen) : error ? VGA.red : VGA.green;
        rain.setColorAt(i * RAIN_LEN + k, col.setHex(head));
      }
    }
    for (let i = 0; i < HEAP_BARS; i += 1) {
      heap.setColorAt(i, col.setHex(error ? VGA.red : i % 2 === 0 ? VGA.cyan : VGA.lblue));
      heapCaps.setColorAt(i, col.setHex(error ? VGA.lred : VGA.lcyan));
    }
    for (const mesh of [rain, heap, heapCaps]) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  paint(false);

  let clock = 0;
  let lastError = false;
  let lastStep = -1;

  return {
    frame(dt, t, ctx) {
      if (ctx.error !== lastError) {
        lastError = ctx.error;
        paint(ctx.error);
        lastStep = -1;
      }
      const drive = Math.min(1, ctx.busy / 3);
      clock += dt * (ctx.calm ? 0 : (ctx.error ? 0.15 : 1) * (1 + drive * 0.8));
      cursor.visible = ctx.calm || Math.floor(t * 2) % 2 === 0;
      stars.forEach((s, i) => {
        s.visible = ctx.calm || (Math.floor(t * 2) + i) % 3 !== 0;
      });
      const step = Math.floor(clock * STEPS_PER_SEC);
      if (step === lastStep) return;
      lastStep = step;

      wins.forEach((w, i) => {
        const line = (w.phase + Math.floor(clock * w.rate)) % WIN_LINES;
        w.bar.position.y = 1.65 - line * 0.405;
        w.holder.position.y = w.base + (Math.floor(clock * 0.8 + i) % 3) * 0.3;
      });

      columns.forEach((c, i) => {
        const head = (Math.floor(clock * c.rate) + c.off) % (RAIN_TOP + RAIN_LEN);
        for (let k = 0; k < RAIN_LEN; k += 1) {
          const y = head - k;
          const on = y >= 0 && y < RAIN_TOP;
          rain.setMatrixAt(i * RAIN_LEN + k, m4.compose(pos.set(c.x, y + 0.2, c.z), quat, on ? scl.set(0.3, 0.42, 0.3) : scl.set(0, 0, 0)));
        }
      });
      rain.instanceMatrix.needsUpdate = true;

      progSides.forEach(([cx, cz, alongX], s) => {
        const filled = (Math.floor(clock * (1.5 + s * 0.4)) + s * 7) % (PROGRESS_CELLS + 1);
        for (let k = 0; k < PROGRESS_CELLS; k += 1) {
          const off = (k - PROGRESS_CELLS / 2 + 0.5) * 1.1;
          pos.set(alongX ? cx + off : cx, 0.06, alongX ? cz : cz + off);
          scl.set(0.55, 0.08, 0.55).multiplyScalar(k < filled ? 1 : 0.3);
          progress.setMatrixAt(s * PROGRESS_CELLS + k, m4.compose(pos, quat, scl));
        }
      });
      progress.instanceMatrix.needsUpdate = true;

      const beat = Math.floor(clock * 2);
      for (let i = 0; i < HEAP_BARS; i += 1) {
        const a = (i / HEAP_BARS) * Math.PI * 2;
        const h = 1 + Math.floor(rand(i + beat * 53) * 7);
        pos.set(Math.cos(a) * HEAP_R, h / 2, Math.sin(a) * HEAP_R);
        heap.setMatrixAt(i, m4.compose(pos, heapQuats[i], scl.set(2, h, 1)));
        pos.y = h + 0.3;
        heapCaps.setMatrixAt(i, m4.compose(pos, heapQuats[i], scl.set(2, 0.4, 1.1)));
      }
      heap.instanceMatrix.needsUpdate = true;
      heapCaps.instanceMatrix.needsUpdate = true;

      noiseCells.forEach((n, i) => {
        const on = rand(i + beat * 13) > 0.35;
        noise.setMatrixAt(i, m4.compose(pos.set(n.x, 0.04, n.z), quat, on ? scl.set(0.7, 0.05, 0.7) : scl.set(0, 0, 0)));
        noise.setColorAt(i, col.setHex(ctx.error ? VGA.red : NOISE_COLORS[Math.floor(rand(i + beat * 29) * NOISE_COLORS.length)]));
      });
      noise.instanceMatrix.needsUpdate = true;
      if (noise.instanceColor) noise.instanceColor.needsUpdate = true;
    },
  };
}

/**
 * Viste la torre de una sesión (anima sus piezas y añade extras al grupo); `null` deja la torre como la monta `world-build`.
 *
 * @param _args grupo de la torre, materiales y paleta.
 */
export function createTurboTowerSkin(_args: TowerSkinArgs): TowerSkin | null {
  return null;
}

/**
 * Dibuja los cables del trazado a la manera de la piel; `null` conserva las líneas por defecto de `world-build`.
 *
 * @param _args grupo del árbol y caminos [x, z].
 */
export function createTurboWires(_args: WiresArgs): WiresFx | null {
  return null;
}
