<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
</script>

<svelte:options namespace="svg" />

<!-- Torre: una columna del navegador FSN sobre su losa. Crece al trabajar, se corona de ámbar al esperar y se parte en tres al fallar. -->
<g data-part="pad" stroke="var(--u-line)" stroke-width="1.6" stroke-linejoin="round">
  <path d="M16 80 50 92V97L16 85Z" fill="var(--u-pad-l)" />
  <path d="M50 92 84 80V85L50 97Z" fill="var(--u-pad-r)" />
  <path d="M50 68 84 80 50 92 16 80Z" fill="var(--u-pad-t)" />
</g>
<g data-part="wire" fill="none" stroke="var(--u-top)" stroke-width="1.4" stroke-linecap="square">
  <path d="M84 80 94 84" />
</g>

<g data-part="tower" stroke="var(--u-line)" stroke-width="1.8" stroke-linejoin="round">
  <g data-part="seg" data-seg="1">
    <path d="M38 64 50 70V86L38 80Z" fill="var(--u-left)" />
    <path d="M50 70 62 64V80L50 86Z" fill="var(--u-right)" />
  </g>
  <g data-part="seg" data-seg="2">
    <path d="M38 48 50 54V70L38 64Z" fill="var(--u-left)" />
    <path d="M50 54 62 48V64L50 70Z" fill="var(--u-right)" />
    <g data-part="face" fill="var(--u-line)" stroke="none">
      <g data-part="eyes">
        <path d="M41 53.5 44 55V59.5L41 58Z" />
        <path d="M45 55.5 48 57V61.5L45 60Z" />
      </g>
      <g data-part="eyes-closed" fill="none" stroke="var(--u-line)" stroke-width="1.6" stroke-linecap="square">
        <path d="M41 57 44 58.5M45 59 48 60.5" />
      </g>
      <g data-part="eyes-x" fill="none" stroke="var(--u-err)" stroke-width="1.6" stroke-linecap="square">
        <path d="M41 54 44 59M44 54 41 59M45 56 48 61M48 56 45 61" />
      </g>
      <path data-part="mouth-flat" d="M42 61 47 63.5V65L42 62.5Z" />
      <path data-part="mouth-smile" d="M42 61 44 63.5 47 64" fill="none" stroke="var(--u-line)" stroke-width="1.8" stroke-linecap="square" />
      <path data-part="mouth-frown" d="M42 65 44 62.5 47 63" fill="none" stroke="var(--u-line)" stroke-width="1.8" stroke-linecap="square" />
    </g>
  </g>
  <g data-part="seg" data-seg="3">
    <path d="M38 32 50 38V54L38 48Z" fill="var(--u-left)" />
    <path d="M50 38 62 32V48L50 54Z" fill="var(--u-right)" />
    <path data-part="cap" d="M50 26 62 32 50 38 38 32Z" fill="var(--u-top)" />
    <path data-part="windows" d="M42 41 46 43M42 45 46 47M54 43 58 41M54 47 58 45" fill="none" stroke="var(--u-top)" stroke-width="1.2" />
  </g>
</g>

<g data-part="glints" stroke="var(--u-line)" stroke-width="0.9" stroke-linejoin="round">
  <path data-part="glint" d="M24 30 25.6 33.4 29 35 25.6 36.6 24 40 22.4 36.6 19 35 22.4 33.4Z" fill="var(--u-top)" />
  <path data-part="glint" d="M80 44 81.6 47.4 85 49 81.6 50.6 80 54 78.4 50.6 75 49 78.4 47.4Z" fill="var(--u-gold)" />
</g>

<g data-part="mark-waiting" fill="none" stroke-linecap="square" stroke-linejoin="miter">
  <path d="M68 12Q68 4 75 4Q83 4 83 10Q83 14 76 17V21M76 26V27" stroke="var(--u-line)" stroke-width="6.4" />
  <path d="M68 12Q68 4 75 4Q83 4 83 10Q83 14 76 17V21M76 26V27" stroke="var(--u-warn)" stroke-width="3" />
</g>
<g data-part="mark-error" fill="none" stroke-linecap="square">
  <path d="M20 18 32 30M32 18 20 30" stroke="var(--u-line)" stroke-width="6.4" />
  <path d="M20 18 32 30M32 18 20 30" stroke="var(--u-err)" stroke-width="3" />
</g>
