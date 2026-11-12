/**
 * Atmósfera del Mundo CRT: el tubo catódico visto desde dentro. Cielo de fósforo con líneas de barrido, suelo con máscara
 * de píxeles, anillo de monitores parpadeantes en el horizonte, barra de refresco que sube, lluvia de fósforo, osciloscopios
 * en el aire, haz de electrones trazando la trama sobre el suelo, cartas de ajuste y un cursor de bloque. Procedural,
 * determinista y sin asignaciones por fotograma. Se crea una vez por escena a través de `unix/world-fx.ts`.
 */
import type * as ThreeNs from 'three';
import type { TowerSkin, TowerSkinArgs, WiresFx, WiresArgs, WorldFx, WorldFxArgs } from '../unix/world-fx.ts';

type Three = typeof ThreeNs;

const MONITORS = 64;
const RAIN_COLS = 110;
const RAIN_LEN = 9;
const RAIN_TOP = 16;
const SCOPES = 5;
const SCOPE_PTS = 96;
const BEAM_TRAIL = 16;
const BEAM_ROWS = 26;
const CARDS = 6;
const HORIZON = 62;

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

/** Convierte un lienzo en textura sRGB, repetible si `repeat`. */
function toTex(THREE: Three, cv: HTMLCanvasElement, repeat = false): ThreeNs.CanvasTexture {
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

/** Cielo: del negro del tubo a un horizonte ámbar, con líneas de barrido fijas a la pantalla. */
function skyTexture(THREE: Three, horizon: number): ThreeNs.CanvasTexture {
  const { cv, g } = paint(4, 256);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#030200');
  grad.addColorStop(0.55, '#120a00');
  grad.addColorStop(0.86, '#3a2200');
  grad.addColorStop(1, hex(horizon));
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  g.fillStyle = 'rgba(0,0,0,0.3)';
  for (let y = 0; y < 256; y += 2) g.fillRect(0, y, 4, 1);
  return toTex(THREE, cv);
}

/** Suelo repetible con máscara de fósforo: línea de barrido tenue y puntos ámbar dispersos. */
function floorTexture(THREE: Three, base: number): ThreeNs.CanvasTexture {
  const { cv, g } = paint(64, 64);
  g.fillStyle = hex(base);
  g.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 4) {
    g.fillStyle = 'rgba(255,176,0,0.16)';
    g.fillRect(0, y, 64, 1);
  }
  for (let i = 0; i < 90; i += 1) {
    g.fillStyle = `rgba(255,${150 + Math.floor(rand(i + 3) * 70)},40,${0.05 + rand(i + 9) * 0.1})`;
    g.fillRect(Math.floor(rand(i) * 32) * 2, Math.floor(rand(i + 40) * 64), 2, 1);
  }
  return toTex(THREE, cv, true);
}

/** Frente de monitor: marco oscuro, pantalla con líneas de texto en fósforo y piloto de encendido. */
function monitorTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(64, 64);
  g.fillStyle = '#1c1304';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#080500';
  g.fillRect(6, 6, 52, 44);
  for (let r = 0; r < 9; r += 1) {
    g.fillStyle = `rgba(255,${170 + Math.floor(rand(r) * 60)},50,${0.5 + rand(r + 2) * 0.5})`;
    g.fillRect(9, 9 + r * 4.5, 6 + Math.floor(rand(r + 5) * 36), 2);
  }
  g.fillStyle = '#ffb000';
  g.fillRect(29, 49, 3, 3);
  g.fillStyle = '#c47a00';
  g.fillRect(50, 55, 5, 3);
  return toTex(THREE, cv);
}

/** Carta de ajuste monocroma: barras verticales en escalones de ámbar y tira de ajedrezado. */
function cardTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(64, 32);
  for (let i = 0; i < 8; i += 1) {
    const v = Math.round(40 + (i / 7) * 215);
    g.fillStyle = `rgb(${v},${Math.round(v * 0.68)},0)`;
    g.fillRect(i * 8, 0, 8, 22);
  }
  for (let i = 0; i < 16; i += 1) {
    g.fillStyle = i % 2 ? '#2a1a00' : '#ffcc66';
    g.fillRect(i * 4, 24, 4, 8);
  }
  return toTex(THREE, cv);
}

/** Banda horizontal suave en una columna de 256 px (brillo de horizonte y barra de refresco). */
function bandTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(4, 256);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.35, 'rgba(255,176,0,0)');
  grad.addColorStop(0.5, 'rgba(255,200,90,1)');
  grad.addColorStop(0.65, 'rgba(255,176,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const tex = toTex(THREE, cv);
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Texto fantasma del suelo: filas de «palabras» en fósforo que se desplazan como un terminal (celdas de 8 px). */
function textTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(128, 128);
  for (let r = 0; r < 16; r += 1) {
    let x = 4;
    while (x < 118) {
      const w = 8 + Math.floor(rand(r * 31 + x) * 5) * 8;
      g.fillStyle = `rgba(255,${160 + Math.floor(rand(x + r) * 70)},40,${0.12 + rand(r * 7 + x * 3) * 0.35})`;
      if (rand(r + x * 5) > 0.25) g.fillRect(x, r * 8 + 2, Math.min(w, 122 - x), 4);
      x += w + 8;
    }
  }
  return toTex(THREE, cv, true);
}

/**
 * @param args contexto de escena (three, escena, grupo, own, paleta, suelo y rejilla).
 * @returns animador por fotograma que respeta `calm` (reposo) y `error` (rojo y frenado).
 */
export function createCrtFx(args: WorldFxArgs): WorldFx {
  const { THREE, scene, parent, own, pal, floor } = args;
  scene.background = own(skyTexture(THREE, pal.clear));
  const floorMat = floor.material as ThreeNs.MeshBasicMaterial;
  floorMat.map = own(floorTexture(THREE, pal.floor));
  floorMat.map.repeat.set(36, 36);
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
  const glow = (color: number, opacity: number, extra: ThreeNs.MeshBasicMaterialParameters = {}): ThreeNs.MeshBasicMaterial => {
    const mat = own(new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, ...extra,
    }));
    tinted.push({ mat, base: new THREE.Color(color) });
    return mat;
  };

  // Texto fantasma sobre el suelo que sube a saltos de línea, como un terminal desplazándose.
  const textTex = own(textTexture(THREE));
  textTex.repeat.set(6, 6);
  const textFloor = new THREE.Mesh(own(new THREE.PlaneGeometry(48, 48)), glow(0xffffff, 0.9, { map: textTex, fog: true }));
  textFloor.rotation.x = -Math.PI / 2;
  textFloor.position.y = 0.015;
  root.add(textFloor);

  // Anillo de monitores en el horizonte; cada uno parpadea con su ritmo.
  const monitors = new THREE.InstancedMesh(
    own(new THREE.BoxGeometry(1, 1, 1)),
    own(new THREE.MeshBasicMaterial({ map: own(monitorTexture(THREE)), fog: false })),
    MONITORS,
  );
  monitors.frustumCulled = false;
  for (let i = 0; i < MONITORS; i += 1) {
    const a = (i / MONITORS) * Math.PI * 2 + rand(i + 5) * 0.08;
    const r = 14 + rand(i + 9) * 26;
    const w = 1.2 + rand(i + 3) * 1.5 + (r - 14) * 0.08;
    const h = 0.7 + rand(i + 7) * (0.5 + (r - 14) * 0.3);
    quat.setFromAxisAngle(up, Math.PI / 2 - a);
    monitors.setMatrixAt(i, m4.compose(pos.set(Math.cos(a) * r, h / 2, Math.sin(a) * r), quat, scl.set(w, h, w * 0.9)));
    monitors.setColorAt(i, col.setHex(0xffffff));
  }
  root.add(monitors);
  own(monitors);

  // Cúpula del horizonte: brillo fijo y barra de refresco que sube.
  const domeGeo = own(new THREE.CylinderGeometry(HORIZON, HORIZON, 40, 48, 1, true));
  const dome = (opacity: number, tex: ThreeNs.Texture): ThreeNs.MeshBasicMaterial => {
    const mat = glow(0xffffff, opacity, { map: tex, side: THREE.BackSide });
    const mesh = new THREE.Mesh(domeGeo, mat);
    mesh.position.y = 18;
    root.add(mesh);
    return mat;
  };
  dome(0.16, own(bandTexture(THREE)));
  const humTex = own(bandTexture(THREE));
  const humMat = dome(0.2, humTex);

  // Lluvia de fósforo: columnas de píxeles que caen con la cabeza más brillante.
  const rainPos = new Float32Array(RAIN_COLS * RAIN_LEN * 3);
  const rainCol = new Float32Array(RAIN_COLS * RAIN_LEN * 3);
  const rain = Array.from({ length: RAIN_COLS }, (_, i) => ({
    x: (rand(i + 61) - 0.5) * 46, z: (rand(i + 62) - 0.5) * 46, v: 1.2 + rand(i + 63) * 2.6, y0: rand(i + 64) * RAIN_TOP,
  }));
  for (let i = 0; i < RAIN_COLS; i += 1) {
    for (let k = 0; k < RAIN_LEN; k += 1) {
      col.setHex(pal.packet).multiplyScalar(k === 0 ? 1 : 0.55 * (1 - k / RAIN_LEN));
      rainCol.set([col.r, col.g, col.b], (i * RAIN_LEN + k) * 3);
    }
  }
  const rainGeo = own(new THREE.BufferGeometry());
  const rainAttr = new THREE.BufferAttribute(rainPos, 3);
  rainGeo.setAttribute('position', rainAttr);
  rainGeo.setAttribute('color', new THREE.BufferAttribute(rainCol, 3));
  const rainMat = own(new THREE.PointsMaterial({
    size: 0.14, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  tinted.push({ mat: rainMat, base: new THREE.Color(0xffffff) });
  const rainPts = new THREE.Points(rainGeo, rainMat);
  rainPts.frustumCulled = false;
  root.add(rainPts);

  // Osciloscopios flotantes en anillo, mirando al centro (comparten la onda y se desfasan por geometría de grupo).
  const scopeArr = new Float32Array(SCOPE_PTS * 3);
  for (let p = 0; p < SCOPE_PTS; p += 1) scopeArr[p * 3] = (p / (SCOPE_PTS - 1) - 0.5) * 9;
  const scopeAttr = new THREE.BufferAttribute(scopeArr, 3);
  const scopeGeo = own(new THREE.BufferGeometry());
  scopeGeo.setAttribute('position', scopeAttr);
  const scopeLine = own(new THREE.LineBasicMaterial({
    color: pal.edgeActive, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, fog: false,
  }));
  tinted.push({ mat: scopeLine, base: new THREE.Color(pal.edgeActive) });
  const panelGeo = own(new THREE.PlaneGeometry(10, 5));
  const panelMat = glow(pal.wire, 0.08);
  const scopeWave = { f: 1.6, w: 1.9, amp: 1.1 };
  for (let i = 0; i < SCOPES; i += 1) {
    const g = new THREE.Group();
    const a = (i / SCOPES) * Math.PI * 2 + 0.4;
    g.position.set(Math.cos(a) * 15, 3.4 + rand(i + 71) * 2, Math.sin(a) * 15);
    g.lookAt(0, g.position.y, 0);
    g.add(new THREE.Mesh(panelGeo, panelMat), new THREE.Line(scopeGeo, scopeLine));
    root.add(g);
  }

  // Haz de electrones: punto que traza la trama fila a fila sobre el suelo, con estela.
  const beam = new THREE.InstancedMesh(own(new THREE.BoxGeometry(1, 1, 1)), glow(pal.edgeActive, 0.95), BEAM_TRAIL);
  beam.frustumCulled = false;
  for (let k = 0; k < BEAM_TRAIL; k += 1) beam.setColorAt(k, col.setHex(0xffffff).multiplyScalar(1 - k / (BEAM_TRAIL + 2)));
  root.add(beam);
  own(beam);

  // Cartas de ajuste girando y flotando, y cursor de bloque parpadeante.
  const cardMat = own(new THREE.MeshBasicMaterial({ map: own(cardTexture(THREE)), side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
  const cardGeo = own(new THREE.PlaneGeometry(3, 1.5));
  const cards = Array.from({ length: CARDS }, (_, i) => {
    const mesh = new THREE.Mesh(cardGeo, cardMat);
    const a = (i / CARDS) * Math.PI * 2 + 0.3;
    const r = 10 + rand(i + 81) * 8;
    root.add(mesh);
    return { mesh, x: Math.cos(a) * r, z: Math.sin(a) * r, y: 3 + rand(i + 82) * 3.5, ph: rand(i + 83) * 6.28 };
  });
  const cursor = new THREE.Mesh(own(new THREE.BoxGeometry(1.4, 2.6, 0.5)), glow(pal.bodyActive, 0.7));
  cursor.position.set(-13, 1.3, -15);
  root.add(cursor);

  let err = 0;
  return {
    frame(dt, t, ctx) {
      err += ((ctx.error ? 1 : 0) - err) * (1 - Math.exp(-dt * 4));
      for (const e of tinted) e.mat.color.copy(e.base).lerp(errCol, err);
      const busy = Math.min(1, ctx.busy / 3);
      const flow = t * (ctx.calm ? 0 : (ctx.error ? 0.15 : 1) * (1 + busy * 0.8));

      for (let i = 0; i < MONITORS; i += 1) {
        const lit = ctx.calm ? 0.8 : 0.45 + 0.55 * rand(i * 7 + Math.floor(flow * (1.5 + rand(i) * 2)));
        monitors.setColorAt(i, col.setHex(0xffffff).lerp(errCol, err * 0.6).multiplyScalar(lit));
      }
      if (monitors.instanceColor) monitors.instanceColor.needsUpdate = true;
      textTex.offset.y = ctx.calm ? 0 : (Math.floor(flow * 3) / 16 / 6) % 1;
      humTex.offset.y =-((flow * 0.06) % 1);
      humMat.opacity = ctx.calm ? 0.12 : 0.2 + 0.08 * Math.sin(t * 13);

      for (let i = 0; i < RAIN_COLS; i += 1) {
        const c = rain[i];
        const head = RAIN_TOP - ((flow * c.v + c.y0) % RAIN_TOP);
        for (let p = 0; p < RAIN_LEN; p += 1) {
          const at = (i * RAIN_LEN + p) * 3;
          rainPos[at] = c.x;
          rainPos[at + 1] = head + p * 0.38;
          rainPos[at + 2] = c.z;
        }
      }
      rainAttr.needsUpdate = true;
      rainMat.opacity = ctx.calm ? 0.5 : 0.7 + 0.15 * Math.sin(t * 19);

      const amp = ctx.error ? 0.12 : scopeWave.amp * (0.7 + busy * 0.6);
      for (let p = 0; p < SCOPE_PTS; p += 1) {
        const x = scopeArr[p * 3];
        const noise = ctx.error ? (rand(p + Math.floor(t * 20) * 7) - 0.5) * 0.5 : 0;
        scopeArr[p * 3 + 1] = (Math.sin(x * scopeWave.w + flow * scopeWave.f) * 0.6 + Math.sin(x * scopeWave.w * 2.7 - flow * scopeWave.f * 1.6) * 0.25) * amp + noise;
      }
      scopeAttr.needsUpdate = true;

      const u = ctx.calm ? 0.5 : (flow * 0.3) % 1;
      const row = Math.floor(u * BEAM_ROWS);
      const along = u * BEAM_ROWS - row;
      const dir = row % 2 === 0 ? 1 : -1;
      const hx = (dir > 0 ? along : 1 - along) * 40 - 20;
      for (let b = 0; b < BEAM_TRAIL; b += 1) {
        beam.setMatrixAt(b, m4.compose(pos.set(hx - dir * b * 0.7, 0.08, -20 + (row / BEAM_ROWS) * 40), quat.identity(), scl.set(b === 0 ? 0.9 : 0.7, 0.08, 0.22)));
      }
      beam.instanceMatrix.needsUpdate = true;

      for (const c of cards) {
        c.mesh.position.set(c.x, c.y + (ctx.calm ? 0 : Math.sin(t * 0.7 + c.ph) * 0.4), c.z);
        c.mesh.rotation.y = ctx.calm ? c.ph : flow * 0.35 + c.ph;
      }
      cursor.visible = ctx.calm || Math.floor(t * 1.6) % 2 === 0;
    },
  };
}

/**
 * Viste la torre de una sesión (anima sus piezas y añade extras al grupo); `null` deja la torre como la monta `world-build`.
 *
 * @param _args grupo de la torre, materiales y paleta.
 */
export function createCrtTowerSkin(_args: TowerSkinArgs): TowerSkin | null {
  return null;
}

/**
 * Dibuja los cables del trazado a la manera de la piel; `null` conserva las líneas por defecto de `world-build`.
 *
 * @param _args grupo del árbol y caminos [x, z].
 */
export function createCrtWires(_args: WiresArgs): WiresFx | null {
  return null;
}
