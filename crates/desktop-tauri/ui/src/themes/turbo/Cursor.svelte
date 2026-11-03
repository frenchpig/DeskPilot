<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
  import { dither, glyph, QUESTION } from './pixels.ts';

  /** Trama del bloque: 8x17 casillas de 4 unidades. */
  const DITHER = dither(34, 14, 8, 17);
  const MARK = glyph(QUESTION, 72, 10, 3);
  const SHADE = glyph(QUESTION, 74, 12, 3);
</script>

<svelte:options namespace="svg" />

<!-- Cursor: el bloque del editor de texto, alto y estrecho, con el subrayado de la línea y el texto que escribe a su paso. -->
<g data-part="text" fill="currentColor">
  <rect data-part="line" x="6" y="34" width="22" height="4" /><rect data-part="line" x="6" y="46" width="14" height="4" /><rect data-part="line" x="6" y="58" width="20" height="4" />
</g>
<rect data-part="base" x="24" y="86" width="52" height="4" fill="currentColor" />
<g data-part="block">
  <rect x="34" y="14" width="32" height="68" fill="currentColor" />
  <path data-part="dither" d={DITHER} fill="var(--tb-ink)" opacity="0.22" />
  <g data-part="eyes"><rect x="39" y="28" width="8" height="12" fill="var(--tb-ink)" /><rect x="53" y="28" width="8" height="12" fill="var(--tb-ink)" /></g>
  <g data-part="pupils"><rect x="42" y="32" width="4" height="4" fill="#fff" /><rect x="56" y="32" width="4" height="4" fill="#fff" /></g>
  <g data-part="eyes-closed" fill="var(--tb-ink)"><rect x="39" y="35" width="8" height="3" /><rect x="53" y="35" width="8" height="3" /></g>
  <g data-part="eye-happy" fill="var(--tb-ink)">
    <rect x="38" y="35" width="3" height="3" /><rect x="41" y="31" width="4" height="4" /><rect x="45" y="35" width="3" height="3" />
    <rect x="52" y="35" width="3" height="3" /><rect x="55" y="31" width="4" height="4" /><rect x="59" y="35" width="3" height="3" />
  </g>
  <g data-part="eye-x" fill="var(--tb-ink)">
    <rect x="38" y="28" width="3" height="3" /><rect x="45" y="28" width="3" height="3" /><rect x="41" y="31" width="4" height="4" /><rect x="38" y="35" width="3" height="3" /><rect x="45" y="35" width="3" height="3" />
    <rect x="52" y="28" width="3" height="3" /><rect x="59" y="28" width="3" height="3" /><rect x="55" y="31" width="4" height="4" /><rect x="52" y="35" width="3" height="3" /><rect x="59" y="35" width="3" height="3" />
  </g>
  <g data-part="mouth"><rect x="42" y="52" width="16" height="4" fill="var(--tb-ink)" /></g>
  <g data-part="mouth-smile" fill="var(--tb-ink)"><rect x="40" y="48" width="4" height="4" /><rect x="44" y="52" width="12" height="4" /><rect x="56" y="48" width="4" height="4" /></g>
  <g data-part="mouth-error" fill="var(--tb-ink)"><rect x="40" y="56" width="4" height="4" /><rect x="44" y="52" width="12" height="4" /><rect x="56" y="56" width="4" height="4" /></g>
</g>

<g data-part="mark-waiting"><path d={SHADE} fill="var(--tb-black)" /><path d={MARK} fill="var(--tb-yellow)" /></g>
<g data-part="mark-ok">
  <rect x="72" y="4" width="26" height="22" fill="var(--tb-black)" /><rect x="68" y="0" width="26" height="22" fill="var(--tb-green)" />
  <g fill="#fff"><rect x="72" y="9" width="4" height="4" /><rect x="76" y="13" width="4" height="4" /><rect x="80" y="9" width="4" height="4" /><rect x="84" y="5" width="4" height="4" /><rect x="88" y="1" width="4" height="4" /></g>
</g>
<g data-part="mark-error">
  <rect x="3" y="3" width="96" height="12" fill="var(--tb-black)" /><rect x="0" y="0" width="96" height="12" fill="var(--tb-red)" />
  <g fill="#fff"><rect x="6" y="4" width="4" height="4" /><rect x="12" y="4" width="4" height="4" /><rect x="18" y="4" width="4" height="4" /><rect x="30" y="4" width="40" height="4" /></g>
</g>
