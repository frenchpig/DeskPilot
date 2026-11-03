<script lang="ts">
  import Face from './Face.svelte';

  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
</script>

<svelte:options namespace="svg" />

<!-- Gota: una esfera de mercurio. Los degradados se simulan con capas planas suavizadas por CSS (`soft`). -->
<ellipse data-part="shadow" cx="50" cy="91" rx="25" ry="4.5" fill="var(--m-shadow)" />
<g data-part="halo" fill="none" stroke="var(--m-rim)" stroke-width="1.4">
  <ellipse cx="50" cy="88" rx="30" ry="6" opacity="0.55" />
  <ellipse cx="50" cy="88" rx="38" ry="8" opacity="0.28" />
</g>
<g data-part="crumbs" fill="var(--m-mid)">
  <circle data-part="crumb-1" cx="24" cy="86" r="2.6" />
  <circle data-part="crumb-2" cx="70" cy="88" r="2" />
  <circle data-part="crumb-3" cx="80" cy="84" r="3" />
</g>
<g data-part="figure">
  <g data-part="buds" fill="var(--m-mid)">
    <circle data-part="bud-1" cx="87" cy="55" r="4.6" />
    <circle data-part="bud-2" cx="12" cy="62" r="3.6" />
    <circle data-part="bud-3" cx="78" cy="22" r="3" />
    <circle data-part="bud-4" cx="20" cy="26" r="3.2" />
    <circle data-part="bud-5" cx="90" cy="76" r="2.6" />
  </g>
  <g data-part="drop">
    <circle data-part="body" cx="50" cy="50" r="31" fill="var(--m-lo)" />
    <g data-part="soft">
      <circle data-part="mid" cx="48" cy="47" r="25" fill="var(--m-mid)" />
      <path data-part="sky" d="M21 50A29 29 0 0 1 79 50Q65 57 50 52T21 50Z" fill="var(--m-hi)" />
      <path data-part="floor" d="M30 73Q50 84 70 73Q50 79 30 73Z" fill="var(--m-rim)" />
    </g>
    <g data-part="swirl" fill="none">
      <circle cx="50" cy="50" r="22" stroke="var(--m-glint)" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="26 22 10 22" opacity="0.5" />
    </g>
    <Face />
    <g data-part="glint-g" fill="none">
      <path data-part="glint" d="M29 36Q34 28 44 25" stroke="var(--m-glint)" stroke-width="3.4" stroke-linecap="round" />
      <ellipse data-part="spec" cx="33.5" cy="40" rx="1.9" ry="1.5" fill="var(--m-glint)" />
    </g>
    <path data-part="spark" d="M67 31l2.2 5.8 5.8 2.2-5.8 2.2-2.2 5.8-2.2-5.8-5.8-2.2 5.8-2.2z" fill="var(--m-glint)" />
    <g data-part="cracks" stroke-linecap="round" stroke-linejoin="round" fill="none">
      <g data-part="crack-a" stroke="var(--m-ink)" stroke-width="1.9"><path d="M63 21.5L56 35L61 43L50 54L55 65L46 79.5" /></g>
      <g data-part="crack-b" stroke="var(--m-ink)" stroke-width="1.5"><path d="M61 43L72 47L78 56M50 54L38 58L30 69M55 65L64 71" /></g>
      <g data-part="crack-lit" stroke="var(--m-crack-lit)" stroke-width="0.8" opacity="0.7"><path d="M64.5 22.6L57.6 36L62.6 44L51.6 55L56.6 66L47.6 80.5" /></g>
    </g>
  </g>
  <circle data-part="check-bg" cx="79" cy="21" r="10" fill="var(--m-ok)" />
</g>
<path data-part="mark-ok" d="M73.5 21.5l4 4 7.5-8.5" fill="none" stroke="var(--m-ok-ink)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
