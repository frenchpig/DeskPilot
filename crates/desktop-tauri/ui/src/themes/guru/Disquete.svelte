<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
</script>

<svelte:options namespace="svg" />

<!-- Disquete: un 3,5" con cara en la etiqueta. La ventanilla se desliza al leer, el LED parpadea ocupado y espera expulsado. -->
<ellipse data-part="shadow" cx="50" cy="91" rx="30" ry="3.8" fill="var(--g-black)" />

<g data-part="disk">
  <circle data-part="glow" cx="50" cy="49" r="46" fill="none" stroke="var(--g-orange)" stroke-width="2.6" stroke-dasharray="6 5" />
  <path data-part="body" d="M13 12H76L88 24V86H13Z" fill="var(--g-black)" stroke="#fff" stroke-width="3" stroke-linejoin="miter" />
  <g data-part="shutter-g">
    <rect data-part="shutter" x="30" y="12" width="38" height="24" fill="#fff" stroke="var(--g-black)" stroke-width="1.6" />
    <rect data-part="slot" x="53" y="16.5" width="9" height="15" fill="var(--g-black)" />
  </g>
  <g data-part="label">
    <rect x="21" y="46" width="58" height="36" fill="#fff" />
    <rect data-part="label-bar" x="21" y="46" width="58" height="8" fill="var(--g-orange)" />
    <g data-part="eyes" fill="var(--g-black)">
      <circle cx="38" cy="65" r="4" /><circle cx="62" cy="65" r="4" />
      <circle data-part="glint-eye" cx="39.4" cy="63.6" r="1.3" fill="#fff" />
      <circle data-part="glint-eye" cx="63.4" cy="63.6" r="1.3" fill="#fff" />
    </g>
    <path data-part="eyes-closed" d="M33 65Q38 69 43 65M57 65Q62 69 67 65" fill="none" stroke="var(--g-black)" stroke-width="2.2" stroke-linecap="square" />
    <path data-part="eyes-x" d="M34 61L42 69M42 61L34 69M58 61L66 69M66 61L58 69" fill="none" stroke="var(--g-red)" stroke-width="2.4" stroke-linecap="square" />
    <path data-part="mouth-flat" d="M44 75H56" fill="none" stroke="var(--g-black)" stroke-width="2.2" stroke-linecap="square" />
    <path data-part="mouth-smile" d="M42 73Q50 80 58 73" fill="none" stroke="var(--g-black)" stroke-width="2.2" stroke-linecap="square" />
    <path data-part="mouth-frown" d="M42 78Q50 71 58 78" fill="none" stroke="var(--g-black)" stroke-width="2.2" stroke-linecap="square" />
  </g>
  <rect data-part="led" x="18" y="40" width="8" height="5" fill="var(--g-orange)" />
  <path data-part="notch" d="M82 40H86V43H82Z" fill="#fff" />
</g>

<g data-part="glints" stroke="var(--g-black)" stroke-width="0.9" stroke-linejoin="round">
  <path data-part="glint" d="M16 16 17.6 19.4 21 21 17.6 22.6 16 26 14.4 22.6 11 21 14.4 19.4Z" fill="#fff" />
  <path data-part="glint" d="M90 38 91.6 41.4 95 43 91.6 44.6 90 48 88.4 44.6 85 43 88.4 41.4Z" fill="var(--g-orange)" />
  <path data-part="glint" d="M84 66 85.6 69.4 89 71 85.6 72.6 84 76 82.4 72.6 79 71 82.4 69.4Z" fill="#fff" />
</g>
<g data-part="mark-waiting" fill="none" stroke="var(--g-orange)" stroke-width="2.8" stroke-linecap="square" stroke-linejoin="miter">
  <path data-part="q" d="M80 10Q80 3 87 3Q94 3 94 9Q94 13 88 16V20M88 25V27" />
</g>
<g data-part="mark-error">
  <rect x="3" y="34" width="94" height="40" fill="var(--g-black)" />
  <path data-part="guru-border" d="M5.5 36.5H94.5V71.5H5.5Z" fill="none" stroke="var(--g-red)" stroke-width="3" />
  <g fill="var(--g-red)"><rect x="12" y="45" width="76" height="4.5" /><rect x="12" y="57" width="52" height="4.5" /></g>
</g>
