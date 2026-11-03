<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
</script>

<svelte:options namespace="svg" />

<!-- Demonio: un daemon original con tridente (no es la mascota de BSD). Vigila al correr, se sienta con «?» al esperar y cae al fallar. -->
<ellipse data-part="shadow" cx="50" cy="93" rx="26" ry="3.6" fill="var(--u-line)" />

<g data-part="demon" stroke="var(--u-line)" stroke-width="2" stroke-linejoin="round">
  <g data-part="tail" fill="none" stroke-linecap="square">
    <path d="M62 82Q84 84 80 66" stroke="var(--u-line)" stroke-width="5" />
    <path d="M62 82Q84 84 80 66" stroke="var(--u-dem)" stroke-width="2.4" />
    <path d="M80 60 85 68 75 68Z" fill="var(--u-dem)" stroke-width="1.6" stroke-linejoin="miter" />
  </g>
  <path data-part="feet" d="M30 86H46V91H30ZM54 86H70V91H54Z" fill="var(--u-dem-dark)" />
  <path data-part="body" d="M34 58H66L71 87H29Z" fill="var(--u-dem)" />
  <path data-part="belly" d="M50 66Q60 70 60 78Q50 85 40 78Q40 70 50 66Z" fill="var(--u-dem-lite)" stroke-width="1.4" />
  <path data-part="horns" d="M33 34 29 12 45 30ZM67 34 71 12 55 30Z" fill="var(--u-gold)" />
  <path data-part="head" d="M36 28H64L72 36V54L64 62H36L28 54V36Z" fill="var(--u-dem)" />
  <g data-part="face" stroke="none">
    <g data-part="eyes">
      <circle cx="41" cy="45" r="5.4" fill="#fff" stroke="var(--u-line)" stroke-width="1.4" />
      <circle cx="59" cy="45" r="5.4" fill="#fff" stroke="var(--u-line)" stroke-width="1.4" />
      <g data-part="pupils" fill="var(--u-line)"><circle cx="42" cy="46" r="2.5" /><circle cx="60" cy="46" r="2.5" /></g>
    </g>
    <g data-part="eyes-closed" fill="none" stroke="var(--u-line)" stroke-width="2.4" stroke-linecap="square">
      <path d="M36 46Q41 50 46 46M54 46Q59 50 64 46" />
    </g>
    <g data-part="eyes-x" fill="none" stroke="var(--u-line)" stroke-width="2.6" stroke-linecap="square">
      <path d="M36.5 40.5 45.5 49.5M45.5 40.5 36.5 49.5M54.5 40.5 63.5 49.5M63.5 40.5 54.5 49.5" />
    </g>
    <path data-part="mouth-flat" d="M43 56H57" fill="none" stroke="var(--u-line)" stroke-width="2.4" stroke-linecap="square" />
    <path data-part="mouth-smile" d="M42 54Q50 62 58 54" fill="none" stroke="var(--u-line)" stroke-width="2.4" stroke-linecap="square" />
    <path data-part="mouth-frown" d="M42 59Q50 52 58 59" fill="none" stroke="var(--u-line)" stroke-width="2.4" stroke-linecap="square" />
  </g>
</g>

<g data-part="trident" fill="none" stroke-linecap="square" stroke-linejoin="miter">
  <path d="M84 40V92M77 24V34Q77 40 84 40T91 34V24M84 18V40" stroke="var(--u-line)" stroke-width="5" />
  <path d="M84 40V92M77 24V34Q77 40 84 40T91 34V24M84 18V40" stroke="var(--u-gold)" stroke-width="2" />
</g>

<g data-part="glints" stroke="var(--u-line)" stroke-width="0.9" stroke-linejoin="round">
  <path data-part="glint" d="M14 24 15.6 27.4 19 29 15.6 30.6 14 34 12.4 30.6 9 29 12.4 27.4Z" fill="var(--u-gold)" />
  <path data-part="glint" d="M18 58 19.6 61.4 23 63 19.6 64.6 18 68 16.4 64.6 13 63 16.4 61.4Z" fill="#fff" />
</g>

<g data-part="mark-waiting" fill="none" stroke-linecap="square" stroke-linejoin="miter">
  <path d="M6 14Q6 6 13 6Q21 6 21 12Q21 16 14 19V23M14 28V29" stroke="var(--u-line)" stroke-width="6.4" />
  <path d="M6 14Q6 6 13 6Q21 6 21 12Q21 16 14 19V23M14 28V29" stroke="var(--u-warn)" stroke-width="3" />
</g>
<g data-part="mark-error" fill="none" stroke-linecap="square">
  <path d="M10 66 22 78M22 66 10 78" stroke="var(--u-line)" stroke-width="6.4" />
  <path d="M10 66 22 78M22 66 10 78" stroke="var(--u-err)" stroke-width="3" />
</g>
