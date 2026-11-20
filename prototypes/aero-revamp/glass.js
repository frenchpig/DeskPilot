/* Piezas de vidrio compartidas por las escenas three.js de la piel Aero: entorno de cielo, material de gota con reflejo fresnel, gota mascota y sprites de texto. */
import * as THREE from 'three';

/** Gradiente vertical en canvas: sirve de cielo para el entorno y de fondo de escena. */
export function gradientTexture(stops, w = 8, h = 256) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, h);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** Entorno prefiltrado: cielo cian arriba, horizonte blanco, césped abajo y dos ventanas de luz para los destellos. */
export function skyEnv(renderer) {
  const s = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicMaterial({
    side: THREE.BackSide,
    map: gradientTexture([[0, '#2f9fe6'], [0.42, '#a6e0fb'], [0.5, '#ffffff'], [0.56, '#b7ec9a'], [1, '#4fa83a']]),
  }));
  s.add(dome);
  for (const [x, y, z, w, h] of [[-8, 7, -6, 7, 4], [9, 3, 5, 3, 6]]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6, 6), side: THREE.DoubleSide }));
    p.position.set(x, y, z); p.lookAt(0, 0, 0); s.add(p);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.03); pm.dispose();
  dome.geometry.dispose(); dome.material.map.dispose(); dome.material.dispose();
  return rt.texture;
}

/** Contorno fresnel aditivo: el borde del vidrio brilla y el centro queda limpio. */
export function fresnelMaterial(color = 0xbdf0ff, power = 2.4, strength = 1.1) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
    uniforms: { uColor: { value: new THREE.Color(color) }, uPow: { value: power }, uK: { value: strength } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
    fragmentShader: 'uniform vec3 uColor; uniform float uPow; uniform float uK; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.-abs(dot(normalize(vN), normalize(vV))), uPow); gl_FragColor = vec4(uColor*f*uK, f*uK); }',
  });
}

/** Perfil de gota de agua (círculo abajo, punta arriba) como geometría de revolución. */
export function dropGeometry(seg = 48) {
  const pts = [];
  for (let i = 0; i <= 24; i++) { const a = -Math.PI / 2 + (i / 24) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.cos(a), Math.sin(a))); }
  for (let j = 1; j <= 22; j++) { const s = j / 22; pts.push(new THREE.Vector2(Math.max(0.0001, Math.pow(1 - s, 1.55) * Math.cos(s * 0.35)), s * 1.75)); }
  return new THREE.LatheGeometry(pts, seg);
}

/** Material de vidrio translúcido con reflejo del entorno e iridiscencia suave. */
export function glassMaterial(env, color = 0x8fdcff, opacity = 0.46) {
  return new THREE.MeshPhysicalMaterial({
    color, transparent: true, opacity, roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03,
    iridescence: 0.7, iridescenceIOR: 1.3, envMap: env, envMapIntensity: 1.7, side: THREE.DoubleSide, depthWrite: false,
  });
}

/** Sprite con un glifo («?», «z», «✖»…) sobre un disco de cristal. */
export function glyphSprite(ch, color = '#ffffff', size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.arc(size / 2, size / 2, size / 2 - 2, 0, 7); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 2.5; g.stroke();
  g.fillStyle = color; g.font = `700 ${size * 0.58}px 'Segoe UI', system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(ch, size / 2, size / 2 + size * 0.04);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
}

const MOODS = {
  running: { water: 0x35b6f2, eye: 1, mouth: 'smile', look: [0, 0.18] },
  waiting: { water: 0xf0b73a, eye: 1.25, mouth: 'o', look: [0.28, 0.1] },
  idle: { water: 0x3eaee8, eye: 0.12, mouth: 'smile', look: [0, 0] },
  error: { water: 0xe24b5f, eye: 1.2, mouth: 'frown', look: [0, -0.1] },
};

/** Gota mascota: cuerpo de vidrio, agua teñida por estado, ojos, boca, rubor y destellos especulares. Devuelve un grupo con `setMood` y `tick`. */
export function createDrop(env) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const geo = dropGeometry();
  const shell = new THREE.Mesh(geo, glassMaterial(env, 0x8fdcff, 0.28)); shell.renderOrder = 3; body.add(shell);
  const rim = new THREE.Mesh(geo, fresnelMaterial()); rim.scale.setScalar(1.012); rim.renderOrder = 4; body.add(rim);
  const waterMat = new THREE.MeshPhysicalMaterial({ color: 0x35b6f2, transparent: true, opacity: 1, roughness: 0.15, clearcoat: 1, envMap: env, envMapIntensity: 0.55, emissive: 0x0a5f98, emissiveIntensity: 0.35 });
  const water = new THREE.Mesh(geo, waterMat); water.scale.set(0.9, 0.86, 0.9); water.position.y = -0.04; water.renderOrder = 2; body.add(water);

  const face = new THREE.Group(); face.position.set(0, -0.06, 0.92); body.add(face);
  const eyeGeo = new THREE.SphereGeometry(0.13, 20, 16), glintGeo = new THREE.SphereGeometry(0.045, 10, 8);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x05243e, roughness: 0.25 }), glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const eyes = [-1, 1].map((s) => {
    const e = new THREE.Group(); e.position.set(s * 0.33, 0.12, 0); const m = new THREE.Mesh(eyeGeo, eyeMat); m.scale.z = 0.5; e.add(m);
    const gl = new THREE.Mesh(glintGeo, glintMat); gl.position.set(0.04, 0.05, 0.1); e.add(gl); e.renderOrder = 5; face.add(e); return e;
  });
  const mouthMat = new THREE.MeshBasicMaterial({ color: 0x05243e });
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.026, 8, 24, Math.PI), mouthMat); smile.rotation.z = Math.PI; smile.position.set(0, -0.12, 0);
  const frown = smile.clone(); frown.rotation.z = 0; frown.position.set(0, -0.2, 0);
  const oh = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.024, 8, 18), mouthMat); oh.position.set(0, -0.16, 0);
  face.add(smile, frown, oh);
  const cheekMat = new THREE.MeshBasicMaterial({ color: 0xff8fb0, transparent: true, opacity: 0.45, depthWrite: false });
  for (const s of [-1, 1]) { const c = new THREE.Mesh(new THREE.CircleGeometry(0.1, 16), cheekMat); c.position.set(s * 0.52, -0.08, -0.02); c.scale.y = 0.6; face.add(c); }

  const glintMesh = (w, h, x, y, z, rot, op) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.5, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: op, depthWrite: false }));
    m.scale.set(w, h, 1); m.position.set(x, y, z); m.rotation.z = rot; m.renderOrder = 6; body.add(m); return m;
  };
  glintMesh(0.34, 0.16, -0.46, 0.5, 0.74, 0.7, 0.85); glintMesh(0.09, 0.09, -0.2, 0.7, 0.7, 0, 0.9); glintMesh(0.22, 0.08, 0.38, -0.7, 0.62, -0.5, 0.5);

  const ring = new THREE.Group(); g.add(ring);
  const mini = Array.from({ length: 5 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.09 + (i % 3) * 0.03, 14, 10), glassMaterial(env, 0xffffff, 0.35)); m.userData.ph = (i / 5) * Math.PI * 2; ring.add(m); return m;
  });
  const q = glyphSprite('?', '#7a4a00'), z = glyphSprite('z', '#1b5d8c'), x = glyphSprite('✖', '#b0102c');
  for (const s of [q, z, x]) { s.scale.setScalar(0.62); s.position.set(0.75, 1.55, 0); s.visible = false; g.add(s); }

  let mood = 'running';
  const api = {
    group: g, body, water: waterMat, shell, mini,
    /** Cambia la silueta: gota de agua o pompa esférica (la cara se recoloca sola). */
    setShape(kind) {
      const ge = kind === 'bubble' ? new THREE.SphereGeometry(1.05, 48, 32) : geo;
      for (const m of [shell, rim, water]) m.geometry = ge;
      face.position.set(0, kind === 'bubble' ? 0 : -0.06, kind === 'bubble' ? 1.0 : 0.92);
    },
    /** Cambia el estado de ánimo: color del agua, cara y sprite flotante. */
    setMood(m) {
      mood = m; const c = MOODS[m]; waterMat.color.setHex(c.water); waterMat.emissive.setHex(m === 'error' ? 0x7a0a1c : m === 'waiting' ? 0x7a4a00 : 0x0a5f98);
      smile.visible = c.mouth === 'smile'; frown.visible = c.mouth === 'frown'; oh.visible = c.mouth === 'o';
      q.visible = m === 'waiting'; z.visible = m === 'idle'; x.visible = m === 'error'; ring.visible = m === 'running';
    },
    /** Anima la gota en el instante `t` (segundos): bote, respiración, mirada, parpadeo, burbujas orbitando. */
    tick(t, still = false) {
      const c = MOODS[mood], T = still ? 0 : t;
      const run = mood === 'running', sad = mood === 'error';
      const hop = run ? Math.abs(Math.sin(T * 4.2)) : 0, sq = run ? Math.cos(T * 4.2 * 2) * 0.06 : 0;
      g.position.y = (run ? hop * 0.22 : Math.sin(T * 1.6) * 0.05) - (sad ? 0.05 : 0);
      body.scale.set(1 + sq * 0.7 + Math.sin(T * 1.3) * 0.015, 1 - sq + Math.cos(T * 1.3) * 0.02, 1 + sq * 0.7);
      body.rotation.z = mood === 'waiting' ? Math.sin(T * 2) * 0.12 : sad ? Math.sin(T * 14) * 0.03 : Math.sin(T * 1.1) * 0.04;
      body.rotation.y = Math.sin(T * 0.8) * 0.28;
      const blink = Math.abs(Math.sin(T * 0.9 + 1)) > 0.985 ? 0.1 : 1;
      for (const [i, e] of eyes.entries()) {
        e.scale.set(c.eye > 1 ? c.eye : 1, Math.max(0.1, c.eye === 0.12 ? 0.12 : c.eye * blink), 1);
        e.position.x = (i ? 1 : -1) * 0.33 + c.look[0] * 0.18; e.position.y = 0.12 + c.look[1] * 0.2;
      }
      mini.forEach((m) => { const a = T * 1.6 + m.userData.ph; m.position.set(Math.cos(a) * 1.35, 0.3 + Math.sin(a * 2) * 0.35, Math.sin(a) * 1.35); });
      for (const s of [q, z, x]) if (s.visible) { s.position.y = 1.55 + Math.sin(T * 3) * 0.06; s.material.opacity = mood === 'idle' ? 0.55 + 0.4 * Math.sin(T * 1.5) : 1; }
    },
  };
  api.setMood('running');
  return api;
}
