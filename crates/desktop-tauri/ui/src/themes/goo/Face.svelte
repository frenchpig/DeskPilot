<script lang="ts">
  /** Fragmento SVG sin estado: la cara común de las tres figuras (ojos y bocas por estado); la figura la traslada a su sitio. */
</script>

<svelte:options namespace="svg" />

<!-- Cara centrada en (50, 58). `mascot.css` muestra el juego de ojos y boca que toca según `data-state`. -->
<g data-part="eyes" fill="var(--m-ink)">
  <g data-part="eye-l"><ellipse cx="41" cy="55" rx="3.4" ry="4.6" /><circle data-part="glint-eye" cx="42.2" cy="53.2" r="1.3" fill="var(--m-glint)" /></g>
  <g data-part="eye-r"><ellipse cx="59" cy="55" rx="3.4" ry="4.6" /><circle data-part="glint-eye" cx="60.2" cy="53.2" r="1.3" fill="var(--m-glint)" /></g>
</g>
<g data-part="eyes-happy" fill="none" stroke="var(--m-ink)" stroke-width="2.6" stroke-linecap="round">
  <path d="M37 56q4-6 8 0" /><path d="M55 56q4-6 8 0" />
</g>
<g data-part="eyes-x" fill="none" stroke="var(--m-ink)" stroke-width="2.6" stroke-linecap="round">
  <path d="M37.5 51.5l7 7M44.5 51.5l-7 7" /><path d="M55.5 51.5l7 7M62.5 51.5l-7 7" />
</g>
<g data-part="eyes-closed" fill="none" stroke="var(--m-ink)" stroke-width="2.4" stroke-linecap="round">
  <path d="M37 56h8" /><path d="M55 56h8" />
</g>
<g data-part="mouths" fill="none" stroke="var(--m-ink)" stroke-width="2.2" stroke-linecap="round">
  <path data-part="mouth-idle" d="M45 65q5 3 10 0" />
  <path data-part="mouth-ok" d="M42 63q8 9 16 0" />
  <ellipse data-part="mouth-wait" cx="50" cy="64.5" rx="2.4" ry="2.9" />
  <path data-part="mouth-err" d="M43 68q3.5-4 7 0t7 0" />
</g>
