/**
 * Atmósfera del Mundo TUI: un terminal de caracteres hecho ciudad. Horizonte tramado con ░▒▓, suelo de celdas con
 * marcas de glifo, lluvia de caracteres que cae de celda en celda, anillo de bloques-edificio con ventanas de texto,
 * paneles con marco que cambian de tamaño a saltos (tmux), pantallas de log que se desplazan línea a línea, barras de
 * progreso y un ecualizador estilo htop. Todo cuantizado a la rejilla: movimiento a saltos, como un terminal.
 * Procedural, determinista y sin asignaciones por fotograma. Se crea una vez por escena a través de `unix/world-fx.ts`.
 */
import type * as ThreeNs from 'three';
import type { TowerSkin, TowerSkinArgs, WiresFx, WiresArgs, WorldFx, WorldFxArgs } from '../unix/world-fx.ts';

type Three = typeof ThreeNs;

const GLYPHS = ['0', '1', '#', '/', '>', '%', ':', '|'];
const RAIN_PER_GLYPH = 64;
const RAIN_TOP = 14;
const BLOCKS = 56;
const PANES = 5;
const LOGS = 3;
const LOG_LINE = 1 / 24;
const PROG_ROWS = 6;
const PROG_CELLS = 20;
const EQ_BARS = 28;
const EQ_STEP = 0.4;

/** Pseudoaleatorio determinista en [0,1). */
function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** Lienzo 2D del tamaño dado. */
function paint(w: number, h: number): { cv: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  if (!g) throw new Error('canvas 2d no disponible');
  return { cv, g };
}

/** Convierte un lienzo en textura sRGB (sin filtrado suave, para que los píxeles queden nítidos), repetible si `repeat`. */
function toTex(THREE: Three, cv: HTMLCanvasElement, repeat = false): ThreeNs.CanvasTexture {
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

/** Cielo: negro verdoso con el horizonte tramado en bandas ░▒▓ cada vez más densas. */
function skyTexture(THREE: Three, horizon: number): ThreeNs.CanvasTexture {
  const { cv, g } = paint(32, 128);
  g.fillStyle = '#020604';
  g.fillRect(0, 0, 32, 128);
  g.fillStyle = hex(0x0b2a1e);
  for (let y = 72; y < 128; y += 1) {
    const density = (y - 72) / 56;
    const step = density < 0.34 ? 4 : density < 0.67 ? 2 : 1;
    for (let x = (y % 2) * (step > 1 ? 1 : 0); x < 32; x += step) g.fillRect(x, y, 1, 1);
  }
  g.fillStyle = hex(horizon);
  g.fillRect(0, 124, 32, 4);
  return toTex(THREE, cv);
}

/** Suelo repetible: celda de 16 px con esquina en «+» y marcas de glifo (. : ·) dispersas. */
function floorTexture(THREE: Three, base: number): ThreeNs.CanvasTexture {
  const { cv, g } = paint(64, 64);
  g.fillStyle = hex(base);
  g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 16; i += 1) {
    const x = (i % 4) * 16;
    const y = Math.floor(i / 4) * 16;
    g.fillStyle = 'rgba(0,255,156,0.8)';
    g.fillRect(x, y + 1, 3, 1);
    g.fillRect(x + 1, y, 1, 3);
    if (rand(i + 3) > 0.45) {
      g.fillStyle = `rgba(0,255,156,${0.25 + rand(i + 5) * 0.35})`;
      g.fillRect(x + 6 + Math.floor(rand(i + 9) * 6), y + 5 + Math.floor(rand(i + 11) * 6), 2, rand(i) > 0.5 ? 2 : 1);
    }
  }
  return toTex(THREE, cv, true);
}

/** Sprite de un glifo monoespaciado en blanco sobre transparente (el color lo pone el material). */
function glyphTexture(THREE: Three, ch: string): ThreeNs.CanvasTexture {
  const { cv, g } = paint(32, 32);
  g.fillStyle = '#fff';
  g.font = 'bold 28px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(ch, 16, 17);
  return toTex(THREE, cv);
}

/** Fachada de bloque-edificio: ventanas hechas de caracteres (# = | -) en filas. */
function blockTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(64, 128);
  g.fillStyle = '#04100a';
  g.fillRect(0, 0, 64, 128);
  g.font = '10px monospace';
  g.textBaseline = 'top';
  const marks = ['#', '=', '|', '+', ':', '-'];
  for (let r = 0; r < 11; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const i = r * 8 + c;
      if (rand(i + 21) < 0.28) continue;
      g.fillStyle = `rgba(0,255,156,${0.25 + rand(i + 4) * 0.6})`;
      g.fillText(marks[Math.floor(rand(i + 7) * marks.length)], c * 8 + 1, r * 11 + 3);
    }
  }
  g.fillStyle = 'rgba(0,255,156,0.8)';
  g.fillRect(0, 0, 64, 2);
  return toTex(THREE, cv);
}

/** Pantalla de log: líneas de texto con marcas de tiempo y niveles, repetible en vertical. */
function logTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(128, 192);
  g.fillStyle = '#03100a';
  g.fillRect(0, 0, 128, 192);
  g.font = '7px monospace';
  g.textBaseline = 'top';
  for (let r = 0; r < 24; r += 1) {
    const lvl = rand(r + 13);
    g.fillStyle = lvl > 0.9 ? '#ffb000' : lvl > 0.8 ? '#00d4ff' : '#1f8f63';
    g.fillText(`${String(10 + (r % 50)).padStart(2, '0')}:${String(r * 7 % 60).padStart(2, '0')} ${lvl > 0.9 ? 'WARN' : 'INFO'}`, 3, r * 8 + 1);
    g.fillRect(52, r * 8 + 3, 8 + Math.floor(rand(r + 2) * 64), 3);
  }
  return toTex(THREE, cv, true);
}

/**
 * @param args contexto de escena (three, escena, grupo, own, paleta, suelo y rejilla).
 * @returns animador por fotograma que respeta `calm` (reposo) y `error` (rojo y frenado).
 */
export function createTuiFx(args: WorldFxArgs): WorldFx {
  const { THREE, scene, parent, own, pal, floor } = args;
  scene.background = own(skyTexture(THREE, pal.clear));
  const floorMat = floor.material as ThreeNs.MeshBasicMaterial;
  floorMat.map = own(floorTexture(THREE, pal.floor));
  floorMat.map.repeat.set(48, 48);
  floorMat.color.setHex(0xffffff);
  floorMat.needsUpdate = true;

  const root = new THREE.Group();
  parent.add(root);
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  const errCol = new THREE.Color(pal.moodAccent.error);
  const tinted: Array<{ mat: { color: ThreeNs.Color }; base: ThreeNs.Color }> = [];
  const mat = <M extends ThreeNs.Material & { color: ThreeNs.Color }>(m: M, color: number): M => {
    tinted.push({ mat: own(m), base: new THREE.Color(color) });
    return m;
  };
  const glow = (color: number, opacity: number, extra: ThreeNs.MeshBasicMaterialParameters = {}): ThreeNs.MeshBasicMaterial => mat(
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, ...extra }),
    color,
  );
  const unitBox = own(new THREE.BoxGeometry(1, 1, 1));

  // Anillo de bloques-edificio con ventanas de texto; parpadean por filas.
  const blocks = new THREE.InstancedMesh(unitBox, own(new THREE.MeshBasicMaterial({ map: own(blockTexture(THREE)), fog: false })), BLOCKS);
  blocks.frustumCulled = false;
  for (let i = 0; i < BLOCKS; i += 1) {
    const a = (i / BLOCKS) * Math.PI * 2 + rand(i + 5) * 0.08;
    const r = 14 + rand(i + 9) * 26;
    const w = 1.2 + rand(i + 3) * 1.6 + (r - 14) * 0.07;
    const h = 0.8 + rand(i + 7) * (0.6 + (r - 14) * 0.32);
    quat.setFromAxisAngle(up, Math.PI / 2 - a);
    blocks.setMatrixAt(i, m4.compose(pos.set(Math.cos(a) * r, h / 2, Math.sin(a) * r), quat, scl.set(w, h, w)));
    blocks.setColorAt(i, col.setHex(0xffffff));
  }
  root.add(blocks);
  own(blocks);

  // Lluvia de glifos: una nube de puntos por carácter; cae a saltos de media celda.
  const rainMats = GLYPHS.map((ch) => mat(new THREE.PointsMaterial({
    color: pal.edgeActive, size: 0.85, map: own(glyphTexture(THREE, ch)), transparent: true, alphaTest: 0.2, depthWrite: false, opacity: 0.8,
  }), pal.edgeActive));
  const rainArr = rainMats.map(() => new Float32Array(RAIN_PER_GLYPH * 3));
  const rainAttr = rainArr.map((arr) => new THREE.BufferAttribute(arr, 3));
  const drops = GLYPHS.map((_g, gi) => Array.from({ length: RAIN_PER_GLYPH }, (_, i) => ({
    x: Math.round((rand(gi * 97 + i * 3 + 1) - 0.5) * 44), z: Math.round((rand(gi * 97 + i * 3 + 2) - 0.5) * 44),
    v: 1 + Math.floor(rand(gi * 97 + i * 3 + 3) * 3), y0: rand(gi * 97 + i) * RAIN_TOP,
  })));
  rainMats.forEach((m, gi) => {
    const geo = own(new THREE.BufferGeometry());
    geo.setAttribute('position', rainAttr[gi]);
    const pts = new THREE.Points(geo, m);
    pts.frustumCulled = false;
    root.add(pts);
  });

  // Paneles flotantes con marco que cambian de tamaño a saltos de celda (tmux).
  const frameGeo = own(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1)));
  const frameMat = mat(new THREE.LineBasicMaterial({ color: pal.edgeActive, transparent: true, opacity: 0.85, fog: false }), pal.edgeActive);
  const fillMat = glow(pal.wire, 0.07, { side: THREE.DoubleSide });
  const planeGeo = own(new THREE.PlaneGeometry(1, 1));
  const panes = Array.from({ length: PANES }, (_, i) => {
    const g = new THREE.Group();
    const a = (i / PANES) * Math.PI * 2 + 0.5;
    g.position.set(Math.cos(a) * 15, 2.6 + rand(i + 41) * 2.2, Math.sin(a) * 15);
    g.lookAt(0, g.position.y, 0);
    g.add(new THREE.LineSegments(frameGeo, frameMat), new THREE.Mesh(planeGeo, fillMat));
    root.add(g);
    return { g, w: 3 + Math.floor(rand(i + 42) * 3), h: 2 + Math.floor(rand(i + 43) * 2), ph: rand(i + 44) * 8 };
  });

  // Pantallas de log que se desplazan línea a línea.
  const logTex = own(logTexture(THREE));
  logTex.repeat.set(1, 1);
  const logMat = glow(0xffffff, 0.75, { map: logTex });
  const logGeo = own(new THREE.PlaneGeometry(6, 5));
  for (let i = 0; i < LOGS; i += 1) {
    const mesh = new THREE.Mesh(logGeo, logMat);
    const a = (i / LOGS) * Math.PI * 2 + 1.9;
    mesh.position.set(Math.cos(a) * 23, 3.4, Math.sin(a) * 23);
    mesh.lookAt(0, 3.4, 0);
    root.add(mesh);
  }

  // Barras de progreso sobre el suelo: [#####-----] que se llenan y se vacían por filas.
  const prog = new THREE.InstancedMesh(unitBox, glow(0xffffff, 0.95, { fog: true }), PROG_ROWS * PROG_CELLS);
  prog.frustumCulled = false;
  root.add(prog);
  own(prog);
  for (let r = 0; r < PROG_ROWS; r += 1) {
    for (let c = 0; c < PROG_CELLS; c += 1) {
      prog.setMatrixAt(r * PROG_CELLS + c, m4.compose(pos.set(-20 + c * 0.55, 0.05, 9 + r * 0.8), quat.identity(), scl.set(0.42, 0.06, 0.5)));
      prog.setColorAt(r * PROG_CELLS + c, col.setHex(0xffffff));
    }
  }

  // Ecualizador estilo htop: columnas que suben y bajan a escalones.
  const eq = new THREE.InstancedMesh(unitBox, glow(0xffffff, 0.8, { fog: true }), EQ_BARS);
  eq.frustumCulled = false;
  root.add(eq);
  own(eq);
  for (let i = 0; i < EQ_BARS; i += 1) eq.setColorAt(i, col.setHex(0xffffff).multiplyScalar(0.45 + (i % 4) * 0.18));

  // Cursores de bloque grandes, en contrafase.
  const cursorGeo = own(new THREE.BoxGeometry(0.9, 2.2, 0.5));
  const cursors = [[-12, -14], [15, 12], [-17, 6]].map(([x, z]) => {
    const m = new THREE.Mesh(cursorGeo, glow(pal.edgeActive, 0.75));
    m.position.set(x, 1.1, z);
    root.add(m);
    return m;
  });

  let err = 0;
  return {
    frame(dt, t, ctx) {
      err += ((ctx.error ? 1 : 0) - err) * (1 - Math.exp(-dt * 4));
      for (const e of tinted) e.mat.color.copy(e.base).lerp(errCol, err);
      const busy = Math.min(1, ctx.busy / 3);
      const flow = t * (ctx.calm ? 0 : (ctx.error ? 0.15 : 1) * (1 + busy * 0.8));
      const tick = Math.floor(flow * 4);

      for (let i = 0; i < BLOCKS; i += 1) {
        const lit = ctx.calm ? 0.8 : 0.5 + 0.5 * rand(i * 5 + Math.floor(flow * (1 + rand(i) * 1.5)));
        blocks.setColorAt(i, col.setHex(0xffffff).lerp(errCol, err * 0.6).multiplyScalar(lit));
      }
      if (blocks.instanceColor) blocks.instanceColor.needsUpdate = true;

      for (let gi = 0; gi < GLYPHS.length; gi += 1) {
        const arr = rainArr[gi];
        const list = drops[gi];
        for (let i = 0; i < RAIN_PER_GLYPH; i += 1) {
          const d = list[i];
          arr[i * 3] = d.x;
          arr[i * 3 + 1] = RAIN_TOP - Math.floor(((flow * d.v * 2 + d.y0) % RAIN_TOP) * 2) / 2;
          arr[i * 3 + 2] = d.z;
        }
        rainAttr[gi].needsUpdate = true;
      }

      panes.forEach((p, i) => {
        const step = Math.floor(flow * 0.5 + p.ph);
        const w = p.w + (rand(step * 3 + i) > 0.5 ? 1 : 0);
        const h = p.h + (rand(step * 5 + i) > 0.5 ? 1 : 0);
        p.g.scale.set(w, h, 1);
        p.g.visible = ctx.calm || Math.floor(flow * 2 + i) % 9 !== 0;
      });
      logTex.offset.y = ctx.calm ? 0 : (Math.floor(flow * 5) * LOG_LINE) % 1;

      for (let r = 0; r < PROG_ROWS; r += 1) {
        const fill = ctx.calm ? 0.6 : ((flow * (0.12 + r * 0.05) + r * 0.3) % 1.15);
        for (let c = 0; c < PROG_CELLS; c += 1) {
          const on = c / PROG_CELLS < fill;
          prog.setColorAt(r * PROG_CELLS + c, col.setHex(0xffffff).multiplyScalar(on ? 1 : 0.1));
        }
      }
      if (prog.instanceColor) prog.instanceColor.needsUpdate = true;

      for (let i = 0; i < EQ_BARS; i += 1) {
        const level = ctx.calm ? 0.5 : ctx.error ? 0.1 : 0.5 + 0.5 * Math.sin(tick * 0.9 + i * 1.7) * Math.sin(tick * 0.37 + i * 0.6);
        const h = 0.3 + Math.floor((0.1 + level * (2 + busy * 2)) / EQ_STEP) * EQ_STEP;
        eq.setMatrixAt(i, m4.compose(pos.set(-14 + i * 0.5, h / 2, -17), quat.identity(), scl.set(0.36, h, 0.36)));
      }
      eq.instanceMatrix.needsUpdate = true;

      cursors.forEach((m, i) => {
        m.visible = ctx.calm || Math.floor(t * 1.4 + i * 0.5) % 2 === 0;
      });
    },
  };
}

/**
 * Viste la torre de una sesión (anima sus piezas y añade extras al grupo); `null` deja la torre como la monta `world-build`.
 *
 * @param _args grupo de la torre, materiales y paleta.
 */
export function createTuiTowerSkin(_args: TowerSkinArgs): TowerSkin | null {
  return null;
}

/**
 * Dibuja los cables del trazado a la manera de la piel; `null` conserva las líneas por defecto de `world-build`.
 *
 * @param _args grupo del árbol y caminos [x, z].
 */
export function createTuiWires(_args: WiresArgs): WiresFx | null {
  return null;
}
