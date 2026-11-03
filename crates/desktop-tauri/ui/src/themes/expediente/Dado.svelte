<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
</script>

<svelte:options namespace="svg" />

<!-- Dado: un dado de habilidad con cara. Rueda al trabajar, espera con la duda encima y cae de lado si el check falla. -->
<ellipse data-part="shadow" cx="50" cy="89" rx="26" ry="4" fill="var(--m-ink)" opacity="0.35" />

<g data-part="roll">
  <rect data-part="halo" x="14" y="14" width="72" height="72" rx="17" fill="none" stroke="var(--m-ochre)" stroke-width="2" />
  <g data-part="die">
    <rect data-part="body" x="22" y="20" width="56" height="56" rx="11" fill="var(--m-paper)" stroke="var(--m-ink)" stroke-width="1.6" />
    <path data-part="shade" d="M22.8 63 H77.2 V65 Q77.2 75.2 67 75.2 H33 Q22.8 75.2 22.8 65 Z" fill="var(--m-paper-shade)" opacity="0.55" />
    <path data-part="gloss" d="M28.5 31 Q28.5 25.5 34 25.5 H47" stroke="var(--m-gloss)" stroke-width="1.6" stroke-linecap="round" fill="none" />

    <g data-part="eyes">
      <g data-part="eye-l">
        <circle cx="38" cy="40" r="6.2" fill="var(--m-ink)" />
        <circle data-part="glint" cx="39.9" cy="38" r="1.9" fill="var(--m-paper)" />
        <circle data-part="lid" cx="38" cy="40" r="6.9" fill="var(--m-paper)" />
      </g>
      <g data-part="eye-r">
        <circle cx="62" cy="40" r="6.2" fill="var(--m-ink)" />
        <circle data-part="glint" cx="63.9" cy="38" r="1.9" fill="var(--m-paper)" />
        <circle data-part="lid" cx="62" cy="40" r="6.9" fill="var(--m-paper)" />
      </g>
    </g>
    <path data-part="eyes-closed" d="M32 41 Q38 45.5 44 41 M56 41 Q62 45.5 68 41" stroke="var(--m-ink)" stroke-width="1.7" stroke-linecap="round" fill="none" />
    <path data-part="eyes-x" d="M33.5 35.5 L42.5 44.5 M42.5 35.5 L33.5 44.5 M57.5 35.5 L66.5 44.5 M66.5 35.5 L57.5 44.5" stroke="var(--m-red-ink)" stroke-width="2.2" stroke-linecap="round" fill="none" />
    <path data-part="mouth-flat" d="M42.5 58 H57.5" stroke="var(--m-ink)" stroke-width="2" stroke-linecap="round" fill="none" />
    <path data-part="mouth-smile" d="M41 56 Q50 65 59 56" stroke="var(--m-ink)" stroke-width="2" stroke-linecap="round" fill="none" />
    <path data-part="mouth-frown" d="M41.5 62 Q50 53.5 58.5 62" stroke="var(--m-ink)" stroke-width="2" stroke-linecap="round" fill="none" />
    <circle data-part="pip-l" cx="33" cy="68" r="2.4" fill="var(--m-ink)" />
    <circle data-part="pip-r" cx="67" cy="68" r="2.4" fill="var(--m-ink)" />
    <path data-part="crack" d="M70 21 L62.5 36 L69.5 43 L60 58 L65 66" stroke="var(--m-ink)" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" fill="none" />
  </g>
</g>

<g data-part="thought" fill="var(--m-paper)" stroke="var(--m-ink)" stroke-width="0.9">
  <circle data-part="thought-1" cx="79" cy="19" r="2.2" />
  <circle data-part="thought-2" cx="85" cy="13" r="3" />
  <circle data-part="thought-3" cx="91" cy="6.5" r="3.8" />
</g>

<path data-part="mark-ok" d="M84 20 l1.6 4.4 4.4 1.6 -4.4 1.6 -1.6 4.4 -1.6 -4.4 -4.4 -1.6 4.4 -1.6 z M14 30 l1 2.8 2.8 1 -2.8 1 -1 2.8 -1 -2.8 -2.8 -1 2.8 -1 z" fill="var(--m-ochre)" />
