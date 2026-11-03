<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
  import { glyph, QUESTION } from './pixels.ts';

  const MARK = glyph(QUESTION, 78, 4, 3);
  const SHADE = glyph(QUESTION, 80, 6, 3);
</script>

<svelte:options namespace="svg" />

<!-- Diálogo: una ventana de Turbo Vision con cara. La barra de título (currentColor) cambia de color con el estado; el botón verde es la boca. -->
<rect data-part="shadow" x="13" y="33" width="80" height="50" fill="var(--tb-black)" />
<g data-part="figure">
  <rect data-part="window" x="9" y="29" width="80" height="50" fill="var(--tb-gray)" />
  <rect data-part="frame" x="11" y="31" width="76" height="46" fill="none" stroke="var(--tb-white)" stroke-width="2" />
  <rect data-part="title" x="13" y="33" width="72" height="8" fill="currentColor" />
  <g data-part="title-marks" fill="var(--tb-white)">
    <rect x="16" y="35" width="4" height="4" /><rect x="34" y="36" width="30" height="2" /><rect x="76" y="35" width="6" height="4" />
  </g>

  <g data-part="eyes"><rect x="30" y="45" width="8" height="10" fill="var(--tb-ink)" /><rect x="60" y="45" width="8" height="10" fill="var(--tb-ink)" /></g>
  <g data-part="pupils"><rect x="33" y="48" width="3" height="3" fill="#fff" /><rect x="63" y="48" width="3" height="3" fill="#fff" /></g>
  <g data-part="eyes-closed" fill="var(--tb-ink)"><rect x="30" y="51" width="8" height="2" /><rect x="60" y="51" width="8" height="2" /></g>
  <g data-part="eye-happy" fill="var(--tb-ink)">
    <rect x="29" y="51" width="3" height="3" /><rect x="32" y="48" width="4" height="3" /><rect x="36" y="51" width="3" height="3" />
    <rect x="59" y="51" width="3" height="3" /><rect x="62" y="48" width="4" height="3" /><rect x="66" y="51" width="3" height="3" />
  </g>
  <g data-part="eye-x" fill="var(--tb-ink)">
    <rect x="29" y="45" width="3" height="3" /><rect x="36" y="45" width="3" height="3" /><rect x="32" y="48" width="4" height="4" /><rect x="29" y="52" width="3" height="3" /><rect x="36" y="52" width="3" height="3" />
    <rect x="59" y="45" width="3" height="3" /><rect x="66" y="45" width="3" height="3" /><rect x="62" y="48" width="4" height="4" /><rect x="59" y="52" width="3" height="3" /><rect x="66" y="52" width="3" height="3" />
  </g>

  <!-- Boca: el botón verde del diálogo; al trabajar es la barra de progreso. -->
  <g data-part="mouth">
    <rect x="36" y="62" width="28" height="9" fill="var(--tb-black)" /><rect x="34" y="60" width="28" height="9" fill="var(--tb-green)" />
    <rect x="40" y="63" width="20" height="3" fill="var(--tb-black)" />
  </g>
  <g data-part="mouth-focus"><rect x="31" y="57" width="35" height="15" fill="none" stroke="var(--tb-yellow)" stroke-width="2" /></g>
  <g data-part="mouth-smile" fill="var(--tb-ink)"><rect x="36" y="60" width="4" height="4" /><rect x="40" y="64" width="20" height="4" /><rect x="60" y="60" width="4" height="4" /></g>
  <g data-part="mouth-error" fill="var(--tb-ink)"><rect x="36" y="66" width="4" height="4" /><rect x="40" y="62" width="20" height="4" /><rect x="60" y="66" width="4" height="4" /></g>
  <g data-part="mark-run">
    <rect x="25" y="60" width="48" height="10" fill="var(--tb-navy)" stroke="var(--tb-black)" stroke-width="1.5" />
    <g data-part="mark-run-fill"><rect x="27" y="62" width="44" height="6" fill="currentColor" /></g>
  </g>
</g>

<g data-part="mark-waiting"><path d={SHADE} fill="var(--tb-black)" /><path d={MARK} fill="var(--tb-yellow)" /></g>
<g data-part="mark-ok">
  <rect x="68" y="3" width="30" height="24" fill="var(--tb-black)" /><rect x="64" y="0" width="30" height="24" fill="var(--tb-green)" />
  <g fill="#fff"><rect x="70" y="10" width="4" height="4" /><rect x="74" y="14" width="4" height="4" /><rect x="78" y="10" width="4" height="4" /><rect x="82" y="6" width="4" height="4" /><rect x="86" y="2" width="4" height="4" /></g>
</g>
<g data-part="mark-error" transform="translate(0 8)">
  <rect x="3" y="3" width="96" height="12" fill="var(--tb-black)" /><rect x="0" y="0" width="96" height="12" fill="var(--tb-red)" />
  <g fill="#fff"><rect x="6" y="4" width="4" height="4" /><rect x="12" y="4" width="4" height="4" /><rect x="18" y="4" width="4" height="4" /><rect x="30" y="4" width="40" height="4" /></g>
</g>
