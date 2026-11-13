/**
 * Raíz del Mundo Glass: el Thinking Orb de Neo Wiwo flotando sobre un pedestal de cerámica con dial de cristal. El
 * orbe (remolino azul y lima, tres anillos orbitales, chispas) es la mascota del producto a escala de monumento; tres
 * ventanas de cristal con burbujas de chat orbitan a su alrededor, un haz lo une al pedestal y fichas de luz suben en
 * espiral. El dial barre y lanza ondas cuando hay sesiones trabajando; en fallo todo vira a rojo y se descoloca.
 */
import type * as ThreeNs from 'three';
import type { RootArgs, SkinAnimator, WorldFxCtx } from '../unix/world-fx.ts';
import { G, MOOD_COLOR, approach, glowTexture, moodOf, rand, slabGeometry } from './world-core.ts';
import { createOrb, type OrbFrame } from './world-orb.ts';
import { beamTexture, cardTexture, dialTexture, swirlTexture, sweepTexture } from './world-tex.ts';

type Three = typeof ThreeNs;

const ORB_Y = 1.16;
const ORB_R = 0.4;
const DIAL_R = 0.46;
const CARDS = 3;
const TOKENS = 18;
const STUDS: readonly (readonly [number, number])[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

/** Perfil (radio, altura) del cáliz de cerámica sobre el que flota el orbe. */
function chalice(THREE: Three): ThreeNs.LatheGeometry {
  const pts = [[0.001, 0.1], [0.27, 0.1], [0.285, 0.14], [0.2, 0.2], [0.135, 0.3], [0.145, 0.42], [0.25, 0.5], [0.3, 0.55], [0.26, 0.56], [0.12, 0.5], [0.001, 0.49]];
  return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 40);
}

/**
 * Construye la raíz del árbol.
 *
 * @param args grupo del árbol y centro (`x`, `z`) del trazado.
 * @returns animador por fotograma.
 */
export function createGlassRoot({ THREE, own, group, x, z }: RootArgs): SkinAnimator {
  const holder = new THREE.Group();
  holder.position.set(x, 0, z);
  group.add(holder);

  const plate = new THREE.Mesh(own(slabGeometry(THREE, 1.06, 1.06, 0.24, 0.1, 0.02)), own(new THREE.MeshLambertMaterial({ color: G.paper })));
  plate.position.y = 0.05;
  const dial = new THREE.Mesh(own(new THREE.CircleGeometry(DIAL_R, 64)), own(new THREE.MeshBasicMaterial({ map: own(dialTexture(THREE)) })));
  dial.rotation.x = -Math.PI / 2;
  dial.position.y = 0.103;
  const sweepMat = own(new THREE.MeshBasicMaterial({ map: own(sweepTexture(THREE)), color: G.blue, transparent: true, opacity: 0.35, depthWrite: false }));
  const sweep = new THREE.Mesh(own(new THREE.PlaneGeometry(DIAL_R * 2, DIAL_R * 2)), sweepMat);
  sweep.rotation.x = -Math.PI / 2;
  sweep.position.y = 0.106;
  const rippleGeo = own(new THREE.RingGeometry(0.96, 1, 64));
  const ripples = [0, 1].map(() => {
    const mat = own(new THREE.MeshBasicMaterial({ color: G.blue, transparent: true, opacity: 0, depthWrite: false }));
    const m = new THREE.Mesh(rippleGeo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.109;
    holder.add(m);
    return { m, mat };
  });
  const studGeo = own(new THREE.CylinderGeometry(0.035, 0.045, 0.05, 14));
  const studMat = own(new THREE.MeshLambertMaterial({ color: G.lilac }));
  const ledMat = own(new THREE.MeshBasicMaterial({ color: G.blue300 }));
  const ledGeo = own(new THREE.SphereGeometry(0.03, 10, 8));
  for (const [sx, sz] of STUDS) {
    const stud = new THREE.Mesh(studGeo, studMat);
    stud.position.set(sx * 0.45, 0.125, sz * 0.45);
    const led = new THREE.Mesh(ledGeo, ledMat);
    led.position.set(sx * 0.45, 0.16, sz * 0.45);
    holder.add(stud, led);
  }
  const base = new THREE.Mesh(
    own(chalice(THREE)),
    own(new THREE.MeshPhongMaterial({ color: G.paper, specular: 0xffffff, shininess: 70, side: THREE.DoubleSide })),
  );
  const inlayMat = own(new THREE.MeshBasicMaterial({ color: G.blue }));
  const inlay = new THREE.Mesh(own(new THREE.TorusGeometry(0.205, 0.009, 6, 48)), inlayMat);
  inlay.rotation.x = Math.PI / 2;
  inlay.position.y = 0.2;
  const rimMat = own(new THREE.MeshBasicMaterial({ color: G.lime }));
  const rim = new THREE.Mesh(own(new THREE.TorusGeometry(0.285, 0.012, 6, 48)), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.552;
  holder.add(plate, dial, sweep, base, inlay, rim);

  const orbSeed = rand(x * 5 + z) * 6;
  const orb = createOrb({ THREE, own, radius: ORB_R, swirl: own(swirlTexture(THREE)), rings: 3, sparks: 14, seed: orbSeed });
  orb.group.position.y = ORB_Y;
  holder.add(orb.group);

  const beamMat = own(new THREE.MeshBasicMaterial({ map: own(beamTexture(THREE)), color: G.blue300, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }));
  const beamH = ORB_Y - ORB_R - 0.56;
  const beam = new THREE.Mesh(own(new THREE.CylinderGeometry(0.1, 0.2, beamH, 28, 1, true)), beamMat);
  beam.position.y = 0.56 + beamH / 2;
  holder.add(beam);

  const cardGeo = own(new THREE.PlaneGeometry(0.34, 0.234));
  const cards = Array.from({ length: CARDS }, (_, i) => {
    const mat = own(new THREE.MeshBasicMaterial({ map: own(cardTexture(THREE, i + 3)), transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false }));
    const mesh = new THREE.Mesh(cardGeo, mat);
    holder.add(mesh);
    return { mesh, phase: (i / CARDS) * Math.PI * 2, height: ORB_Y - 0.25 + i * 0.28 };
  });

  const tokenMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }));
  const tokens = new THREE.InstancedMesh(own(new THREE.OctahedronGeometry(1, 0)), tokenMat, TOKENS);
  tokens.frustumCulled = false;
  const tokenInks = [G.lime, G.blue300, G.blue, G.lime];
  const col = new THREE.Color();
  for (let i = 0; i < TOKENS; i += 1) tokens.setColorAt(i, col.setHex(tokenInks[i % tokenInks.length]));
  own(tokens);
  holder.add(tokens);
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  const frame: OrbFrame = { t: 0, dt: 0, mood: 'idle', calm: false, dim: false, drive: 1, accent: 0 };
  const glowMat = own(new THREE.MeshBasicMaterial({ map: own(glowTexture(THREE)), color: G.blue300, transparent: true, opacity: 0.35, depthWrite: false }));
  const pool = new THREE.Mesh(own(new THREE.PlaneGeometry(2.6, 2.6)), glowMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.004;
  holder.add(pool);

  let last = -1;
  let orbit = 0;
  let sweepAngle = 0;
  let lift = 0;
  let rise = 0;
  let wave = 0;

  return {
    frame(t: number, ctx: WorldFxCtx): void {
      const dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, t - last));
      last = t;
      const mood = moodOf(ctx.error, ctx.busy > 0, false);
      const motion = ctx.calm ? 0 : 1;
      const drive = 1 + Math.min(ctx.busy, 4) * 0.35;
      const speed = mood === 'busy' ? drive : mood === 'error' ? 0.15 : 0.3;
      const color = MOOD_COLOR[mood];

      lift = approach(lift, mood === 'busy' ? 0.05 : mood === 'error' ? -0.06 : 0, 3, dt);
      const bob = ctx.calm ? 0 : Math.sin(t * 1.2 + orbSeed) * 0.035;
      orb.group.position.y = ORB_Y + lift + bob;
      frame.t = t;
      frame.dt = dt;
      frame.mood = mood;
      frame.calm = ctx.calm;
      frame.drive = drive;
      orb.frame(frame);

      sweepAngle -= dt * speed * 2 * motion;
      sweep.rotation.z = sweepAngle;
      dial.rotation.z = ctx.calm ? 0 : t * 0.02;
      sweepMat.color.setHex(mood === 'error' ? G.red : mood === 'busy' ? G.lime : G.blue);
      sweepMat.opacity = mood === 'busy' ? 0.7 : mood === 'error' ? 0.5 * (rand(Math.floor(t * 6)) > 0.4 ? 1 : 0.2) : 0.3;
      wave += dt * (mood === 'busy' ? 0.7 * drive : mood === 'error' ? 1.4 : 0.14) * motion;
      ripples.forEach((r, i) => {
        const ph = (wave + i * 0.5) % 1;
        r.m.scale.setScalar(0.08 + ph * DIAL_R * 0.95);
        r.mat.color.setHex(color);
        r.mat.opacity = ctx.calm ? 0 : (1 - ph) * (mood === 'idle' ? 0.3 : 0.7);
      });

      inlayMat.color.setHex(mood === 'error' ? G.red : G.blue);
      rimMat.color.setHex(color);
      ledMat.color.setHex(color);
      beamMat.color.setHex(mood === 'error' ? G.red : mood === 'busy' ? G.lime : G.blue300);
      beamMat.opacity = (mood === 'busy' ? 0.55 : 0.4) * (mood === 'error' ? 0.6 + 0.4 * rand(Math.floor(t * 10)) : 1);
      glowMat.color.setHex(color);
      glowMat.opacity = mood === 'busy' ? 0.55 : mood === 'error' ? 0.5 : 0.35;

      orbit += dt * (0.25 + speed * 0.5) * motion;
      cards.forEach((c, i) => {
        const a = orbit + c.phase;
        const r = 0.66 + 0.04 * Math.sin(t * 0.9 + i * 2) * motion;
        c.mesh.position.set(Math.cos(a) * r, c.height + (ctx.calm ? 0 : Math.sin(t * 0.8 + i * 2.1) * 0.05), Math.sin(a) * r);
        c.mesh.rotation.y = Math.PI / 2 - a;
        (c.mesh.material as ThreeNs.MeshBasicMaterial).opacity = mood === 'error' ? 0.5 : 0.92;
      });

      rise = (rise + dt * (0.18 + (mood === 'busy' ? 0.35 * drive : 0)) * motion) % 1;
      for (let i = 0; i < TOKENS; i += 1) {
        const life = (rise + i / TOKENS) % 1;
        const ang = life * 7 + i * 2.4;
        const rad = 0.2 + life * 0.36 + rand(i) * 0.05;
        const s = 0.026 * Math.sin(life * Math.PI);
        euler.set(life * 6, ang, 0);
        quat.setFromEuler(euler);
        pos.set(Math.cos(ang) * rad, 0.56 + life * (ORB_Y - 0.6) + 0.1, Math.sin(ang) * rad);
        tokens.setMatrixAt(i, m4.compose(pos, quat, scl.setScalar(s)));
      }
      tokens.instanceMatrix.needsUpdate = true;
    },
  };
}
