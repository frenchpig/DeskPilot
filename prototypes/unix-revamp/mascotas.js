/* Galería de mascotas: panel en vivo (figura + estado) y rejilla 4 estados × tamaños. */
import { applyCssTokens } from './motion.config.js';
import { drawMascot, drawFixed, setMood, react, KINDS, LABEL, MOODS } from './mascots.js';

const NAME = { running: 'Trabajando', waiting: 'Permiso', idle: 'Vacía', error: 'Error' };
const $ = (s) => document.querySelector(s);
let kind = KINDS[0];
let mood = 'idle';

applyCssTokens();

/** Botones de selección con aria-pressed. */
function chips(host, items, label, active, onPick) {
  host.innerHTML = items.map((v) => `<button class="b" type="button" data-v="${v}" aria-pressed="${v === active}">${label(v)}</button>`).join(' ');
  host.onclick = (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    for (const o of host.querySelectorAll('[data-v]')) o.setAttribute('aria-pressed', String(o === b));
    onPick(b.dataset.v);
  };
}

function paintLive() {
  for (const id of ['#live-big', '#live-sm', '#live-sm2']) drawMascot($(id), kind, { mood, enter: true });
}

chips($('#kinds'), KINDS, (v) => LABEL[v], kind, (v) => { kind = v; paintLive(); });
chips($('#moods'), MOODS, (v) => NAME[v], mood, (v) => { mood = v; setMood(v); });
$('#do-react').onclick = () => react($('#live-big'));
$('#do-yawn').onclick = () => { $('#live-big').firstElementChild.classList.add('is-yawn'); setTimeout(() => $('#live-big').firstElementChild.classList.remove('is-yawn'), 1500); };
paintLive();

/* rejilla: filas = figura × tamaño; columnas = estado */
const head = `<tr><th></th>${MOODS.map((m) => `<th>${NAME[m]}</th>`).join('')}</tr>`;
const rows = KINDS.map((kd) => `<tr><td class="rowh">${LABEL[kd]}<div class="sz">54 · 86 px</div></td>${MOODS.map((m) => `<td><div class="row"><div class="mx sm" data-k="${kd}" data-m="${m}"></div><div class="mx md" data-k="${kd}" data-m="${m}"></div></div></td>`).join('')}</tr>
<tr><td class="rowh">${LABEL[kd]}<div class="sz">grande</div></td>${MOODS.map((m) => `<td><div class="mx big" data-k="${kd}" data-m="${m}"></div></td>`).join('')}</tr>`).join('');
$('#grid').innerHTML = head + rows;
for (const h of document.querySelectorAll('#grid .mx')) drawFixed(h, h.dataset.k, h.dataset.m);
