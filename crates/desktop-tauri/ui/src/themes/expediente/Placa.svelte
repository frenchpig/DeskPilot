<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
</script>

<svelte:options namespace="svg" />

<!-- Placa: placa de policía con un ojo que no duerme. Escudriña al trabajar, duda al esperar y se agrieta ante el error. -->
<ellipse data-part="shadow" cx="50" cy="95" rx="20" ry="3" fill="var(--m-ink)" opacity="0.35" />

<circle data-part="ring" cx="50" cy="52" r="34" fill="none" stroke="var(--m-ochre)" stroke-width="1.6" />

<g data-part="badge">
  <path data-part="rim" d="M50 8 L84 19 V52 Q84 78 50 92 Q16 78 16 52 V19 Z" fill="var(--m-ochre)" stroke="var(--m-ink)" stroke-width="1.6" stroke-linejoin="round" />
  <path data-part="plate" d="M50 14 L78 23 V51 Q78 72 50 85 Q22 72 22 51 V23 Z" fill="var(--m-night)" stroke="var(--m-ochre-deep)" stroke-width="1.2" stroke-linejoin="round" />
  <path data-part="star" d="M50 20.5 L51.9 24.4 L56.2 25 L53.1 28 L53.8 32.2 L50 30.2 L46.2 32.2 L46.9 28 L43.8 25 L48.1 24.4 Z" fill="var(--m-ochre)" />
  <circle data-part="rivet" cx="28.5" cy="28" r="1.4" fill="var(--m-ochre-deep)" />
  <circle data-part="rivet" cx="71.5" cy="28" r="1.4" fill="var(--m-ochre-deep)" />

  <g data-part="eye">
    <path data-part="sclera" d="M28 52 Q50 32 72 52 Q50 72 28 52 Z" fill="var(--m-paper)" stroke="var(--m-ink)" stroke-width="1.3" stroke-linejoin="round" />
    <g data-part="iris-g">
      <circle data-part="iris" cx="50" cy="52" r="9.5" fill="var(--m-teal)" stroke="var(--m-ink)" stroke-width="0.8" />
      <circle data-part="pupil" cx="50" cy="52" r="4.8" fill="var(--m-ink)" />
      <circle data-part="glint" cx="53" cy="49" r="1.9" fill="var(--m-paper)" />
    </g>
    <path data-part="lid" d="M28 52 Q50 32 72 52 Q50 72 28 52 Z" fill="var(--m-night-lid)" stroke="var(--m-ink)" stroke-width="1.3" stroke-linejoin="round" />
    <path data-part="brow" d="M33 41 Q50 30 67 41" stroke="var(--m-paper)" stroke-width="1.8" stroke-linecap="round" fill="none" />
    <path data-part="x" d="M45 47 L55 57 M55 47 L45 57" stroke="var(--m-red-ink)" stroke-width="2.4" stroke-linecap="round" fill="none" />
  </g>

  <path data-part="ticks" d="M42 75.5 h3 M48.5 75.5 h3 M55 75.5 h3" stroke="var(--m-ochre)" stroke-width="1.6" stroke-linecap="round" fill="none" />
  <path data-part="shine" d="M25 26 L38 22 L28 62 L22 56 Z" fill="var(--m-gloss)" />
  <path data-part="crack" d="M63 15 L55.5 37 L64 47 L53 68 L59 85" stroke="var(--m-ink)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" fill="none" />
</g>

<g data-part="query" stroke="var(--m-ochre)" stroke-width="2" stroke-linecap="round" fill="none">
  <path d="M87.2 12.5 Q87.2 7 92 7 Q96.8 7 96.8 11.2 Q96.8 14.2 92 16.2 V18.6" />
  <circle cx="92" cy="23" r="0.9" fill="var(--m-ochre)" />
</g>

<path data-part="mark-ok" d="M91 6 l1.6 4.4 4.4 1.6 -4.4 1.6 -1.6 4.4 -1.6 -4.4 -4.4 -1.6 4.4 -1.6 z M8 14 l1 2.8 2.8 1 -2.8 1 -1 2.8 -1 -2.8 -2.8 -1 2.8 -1 z" fill="var(--m-ochre)" />
