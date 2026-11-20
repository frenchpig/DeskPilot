/* Galería de mascotas: rejilla 3 mascotas × 4 estados en pequeño y grande (ánimo fijo), más una fila en vivo con cambio de estado animado. */
import { applyCssTokens } from './motion.config.js';
import { KINDS, drawMascot, setMood } from './mascots.js';

applyCssTokens();

const MOODS = [['running', 'trabajando'], ['waiting', 'permiso'], ['idle', 'vacía'], ['error', 'error']];
const NAMES = { boing: 'Boing', disquete: 'Disquete', puntero: 'Puntero' };
const $ = (s) => document.querySelector(s);

/** Rellena una rejilla con cabeceras de estado y una fila por mascota. */
function grid(host, size) {
  const frag = document.createDocumentFragment();
  const add = (cls, txt) => { const d = document.createElement('div'); d.className = cls; d.textContent = txt; frag.append(d); return d; };
  add('gal-col', '');
  for (const [, label] of MOODS) add('gal-col', label);
  for (const kind of KINDS) {
    add('gal-row', NAMES[kind]);
    for (const [mood, label] of MOODS) {
      const cell = add('gal-cell', ''), mx = document.createElement('div');
      mx.className = 'mx'; mx.setAttribute('role', 'img'); mx.setAttribute('aria-label', `${NAMES[kind]} ${label}`);
      cell.append(mx); drawMascot(mx, kind, { size, fixed: mood });
    }
  }
  host.append(frag);
}
grid($('#small'), 'small');
grid($('#big'), 'big');

for (const kind of KINDS) {
  const cell = document.createElement('div'), mx = document.createElement('div');
  cell.className = 'gal-cell'; mx.className = 'mx'; mx.setAttribute('role', 'img'); mx.setAttribute('aria-label', `${NAMES[kind]} en vivo`);
  cell.append(mx); $('#live').append(cell); drawMascot(mx, kind, { size: 'big' });
}

let i = 2;
setMood(MOODS[i][0]);
$('#cycle').addEventListener('click', () => {
  i = (i + 1) % MOODS.length;
  setMood(MOODS[i][0]);
  $('#live-name').textContent = MOODS[i][1];
});
$('#motion').addEventListener('click', (e) => {
  const off = document.body.dataset.motion !== 'none';
  document.body.dataset.motion = off ? 'none' : 'full';
  e.currentTarget.setAttribute('aria-pressed', String(off));
});
