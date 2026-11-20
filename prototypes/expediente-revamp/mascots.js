/* Mascotas de Expediente en SVG inline: Dado, Corbata y Placa. El humor (`data-mood`) lo anima expediente.css solo con transform y opacity. */

const SHAPES = {
  dado: `<svg viewBox="0 0 64 64" aria-hidden="true"><ellipse class="m-shadow" cx="32" cy="58" rx="19" ry="3.5"/>
    <g class="m-body"><rect x="10" y="10" width="44" height="44" rx="9" class="m-paper"/>
      <g class="m-eyes"><circle cx="24" cy="29" r="4.4" class="m-fill-ink"/><circle cx="40" cy="29" r="4.4" class="m-fill-ink"/></g>
      <path class="m-mouth m-smile" d="M23 41q9 6 18 0"/><path class="m-mouth m-flat" d="M24 43h16"/>
      <path class="m-crack" d="M35 10l-5 13 6 7-6 12 3 12"/></g>
    <g class="m-think"><circle cx="52" cy="8" r="2" class="m-fill-ochre"/><circle cx="57" cy="3" r="1.4" class="m-fill-ochre"/></g></svg>`,
  corbata: `<svg viewBox="0 0 64 64" aria-hidden="true"><ellipse class="m-shadow" cx="32" cy="59" rx="18" ry="3.2"/>
    <g class="m-body"><path class="m-paper" d="M12 56V30l20-9 20 9v26z"/><path class="m-collar" d="M20 22l12 14 12-14"/>
      <path class="m-tie" d="M28 34h8l3 20-7 4-7-4z"/>
      <g class="m-eyes"><circle cx="30" cy="44" r="1.7" class="m-fill-paper"/><circle cx="34" cy="44" r="1.7" class="m-fill-paper"/></g>
      <path class="m-mouth m-flat" d="M30 49h4"/><path class="m-crack" d="M33 35l-3 7 4 5-2 8"/></g>
    <g class="m-smoke"><path class="m-ember" d="M44 28l9-2"/><circle cx="55" cy="22" r="2.2"/><circle cx="58" cy="15" r="1.8"/><circle cx="55" cy="8" r="1.4"/></g></svg>`,
  placa: `<svg viewBox="0 0 64 64" aria-hidden="true"><ellipse class="m-shadow" cx="32" cy="59" rx="17" ry="3"/>
    <g class="m-body"><path class="m-badge" d="M32 5l22 7v18c0 14-9 23-22 29C19 53 10 44 10 30V12z"/>
      <ellipse cx="32" cy="30" rx="13" ry="9" class="m-fill-paper m-stroke"/>
      <g class="m-eyes"><circle cx="32" cy="30" r="6.6" class="m-iris"/><circle cx="32" cy="30" r="2.8" class="m-fill-ink"/></g>
      <path class="m-lid" d="M19 30q13-12 26 0z"/><path class="m-crack" d="M40 14l-5 10 6 6-5 8"/></g>
    <g class="m-think"><circle cx="52" cy="10" r="2" class="m-fill-ochre"/></g></svg>`,
};

export const KINDS = ['dado', 'corbata', 'placa'];
export const KIND_LABEL = { dado: 'Dado', corbata: 'Corbata', placa: 'Placa' };

/**
 * Pinta la mascota `kind` en `host` (solo vuelve a inyectar el SVG si cambió el tipo) y fija el humor.
 * @param {HTMLElement} host Contenedor con clase `mascot`.
 * @param {string} kind `dado` | `corbata` | `placa`.
 * @param {string} mood `running` | `waiting` | `idle` | `error`.
 */
export function setMascot(host, kind, mood) {
  if (host.dataset.kind !== kind) { host.innerHTML = SHAPES[kind] ?? SHAPES.dado; host.dataset.kind = kind; }
  host.dataset.mood = mood;
}
