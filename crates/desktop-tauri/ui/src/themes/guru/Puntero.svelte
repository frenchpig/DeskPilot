<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
</script>

<svelte:options namespace="svg" />

<!-- Puntero: la flecha del Workbench con cara. Se agita al trabajar, se duerme con las Zz de «ocupado» y cae tachada en el error. -->
<ellipse data-part="shadow" cx="48" cy="92" rx="22" ry="3.4" fill="var(--g-black)" />

<g data-part="pointer">
  <circle data-part="glow" cx="46" cy="48" r="46" fill="none" stroke="var(--g-orange)" stroke-width="2.6" stroke-dasharray="6 5" />
  <path data-part="arrow" d="M22 6V78L38 63 50 90 62 85 50 58H72Z" fill="var(--g-orange)" stroke="var(--g-black)" stroke-width="3.4" stroke-linejoin="miter" />
  <path data-part="shine" d="M27 17V66L35 58" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="square" stroke-linejoin="miter" />
  <g data-part="eyes" fill="var(--g-black)">
    <circle cx="35" cy="38" r="3.6" /><circle cx="47" cy="45" r="3.6" />
    <circle data-part="glint-eye" cx="36.2" cy="36.8" r="1.2" fill="#fff" />
    <circle data-part="glint-eye" cx="48.2" cy="43.8" r="1.2" fill="#fff" />
  </g>
  <path data-part="eyes-closed" d="M31 38Q35 42 39 38M43 45Q47 49 51 45" fill="none" stroke="var(--g-black)" stroke-width="2.2" stroke-linecap="square" />
  <path data-part="eyes-x" d="M31.5 34.5L38.5 41.5M38.5 34.5L31.5 41.5M43.5 41.5L50.5 48.5M50.5 41.5L43.5 48.5" fill="none" stroke="var(--g-red)" stroke-width="2.4" stroke-linecap="square" />
  <path data-part="mouth-flat" d="M33 52L41 56" fill="none" stroke="var(--g-black)" stroke-width="2.2" stroke-linecap="square" />
  <path data-part="mouth-smile" d="M32 50Q38 58 45 55" fill="none" stroke="var(--g-black)" stroke-width="2.2" stroke-linecap="square" />
  <path data-part="mouth-frown" d="M32 57Q38 50 45 54" fill="none" stroke="var(--g-black)" stroke-width="2.2" stroke-linecap="square" />
</g>

<g data-part="glints" stroke="var(--g-black)" stroke-width="0.9" stroke-linejoin="round">
  <path data-part="glint" d="M14 20 15.6 23.4 19 25 15.6 26.6 14 30 12.4 26.6 9 25 12.4 23.4Z" fill="#fff" />
  <path data-part="glint" d="M84 40 85.6 43.4 89 45 85.6 46.6 84 50 82.4 46.6 79 45 82.4 43.4Z" fill="var(--g-orange)" />
  <path data-part="glint" d="M78 72 79.6 75.4 83 77 79.6 78.6 78 82 76.4 78.6 73 77 76.4 75.4Z" fill="#fff" />
</g>
<g data-part="mark-waiting" fill="none" stroke="var(--g-orange)" stroke-width="2.6" stroke-linecap="square" stroke-linejoin="miter">
  <path data-part="z" d="M71 26H77L71 33H77" />
  <path data-part="z" d="M78 15H86L78 24H86" />
  <path data-part="z" d="M87 3H97L87 14H97" />
</g>
<g data-part="mark-error">
  <rect x="3" y="30" width="94" height="40" fill="var(--g-black)" />
  <path data-part="guru-border" d="M5.5 32.5H94.5V67.5H5.5Z" fill="none" stroke="var(--g-red)" stroke-width="3" />
  <g fill="var(--g-red)"><rect x="12" y="41" width="76" height="4.5" /><rect x="12" y="53" width="52" height="4.5" /></g>
</g>
