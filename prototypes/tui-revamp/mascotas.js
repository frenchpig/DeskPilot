/* Galería de mascotas: todas las variantes vivas a la vez, más las capturas guardadas en shots/. */
import { mountMascot, MASCOTS, MOODS, MOOD_LABEL } from './mascots.js';

const gal = document.getElementById('gal');
const level = { v: 'full' };
const mounted = [];
let auto = false;

/* laboratorio: una mascota grande cuyo estado y tipo eliges con botones */
const lab = { mood: 'running', kind: 'terminal' };
const labCap = document.getElementById('lab-cap');
mountMascot(document.getElementById('lab-cv'), { size: 'big', hit: document.getElementById('lab-hit'), mood: () => lab.mood, kind: () => lab.kind, level: () => level.v });
for (const key of ['mood', 'kind']) {
  const grp = document.getElementById(`lab-${key}`);
  grp.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    lab[key] = b.dataset.v;
    for (const x of grp.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
    labCap.textContent = `${MOOD_LABEL[lab.mood]} · ${MASCOTS[lab.kind].label}`;
  });
}

for (const kind of Object.keys(MASCOTS)) {
  const sec = document.createElement('section');
  sec.innerHTML = `<h2>${MASCOTS[kind].label}</h2>`;
  for (const size of ['big', 'small']) {
    const row = document.createElement('div'); row.className = 'row'; row.style.marginBottom = '14px';
    for (const mood of MOODS) {
      const cell = document.createElement('div'); cell.className = `cell ${size === 'small' ? 'sm' : ''}`;
      const hit = document.createElement('button'); hit.type = 'button'; hit.className = 'hit';
      hit.setAttribute('aria-label', `Mascota ${MASCOTS[kind].label} ${size === 'big' ? 'grande' : 'pequeña'}: ${MOOD_LABEL[mood]}`);
      const cv = document.createElement('canvas'); cv.setAttribute('aria-hidden', 'true'); hit.append(cv);
      const cap = document.createElement('small'); cap.textContent = `${MOOD_LABEL[mood]} · ${size === 'big' ? 'grande' : 'pequeña'}`;
      cell.append(hit, cap); row.append(cell);
      const cur = { mood };
      mountMascot(cv, { size, hit, mood: () => cur.mood, kind: () => kind, level: () => level.v });
      mounted.push({ cur, base: mood });
    }
    sec.append(row);
  }
  gal.append(sec);
}

for (const b of document.querySelectorAll('[data-m]')) {
  b.addEventListener('click', () => {
    level.v = b.dataset.m; document.body.dataset.motion = b.dataset.m;
    for (const x of document.querySelectorAll('[data-m]')) x.setAttribute('aria-pressed', String(x === b));
  });
}

/* modo bucle: cada mascota recorre los cuatro estados para ver las transiciones */
const order = MOODS;
setInterval(() => {
  if (!auto) return;
  for (const m of mounted) m.cur.mood = order[(order.indexOf(m.cur.mood) + 1) % order.length];
}, 3200);
document.getElementById('cycle').addEventListener('click', (e) => {
  auto = !auto; e.currentTarget.textContent = `estados en bucle: ${auto ? 'on' : 'off'}`; e.currentTarget.setAttribute('aria-pressed', String(auto));
  if (!auto) for (const m of mounted) m.cur.mood = m.base;
});

/* capturas: la lista la publica shots/index.json si existe */
fetch('shots/index.json').then((r) => (r.ok ? r.json() : [])).then((list) => {
  const box = document.getElementById('shots');
  for (const f of list) {
    const fig = document.createElement('figure');
    fig.innerHTML = `<img src="shots/${f}" alt="Captura ${f}" loading="lazy"><figcaption>${f}</figcaption>`;
    box.append(fig);
  }
}).catch(() => {});
