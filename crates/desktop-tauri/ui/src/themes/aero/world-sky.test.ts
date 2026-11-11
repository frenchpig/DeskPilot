import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createAeroSky } from './world-sky.ts';

const own = <T extends { dispose(): void }>(o: T): T => o;

function setup() {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(3, 8, 12);
  const parent = new THREE.Group();
  const sky = createAeroSky(THREE, parent, own, camera);
  const lagoon = parent.children.find((c) => (c as THREE.Mesh).geometry instanceof THREE.PlaneGeometry) as THREE.Mesh;
  const dome = parent.children.find((c) => (c as THREE.Mesh).geometry instanceof THREE.SphereGeometry) as THREE.Mesh;
  const uniforms = (lagoon.material as THREE.ShaderMaterial).uniforms;
  return { camera, sky, lagoon, dome, uniforms };
}

describe('createAeroSky', () => {
  it('añade cúpula y laguna a la escena', () => {
    const { lagoon, dome } = setup();
    expect(lagoon).toBeDefined();
    expect(dome).toBeDefined();
  });

  it('la cúpula sigue a la cámara y el agua avanza con el reloj', () => {
    const { camera, sky, dome, uniforms } = setup();
    camera.position.set(-4, 6, 9);
    sky.frame(1 / 60, 12.5, false, false);
    expect(dome.position.toArray()).toEqual([-4, 6, 9]);
    expect(uniforms.uTime.value).toBe(12.5);
  });

  it('en calma el agua queda quieta', () => {
    const { sky, uniforms } = setup();
    sky.frame(1 / 60, 9, true, false);
    expect(uniforms.uTime.value).toBe(0);
  });

  it('el fallo vira la laguna a coral y se recupera al terminar', () => {
    const { sky, uniforms } = setup();
    for (let i = 0; i < 240; i += 1) sky.frame(1 / 60, i / 60, false, true);
    expect(uniforms.uAlert.value).toBeGreaterThan(0.9);
    for (let i = 0; i < 240; i += 1) sky.frame(1 / 60, 4 + i / 60, false, false);
    expect(uniforms.uAlert.value).toBeLessThan(0.1);
  });
});
