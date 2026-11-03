<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
</script>

<svelte:options namespace="svg" />

<!-- Pila: tres ventanas apiladas en escalera, una por hilo. La de delante es la activa y lleva la cara. -->
<ellipse data-part="shadow" cx="42" cy="94" rx="36" ry="2.8" fill="var(--m-ink)" opacity="0.22" />
<g data-part="figure">
  <g data-part="card-3">
    <path data-part="tab-lo" d="M34.5 16.5V11.5Q34.5 8.5 37.5 8.5H52L58 16.5Z" fill="var(--m-tab-lo)" stroke="var(--m-ink)" />
    <rect data-part="frame" x="34.5" y="16.5" width="57" height="42" fill="var(--m-face-dim)" stroke="var(--m-ink)" />
  </g>
  <g data-part="card-2">
    <path data-part="tab-idle" d="M21.5 28.5V23.5Q21.5 20.5 24.5 20.5H39L45 28.5Z" fill="var(--m-tab-idle)" stroke="var(--m-ink)" />
    <rect data-part="frame" x="21.5" y="28.5" width="61" height="46" fill="var(--m-face)" stroke="var(--m-ink)" />
    <path data-part="bevel" d="M23 73V30H81" stroke="var(--m-hi)" stroke-width="1.2" fill="none" />
  </g>
  <g data-part="card-1">
    <g data-part="tab">
      <path data-part="tab-body" d="M8.5 42.5V37.5Q8.5 34.5 11.5 34.5H26L32 42.5Z" fill="var(--m-tab)" stroke="var(--m-ink)" />
      <rect data-part="tab-box" x="12" y="37" width="4.5" height="4.5" fill="var(--m-tab-box)" stroke="var(--m-ink)" stroke-width="0.8" />
      <path data-part="tab-lines" d="M19 38H26M19 40.5H26" stroke="var(--m-tab-line)" stroke-width="1" />
    </g>
    <rect data-part="frame" x="8.5" y="42.5" width="61" height="45" fill="var(--m-face)" stroke="var(--m-ink)" />
    <path data-part="bevel" d="M10 86V44H68" stroke="var(--m-hi)" stroke-width="1.2" fill="none" />
    <path data-part="bevel" d="M10.5 86.5H68.5V44.5" stroke="var(--m-shade)" stroke-width="1.2" fill="none" />
    <rect data-part="screen" x="14.5" y="48.5" width="49" height="22" fill="var(--m-screen)" stroke="var(--m-bezel)" />
    <g data-part="eyes" fill="var(--m-letter-ink)">
      <g data-part="eye-l">
        <rect x="23" y="52" width="9" height="14" rx="4.5" />
        <circle data-part="glint" cx="26" cy="56" r="1.6" fill="var(--m-screen)" />
      </g>
      <g data-part="eye-r">
        <rect x="46" y="52" width="9" height="14" rx="4.5" />
        <circle data-part="glint" cx="49" cy="56" r="1.6" fill="var(--m-screen)" />
      </g>
    </g>
    <path data-part="eyes-closed" d="M22 60Q27.5 64 33 60M45 60Q50.5 64 56 60" stroke="var(--m-letter-ink)" stroke-width="1.8" stroke-linecap="round" fill="none" />
    <path data-part="eyes-x" d="M23 54L32 63M32 54L23 63M46 54L55 63M55 54L46 63" stroke="var(--m-red)" stroke-width="2.2" stroke-linecap="round" fill="none" />
    <g data-part="leds" fill="var(--m-led)">
      <rect data-part="led" x="15" y="75" width="4.5" height="9" rx="0.6" />
      <rect data-part="led" x="22" y="75" width="4.5" height="9" rx="0.6" />
      <rect data-part="led" x="29" y="75" width="4.5" height="9" rx="0.6" />
      <rect data-part="led" x="36" y="75" width="4.5" height="9" rx="0.6" />
      <rect data-part="led" x="43" y="75" width="4.5" height="9" rx="0.6" />
    </g>
  </g>
</g>
