/**
 * Arte de las mascotas SGI de la piel Unix (port de `prototypes/unix-revamp/mascots.js`): Cubo (estación con IndyCam),
 * Torre (workstation con bandeja óptica y ventilador) y Demonio (daemon con tridente y zapatillas), en SVG de plástico
 * sombreado. Capas `m-hop` (reacciones) > `m-pose` (postura por estado) > `m-body` (bucles); `mascot.css` muestra y mueve
 * las partes según `data-state` y `data-run`. El marcado sale solo de constantes de este archivo (nunca de datos del
 * usuario), así que es seguro para `{@html}`. Cada instancia recibe un `id` propio para que sus degradados y recortes
 * no choquen con los de otra mascota en pantalla.
 */

/** Lado del `viewBox` cuadrado de las tres figuras. */
export const VIEW = 120;

/** Figuras del catálogo, en el orden del selector. */
export const FIGURES = ['cubo', 'torre', 'demonio'] as const;
export type Figure = (typeof FIGURES)[number];

const INK = '#0c1424';

/** Posición (x, y) y radio de un ojo más el color del párpado, o la boca (x, y, ancho): ver `face`. */
interface FaceSpec {
  ex: readonly number[];
  ey: number;
  r: number;
  lid: string;
  mouth: readonly [number, number, number];
  mc?: string;
  brow?: string;
  xc?: string;
  par?: number;
  tongue?: boolean;
}

/**
 * Ojo con esclerótica, pupila (`.gz` sigue el cursor, `.scan` lee), párpado de estado (`.lid-m`) y de parpadeo (`.lid-b`).
 *
 * @param id prefijo único de la instancia.
 * @param i índice del ojo (distingue su recorte).
 * @param x centro horizontal.
 * @param y centro vertical.
 * @param r radio horizontal; el vertical es 1,18 veces mayor.
 * @param lid color de los párpados.
 * @returns el fragmento SVG.
 */
function eyeSvg(id: string, i: number, x: number, y: number, r: number, lid: string): string {
  const ry = r * 1.18;
  return `<clipPath id="${id}c${i}"><ellipse rx="${r}" ry="${ry}"/></clipPath>
  <g transform="translate(${x} ${y})"><g class="eye-s"><ellipse rx="${r}" ry="${ry}" fill="#f4f7fc" stroke="${INK}" stroke-width="1"/>
    <g clip-path="url(#${id}c${i})"><g class="gz" data-g="${(r * 0.36).toFixed(2)}"><g class="scan"><circle r="${(r * 0.58).toFixed(2)}" fill="#14203d"/><circle cx="${(-r * 0.2).toFixed(2)}" cy="${(-r * 0.24).toFixed(2)}" r="${(r * 0.2).toFixed(2)}" fill="#fff"/></g></g>
    <rect class="lid-m" x="${-r - 1}" y="${-ry - 1}" width="${r * 2 + 2}" height="${ry * 2 + 2}" fill="${lid}"/><rect class="lid-b" x="${-r - 1}" y="${-ry - 1}" width="${r * 2 + 2}" height="${ry * 2 + 2}" fill="${lid}"/></g></g></g>`;
}

/**
 * Boca por estado (`.o-run/.o-wait/.o-idle/.o-err`) más sonrisa abierta (clic y «ok») y bostezo (reposo).
 *
 * @param mx centro horizontal.
 * @param my centro vertical.
 * @param w semiancho de la boca.
 * @param mc color del trazo y del relleno.
 * @param tongue `true` para sacar la lengua en el error.
 * @returns el fragmento SVG.
 */
function mouths(mx: number, my: number, w: number, mc: string, tongue: boolean): string {
  const z = w / 3;
  const f = (n: number): string => n.toFixed(1);
  const tongueSvg = tongue
    ? `<path d="M${f(w * 0.2)} ${f(w * 0.25)}v${f(w * 0.7)}q${f(w * 0.3)} ${f(w * 0.35)} ${f(w * 0.6)} 0v${f(-w * 0.55)}" fill="#ff7a8a" stroke="${INK}" stroke-width="1.2"/>`
    : '';
  return `<g class="mouths" transform="translate(${mx} ${my})" fill="none" stroke="${mc}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <g class="o-run"><rect x="${-w}" y="${f(-w * 0.3)}" width="${w * 2}" height="${f(w * 0.6)}" rx="1.2" fill="${mc}" stroke="none"/><path d="M${-z} ${f(-w * 0.3)}v${f(w * 0.6)}M${z} ${f(-w * 0.3)}v${f(w * 0.6)}" stroke="#f4f7fc" stroke-width="1"/></g>
    <ellipse class="o-wait" cy="${f(w * 0.1)}" rx="${f(w * 0.3)}" ry="${f(w * 0.42)}" fill="${mc}" stroke="none"/>
    <path class="o-idle" d="M${-w} ${f(-w * 0.1)}Q0 ${f(w * 0.65)} ${w} ${f(-w * 0.1)}"/>
    <g class="o-err"><path d="M${-w} 0l${z} ${f(-w * 0.3)}l${z} ${f(w * 0.6)}l${z} ${f(-w * 0.6)}l${z} ${f(w * 0.6)}l${z} ${f(-w * 0.6)}l${z} ${f(w * 0.3)}"/>${tongueSvg}</g>
    <path class="mo-happy" d="M${-w} ${f(-w * 0.25)}Q0 ${f(w * 1.1)} ${w} ${f(-w * 0.25)}Z" fill="${mc}"/>
    <ellipse class="mo-yawn" cy="${f(w * 0.15)}" rx="${f(w * 0.5)}" ry="${f(w * 0.64)}" fill="${mc}" stroke="none"/></g>`;
}

/**
 * Cara completa: ojos, cejas, ojos X de error y bocas.
 *
 * @param id prefijo único de la instancia.
 * @param spec posición, tamaños y colores de la cara.
 * @returns el fragmento SVG.
 */
function face(id: string, spec: FaceSpec): string {
  const { ex, ey, r, lid, mouth, mc = INK, brow = INK, xc = '#ff8a97', par = 1.4, tongue = false } = spec;
  const eyes = ex.map((x, i) => eyeSvg(id, i, x, ey, r, lid)).join('');
  const brows = ex
    .map((x, i) => `<g transform="translate(${x} ${(ey - r * 1.18 - 3.4).toFixed(1)})"><path class="brow b${i}" d="M${(-r * 0.9).toFixed(1)} 0H${(r * 0.9).toFixed(1)}" stroke="${brow}" stroke-width="2.2" stroke-linecap="round"/></g>`)
    .join('');
  const xs = ex
    .map((x) => `M${(x - r * 0.8).toFixed(1)} ${(ey - r * 0.8).toFixed(1)}l${(r * 1.6).toFixed(1)} ${(r * 1.6).toFixed(1)}m0 ${(-r * 1.6).toFixed(1)}l${(-r * 1.6).toFixed(1)} ${(r * 1.6).toFixed(1)}`)
    .join('');
  return `<g class="face" data-p="${par}"><g class="eye-n">${eyes}</g>${brows}<path class="o-err eye-x" d="${xs}" fill="none" stroke="${xc}" stroke-width="2.4" stroke-linecap="round"/>${mouths(mouth[0], mouth[1], mouth[2], mc, tongue)}</g>`;
}

/** Tubo con contorno: cable, cola, brazo. */
const tube = (d: string, w: number, color: string): string =>
  `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w + 2.4}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;

/** Letrero «?» ámbar de permiso (entra con muelle, oscila). */
const badge = (x: number, y: number): string =>
  `<g class="o-wait"><g class="enter"><g class="sway"><path transform="translate(${x} ${y})" d="M0 0h22a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H11l-6 7-1-7H0a3 3 0 0 1-3-3V3a3 3 0 0 1 3-3z" fill="#ffc65c" stroke="${INK}" stroke-width="1.5"/><text x="${x + 11}" y="${y + 17}" text-anchor="middle" font-family="Archivo, sans-serif" font-size="17" font-weight="800" fill="#0c1220">?</text></g></g></g>`;

/** Tres «z» de reposo. */
const zzz = (x: number, y: number): string =>
  `<g class="o-idle" font-family="Archivo, sans-serif" font-weight="800" fill="#2b4a8c" stroke="#e8ecf3" stroke-width=".8" paint-order="stroke"><text class="z z1" x="${x}" y="${y}" font-size="9">z</text><text class="z z2" x="${x + 7}" y="${y - 8}" font-size="12">z</text><text class="z z3" x="${x + 14}" y="${y - 17}" font-size="15">Z</text></g>`;

/** Bocanada de humo de error. */
const smoke = (x: number, y: number): string =>
  `<g class="o-err"><circle class="sm sm1" cx="${x}" cy="${y}" r="5" fill="#59627c"/><circle class="sm sm2" cx="${x + 9}" cy="${y - 3}" r="6.5" fill="#6b7590"/><circle class="sm sm3" cx="${x + 3}" cy="${y - 7}" r="4" fill="#59627c"/></g>`;

/** Paquetes de trabajo que suben (estado trabajando). */
const packets = (x: number, y: number): string =>
  `<g class="o-run" stroke="${INK}" stroke-width=".9"><rect class="pk pk1" x="${x}" y="${y}" width="5" height="5" fill="#7fd8ff"/><rect class="pk pk2" x="${x + 11}" y="${y - 3}" width="4" height="4" fill="#7be89a"/><rect class="pk pk3" x="${x + 22}" y="${y + 2}" width="5" height="5" fill="#ffc65c"/></g>`;

/**
 * Envoltorio común: definiciones, sombra, anillo de detalle y capas hop > pose > body.
 *
 * @param defs degradados y recortes de la figura.
 * @param body dibujo de la figura.
 * @param shadow centro horizontal y semiancho de la sombra.
 * @returns el contenido del `<svg>` (sin la etiqueta raíz).
 */
function wrap(defs: string, body: string, shadow: readonly [number, number]): string {
  const [cx, rx] = shadow;
  return `<defs>${defs}</defs>
  <ellipse class="m-shadow" cx="${cx}" cy="114" rx="${rx}" ry="5" fill="#060b1c" opacity=".4"/>
  <g class="xl"><ellipse class="xl-ring" cx="${cx}" cy="114" rx="${rx + 12}" ry="8" fill="none" stroke="#2b4a8c" stroke-opacity=".5" stroke-width="1"/></g>
  <g class="m-hop"><g class="m-pose"><g class="m-body">${body}</g></g></g>`;
}

/** Cubo: estación isométrica con IndyCam, ventilas y bandeja de disquete. */
function cubo(id: string): string {
  const defs = `<linearGradient id="${id}t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eef2fb"/><stop offset=".55" stop-color="#b3c1e2"/><stop offset="1" stop-color="#8a9cc8"/></linearGradient>
  <linearGradient id="${id}l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a8fc6"/><stop offset="1" stop-color="#2f4478"/></linearGradient>
  <linearGradient id="${id}r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a60a4"/><stop offset="1" stop-color="#17254d"/></linearGradient>
  <radialGradient id="${id}c" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#6a789f"/><stop offset="1" stop-color="#0b1224"/></radialGradient>`;
  const vent = [6, 12, 18].map((y) => `<rect x="6" y="${y}" width="26" height="3" fill="${INK}"/><rect class="vent-glow" x="6" y="${y}" width="26" height="3" fill="#7fd8ff"/>`).join('');
  const body = `
    <g class="cable"><g class="cable-s">${tube('M98 90Q116 92 113 105Q111 114 101 112', 3.6, '#2a3868')}<rect x="95" y="109" width="9" height="6" rx="1" fill="#d3d9e3" stroke="${INK}" stroke-width="1"/></g></g>
    <path d="M60 12 104 34 60 56 16 34Z" fill="url(#${id}t)" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M16 34 60 56V106L16 84Z" fill="url(#${id}l)" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M60 56 104 34V84L60 106Z" fill="url(#${id}r)" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M60 17 96 35 60 53 24 35Z" fill="none" stroke="#fff" stroke-opacity=".45"/>
    <path d="M17.5 36V82" stroke="#fff" stroke-opacity=".5" stroke-width="1.2"/><path d="M61.5 58V103" stroke="#9fb2e6" stroke-opacity=".55" stroke-width="1.2"/>
    <ellipse cx="40" cy="26" rx="10" ry="3" transform="rotate(-26 40 26)" fill="#fff" opacity=".65"/>
    <g transform="translate(16 34) matrix(1 .5 0 1 0 0)"><rect x="3" y="4" width="38" height="42" rx="2" fill="${INK}" opacity=".2"/>
      ${face(id, { ex: [12, 32], ey: 20, r: 5.2, lid: '#6279b3', mouth: [22, 37, 6.5], par: 1.3, xc: '#ffb3bc' })}
      <path class="o-err" d="M27 2l-4 9 5 4-6 10 5 6" fill="none" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>
      <g class="xl" fill="#d3d9e3" stroke="${INK}" stroke-width=".6"><circle cx="3" cy="3" r="1.4"/><circle cx="41" cy="3" r="1.4"/><circle cx="3" cy="47" r="1.4"/><circle cx="41" cy="47" r="1.4"/></g></g>
    <g transform="translate(60 56) matrix(1 -.5 0 1 0 0)">${vent}
      <rect x="6" y="27" width="26" height="5" fill="${INK}"/><rect x="8" y="28.6" width="22" height="1.6" fill="#8a9cc8"/>
      <rect class="led" x="34" y="36" width="6" height="6" fill="#7be89a" stroke="${INK}"/>
      <g class="xl"><rect x="6" y="36" width="22" height="8" fill="#d3d9e3" stroke="${INK}" stroke-width=".8"/><text x="8" y="42.4" font-family="IBM Plex Mono, monospace" font-size="5.2" fill="${INK}">IRIX 6.5</text><circle cx="3" cy="3" r="1.4" fill="#d3d9e3" stroke="${INK}" stroke-width=".6"/><circle cx="41" cy="3" r="1.4" fill="#d3d9e3" stroke="${INK}" stroke-width=".6"/></g></g>
    <g class="cam"><g class="cam-s"><ellipse cx="60" cy="36" rx="9" ry="3.4" fill="#1a2342" stroke="${INK}" stroke-width="1.2"/><rect x="57" y="25" width="6" height="11" fill="#2a3868" stroke="${INK}" stroke-width="1.2"/>
      <circle cx="60" cy="22" r="8" fill="url(#${id}c)" stroke="${INK}" stroke-width="1.4"/><circle cx="60" cy="22" r="4.6" fill="#0b1224" stroke="#7fd8ff" stroke-opacity=".7" stroke-width=".9"/>
      <g class="gz" data-g="1.4"><circle cx="60" cy="22" r="2.3" fill="#7fd8ff"/><circle cx="59.2" cy="21.2" r=".8" fill="#fff"/></g><path d="M54 17q3-3 8-2.6" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.1" stroke-linecap="round"/></g></g>
    ${packets(48, 12)}${badge(92, 2)}${zzz(90, 24)}
    ${smoke(54, 14)}<g class="o-err"><path class="sp" d="M50 22l4-7-1 5 6-3-4 7z" fill="#ffc65c" stroke="${INK}" stroke-width=".6"/></g>`;
  return wrap(defs, body, [58, 38]);
}

/** Torre: workstation vertical con pantalla-cara, bandeja óptica que se expulsa y ventilador. */
function torre(id: string): string {
  const defs = `<linearGradient id="${id}f" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e6ebf6"/><stop offset=".55" stop-color="#b6c2db"/><stop offset="1" stop-color="#8d9bbd"/></linearGradient>
  <linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a6c9c"/><stop offset="1" stop-color="#26376a"/></linearGradient>
  <clipPath id="${id}sc"><rect x="37" y="19" width="36" height="32" rx="2"/></clipPath>`;
  const bl = [0, 1, 2].map((i) => `<rect class="bl bl${i}" x="${63 + i * 3.4}" y="82.6" width="2.4" height="3.6" fill="#7be89a"/>`).join('');
  const blades = [0, 90, 180, 270].map((a) => `<path transform="rotate(${a} 55 98)" d="M55 98V90.6Q61 90.6 60 98Z" fill="#3a4a7e" stroke="${INK}" stroke-width=".6"/>`).join('');
  const body = `
    <g class="cable"><g class="cable-s">${tube('M33 100Q14 98 17 110Q19 118 30 114', 3.6, '#2a3868')}<rect x="28" y="111" width="9" height="6" rx="1" fill="#d3d9e3" stroke="${INK}" stroke-width="1"/></g></g>
    <path d="M30 108H80L98 100V104L80 113H30Z" fill="#1a2342" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M78 12 96 4V100L78 108Z" fill="url(#${id}s)" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M32 12 50 4H96L78 12Z" fill="#eef2fb" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
    <rect x="32" y="12" width="46" height="96" fill="url(#${id}f)" stroke="${INK}" stroke-width="1.6"/>
    <path d="M34 14V106" stroke="#fff" stroke-opacity=".65" stroke-width="1.2"/>
    <path d="M82 30 92 26M82 38 92 34M82 46 92 42M82 54 92 50" stroke="${INK}" stroke-opacity=".55" stroke-width="1.1"/>
    <rect x="37" y="19" width="36" height="32" rx="2" fill="#0b1424" stroke="${INK}" stroke-width="1.2"/>
    <g clip-path="url(#${id}sc)">
      <g class="dim-g"><rect class="dim" x="37" y="19" width="36" height="32" fill="#0b1424"/></g>
      <g class="o-run"><rect class="sweep" x="37" y="19" width="36" height="3" fill="#7fd8ff" opacity=".4"/></g>
      <g class="o-err"><rect x="37" y="19" width="36" height="32" fill="#ff5a6b" opacity=".12"/><rect class="gl gl1" x="37" y="24" width="36" height="2.4" fill="#ff5a6b" opacity=".6"/><rect class="gl gl2" x="37" y="38" width="36" height="3.2" fill="#7fd8ff" opacity=".5"/><rect class="gl gl3" x="37" y="45" width="22" height="2" fill="#ffc65c" opacity=".6"/></g>
    </g>
    ${face(id, { ex: [47, 63], ey: 33, r: 4.8, lid: '#0b1424', mouth: [55, 45, 5], mc: '#7fd8ff', brow: '#7fd8ff', xc: '#ff8a97', par: 1.2 })}
    <path d="M37 19H73" stroke="#fff" stroke-opacity=".18"/>
    <text class="xl" x="55" y="54.6" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="4" fill="${INK}" fill-opacity=".7">IRIX 6.5 · R10000</text>
    <rect x="37" y="56" width="36" height="10" fill="#8c99b8" stroke="${INK}" stroke-width="1"/><rect x="40" y="59.6" width="30" height="1.6" fill="${INK}"/>
    <g class="tray-j"><g class="tray"><rect x="39" y="59" width="32" height="5" fill="#dfe6f4" stroke="${INK}" stroke-width="1"/>
      <g class="disk"><ellipse cx="55" cy="58.6" rx="11" ry="3.2" fill="#cfe9ff" stroke="${INK}" stroke-width="1"/><ellipse cx="55" cy="58.6" rx="2.4" ry="1" fill="#0b1424"/><text x="55" y="56.4" text-anchor="middle" font-family="Archivo, sans-serif" font-size="9" font-weight="800" fill="#2b4a8c" stroke="#fff" stroke-width=".6" paint-order="stroke">?</text></g></g></g>
    <rect x="37" y="70" width="36" height="8" fill="#a3afca" stroke="${INK}" stroke-width="1"/><rect x="41" y="73" width="20" height="2" fill="${INK}"/><rect x="66" y="72.4" width="4" height="3.2" fill="#d3d9e3" stroke="${INK}" stroke-width=".6"/>
    <rect x="37" y="80" width="36" height="8" fill="#a3afca" stroke="${INK}" stroke-width="1"/><rect x="40" y="83.4" width="16" height="1.8" fill="${INK}"/><g class="bls">${bl}</g>
    <circle cx="55" cy="98" r="9" fill="#101a33" stroke="${INK}" stroke-width="1.2"/><g class="fan">${blades}</g><circle cx="55" cy="98" r="2" fill="#d3d9e3" stroke="${INK}" stroke-width=".6"/><circle cx="55" cy="98" r="9" fill="none" stroke="#9fb2e6" stroke-opacity=".5" stroke-width=".8"/>
    <circle cx="41" cy="103.6" r="2.6" fill="#d3d9e3" stroke="${INK}" stroke-width="1"/><circle class="led" cx="69" cy="103.6" r="2.3" fill="#7be89a" stroke="${INK}" stroke-width="1"/>
    <g class="xl" fill="#d3d9e3" stroke="${INK}" stroke-width=".6"><circle cx="35" cy="16" r="1.3"/><circle cx="75" cy="16" r="1.3"/><circle cx="35" cy="104" r="1.3"/><circle cx="75" cy="104" r="1.3"/></g>
    ${packets(52, 4)}${badge(92, 0)}${zzz(92, 22)}${smoke(60, 2)}
    <g class="o-err"><path class="sp" d="M26 108l4-7-1 5 6-3-4 7z" fill="#ffc65c" stroke="${INK}" stroke-width=".6"/></g>`;
  return wrap(defs, body, [62, 38]);
}

/** Demonio: daemon de plástico con cuernos, cola articulada, tridente y zapatillas. */
function demonio(id: string): string {
  const defs = `<radialGradient id="${id}b" cx=".34" cy=".28" r=".9"><stop offset="0" stop-color="#eef2fb"/><stop offset=".45" stop-color="#a3b3da"/><stop offset="1" stop-color="#34487f"/></radialGradient>
  <radialGradient id="${id}h" cx=".3" cy=".25" r=".9"><stop offset="0" stop-color="#ff8a97"/><stop offset=".5" stop-color="#c0303c"/><stop offset="1" stop-color="#5a0f18"/></radialGradient>`;
  const shoe = (x: number): string =>
    `<path d="M${x - 11} 114v-4q0-6 8-6h9q6 0 6 6v4Z" fill="url(#${id}h)" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/><rect x="${x - 12}" y="112" width="25" height="3.6" rx="1.6" fill="#f4f7fc" stroke="${INK}" stroke-width="1"/><path d="M${x - 1} 105l3 2M${x + 2} 104l3 2" stroke="#fff" stroke-width="1"/>`;
  const star = (cls: string, fill: string): string =>
    `<path class="stx ${cls}" d="M0-5 1.4-1.4 5 0 1.4 1.4 0 5-1.4 1.4-5 0-1.4-1.4Z" fill="${fill}" stroke="${INK}" stroke-width=".7"/>`;
  const body = `
    <g class="tail"><g class="tail-s">${tube('M82 94Q100 98 104 82', 4.6, '#c0303c')}<g class="tail2">${tube('M104 82Q104 68 113 64', 4.2, '#c0303c')}<path d="M107 56 120 62 110 71Z" fill="#c0303c" stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"/></g></g></g>
    <g class="leg-a"><rect x="44" y="98" width="10" height="10" fill="#8fa0cc" stroke="${INK}" stroke-width="1.2"/>${shoe(49)}</g>
    <g class="leg-b"><rect x="66" y="98" width="10" height="10" fill="#8fa0cc" stroke="${INK}" stroke-width="1.2"/>${shoe(71)}</g>
    <ellipse cx="60" cy="86" rx="24" ry="22" fill="url(#${id}b)" stroke="${INK}" stroke-width="1.6"/>
    <ellipse cx="60" cy="90" rx="15" ry="14" fill="#e3eafa" opacity=".75"/>
    <rect x="52" y="83" width="16" height="12" fill="#0e1626" stroke="${INK}" stroke-width="1"/><path d="M54.4 86.2l3.4 2.4-3.4 2.4" fill="none" stroke="#7be89a" stroke-width="1.2"/><rect class="led" x="59" y="90.4" width="6" height="1.8" fill="#7be89a"/>
    <g class="horn-a"><path d="M40 30Q34 12 24 6Q42 6 54 24Z" fill="url(#${id}h)" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/></g>
    <g class="horn-b"><path d="M80 30Q86 12 96 6Q78 6 66 24Z" fill="url(#${id}h)" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/></g>
    <path d="M31 46 17 38 33 33Z" fill="#a3b3da" stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"/><path d="M89 46 103 38 87 33Z" fill="#a3b3da" stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"/>
    <ellipse cx="60" cy="46" rx="30" ry="26" fill="url(#${id}b)" stroke="${INK}" stroke-width="1.6"/>
    <ellipse cx="44" cy="30" rx="9" ry="3.4" transform="rotate(-30 44 30)" fill="#fff" opacity=".7"/>
    <g class="arm-r"><g class="arm-r-s">${tube('M80 74Q92 80 98 88', 6.4, '#8fa0cc')}<circle cx="99" cy="90" r="5" fill="#a3b3da" stroke="${INK}" stroke-width="1.3"/></g></g>
    <circle class="gem led" cx="60" cy="24" r="2.6" fill="#7be89a" stroke="${INK}" stroke-width="1"/>
    <g class="xl" fill="#ff8a97" opacity=".28"><ellipse cx="40" cy="56" rx="5" ry="3"/><ellipse cx="80" cy="56" rx="5" ry="3"/></g>
    ${face(id, { ex: [48, 72], ey: 45, r: 6.2, lid: '#9db0dc', mouth: [60, 60, 9], par: 2, xc: '#8a1f2b', tongue: true })}
    <g class="fork"><g class="fork-s"><path d="M22 28V114" stroke="${INK}" stroke-width="4.6" stroke-linecap="round"/><path d="M22 28V114" stroke="#d3d9e3" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M13 18v13h18V18M22 12v19" fill="none" stroke="${INK}" stroke-width="4.4" stroke-linecap="square"/><path d="M13 18v13h18V18M22 12v19" fill="none" stroke="#f4f7fc" stroke-width="2" stroke-linecap="square"/>
      <path class="xl" d="M13 31h18" stroke="#c0303c" stroke-width="3"/>
      ${tube('M40 76Q28 86 22 80', 6.4, '#8fa0cc')}<circle cx="22" cy="80" r="5" fill="#a3b3da" stroke="${INK}" stroke-width="1.3"/></g></g>
    ${packets(15, 10)}${badge(94, 4)}${zzz(86, 20)}
    <g class="o-run"><path class="tick t1" d="M4 62h10M0 72h12M6 82h8" stroke="#2b4a8c" stroke-width="1.6" stroke-linecap="round"/><path class="sw" d="M90 34q-4 6 0 8t4-4Z" fill="#7fd8ff" stroke="${INK}" stroke-width=".9"/></g>
    <g class="o-err"><g class="orbit">${star('s1', '#ffc65c')}${star('s2', '#7fd8ff')}${star('s3', '#ff8a97')}</g></g>
    ${smoke(88, 24)}`;
  return wrap(defs, body, [58, 36]);
}

const MAKE: Readonly<Record<Figure, (id: string) => string>> = { cubo, torre, demonio };

/**
 * Contenido SVG de una figura (para `{@html}` dentro de un `<svg viewBox="0 0 120 120">`).
 *
 * @param figure figura del catálogo.
 * @param id prefijo único de la instancia para degradados y recortes (solo `[a-z0-9]`).
 * @returns el marcado de la figura.
 */
export function figureMarkup(figure: Figure, id: string): string {
  return MAKE[figure](id);
}
