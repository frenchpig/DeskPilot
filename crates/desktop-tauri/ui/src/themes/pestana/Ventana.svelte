<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
</script>

<svelte:options namespace="svg" />

<!-- Ventana: la de Be con su pestaña amarilla. Las letras «Be» son los ojos; los LED de abajo marcan el ritmo de los hilos. -->
<ellipse data-part="shadow" cx="52" cy="95.5" rx="38" ry="2.6" fill="var(--m-ink)" opacity="0.22" />
<g data-part="figure">
  <g data-part="window">
    <rect data-part="frame" x="8.5" y="28.5" width="83" height="62" fill="var(--m-face)" stroke="var(--m-ink)" />
    <path data-part="bevel" d="M10 89V30H90" stroke="var(--m-hi)" stroke-width="1.2" />
    <path data-part="bevel" d="M10.5 89.5H90.5V30.5" stroke="var(--m-shade)" stroke-width="1.2" />
    <rect data-part="screen" x="14.5" y="34.5" width="71" height="41" fill="var(--m-screen)" stroke="var(--m-bezel)" />
    <g data-part="letters" stroke="var(--m-letter)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none">
      <path data-part="letter-b" d="M27 41V69M27 41H37C43 41 46 44 46 48.5C46 53 43 55.5 37 55.5H27M37 55.5C44 55.5 48 58 48 62.5C48 67 44 69 37 69H27" />
      <path data-part="letter-e" d="M54 56H78C78 47 73 41 66 41C59 41 54 47 54 56C54 64 59 70 66 70C71 70 75 67.5 77 63.5" />
    </g>
    <g data-part="pupils" fill="var(--m-letter-ink)">
      <circle data-part="pupil-l" cx="37" cy="48.2" r="2.7" />
      <circle data-part="pupil-r" cx="66" cy="48.6" r="2.7" />
    </g>
    <path data-part="crosses" d="M34.6 45.8L39.4 50.6M39.4 45.8L34.6 50.6M63.6 46.2L68.4 51M68.4 46.2L63.6 51" stroke="var(--m-red)" stroke-width="2.2" stroke-linecap="round" fill="none" />
    <g data-part="leds" fill="var(--m-led)">
      <rect data-part="led" x="15" y="78" width="4" height="9" rx="0.6" />
      <rect data-part="led" x="21" y="78" width="4" height="9" rx="0.6" />
      <rect data-part="led" x="27" y="78" width="4" height="9" rx="0.6" />
      <rect data-part="led" x="33" y="78" width="4" height="9" rx="0.6" />
      <rect data-part="led" x="39" y="78" width="4" height="9" rx="0.6" />
    </g>
  </g>
  <g data-part="tab">
    <path data-part="tab-body" d="M8.5 28.5V19.5Q8.5 13.5 14.5 13.5H47.5L57.5 28.5Z" fill="var(--m-tab)" stroke="var(--m-ink)" />
    <path data-part="tab-shine" d="M10 28V19.5Q10 15 14.5 15H46" stroke="var(--m-tab-hi)" stroke-width="1.2" fill="none" />
    <rect data-part="tab-box" x="13.5" y="18.5" width="7" height="7" fill="var(--m-tab-box)" stroke="var(--m-ink)" stroke-width="0.9" />
    <path data-part="tab-lines" d="M25 19.5H42M25 22.5H42M25 25.5H42" stroke="var(--m-tab-line)" stroke-width="1" />
  </g>
</g>
