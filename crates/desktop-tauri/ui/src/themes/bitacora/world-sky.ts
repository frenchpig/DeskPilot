/**
 * Cielo del Mundo Bitácora: cúpula con noche estelar, vía láctea, aurora y cordilleras; estrellas que titilan en tres
 * capas; constelaciones cuyas líneas se trazan estrella a estrella («rumores conectados») y se aceleran con el
 * trabajo; luna creciente; estrellas fugaces; y una sonda orbital que parpadea. La cúpula sigue a la cámara. Con
 * `calm` todo queda fijo; en fallo el cielo se tiñe de rojizo.
 */
import type * as ThreeNs from 'three';
import type { WorldFx, WorldFxArgs, WorldFxCtx } from '../unix/world-fx.ts';
import { cyclePhase, rand } from './world-logic.ts';
import { glowTexture, moonTexture, skyTexture } from './world-tex.ts';

const DOME_R = 60;
const STAR_R = 57;
const STARS = 520;
const STAR_COLORS = [0xf6eed8, 0xcfd8ff, 0xffd38a, 0xa8f0f0];
const SHOOTERS = 3;
const DEG = Math.PI / 180;

/** Constelaciones: azimut, elevación (grados) y nodos relativos [dx, dy] en grados; se unen en cadena y con un ramal. */
const CONSTELLATIONS: readonly { az: number; el: number; nodes: readonly (readonly [number, number])[] }[] = [
  { az: -34, el: 22, nodes: [[-7, 2], [-3, 5], [0, 1], [4, 4], [8, 0], [3, -4]] },
  { az: -8, el: 34, nodes: [[-6, -2], [-2, 3], [2, 6], [6, 2], [9, -3]] },
  { az: 18, el: 26, nodes: [[-5, 4], [-1, 0], [3, 3], [7, -1], [2, -5], [-3, -4]] },
  { az: 40, el: 38, nodes: [[-6, 0], [-1, 4], [4, 2], [6, -3]] },
  { az: -52, el: 40, nodes: [[-4, -3], [0, 2], [4, 5], [7, 1]] },
];

/** Vector unitario a partir de azimut y elevación (el cielo «delante» de la cámara es −Z), escalado a `r`. */
function dirAt(az: number, el: number, r: number, out: ThreeNs.Vector3): ThreeNs.Vector3 {
  return out.set(r * Math.sin(az) * Math.cos(el), r * Math.sin(el), -r * Math.cos(az) * Math.cos(el));
}

/**
 * Crea el cielo y su animación.
 *
 * @param args escena, cámara, registro de recursos y paleta.
 * @returns animador por fotograma.
 */
export function createBitacoraSky({ THREE, scene, camera, own, pal }: WorldFxArgs): WorldFx {
  const dome = new THREE.Group();
  scene.add(dome);
  const tmp = new THREE.Vector3();
  const glowTex = own(glowTexture(THREE));

  const sky = new THREE.Mesh(
    own(new THREE.SphereGeometry(DOME_R, 40, 20)),
    own(new THREE.MeshBasicMaterial({ map: own(skyTexture(THREE, pal.clear)), side: THREE.BackSide, fog: false, depthWrite: false })),
  );
  sky.renderOrder = -10;
  dome.add(sky);

  const starMats = [1.4, 2, 2.8].map((size) => own(new THREE.PointsMaterial({
    size, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, fog: false,
  })));
  const lists: number[][] = [[], [], []];
  const colors: number[][] = [[], [], []];
  const c = new THREE.Color();
  for (let i = 0; i < STARS; i += 1) {
    const g = i % 3;
    const el = Math.asin(0.05 + rand(i * 1.7) * 0.93);
    const az = rand(i * 2.9 + 3) * Math.PI * 2;
    dirAt(az, el, STAR_R, tmp);
    lists[g].push(tmp.x, tmp.y, tmp.z);
    c.setHex(STAR_COLORS[Math.floor(rand(i + 8) * STAR_COLORS.length)]);
    colors[g].push(c.r, c.g, c.b);
  }
  lists.forEach((l, g) => {
    const geo = own(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(l), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors[g]), 3));
    const pts = new THREE.Points(geo, starMats[g]);
    pts.frustumCulled = false;
    dome.add(pts);
  });

  const consts = CONSTELLATIONS.map((k) => {
    const pts: number[] = [];
    k.nodes.forEach(([dx, dy]) => {
      dirAt((k.az + dx * 1.4) * DEG, (k.el + dy) * DEG, STAR_R - 1, tmp);
      pts.push(tmp.x, tmp.y, tmp.z);
    });
    const seg: number[] = [];
    const edges: [number, number][] = k.nodes.map((_, i) => [i, i + 1] as [number, number]).slice(0, k.nodes.length - 1);
    if (k.nodes.length > 4) edges.push([1, k.nodes.length - 1]);
    for (const [a, b] of edges) seg.push(pts[a * 3], pts[a * 3 + 1], pts[a * 3 + 2], pts[b * 3], pts[b * 3 + 1], pts[b * 3 + 2]);
    const lineGeo = own(new THREE.BufferGeometry());
    lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(seg), 3));
    const lineMat = own(new THREE.LineBasicMaterial({ color: 0xfaca4b, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    const nodeGeo = own(new THREE.BufferGeometry());
    nodeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
    const nodeMat = own(new THREE.PointsMaterial({ map: glowTex, color: 0xffe9a8, size: 12, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    const lines = new THREE.LineSegments(lineGeo, lineMat);
    const nodes = new THREE.Points(nodeGeo, nodeMat);
    lines.frustumCulled = false;
    nodes.frustumCulled = false;
    dome.add(lines, nodes);
    return { lines, lineMat, nodeMat, edges: edges.length };
  });

  const moon = new THREE.Mesh(own(new THREE.PlaneGeometry(10, 10)), own(new THREE.MeshBasicMaterial({ map: own(moonTexture(THREE)), transparent: true, depthWrite: false, fog: false })));
  dirAt(-38 * DEG, 33 * DEG, 54, moon.position);
  moon.lookAt(0, 0, 0);
  dome.add(moon);

  const streakGeo = own(new THREE.PlaneGeometry(3.2, 0.09));
  const shooters = Array.from({ length: SHOOTERS }, (_, k) => {
    const mat = own(new THREE.MeshBasicMaterial({ map: glowTex, color: 0xf6eed8, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    const mesh = new THREE.Mesh(streakGeo, mat);
    mesh.visible = false;
    dome.add(mesh);
    return { mesh, mat, period: 11 + k * 4.3, offset: k * 3.7 };
  });

  const probeGeo = own(new THREE.BufferGeometry());
  probeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  const probeBody = own(new THREE.PointsMaterial({ color: 0xcfd8ff, size: 3.2, sizeAttenuation: false, fog: false, depthWrite: false }));
  const probe = new THREE.Points(probeGeo, probeBody);
  probe.frustumCulled = false;
  const ledGeo = own(new THREE.BufferGeometry());
  ledGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  const ledMat = own(new THREE.PointsMaterial({ map: glowTex, color: 0xff6a5f, size: 9, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  const led = new THREE.Points(ledGeo, ledMat);
  led.frustumCulled = false;
  dome.add(probe, led);

  /** Coloca la sonda en su órbita lenta y hace parpadear su baliza. */
  const orbit = (t: number, calm: boolean): void => {
    const az = (-62 + (calm ? 20 : (t * 0.7) % 124)) * DEG;
    const el = (27 + 9 * Math.sin(az * 2)) * DEG;
    dirAt(az, el, 52, tmp);
    probe.geometry.getAttribute('position').setXYZ(0, tmp.x, tmp.y, tmp.z);
    probe.geometry.getAttribute('position').needsUpdate = true;
    led.geometry.getAttribute('position').setXYZ(0, tmp.x, tmp.y, tmp.z);
    led.geometry.getAttribute('position').needsUpdate = true;
    ledMat.opacity = calm || Math.sin(t * 5) > 0.2 ? 0.95 : 0;
  };
  orbit(0, true);

  /** Anima una estrella fugaz: aparece, cruza un arco corto y se apaga. */
  const shoot = (s: (typeof shooters)[number], t: number, rate: number): void => {
    const cyc = (t * rate + s.offset) / s.period;
    const id = Math.floor(cyc);
    const u = (cyc - id) / 0.07;
    s.mesh.visible = u >= 0 && u < 1;
    if (!s.mesh.visible) return;
    const az = (-45 + rand(id * 3 + s.offset) * 90 + u * 14) * DEG;
    const el = (24 + rand(id * 5 + s.offset + 2) * 26 - u * 8) * DEG;
    dirAt(az, el, 55, s.mesh.position);
    s.mesh.lookAt(0, 0, 0);
    s.mesh.rotateZ(-0.5);
    s.mat.opacity = Math.sin(u * Math.PI);
  };

  return {
    frame(_dt: number, t: number, ctx: WorldFxCtx): void {
      dome.position.copy(camera.position);
      const drive = 1 + Math.min(ctx.busy, 3) * 0.4;
      starMats.forEach((m, g) => {
        m.opacity = ctx.calm ? 0.9 : 0.62 + 0.38 * Math.sin(t * (0.7 + g * 0.5) + g * 2.1);
        m.color.setHex(ctx.error ? 0xffb0a0 : 0xffffff);
      });
      consts.forEach((k, i) => {
        const ph = ctx.calm ? { draw: 1, alpha: 0.7 } : cyclePhase(t * drive, 26, i * 5.3, [0.22, 0.4, 0.18]);
        k.lines.geometry.setDrawRange(0, Math.floor(ph.draw * k.edges) * 2);
        k.lineMat.opacity = ph.alpha * 0.55;
        k.lineMat.color.setHex(ctx.error ? 0xff8a7a : 0xfaca4b);
        k.nodeMat.opacity = ph.draw > 0 ? ph.alpha * 0.85 : 0;
      });
      if (!ctx.calm) {
        for (const s of shooters) shoot(s, t, drive);
        orbit(t, false);
      }
    },
  };
}
