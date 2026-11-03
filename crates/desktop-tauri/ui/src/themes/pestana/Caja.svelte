<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
</script>

<svelte:options namespace="svg" />

<!-- Caja: el equipo de sobremesa, ancho y bajo, con dos columnas de LED que miden la carga y dos ojos redondos. -->
<ellipse data-part="shadow" cx="50" cy="90" rx="42" ry="3" fill="var(--m-ink)" opacity="0.22" />
<g data-part="figure">
  <rect data-part="foot" x="12" y="78" width="16" height="6" fill="var(--m-shade)" stroke="var(--m-ink)" />
  <rect data-part="foot" x="72" y="78" width="16" height="6" fill="var(--m-shade)" stroke="var(--m-ink)" />
  <rect data-part="frame" x="4.5" y="30.5" width="91" height="49" rx="2" fill="var(--m-face)" stroke="var(--m-ink)" />
  <path data-part="bevel" d="M6 78V32H94" stroke="var(--m-hi)" stroke-width="1.2" fill="none" />
  <path data-part="bevel" d="M6.5 78.5H94.5V32.5" stroke="var(--m-shade)" stroke-width="1.2" fill="none" />
  <g data-part="tab">
    <rect data-part="tab-body" x="5" y="31" width="90" height="9" fill="var(--m-tab)" stroke="var(--m-ink)" />
    <path data-part="tab-shine" d="M6.5 32.5H93" stroke="var(--m-tab-hi)" stroke-width="1.2" fill="none" />
    <rect data-part="tab-box" x="9" y="33" width="5" height="5" fill="var(--m-tab-box)" stroke="var(--m-ink)" stroke-width="0.8" />
    <path data-part="tab-lines" d="M17 34H34M17 37H34" stroke="var(--m-tab-line)" stroke-width="1" />
  </g>

  <g data-part="eyes">
    <g data-part="eye-l">
      <circle cx="26" cy="56" r="9.5" fill="var(--m-screen)" stroke="var(--m-ink)" stroke-width="1.2" />
      <circle data-part="pupil" cx="26.6" cy="56.6" r="4" fill="var(--m-ink)" />
      <circle data-part="glint" cx="28" cy="55" r="1.3" fill="var(--m-screen)" />
      <circle data-part="lid" cx="26" cy="56" r="10.2" fill="var(--m-face)" />
    </g>
    <g data-part="eye-r">
      <circle cx="52" cy="56" r="9.5" fill="var(--m-screen)" stroke="var(--m-ink)" stroke-width="1.2" />
      <circle data-part="pupil" cx="52.6" cy="56.6" r="4" fill="var(--m-ink)" />
      <circle data-part="glint" cx="54" cy="55" r="1.3" fill="var(--m-screen)" />
      <circle data-part="lid" cx="52" cy="56" r="10.2" fill="var(--m-face)" />
    </g>
  </g>
  <path data-part="eyes-closed" d="M19 57Q26 61 33 57M45 57Q52 61 59 57" stroke="var(--m-ink)" stroke-width="1.8" stroke-linecap="round" fill="none" />
  <path data-part="eyes-x" d="M21.5 51.5L30.5 60.5M30.5 51.5L21.5 60.5M47.5 51.5L56.5 60.5M56.5 51.5L47.5 60.5" stroke="var(--m-red)" stroke-width="2.2" stroke-linecap="round" fill="none" />
  <rect data-part="slot" x="22" y="70" width="34" height="3.4" rx="0.8" fill="var(--m-ink)" />

  <g data-part="leds" fill="var(--m-led)">
    <rect data-part="led" x="70" y="46" width="9" height="3.4" />
    <rect data-part="led" x="70" y="52" width="9" height="3.4" />
    <rect data-part="led" x="70" y="58" width="9" height="3.4" />
    <rect data-part="led" x="70" y="64" width="9" height="3.4" />
    <rect data-part="led" x="70" y="70" width="9" height="3.4" />
    <rect data-part="led" x="82" y="46" width="9" height="3.4" />
    <rect data-part="led" x="82" y="52" width="9" height="3.4" />
    <rect data-part="led" x="82" y="58" width="9" height="3.4" />
    <rect data-part="led" x="82" y="64" width="9" height="3.4" />
    <rect data-part="led" x="82" y="70" width="9" height="3.4" />
  </g>
</g>
