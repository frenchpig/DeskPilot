<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
  import { dither } from './pixels.ts';

  /** Trama del cuerpo: 12x11 casillas de 4 unidades. */
  const DITHER = dither(26, 20, 12, 11);
</script>

<svelte:options namespace="svg" />

<!-- Bicho: el cursor-bug del depurador, un insecto de píxeles con antenas y seis patas. El color de la figura (currentColor) lo pone el estado. -->
<g data-part="figure">
  <g data-part="antennae">
    <rect x="36" y="8" width="4" height="12" fill="currentColor" /><rect x="32" y="4" width="4" height="4" fill="currentColor" />
    <rect x="60" y="8" width="4" height="12" fill="currentColor" /><rect x="64" y="4" width="4" height="4" fill="currentColor" />
  </g>
  <g data-part="leg-a">
    <rect x="12" y="28" width="14" height="4" fill="currentColor" /><rect x="12" y="32" width="4" height="4" fill="currentColor" />
    <rect x="74" y="40" width="14" height="4" fill="currentColor" /><rect x="84" y="44" width="4" height="4" fill="currentColor" />
    <rect x="12" y="52" width="14" height="4" fill="currentColor" /><rect x="12" y="56" width="4" height="4" fill="currentColor" />
  </g>
  <g data-part="leg-b">
    <rect x="74" y="28" width="14" height="4" fill="currentColor" /><rect x="84" y="32" width="4" height="4" fill="currentColor" />
    <rect x="12" y="40" width="14" height="4" fill="currentColor" /><rect x="12" y="44" width="4" height="4" fill="currentColor" />
    <rect x="74" y="52" width="14" height="4" fill="currentColor" /><rect x="84" y="56" width="4" height="4" fill="currentColor" />
  </g>
  <g data-part="body">
    <rect x="26" y="20" width="48" height="44" fill="currentColor" />
    <path data-part="dither" d={DITHER} fill="var(--tb-ink)" opacity="0.22" />
  </g>
  <g data-part="eyes"><rect x="34" y="28" width="10" height="12" fill="var(--tb-ink)" /><rect x="56" y="28" width="10" height="12" fill="var(--tb-ink)" /></g>
  <g data-part="pupils"><rect x="38" y="32" width="4" height="4" fill="#fff" /><rect x="60" y="32" width="4" height="4" fill="#fff" /></g>
  <g data-part="eyes-closed" fill="var(--tb-ink)"><rect x="34" y="34" width="10" height="3" /><rect x="56" y="34" width="10" height="3" /></g>
  <g data-part="eye-happy" fill="var(--tb-ink)">
    <rect x="34" y="34" width="4" height="4" /><rect x="38" y="30" width="4" height="4" /><rect x="42" y="34" width="4" height="4" />
    <rect x="56" y="34" width="4" height="4" /><rect x="60" y="30" width="4" height="4" /><rect x="64" y="34" width="4" height="4" />
  </g>
  <g data-part="eye-x" fill="var(--tb-ink)">
    <rect x="34" y="28" width="4" height="4" /><rect x="42" y="28" width="4" height="4" /><rect x="38" y="32" width="4" height="4" /><rect x="34" y="36" width="4" height="4" /><rect x="42" y="36" width="4" height="4" />
    <rect x="56" y="28" width="4" height="4" /><rect x="64" y="28" width="4" height="4" /><rect x="60" y="32" width="4" height="4" /><rect x="56" y="36" width="4" height="4" /><rect x="64" y="36" width="4" height="4" />
  </g>
  <g data-part="mouth"><rect x="42" y="50" width="16" height="4" fill="var(--tb-ink)" /></g>
  <g data-part="mouth-smile" fill="var(--tb-ink)"><rect x="40" y="46" width="4" height="4" /><rect x="44" y="50" width="12" height="4" /><rect x="56" y="46" width="4" height="4" /></g>
  <g data-part="mouth-error" fill="var(--tb-ink)"><rect x="40" y="54" width="4" height="4" /><rect x="44" y="50" width="12" height="4" /><rect x="56" y="54" width="4" height="4" /></g>
</g>

<!-- Marcas de estado, con su sombra dura de un carácter. -->
<g data-part="mark-run">
  <rect x="26" y="80" width="48" height="10" fill="none" stroke="currentColor" stroke-width="2" />
  <g data-part="mark-run-fill"><rect x="30" y="83" width="40" height="4" fill="currentColor" /></g>
</g>
<g data-part="mark-waiting">
  <rect x="66" y="3" width="34" height="26" fill="var(--tb-black)" /><rect x="62" y="0" width="34" height="26" fill="var(--tb-gray)" /><rect x="62" y="0" width="34" height="5" fill="var(--tb-blue)" />
  <rect x="67" y="9" width="24" height="2" fill="var(--tb-black)" /><rect x="67" y="13" width="16" height="2" fill="var(--tb-black)" /><rect x="73" y="18" width="12" height="5" fill="var(--tb-green)" />
</g>
<g data-part="mark-ok">
  <rect x="68" y="3" width="30" height="24" fill="var(--tb-black)" /><rect x="64" y="0" width="30" height="24" fill="var(--tb-green)" />
  <g fill="#fff"><rect x="70" y="10" width="4" height="4" /><rect x="74" y="14" width="4" height="4" /><rect x="78" y="10" width="4" height="4" /><rect x="82" y="6" width="4" height="4" /><rect x="86" y="2" width="4" height="4" /></g>
</g>
<g data-part="mark-error">
  <rect x="3" y="3" width="96" height="12" fill="var(--tb-black)" /><rect x="0" y="0" width="96" height="12" fill="var(--tb-red)" />
  <g fill="#fff"><rect x="6" y="4" width="4" height="4" /><rect x="12" y="4" width="4" height="4" /><rect x="18" y="4" width="4" height="4" /><rect x="30" y="4" width="40" height="4" /></g>
</g>
