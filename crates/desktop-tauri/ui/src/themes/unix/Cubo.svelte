<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
</script>

<svelte:options namespace="svg" />

<!-- Cubo: el cubo isométrico de SGI con cara en el lado izquierdo. Corre con bloques en órbita; espera flotando con «?». -->
<ellipse data-part="shadow" cx="50" cy="95" rx="27" ry="3.6" fill="var(--u-line)" />

<g data-part="figure">
  <g data-part="aura" fill="none" stroke="var(--u-gold)" stroke-width="2" stroke-dasharray="5 4">
    <path data-part="glow" d="M50 14 90 37V77L50 100 10 77V37Z" />
  </g>
  <g data-part="cube" stroke="var(--u-line)" stroke-width="2" stroke-linejoin="round">
    <path data-part="left" d="M20 39 50 56V92L20 75Z" fill="var(--u-left)" />
    <path data-part="right" d="M50 56 80 39V75L50 92Z" fill="var(--u-right)" />
    <path data-part="top" d="M50 22 80 39 50 56 20 39Z" fill="var(--u-top)" />
  </g>
  <g data-part="vents" fill="var(--u-line)" opacity="0.7">
    <path data-part="vent" d="M56 66 74 56V59L56 69Z" />
    <path data-part="vent" d="M56 72 74 62V65L56 75Z" />
    <path data-part="led" d="M72 68 74 67V70L72 71Z" fill="var(--u-gold)" opacity="1" />
  </g>
  <g data-part="face" fill="var(--u-line)">
    <g data-part="eyes">
      <path d="M26 55.4 31 58.2V66.2L26 63.4Z" />
      <path d="M37 61.6 42 64.4V72.4L37 69.6Z" />
    </g>
    <g data-part="eyes-closed" fill="none" stroke="var(--u-line)" stroke-width="2.2" stroke-linecap="square">
      <path d="M26 60 31 63M37 66.5 42 69.5" />
    </g>
    <g data-part="eyes-x" fill="none" stroke="var(--u-err)" stroke-width="2.2" stroke-linecap="square">
      <path d="M26 56 31 66M31 56 26 66M37 62.5 42 72.5M42 62.5 37 72.5" />
    </g>
    <path data-part="mouth-flat" d="M28 71.5 40 78.3V81.3L28 74.5Z" />
    <path data-part="mouth-smile" d="M28 71 33 76.5 37 78.5 41 77" fill="none" stroke="var(--u-line)" stroke-width="2.4" stroke-linecap="square" stroke-linejoin="miter" />
    <path data-part="mouth-frown" d="M28 79 33 77 37 77 41 82" fill="none" stroke="var(--u-line)" stroke-width="2.4" stroke-linecap="square" stroke-linejoin="miter" />
  </g>
</g>

<g data-part="blks" stroke="var(--u-line)" stroke-width="1.2" stroke-linejoin="round">
  <g data-part="blk">
    <g transform="translate(88 30)">
      <path d="M-4.3 -2.5 0 0V5L-4.3 2.5Z" fill="var(--u-left)" />
      <path d="M0 0 4.3 -2.5V2.5L0 5Z" fill="var(--u-right)" />
      <path d="M0 -5 4.3 -2.5 0 0 -4.3 -2.5Z" fill="var(--u-top)" />
    </g>
  </g>
  <g data-part="blk">
    <g transform="translate(11 60)">
      <path d="M-4.3 -2.5 0 0V5L-4.3 2.5Z" fill="var(--u-left)" />
      <path d="M0 0 4.3 -2.5V2.5L0 5Z" fill="var(--u-right)" />
      <path d="M0 -5 4.3 -2.5 0 0 -4.3 -2.5Z" fill="var(--u-top)" />
    </g>
  </g>
  <g data-part="blk">
    <g transform="translate(88 84)">
      <path d="M-4.3 -2.5 0 0V5L-4.3 2.5Z" fill="var(--u-left)" />
      <path d="M0 0 4.3 -2.5V2.5L0 5Z" fill="var(--u-right)" />
      <path d="M0 -5 4.3 -2.5 0 0 -4.3 -2.5Z" fill="var(--u-top)" />
    </g>
  </g>
</g>

<g data-part="glints" stroke="var(--u-line)" stroke-width="0.9" stroke-linejoin="round">
  <path data-part="glint" d="M14 18 15.6 21.4 19 23 15.6 24.6 14 28 12.4 24.6 9 23 12.4 21.4Z" fill="var(--u-top)" />
  <path data-part="glint" d="M88 54 89.6 57.4 93 59 89.6 60.6 88 64 86.4 60.6 83 59 86.4 57.4Z" fill="var(--u-gold)" />
</g>

<g data-part="mark-waiting" fill="none" stroke-linecap="square" stroke-linejoin="miter">
  <path d="M70 12Q70 4 77 4Q85 4 85 10Q85 14 78 17V21M78 26V27" stroke="var(--u-line)" stroke-width="6.4" />
  <path d="M70 12Q70 4 77 4Q85 4 85 10Q85 14 78 17V21M78 26V27" stroke="var(--u-warn)" stroke-width="3" />
</g>
<g data-part="mark-error" fill="none" stroke-linecap="square">
  <path d="M26 20 38 32M38 20 26 32" stroke="var(--u-line)" stroke-width="6.4" />
  <path d="M26 20 38 32M38 20 26 32" stroke="var(--u-err)" stroke-width="3" />
  <path d="M52 40 47 50 55 55 49 68" stroke="var(--u-err)" stroke-width="2.2" stroke-linejoin="miter" />
</g>
