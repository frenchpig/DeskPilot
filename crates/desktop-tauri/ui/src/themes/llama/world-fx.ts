/**
 * Atmósfera y tráfico animado del Mundo Llama: cielo nocturno teal con brillo ámbar en el horizonte, suelo de metal
 * cepillado con retícula LCD, anillos de espectro con picos que caen, osciloscopios, vinilos giratorios, pista de baile
 * de pads que ondulan, cabezal de reproducción que barre el suelo y notas que suben. Se crea una vez por escena
 * (modo Mundo) a través de `unix/world-fx.ts`. Todo procedural, instanciado y sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import type { TowerSkin, TowerSkinArgs, WiresFx, WiresArgs, WorldFx, WorldFxArgs } from '../unix/world-fx.ts';

type Three = typeof ThreeNs;
type Tinted = ThreeNs.MeshBasicMaterial | ThreeNs.LineBasicMaterial | ThreeNs.PointsMaterial;

const BARS = 96;
const BARS_INNER = 64;
const RING_R = 33;
const RING_INNER_R = 25;
const SCOPE_PTS = 128;
const DISCS = 5;
const PAD_STEP = 3;
const PAD_RING = 15;
const PAD_EDGE = 27;
const SPARKS = 70;
const SWEEP_PERIOD = 14;
const LCD_GREEN = 0x5af87f;
const AMBER = 0xfcc53f;
const WARN = 0xff5a3c;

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

/** Cielo: degradado teal oscuro, estrellas tenues y resplandor ámbar bajo el horizonte. */
function skyTexture(THREE: Three, clear: number): ThreeNs.CanvasTexture {
  const { c, g } = canvas(512, 256);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#000d10');
  grad.addColorStop(0.55, '#01262b');
  grad.addColorStop(0.85, css(clear));
  grad.addColorStop(1, '#0a4a3c');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 160; i += 1) {
    g.fillStyle = `rgba(190,255,210,${0.15 + rand(i + 3) * 0.5})`;
    g.fillRect(rand(i + 1) * 512, rand(i + 2) * 170, i % 9 === 0 ? 2 : 1, 1);
  }
  const glow = g.createRadialGradient(256, 262, 4, 256, 262, 230);
  glow.addColorStop(0, 'rgba(252,197,63,0.38)');
  glow.addColorStop(1, 'rgba(252,197,63,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, 512, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Metal cepillado con retícula LCD: líneas finas más oscuras y un punto por celda. */
function floorTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = canvas(128, 128);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 1) {
    g.fillStyle = `rgba(0,30,34,${0.04 + rand(y + 7) * 0.2})`;
    g.fillRect(0, y, 128, 1);
  }
  g.fillStyle = 'rgba(0,20,24,0.55)';
  g.fillRect(0, 0, 128, 2);
  g.fillRect(0, 0, 2, 128);
  g.fillStyle = 'rgba(150,255,190,0.5)';
  g.fillRect(63, 63, 2, 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(15, 15);
  return tex;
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
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Degradado blanco→transparente, lineal para el velo del cabezal o radial para las notas. */
function softTexture(THREE: Three, radial: boolean): ThreeNs.CanvasTexture {
  const { c, g } = canvas(64, 64);
  const grad = radial ? g.createRadialGradient(32, 32, 0, 32, 32, 32) : g.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/**
 * Espectro pseudo-real: dos senos desfasados modulados por una envolvente de graves.
 *
 * @param i índice de la banda.
 * @param n total de bandas.
 * @param t reloj de la música.
 * @returns nivel 0..1 aproximado.
 */
function spectrum(i: number, n: number, t: number): number {
  const w = Math.abs(Math.sin(t * 3.1 + i * 0.5) * 0.6 + Math.sin(t * 5.3 + i * 1.3) * 0.4);
  return w * (0.55 + 0.45 * Math.cos((i / n) * Math.PI * 4));
}

/**
 * @param args contexto de escena (three, escena, grupo, own, paleta, suelo y rejilla).
 * @returns animador por fotograma.
 */
export function createLlamaFx({ THREE, scene, parent, own, pal, floor }: WorldFxArgs): WorldFx {
  scene.background = own(skyTexture(THREE, pal.clear));
  const floorMat = floor.material as ThreeNs.MeshBasicMaterial;
  floorMat.map = own(floorTexture(THREE));
  floorMat.color.multiplyScalar(1.6);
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
  const glow = (color: number, opacity: number): ThreeNs.MeshBasicMaterial =>
    own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide }));
  const instanced = (geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, n: number): ThreeNs.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.frustumCulled = false;
    root.add(mesh);
    return own(mesh);
  };

  /** Anillo de barras de espectro con picos que se mantienen y caen. */
  const makeRing = (n: number, r: number, maxH: number, opacity: number) => {
    const barMat = glow(LCD_GREEN, opacity);
    const capMat = glow(AMBER, Math.min(1, opacity + 0.3));
    const bars = instanced(box, barMat, n);
    const caps = instanced(box, capMat, n);
    const quats = Array.from({ length: n }, (_, i) => new THREE.Quaternion().setFromAxisAngle(yAxis, -(i / n) * Math.PI * 2));
    const peaks = new Float32Array(n);
    const width = ((Math.PI * 2 * r) / n) * 0.7;
    return {
      barMat,
      capMat,
      /** Recoloca barras y picos para el instante `t`; los picos caen a `fall` unidades/s. */
      update(t: number, fall: number, gain: number) {
        for (let i = 0; i < n; i += 1) {
          const a = (i / n) * Math.PI * 2;
          const h = 0.15 + spectrum(i, n, t) * gain * maxH;
          peaks[i] = Math.max(h, peaks[i] - fall);
          pos.set(Math.cos(a) * r, h / 2, Math.sin(a) * r);
          bars.setMatrixAt(i, m4.compose(pos, quats[i], scl.set(width, h, 0.5)));
          pos.y = peaks[i] + 0.12;
          caps.setMatrixAt(i, m4.compose(pos, quats[i], scl.set(width, 0.14, 0.55)));
        }
        bars.instanceMatrix.needsUpdate = true;
        caps.instanceMatrix.needsUpdate = true;
      },
    };
  };
  const outer = makeRing(BARS, RING_R, 9, 0.85);
  const inner = makeRing(BARS_INNER, RING_INNER_R, 3, 0.5);

  /** Osciloscopio: lazo de línea cuya altura ondula con la señal. */
  const makeScope = (color: number, y: number, r: number) => {
    const arr = new Float32Array(SCOPE_PTS * 3);
    const geo = own(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const mat = own(new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    root.add(new THREE.LineLoop(geo, mat));
    return {
      mat,
      update(t: number, amp: number, phase: number) {
        for (let i = 0; i < SCOPE_PTS; i += 1) {
          const a = (i / SCOPE_PTS) * Math.PI * 2;
          const w = Math.sin(a * 6 + t * 2.2 + phase) * 0.6 + Math.sin(a * 13 - t * 3.4 + phase) * 0.4;
          arr.set([Math.cos(a) * r, y + w * amp, Math.sin(a) * r], i * 3);
        }
        geo.attributes.position.needsUpdate = true;
      },
    };
  };
  const scopes = [makeScope(LCD_GREEN, 12.5, RING_R + 4), makeScope(AMBER, 14.5, RING_R + 5)];

  const discGeo = own(new THREE.CircleGeometry(2.8, 40));
  const discMat = own(new THREE.MeshBasicMaterial({ map: own(discTexture(THREE)), side: THREE.DoubleSide, fog: false }));
  const discs = Array.from({ length: DISCS }, (_, i) => {
    const holder = new THREE.Group();
    const a = (i / DISCS) * Math.PI * 2 + 0.4;
    holder.position.set(Math.cos(a) * 40, 7 + rand(i + 5) * 5, Math.sin(a) * 40);
    holder.lookAt(0, 7, 0);
    const disc = new THREE.Mesh(discGeo, discMat);
    holder.add(disc);
    root.add(holder);
    return { disc, holder, dir: i % 2 === 0 ? 1 : -1, base: holder.position.y, phase: rand(i + 9) * 6 };
  });

  const padGeo = own(new THREE.PlaneGeometry(PAD_STEP * 0.78, PAD_STEP * 0.78).rotateX(-Math.PI / 2));
  const padCells: { x: number; z: number; alt: boolean }[] = [];
  for (let ix = -PAD_EDGE; ix <= PAD_EDGE; ix += PAD_STEP) {
    for (let iz = -PAD_EDGE; iz <= PAD_EDGE; iz += PAD_STEP) {
      if (Math.max(Math.abs(ix), Math.abs(iz)) >= PAD_RING) padCells.push({ x: ix, z: iz, alt: ((ix + iz) / PAD_STEP) % 2 === 0 });
    }
  }
  const pads = instanced(padGeo, glow(0xffffff, 1), padCells.length);
  padCells.forEach((p, i) => pads.setMatrixAt(i, m4.compose(pos.set(p.x, 0.03, p.z), quat, scl.set(1, 1, 1))));
  pads.instanceMatrix.needsUpdate = true;

  const sweepMat = own(new THREE.MeshBasicMaterial({ color: AMBER, map: own(softTexture(THREE, false)), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const sweep = new THREE.Mesh(own(new THREE.PlaneGeometry(60, 4)), sweepMat);
  sweep.rotation.y = Math.PI / 2;
  sweep.position.y = 2.01;
  root.add(sweep);
  const lineMat = glow(AMBER, 0.9);
  const sweepLine = new THREE.Mesh(own(new THREE.PlaneGeometry(0.18, 60).rotateX(-Math.PI / 2)), lineMat);
  sweepLine.position.y = 0.05;
  root.add(sweepLine);

  const dotTex = own(softTexture(THREE, true));
  /** Notas: motas luminosas que ascienden y reaparecen abajo. */
  const makeSparks = (color: number, size: number, seed: number) => {
    const arr = new Float32Array(SPARKS * 3);
    const sp = Array.from({ length: SPARKS }, (_, i) => ({ x: (rand(i + seed) - 0.5) * 56, z: (rand(i + seed + 90) - 0.5) * 56, v: 0.5 + rand(i + seed + 180), ph: rand(i + seed + 270) * 6.3 }));
    sp.forEach((s, i) => arr.set([s.x, rand(i + seed + 360) * 14, s.z], i * 3));
    const geo = own(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const mat = own(new THREE.PointsMaterial({ color, size, map: dotTex, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    root.add(new THREE.Points(geo, mat));
    return {
      mat,
      step(dt: number, clock: number) {
        sp.forEach((s, i) => {
          const y = arr[i * 3 + 1] + s.v * dt;
          arr.set([s.x + Math.sin(clock * 0.8 + s.ph) * 0.7, y > 14 ? 0 : y, s.z], i * 3);
        });
        geo.attributes.position.needsUpdate = true;
      },
    };
  };
  const sparks = [makeSparks(LCD_GREEN, 0.5, 1), makeSparks(AMBER, 0.42, 7)];

  const tones: [Tinted, number, number][] = [
    [outer.barMat, LCD_GREEN, pal.moodAccent.error],
    [inner.barMat, LCD_GREEN, pal.moodAccent.error],
    [outer.capMat, AMBER, WARN],
    [inner.capMat, AMBER, WARN],
    [scopes[0].mat, LCD_GREEN, pal.moodAccent.error],
    [scopes[1].mat, AMBER, WARN],
    [sparks[0].mat, LCD_GREEN, pal.moodAccent.error],
    [sparks[1].mat, AMBER, WARN],
    [sweepMat, AMBER, pal.moodAccent.error],
    [lineMat, AMBER, pal.moodAccent.error],
  ];
  let clock = 0;
  let lastError = false;
  let settled = false;

  return {
    frame(dt, _t, ctx) {
      if (ctx.error !== lastError) {
        lastError = ctx.error;
        tones.forEach(([m, ok, bad]) => m.color.setHex(ctx.error ? bad : ok));
      }
      if (ctx.calm && settled) return;
      settled = ctx.calm;
      const drive = Math.min(1, ctx.busy / 3);
      const go = ctx.calm ? 0 : (ctx.error ? 0.12 : 1) * (1 + drive * 0.8);
      clock += dt * go;
      const kick = Math.abs(Math.sin(clock * Math.PI * 2)) ** 6;
      const gain = ctx.calm ? 0.25 : (ctx.error ? 0.2 : 0.55 + drive * 0.45) * (0.8 + 0.2 * kick);
      const fall = ctx.calm ? 99 : dt * 1.6;

      outer.update(clock, fall, gain);
      inner.update(clock + 3, fall, gain);
      scopes[0].update(clock, 0.6 + gain * 1.6, 0);
      scopes[1].update(clock * 0.8, 0.4 + gain * 1.2, 2);

      discs.forEach((d) => {
        d.disc.rotation.z = clock * 1.1 * d.dir;
        d.holder.position.y = d.base + Math.sin(clock * 0.4 + d.phase) * 0.6;
      });

      padCells.forEach((p, i) => {
        const ripple = 0.5 + 0.5 * Math.sin(clock * 3 - Math.hypot(p.x, p.z) * 0.45);
        const level = ctx.calm ? 0.3 : ripple ** 3 * (0.5 + 0.5 * kick);
        col.setHex(ctx.error ? pal.moodAccent.error : p.alt ? LCD_GREEN : AMBER).multiplyScalar(level * 0.38);
        pads.setColorAt(i, col);
      });
      if (pads.instanceColor) pads.instanceColor.needsUpdate = true;

      sweep.position.x = -30 + ((clock % SWEEP_PERIOD) / SWEEP_PERIOD) * 60;
      sweepLine.position.x = sweep.position.x;
      sweepMat.opacity = 0.18 + 0.2 * drive;

      sparks.forEach((s) => s.step(dt * go, clock));
    },
  };
}

/**
 * Viste la torre de una sesión (anima sus piezas y añade extras al grupo); `null` deja la torre como la monta `world-build`.
 *
 * @param _args grupo de la torre, materiales y paleta.
 */
export function createLlamaTowerSkin(_args: TowerSkinArgs): TowerSkin | null {
  return null;
}

/**
 * Dibuja los cables del trazado a la manera de la piel; `null` conserva las líneas por defecto de `world-build`.
 *
 * @param _args grupo del árbol y caminos [x, z].
 */
export function createLlamaWires(_args: WiresArgs): WiresFx | null {
  return null;
}
