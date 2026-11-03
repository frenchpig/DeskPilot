<svelte:options namespace="svg" />

<script lang="ts">
  /** Posiciones (en el plano de cada cara) de las 12 ventanas: 3 columnas por 4 filas. */
  const WINDOWS = Array.from({ length: 12 }, (_, i) => ({ u: 2.4 + (i % 3) * 5.4, v: 5 + Math.floor(i / 3) * 10.5 }));

  /**
   * Rascacielos isométrico en obras con su grúa. Las ventanas encendidas, la grúa, la bandera, el fuego y el humo se
   * muestran o mueven desde `mascot.css` según `data-state`. Fragmento SVG sin estado: lo monta `Mascot.svelte`.
   */
</script>

<ellipse data-part="shadow" cx="50" cy="90" rx="42" ry="8" fill="#000" />
<path data-part="lot" d="M6 82L50 99L94 82L50 66Z" fill="#78b86a" stroke="#4d8a44" stroke-width="1.6" stroke-linejoin="round" />
<path d="M16 82L50 95.4L84 82" stroke="#d6d2c4" stroke-width="2" fill="none" stroke-linejoin="round" />

<g data-part="tower">
  <path d="M32 78L50 86V36L32 28Z" fill="#a7b3c4" />
  <path d="M50 86L68 78V28L50 36Z" fill="#8793a8" />
  <path d="M32 28L50 20L68 28L50 36Z" fill="#cfd8e3" />
  <path d="M32 78L50 86L68 78M50 86V36M32 28V78M68 28V78" stroke="#1d1f27" stroke-width="1.4" stroke-linejoin="round" fill="none" />
  <path d="M32 28L50 20L68 28L50 36Z" stroke="#1d1f27" stroke-width="1.4" stroke-linejoin="round" fill="none" />

  <g transform="matrix(1 0.444 0 1 32 28)">
    {#each WINDOWS as w}<rect x={w.u} y={w.v} width="3.6" height="6.4" fill="#262830" />{/each}
    <g data-part="lit">
      {#each WINDOWS as w, i}<rect data-i={i} x={w.u} y={w.v} width="3.6" height="6.4" fill="#ffd23a" />{/each}
    </g>
  </g>
  <g transform="matrix(1 -0.444 0 1 50 36)">
    {#each WINDOWS as w}<rect x={w.u} y={w.v} width="3.6" height="6.4" fill="#1a1c22" />{/each}
    <g data-part="lit">
      {#each WINDOWS as w, i}<rect data-i={i + 12} x={w.u} y={w.v} width="3.6" height="6.4" fill="#ffc53a" />{/each}
    </g>
  </g>
  <rect data-part="door" x="6" y="42.4" width="6.4" height="7.6" fill="#5a381c" transform="matrix(1 -0.444 0 1 50 36)" />
</g>

<g data-part="crane">
  <path d="M47.4 30V8M52.6 30V8M47.4 26l5.2-4.6M47.4 18l5.2-4.6" stroke="#6b4e00" stroke-width="1.3" fill="none" stroke-linecap="round" />
  <g data-part="jib">
    <path d="M22 8H80" stroke="#6b4e00" stroke-width="3.8" stroke-linecap="round" />
    <path d="M22 8H80" stroke="#f2b705" stroke-width="2.2" stroke-linecap="round" />
    <rect x="21" y="6" width="7" height="7" fill="#565c68" stroke="#1d1f27" stroke-width="1" />
    <rect x="46" y="3" width="8" height="6" rx="1" fill="#f2b705" stroke="#6b4e00" stroke-width="1" />
    <g data-part="hook">
      <path d="M70 8V19" stroke="#1d1f27" stroke-width="1" />
      <rect x="65.6" y="19" width="8.8" height="5" fill="#d8352e" stroke="#1d1f27" stroke-width="1" />
    </g>
  </g>
  <g data-part="flag">
    <path d="M50 8V-1" stroke="#1d1f27" stroke-width="1.3" stroke-linecap="round" />
    <path d="M50 -1L66 3L50 7Z" fill="#ffc53a" stroke="#1d1f27" stroke-width="1" stroke-linejoin="round" />
  </g>
</g>

<g data-part="fire">
  <g data-part="flame-main" transform="translate(7 17) scale(0.8)">
    <path d="M60 50c-7-2-9-9-4-15 1 3 3 4 4 3-1-5 1-9 4-13 0 5 3 7 4 11 2-2 2-4 1-6 5 4 6 11 1 16-3 3-7 4-10 4z" fill="#ff7a1a" />
    <path d="M60 49c-3-1-4-5-2-8 1 2 2 2 3 1 0-3 1-5 3-6 0 3 2 4 2 6 1-1 1-2 1-3 2 3 2 6-1 9-2 1-4 2-6 0z" fill="#ffd23a" />
  </g>
  <g data-part="flame-side" transform="translate(-14 -8)">
    <path d="M50 70c-4-1-5-5-2-9 1 2 2 2 2 1 0-2 1-4 2-5 0 3 2 4 2 6 1-1 1-1 1-2 2 3 2 6-1 8-1 1-3 1-4 1z" fill="#ff7a1a" />
  </g>
  <g data-part="flame-side2" transform="translate(4 -4)">
    <path d="M68 72c-3-1-4-4-2-7 1 1 2 2 2 0 0-1 1-3 2-4 0 3 1 3 2 5 1-1 1-1 1-2 1 3 1 5-1 6-1 2-3 3-4 2z" fill="#ffa21a" />
  </g>
</g>
<g data-part="smoke" fill="#6e717a">
  <circle data-part="smoke-a" cx="52" cy="14" r="5" opacity="0.75" />
  <circle data-part="smoke-b" cx="58" cy="5" r="4" opacity="0.6" />
  <circle data-part="smoke-c" cx="50" cy="-3" r="3" opacity="0.45" />
</g>

<g data-part="glints" stroke="#1d1f27" stroke-width="0.9" stroke-linejoin="round">
  <path data-part="glint" d="M16 44 17.6 47.4 21 49 17.6 50.6 16 54 14.4 50.6 11 49 14.4 47.4Z" fill="#ffd23a" />
  <path data-part="glint" d="M86 38 87.6 41.4 91 43 87.6 44.6 86 48 84.4 44.6 81 43 84.4 41.4Z" fill="#fff" />
  <path data-part="glint" d="M82 62 83.2 64.8 86 66 83.2 67.2 82 70 80.8 67.2 78 66 80.8 64.8Z" fill="#e23a4a" />
</g>
