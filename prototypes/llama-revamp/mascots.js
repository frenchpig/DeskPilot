/* Mascotas de la piel Llama: Llama (con látigo que acaba en ascua y auriculares), Disco (CD con cara, guantes y zapatillas) y Auriculares (con pantalla LCD y cable). SVG con partes nombradas; llama.css mueve las poses por estado con transform/opacity, y este módulo añade vida: parpadeo aleatorio, mirada al cursor, reacción a hover y clic, transición con anticipación entre estados y ascuas en canvas (versión grande, data-rich). */
import { animate, stagger } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';

export const KINDS = ['llama', 'disco', 'auriculares'];

const INK = '#10140f', WOOL = '#efe3bf', WOOL2 = '#c9b98f', LCD = '#5af87f', AMB = '#fcc53f', BAD = '#ff8a67', EMB = '#ff8a3d';

/** Ojo con blanco, pupila (mirada), brillo y párpado (parpadeo / sueño), más una versión en X para el error. */
const eye = (x, y, r, { white = '#fff', pupil = INK, lid = WOOL, x_ = BAD } = {}) => `
  <g class="eye-n"><ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 1.12}" fill="${white}" stroke="${INK}" stroke-width="1.3"/>
    <circle class="m-pupil" cx="${x + 0.4}" cy="${y + 0.5}" r="${r * 0.56}" fill="${pupil}"/><circle cx="${x - r * 0.25}" cy="${y - r * 0.35}" r="${r * 0.2}" fill="#fff"/>
    <ellipse class="m-lid" cx="${x}" cy="${y}" rx="${r + 0.7}" ry="${r * 1.12 + 0.6}" fill="${lid}" stroke="${INK}" stroke-width="1.2"/></g>
  <path class="eye-x" d="M${x - r * 0.9} ${y - r * 0.9}l${r * 1.8} ${r * 1.8}M${x + r * 0.9} ${y - r * 0.9}l${-r * 1.8} ${r * 1.8}" stroke="${x_}" stroke-width="2.2" stroke-linecap="round" fill="none"/>`;

/** Efectos comunes: notas, pausa, zzz, equis, gota de sudor, corazón de hover. */
const FX = (t = '') => `
  <g class="m-notes" stroke-linejoin="round" stroke-linecap="round"><path class="m-n1" d="M8 40V26l10-3v14" fill="none" stroke="${LCD}" stroke-width="2.4"/><circle class="m-n1" cx="6" cy="41" r="3.2" fill="${LCD}" stroke="${INK}" stroke-width="1.2"/><circle class="m-n1" cx="16" cy="38" r="3.2" fill="${LCD}" stroke="${INK}" stroke-width="1.2"/><path class="m-n2" d="M86 18V6l8-2v12" fill="none" stroke="${AMB}" stroke-width="2.4"/><circle class="m-n2" cx="84" cy="19" r="2.8" fill="${AMB}" stroke="${INK}" stroke-width="1.2"/><circle class="m-n2" cx="92" cy="16" r="2.8" fill="${AMB}" stroke="${INK}" stroke-width="1.2"/></g>
  <g transform="${t}"><g class="m-q"><rect x="72" y="2" width="8" height="22" rx="1.5" fill="${AMB}" stroke="${INK}" stroke-width="2"/><rect x="85" y="2" width="8" height="22" rx="1.5" fill="${AMB}" stroke="${INK}" stroke-width="2"/></g>
  <g class="m-z" font-family="VT323, monospace" fill="${LCD}" stroke="${INK}" stroke-width="2" paint-order="stroke"><text class="m-z1" x="74" y="24" font-size="26">Z</text><text class="m-z2" x="86" y="11" font-size="17">z</text></g>
  <g class="m-x"><path d="M72 4l20 20M92 4L72 24" stroke="${BAD}" stroke-width="6" stroke-linecap="round"/><path d="M72 4l20 20M92 4L72 24" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/></g>
  <path class="m-heart" d="M82 10c-5-5-12 1-6 7l6 5 6-5c6-6-1-12-6-7z" fill="${BAD}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/></g>
  <path class="m-sweat" d="M66 16c-3 5-4 7-4 9a4 4 0 0 0 8 0c0-2-1-4-4-9z" fill="#7fd7ff" stroke="${INK}" stroke-width="1.4"/>`;

/** Llama: lana con mechones, montura con barras de ecualizador, auriculares y látigo de cable con ascua. */
const llama = (rich) => `
  <ellipse class="m-shadow" cx="50" cy="95" rx="30" ry="3.6" fill="#000" opacity=".35"/>
  <g class="m-react"><g class="m-body">
    <g class="m-whip" fill="none" stroke-linecap="round"><path d="M24 66Q3 68 5 46T20 28" stroke="${INK}" stroke-width="5"/><path d="M24 66Q3 68 5 46T20 28" stroke="${AMB}" stroke-width="2.4"/><path d="M24 66Q3 68 5 46T20 28" stroke="${INK}" stroke-width="2.4" stroke-dasharray="1.4 5.6" opacity=".55"/>
      <g class="m-flame"><path d="M20 29C13 24 15 17 20 9c2 6 8 8 6 14-1 3-3 5-6 6z" fill="${EMB}" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round"/><path d="M20 26c-3-3-2-7 0-10 2 3 4 5 3 8-1 1-1 2-3 2z" fill="${AMB}" stroke="none"/></g></g>
    <g class="m-legb"><rect x="30" y="76" width="7" height="18" rx="2.5" fill="${WOOL2}" stroke="${INK}" stroke-width="2.2"/><rect x="31" y="90" width="5" height="4" rx="1" fill="#5a4a30"/></g>
    <g class="m-legf2"><rect x="40" y="78" width="7" height="16" rx="2.5" fill="${WOOL2}" stroke="${INK}" stroke-width="2.2"/><rect x="41" y="90" width="5" height="4" rx="1" fill="#5a4a30"/></g>
    <ellipse cx="22" cy="63" rx="7" ry="5" fill="${WOOL2}" stroke="${INK}" stroke-width="2.2"/>
    <g fill="${WOOL}" stroke="${INK}" stroke-width="2.2"><circle cx="27" cy="68" r="6"/><circle cx="31" cy="57" r="6"/><circle cx="43" cy="52" r="6"/><circle cx="56" cy="51" r="6"/><circle cx="68" cy="56" r="6"/><circle cx="76" cy="67" r="6"/><circle cx="68" cy="80" r="6"/><circle cx="54" cy="85" r="6"/><circle cx="40" cy="84" r="6"/><circle cx="29" cy="78" r="5.5"/></g>
    <ellipse cx="51" cy="68" rx="25" ry="16" fill="${WOOL}"/>
    ${rich ? `<g fill="none" stroke="#b99d66" stroke-width="1.6" stroke-linecap="round"><path d="M32 70q4-4 8 0M58 76q4-4 8 0M40 78q3-3 7 0M64 62q3-3 6 0"/></g>` : ''}
    <g class="m-saddle"><rect x="38" y="55" width="27" height="16" rx="3" fill="#0d3a2a" stroke="${INK}" stroke-width="2"/><rect x="38" y="55" width="27" height="3" fill="${AMB}"/>
      <rect class="m-bar b1" x="41" y="60" width="3" height="9" fill="${LCD}"/><rect class="m-bar b2" x="46" y="60" width="3" height="9" fill="${LCD}"/><rect class="m-bar b3" x="51" y="60" width="3" height="9" fill="${LCD}"/><rect class="m-bar b4" x="56" y="60" width="3" height="9" fill="${LCD}"/><rect class="m-bar b5" x="61" y="60" width="2.4" height="9" fill="${AMB}"/></g>
    <g class="m-legf"><rect x="60" y="78" width="7" height="16" rx="2.5" fill="${WOOL2}" stroke="${INK}" stroke-width="2.2"/><rect x="61" y="90" width="5" height="4" rx="1" fill="#5a4a30"/></g>
    <g class="m-legf2"><rect x="69" y="76" width="7" height="18" rx="2.5" fill="${WOOL2}" stroke="${INK}" stroke-width="2.2"/><rect x="70" y="90" width="5" height="4" rx="1" fill="#5a4a30"/></g>
    <path d="M58 62C62 46 63 38 66 28L85 31C80 42 80 54 83 67Z" fill="${WOOL}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
    ${rich ? `<path d="M64 52q4 2 8 0M64 44q4 2 8 0M66 36q4 2 8 0" fill="none" stroke="#b99d66" stroke-width="1.6" stroke-linecap="round"/>` : ''}
    <g class="m-head"><g class="m-look">
      <path class="m-ear" d="M65 21L60 5Q66 3 71 19Z" fill="${WOOL}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/><path class="m-ear" d="M80 19L85 3Q91 5 88 21Z" fill="${WOOL}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M63 8l2 9 3-12" fill="#e58a8a" opacity=".0"/>
      <ellipse cx="76" cy="27" rx="12.5" ry="10.5" fill="${WOOL}" stroke="${INK}" stroke-width="2.2"/>
      <g fill="${WOOL}" stroke="${INK}" stroke-width="1.8"><circle cx="72" cy="18" r="3.4"/><circle cx="77.5" cy="16.5" r="3.6"/><circle cx="83" cy="18.5" r="3.2"/></g>
      <ellipse cx="88" cy="31" rx="8" ry="6" fill="#d8c7a0" stroke="${INK}" stroke-width="2.2"/><circle cx="93" cy="29.5" r="1" fill="${INK}"/>
      ${eye(80, 24, 3.3)}
      <ellipse cx="84.5" cy="30" rx="2.4" ry="1.5" fill="#e58a8a" opacity=".55"/>
      <g class="mo mo-run"><path d="M76 18Q80 15.5 84 18" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/><path d="M85 35Q89.5 40 94 35" fill="#7a2f3a" stroke="${INK}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M88 37.4q1.8 1.8 3.6 0" fill="#e58a8a" stroke="none"/></g>
      <g class="mo mo-wait"><path d="M76 19L84 16" fill="none" stroke="${INK}" stroke-width="1.7" stroke-linecap="round"/><ellipse cx="89.5" cy="36" rx="1.8" ry="2.2" fill="${INK}"/></g>
      <g class="mo mo-idle"><path d="M86 36h6" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/></g>
      <g class="mo mo-err"><path d="M76 17L84 20.5" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/><path d="M85 37l2-2.4 2 2.4 2-2.4 2 2.4 2-2.4" fill="none" stroke="${INK}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></g>
      <path d="M68 23C66 6 90 3 90 19" fill="none" stroke="${INK}" stroke-width="5.5" stroke-linecap="round"/><path d="M68 23C66 6 90 3 90 19" fill="none" stroke="#8e98a6" stroke-width="2.8" stroke-linecap="round"/>
      <g class="m-cup"><ellipse cx="67.5" cy="27" rx="5.6" ry="7.2" fill="#8e98a6" stroke="${INK}" stroke-width="2"/><ellipse cx="67.5" cy="27" rx="2.6" ry="4.2" fill="#020f06" stroke="${LCD}" stroke-width="1"/></g>
    </g></g>
  </g></g>${FX('translate(-44 6)')}`;

/** Disco: CD girando con cara en la etiqueta, guantes ámbar y zapatillas; el error lo rasga y le arranca un trozo. */
const disco = (rich) => `
  <ellipse class="m-shadow" cx="50" cy="96" rx="26" ry="3.2" fill="#000" opacity=".35"/>
  <g class="m-react"><g class="m-body">
    <g class="m-legb"><rect x="36" y="80" width="9" height="11" rx="3" fill="#e7ecf2" stroke="${INK}" stroke-width="2"/><path d="M31 94q0-5 7-5h6q4 0 4 5z" fill="${AMB}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/></g>
    <g class="m-legf"><rect x="55" y="80" width="9" height="11" rx="3" fill="#e7ecf2" stroke="${INK}" stroke-width="2"/><path d="M50 94q0-5 7-5h6q4 0 4 5z" fill="${AMB}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/></g>
    <g class="m-arml"><path d="M16 52Q6 56 4 66" fill="none" stroke="${INK}" stroke-width="5.4" stroke-linecap="round"/><path d="M16 52Q6 56 4 66" fill="none" stroke="#e7ecf2" stroke-width="2.6" stroke-linecap="round"/><circle cx="4" cy="67" r="5" fill="${AMB}" stroke="${INK}" stroke-width="2"/></g>
    <g class="m-armr"><path d="M84 52Q94 56 96 66" fill="none" stroke="${INK}" stroke-width="5.4" stroke-linecap="round"/><path d="M84 52Q94 56 96 66" fill="none" stroke="#e7ecf2" stroke-width="2.6" stroke-linecap="round"/><circle cx="96" cy="67" r="5" fill="${AMB}" stroke="${INK}" stroke-width="2"/></g>
    <g class="m-disc">
      <circle cx="50" cy="50" r="37" fill="#0a0e12" stroke="${INK}" stroke-width="2.4"/><circle cx="50" cy="50" r="35" fill="#c3ccd8"/>
      <path d="M50 50V15A35 35 0 0 1 84 41Z" fill="#7fe6c1" opacity=".8"/><path d="M50 50L84.600 43A35 35 0 0 1 70 80Z" fill="${AMB}" opacity=".75"/><path d="M50 50L68 80A35 35 0 0 1 24 76Z" fill="#a98cf0" opacity=".75"/><path d="M50 50L22 74A35 35 0 0 1 16 36Z" fill="${LCD}" opacity=".75"/><path d="M50 50L15 40A35 35 0 0 1 49 15Z" fill="#ff9fcb" opacity=".6"/>
      <g fill="none" stroke="${INK}" stroke-width=".8" opacity=".45"><circle cx="50" cy="50" r="30"/><circle cx="50" cy="50" r="25"/>${rich ? '<circle cx="50" cy="50" r="33"/><circle cx="50" cy="50" r="28"/>' : ''}</g>
      <path class="m-scratch" d="M22 28L78 74" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/><path class="m-scratch" d="M26 24L80 70" stroke="#fff" stroke-width="1" stroke-linecap="round"/>
      <path class="m-chip" d="M84 41L88 52 76 56Z" fill="#012c2e" stroke="${INK}" stroke-width="1.6"/>
    </g>
    <path d="M24 30Q34 16 52 15" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".55"/>
    <circle cx="50" cy="50" r="17" fill="#e7ecf2" stroke="${INK}" stroke-width="2.2"/>
    <g class="m-look">
      ${eye(44, 48, 3.4, { lid: '#e7ecf2' })}${eye(57, 48, 3.4, { lid: '#e7ecf2' })}
      <ellipse cx="40" cy="55" rx="2.6" ry="1.5" fill="#ff9fcb" opacity=".7"/><ellipse cx="61" cy="55" rx="2.6" ry="1.5" fill="#ff9fcb" opacity=".7"/>
      <g class="mo mo-run"><path d="M40 42Q44 39.600 48 42M53 42Q57 39.600 61 42" fill="none" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/><path d="M44 55Q50.500 61 57 55" fill="#7a2f3a" stroke="${INK}" stroke-width="1.7" stroke-linejoin="round"/></g>
      <g class="mo mo-wait"><path d="M40 44L48 41.500M53 41.500L61 44" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/><ellipse cx="50.500" cy="57" rx="2" ry="2.4" fill="${INK}"/></g>
      <g class="mo mo-idle"><path d="M46 57h9" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/></g>
      <g class="mo mo-err"><path d="M40 42L48 44.500M53 44.500L61 42" fill="none" stroke="${INK}" stroke-width="1.7" stroke-linecap="round"/><path d="M43 58l2.400-2.600 2.400 2.600 2.400-2.600 2.400 2.600 2.400-2.600 2.400 2.600" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>
    </g>
    <g class="m-sparks" fill="#fff" stroke="${INK}" stroke-width="1"><path class="m-sp1" d="M12 22l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/><path class="m-sp2" d="M88 24l1.800 4.200 4.200 1.800-4.200 1.800L88 36l-1.800-4.200-4.200-1.800 4.200-1.800z"/><path class="m-sp3" d="M90 80l1.400 3.200 3.200 1.400-3.200 1.400L90 89l-1.400-3.200-3.200-1.400 3.200-1.400z"/></g>
  </g></g>${FX()}`;

/** Auriculares: casco con pantalla LCD de ojos verdes, diadema con barras de EQ y cable cuyo enchufe suelta chispas. */
const auri = (rich) => `
  <ellipse class="m-shadow" cx="50" cy="96" rx="28" ry="3.2" fill="#000" opacity=".35"/>
  <g class="m-react"><g class="m-body">
    <g class="m-whip" fill="none" stroke-linecap="round"><path d="M56 88Q66 99 80 91T96 92" stroke="${INK}" stroke-width="5"/><path d="M56 88Q66 99 80 91T96 92" stroke="#6c7684" stroke-width="2.4"/>
      <g class="m-flame"><rect x="92" y="87" width="7" height="10" rx="1.5" fill="#e7ecf2" stroke="${INK}" stroke-width="1.6"/><path d="M99 90l5-3M99 94l5 3M101 92h4" stroke="${EMB}" stroke-width="2" stroke-linecap="round"/></g></g>
    <g class="m-legb"><rect x="37" y="82" width="9" height="10" rx="3" fill="#6c7684" stroke="${INK}" stroke-width="2"/><rect x="34" y="90" width="15" height="5" rx="2.5" fill="${LCD}" stroke="${INK}" stroke-width="2"/></g>
    <g class="m-legf"><rect x="54" y="82" width="9" height="10" rx="3" fill="#6c7684" stroke="${INK}" stroke-width="2"/><rect x="51" y="90" width="15" height="5" rx="2.5" fill="${LCD}" stroke="${INK}" stroke-width="2"/></g>
    <path d="M17 54C10 4 90 4 83 54" fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="round"/><path d="M17 54C10 4 90 4 83 54" fill="none" stroke="#8e98a6" stroke-width="6" stroke-linecap="round"/><path d="M17 54C10 4 90 4 83 54" fill="none" stroke="#fff" stroke-width="1" stroke-linecap="round" opacity=".5" transform="translate(0 -1.200)"/>
    <rect x="22" y="30" width="56" height="56" rx="17" fill="#31363c" stroke="${INK}" stroke-width="2.4"/>
    <g class="m-look"><rect x="28" y="38" width="44" height="38" rx="9" fill="#020f06" stroke="${INK}" stroke-width="2"/>
      <g class="m-eqf" fill="${LCD}"><rect class="m-bar b1" x="38" y="19" width="3" height="9"/><rect class="m-bar b2" x="44" y="19" width="3" height="9"/><rect class="m-bar b3" x="50" y="19" width="3" height="9"/><rect class="m-bar b4" x="56" y="19" width="3" height="9"/></g>
      ${eye(40, 54, 4.4, { white: LCD, pupil: '#020f06', lid: '#020f06', x_: BAD })}${eye(60, 54, 4.4, { white: LCD, pupil: '#020f06', lid: '#020f06', x_: BAD })}
      <g class="mo mo-run"><path d="M43 65Q50 72 57 65" fill="none" stroke="${LCD}" stroke-width="2.6" stroke-linecap="round"/></g>
      <g class="mo mo-wait"><ellipse cx="50" cy="67" rx="2.4" ry="3" fill="${LCD}"/><path d="M34 46L45 44M55 44L66 46" stroke="${LCD}" stroke-width="2" stroke-linecap="round"/></g>
      <g class="mo mo-idle"><path d="M45 67h10" stroke="${LCD}" stroke-width="2.4" stroke-linecap="round"/></g>
      <g class="mo mo-err"><path d="M42 68l2.500-3 2.500 3 2.500-3 2.500 3 2.500-3 2.500 3" fill="none" stroke="${BAD}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M30 44h40M30 58h40M30 70h40" stroke="${BAD}" stroke-width="1" opacity=".5"/></g>
      <rect x="28" y="38" width="44" height="38" rx="9" fill="none" stroke="${LCD}" stroke-width=".6" opacity=".35"/></g>
    <g class="m-cupl"><rect x="6" y="44" width="21" height="38" rx="9" fill="#e7ecf2" stroke="${INK}" stroke-width="2.4"/><rect x="11" y="51" width="8" height="24" rx="4" fill="#020f06" stroke="${LCD}" stroke-width="1"/><circle cx="15" cy="63" r="2" fill="${LCD}"/></g>
    <g class="m-cupr"><rect x="73" y="44" width="21" height="38" rx="9" fill="#e7ecf2" stroke="${INK}" stroke-width="2.4"/><rect x="81" y="51" width="8" height="24" rx="4" fill="#020f06" stroke="${LCD}" stroke-width="1"/><circle cx="85" cy="63" r="2" fill="${LCD}"/></g>
    <g class="m-wave" fill="none" stroke="${LCD}" stroke-width="2.2" stroke-linecap="round"><path d="M2 56q-3 7 0 14"/><path d="M98 56q3 7 0 14"/>${rich ? '<path d="M-2 52q-6 11 0 22"/><path d="M102 52q6 11 0 22"/>' : ''}</g>
  </g></g>${FX()}`;

const FIGURES = { llama, disco, auriculares: auri };

/* ── vida: parpadeo, mirada, hover/clic, transición, ascuas ── */
const rnd = (a, b) => a + Math.random() * (b - a);
const $$ = (s, r) => [...r.querySelectorAll(s)];
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

/** Parpadeo aleatorio (a veces doble) solo cuando está despierta; con sueño o error el CSS manda. */
function blinkLoop(svg) {
  if (!svg.isConnected) return;
  const m = svg.dataset.mood, lids = $$('.m-lid', svg);
  if (!calm() && lids.length && (m === 'running' || m === 'waiting')) {
    const ms = M.mascot.blink.ms * k();
    animate(lids, { scaleY: [0, 1, 0], duration: ms, ease: 'inOutSine' });
    if (Math.random() < 0.2) setTimeout(() => svg.isConnected && animate(lids, { scaleY: [0, 1, 0], duration: ms, ease: 'inOutSine' }), ms + 90);
  }
  setTimeout(() => blinkLoop(svg), rnd(M.mascot.blink.min, M.mascot.blink.max));
}

/** Micro-movimiento de reposo: una oreja o el guante se agita de vez en cuando. */
function twitchLoop(svg) {
  if (!svg.isConnected) return;
  const part = $$('.m-ear', svg);
  if (!calm() && part.length && (svg.dataset.mood === 'idle' || svg.dataset.mood === 'waiting')) {
    animate(part[Math.floor(Math.random() * part.length)], { rotate: [0, -14, 6, 0], duration: 520, ease: 'outQuad' });
  }
  setTimeout(() => twitchLoop(svg), rnd(2600, 6200));
}

let pointer = null, gazeRaf = 0;
/** Orienta pupilas y cabeza de cada mascota hacia el cursor; los ojos se adelantan a la cabeza (acción superpuesta). */
function gazeFlush() {
  gazeRaf = 0;
  if (!pointer || calm()) return;
  const G = M.mascot.gaze;
  for (const svg of document.querySelectorAll('.lk')) {
    const r = svg.getBoundingClientRect();
    if (!r.width) continue;
    const dx = pointer.x - (r.left + r.width / 2), dy = pointer.y - (r.top + r.height / 2), d = Math.hypot(dx, dy) || 1;
    const live = svg.dataset.mood === 'running' || svg.dataset.mood === 'waiting';
    const ux = live ? dx / d : 0, uy = live ? dy / d : 0, pull = Math.min(1, d / 260);
    for (const p of svg.querySelectorAll('.m-pupil')) p.style.transform = `translate(${ux * G.pupil * pull}px, ${uy * G.pupil * pull}px)`;
    const look = svg.querySelector('.m-look');
    if (look) look.style.transform = `translate(${ux * pull * 1.2}px, ${uy * pull * 0.8}px) rotate(${ux * pull * G.head}deg)`;
  }
}
addEventListener('pointermove', (e) => { pointer = { x: e.clientX, y: e.clientY }; if (!gazeRaf) gazeRaf = requestAnimationFrame(gazeFlush); }, { passive: true });

/** Hover: se estira con muelle y suelta un corazón (salvo en error). */
function hover(svg) {
  if (calm()) return;
  const react = svg.querySelector('.m-react'), H = M.mascot.hover;
  animate(react, { scale: [{ to: H.scale, duration: H.ms * 0.4 }, { to: 1, duration: H.ms * 0.6, ease: springOf({ stiffness: 260, damping: 10 }) }], rotate: [{ to: -H.rot, duration: H.ms * 0.4 }, { to: 0, duration: H.ms * 0.6 }] });
  const heart = svg.querySelector('.m-heart');
  if (heart && svg.dataset.mood !== 'error') animate(heart, { opacity: [0, 1, 0], translateY: [4, -12], duration: 900, ease: 'outQuad' });
}

/** Clic: anticipación (se agacha), salto con estiramiento y aterrizaje con muelle; el látigo restalla y salen ascuas. */
function click(svg) {
  if (calm()) return;
  const C = M.mascot.click, react = svg.querySelector('.m-react');
  animate(react, {
    translateY: [{ to: 2, duration: C.squash }, { to: C.jump, duration: C.up, ease: 'outQuad' }, { to: 0, duration: C.down, ease: springOf(C.spring) }],
    scaleY: [{ to: 0.86, duration: C.squash }, { to: 1.1, duration: C.up * 0.5 }, { to: 1, duration: C.down, ease: springOf(C.spring) }],
    scaleX: [{ to: 1.1, duration: C.squash }, { to: 0.93, duration: C.up * 0.5 }, { to: 1, duration: C.down, ease: springOf(C.spring) }],
  });
  svg.classList.add('crack'); setTimeout(() => svg.classList.remove('crack'), 650);
  burst(svg);
}

/** Cambio de estado: se agacha un instante y se asienta con rebote; orejas y guantes llegan un poco tarde (seguimiento). */
function transition(svg) {
  if (calm()) return;
  const T = M.mascot.trans, react = svg.querySelector('.m-react');
  animate(react, {
    scaleY: [{ to: 0.88, duration: T.squash * k() }, { to: 1, duration: T.settle * k(), ease: springOf(T.spring) }],
    scaleX: [{ to: 1.09, duration: T.squash * k() }, { to: 1, duration: T.settle * k(), ease: springOf(T.spring) }],
  });
  const tails = $$('.m-ear', svg);
  if (tails.length) animate(tails, { rotate: [{ to: -16 }, { to: 8 }, { to: 0 }], duration: T.ear * k(), delay: stagger(40) });
}

/* ascuas: una sola rueda de canvas para todas las mascotas grandes */
const embers = new Set();
let emberRaf = 0, emberLast = 0, palette = null;
const mix = () => (palette ??= { amb: css('--amber'), emb: EMB, lcd: css('--lcd-dim'), ash: '#9aa6b4' });

function spawn(e, mood, n = 1) {
  const { width: w, height: h } = e.cv, p = mix();
  for (let i = 0; i < n; i++) {
    const err = mood === 'error';
    e.ps.push({ x: rnd(0.28, 0.72) * w, y: err ? rnd(0.1, 0.4) * h : rnd(0.7, 0.95) * h, vx: rnd(-8, 8), vy: err ? rnd(8, 18) : -(mood === 'running' ? rnd(28, 70) : mood === 'waiting' ? rnd(10, 20) : rnd(4, 9)), life: 0, max: rnd(1.1, 2.3), r: rnd(0.9, 2.4), c: err ? p.ash : mood === 'idle' ? p.lcd : Math.random() < 0.5 ? p.emb : p.amb });
  }
}
function burst(svg) {
  for (const e of embers) if (e.svg === svg) { spawn(e, 'running', 26); for (const q of e.ps.slice(-26)) { const a = rnd(0, 6.28), s = rnd(30, 90); q.vx = Math.cos(a) * s; q.vy = Math.sin(a) * s - 20; } }
}
function emberFrame(now) {
  emberRaf = requestAnimationFrame(emberFrame);
  if (now - emberLast < 1000 / M.mascot.embers.fps) return;
  const dt = Math.min(0.08, (now - emberLast) / 1000); emberLast = now;
  for (const e of embers) {
    if (!e.svg.isConnected) { embers.delete(e); continue; }
    const mood = e.svg.dataset.mood, c = e.ctx;
    e.acc += (M.mascot.embers.rate[mood] ?? 2) * dt;
    while (e.acc >= 1) { e.acc -= 1; spawn(e, mood); }
    c.clearRect(0, 0, e.cv.width, e.cv.height);
    for (const q of e.ps) {
      q.life += dt; q.x += q.vx * dt + Math.sin(q.life * 5 + q.y) * 0.25; q.y += q.vy * dt;
      c.globalAlpha = Math.max(0, 1 - q.life / q.max) * 0.9; c.fillStyle = q.c; c.beginPath(); c.arc(q.x, q.y, q.r, 0, 6.28); c.fill();
    }
    c.globalAlpha = 1; e.ps = e.ps.filter((q) => q.life < q.max);
  }
  if (!embers.size) { cancelAnimationFrame(emberRaf); emberRaf = 0; }
}
function attachEmbers(host, svg) {
  const cv = document.createElement('canvas'); cv.className = 'm-embers'; cv.width = 160; cv.height = 160; cv.setAttribute('aria-hidden', 'true');
  host.prepend(cv);
  if (calm()) return;
  embers.add({ cv, ctx: cv.getContext('2d'), svg, ps: [], acc: 0 });
  if (!emberRaf) { emberLast = performance.now(); emberRaf = requestAnimationFrame(emberFrame); }
}

/**
 * Dibuja la figura `kind` dentro de `host` (reemplaza su contenido). Con `data-rich` en el host añade más detalle y ascuas.
 * @param {HTMLElement} host Contenedor de la mascota.
 * @param {string} kind Una de KINDS.
 * @returns {SVGElement | undefined} El SVG creado.
 */
export function drawMascot(host, kind) {
  if (!host) return;
  const rich = host.dataset.rich !== undefined;
  host.classList.add('m-host'); host.classList.toggle('rich', rich);
  host.innerHTML = `<svg class="lk" viewBox="-6 -2 112 102" role="img" aria-label="Mascota ${kind}" data-mood="idle" data-kind="${kind}">${(FIGURES[kind] ?? llama)(rich)}</svg>`;
  const svg = host.querySelector('.lk');
  svg.addEventListener('pointerenter', () => hover(svg));
  svg.addEventListener('click', () => click(svg));
  if (rich) attachEmbers(host, svg);
  blinkLoop(svg); twitchLoop(svg);
  return svg;
}

/** Aplica el estado a las mascotas dibujadas, salvo las fijas (arranque, Ship it y galería). Cada cambio dispara la transición. */
export function setMood(mood) {
  for (const s of document.querySelectorAll('.lk:not([data-fixed])')) {
    if (s.dataset.mood === mood) continue;
    s.dataset.mood = mood;
    for (const l of s.querySelectorAll('.m-lid')) l.style.transform = '';
    transition(s);
  }
}

/** Dibuja una mascota que no sigue el estado global y se queda en el humor indicado. */
export function drawFixed(host, kind, mood = 'running') {
  const s = drawMascot(host, kind);
  if (s) { s.dataset.fixed = ''; s.dataset.mood = mood; }
  return s;
}
