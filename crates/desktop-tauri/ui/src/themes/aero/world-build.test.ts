import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createAeroGeos, decorateAeroMonitor, layoutAeroMonitor, type AeroMonitorMats } from './world-build.ts';

const own = <T extends { dispose(): void }>(o: T): T => o;

function monitor() {
  const geos = createAeroGeos(THREE, own);
  const mat = new THREE.MeshBasicMaterial();
  const mats: AeroMonitorMats = { bezel: mat, dark: mat, shell: mat, knob: mat, scan: mat, gloss: mat };
  const body = new THREE.Mesh(geos.box, mat);
  const screen = new THREE.Mesh(geos.box, mat);
  const foot = new THREE.Mesh(geos.disc, mat);
  decorateAeroMonitor(THREE, geos, body, screen, mats);
  return { geos, body, screen, foot };
}

describe('monitor Aero', () => {
  it('la carcasa lleva bisel, culo, tubo, 6 rejillas y 3 controles; la pantalla, barrido y reflejo', () => {
    const { body, screen } = monitor();
    expect(body.children).toHaveLength(3 + 6 + 3);
    expect(screen.children).toHaveLength(2);
  });

  it('la textura de barrido se repite en vertical', () => {
    const { geos } = monitor();
    expect(geos.scan.wrapT).toBe(THREE.RepeatWrapping);
    expect(geos.scan.repeat.y).toBeGreaterThan(1);
  });

  it('el layout coloca pantalla delante de la carcasa y devuelve medidas finitas', () => {
    const { body, screen, foot } = monitor();
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1));
    const outline = new THREE.Object3D();
    const off = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    for (const h of [0.1, 1, 3, 10]) {
      layoutAeroMonitor([foot, body, screen], cap, outline, h, off);
      expect(screen.position.z).toBeGreaterThan(body.position.z + body.scale.z / 2);
      const all = [...body.position.toArray(), ...body.scale.toArray(), ...screen.scale.toArray(), ...cap.position.toArray()];
      expect(all.every(Number.isFinite)).toBe(true);
    }
  });
});
