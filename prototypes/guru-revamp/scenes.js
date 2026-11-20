/* Escena de three.js de Gurú: la Boing Ball roja y blanca rebotando sobre una rejilla, con su sombra. Se usa en el aviso de Ship it. Fondo transparente, material plano (sin luces) como en 1985; el canvas queda fuera de la regla de solo transform/opacity. */
import * as THREE from 'three';
import { calm } from './motion.config.js';

const RED = '#ff0000', WHITE = '#ffffff';

/** Textura de tablero rojo/blanco de 8 × 4 casillas para envolver la esfera. */
function checkerTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? WHITE : RED; g.fillRect(x * 64, y * 64, 64, 64); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter;
  return t;
}

/**
 * Monta la Boing Ball en `canvas`.
 * @param {HTMLCanvasElement} canvas Lienzo destino (tamaño por atributos width/height).
 * @returns {{start: () => void, stop: () => void, ok: boolean}} Control del bucle; `ok` es false si WebGL no está disponible.
 */
export function createBoing(canvas) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false }); } catch { return { start() {}, stop() {}, ok: false }; }
  const W = canvas.width, H = canvas.height;
  renderer.setSize(W, H, false); renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 1, 2000); cam.position.set(0, 0, 800);
  const R = 62, FLOOR = -H / 2 + 64;

  const ball = new THREE.Mesh(new THREE.SphereGeometry(R, 24, 14), new THREE.MeshBasicMaterial({ map: checkerTexture() }));
  ball.rotation.z = -0.38; scene.add(ball);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(R, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5 }));
  shadow.scale.set(1, 0.16, 1); scene.add(shadow);

  const grid = new THREE.Group(), mat = new THREE.LineBasicMaterial({ color: 0xffffff });
  for (let i = -6; i <= 6; i++) grid.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(i * 60, FLOOR - 4, -50), new THREE.Vector3(i * 120, FLOOR - 70, -50)]), mat));
  for (let j = 0; j < 4; j++) { const y = FLOOR - 4 - j * j * 5 - j * 8; grid.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-W / 2, y, -50), new THREE.Vector3(W / 2, y, -50)]), mat)); }
  scene.add(grid);

  let raf = 0, t0 = 0;
  const frame = (now) => {
    const t = (now - t0) / 1000, still = calm();
    const span = W / 2 - R - 20, phase = still ? 0.25 : t * 0.5;
    const tri = Math.abs(((phase % 2) + 2) % 2 - 1);
    const x = (tri * 2 - 1) * span, lift = still ? 90 : Math.abs(Math.sin(t * 3.1)) * 190;
    ball.position.set(x, FLOOR + R + lift, 0);
    ball.rotation.y = still ? 0.6 : t * (tri > 0 ? 2.6 : -2.6) * (Math.cos(phase * Math.PI) > 0 ? 1 : -1);
    shadow.position.set(x + 14, FLOOR - 8, -10); shadow.material.opacity = 0.55 - lift / 500; shadow.scale.x = 1 - lift / 600;
    renderer.render(scene, cam);
    if (!still) raf = requestAnimationFrame(frame);
  };
  return {
    ok: true,
    start() { cancelAnimationFrame(raf); t0 = performance.now(); raf = requestAnimationFrame(frame); },
    stop() { cancelAnimationFrame(raf); },
  };
}
