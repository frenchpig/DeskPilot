<script lang="ts">
  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. Las partes (`data-part`) las mueve `mascot.css`. */
</script>

<svelte:options namespace="svg" />

<!-- Auriculares: una cara de pantalla LCD entre dos auriculares. El estado se lee en la pantalla y en el cable. -->
<ellipse data-part="shadow" cx="32" cy="62" rx="20" ry="1.8" fill="var(--m-ink)" opacity="0.26" />
<g data-part="waves" fill="none" stroke="var(--m-lcd-fg)" stroke-width="1.3" stroke-linecap="round">
  <path data-part="wave-l1" d="M4 33Q1.5 39 4 45" />
  <path data-part="wave-l2" d="M1.6 29.5Q-1.4 39 1.6 48.5" />
  <path data-part="wave-r1" d="M60 33Q62.5 39 60 45" />
  <path data-part="wave-r2" d="M62.4 29.5Q65.4 39 62.4 48.5" />
</g>
<g data-part="figure">
  <path data-part="band" d="M12 30C12 5 52 5 52 30" stroke="var(--m-metal)" stroke-width="5.2" stroke-linecap="round" fill="none" />
  <path data-part="band-hi" d="M12 29C12 6.4 52 6.4 52 29" stroke="var(--m-metal-hi)" stroke-width="1.4" stroke-linecap="round" fill="none" opacity="0.6" />
  <g data-part="cup-l">
    <rect x="6" y="26" width="12" height="26" rx="5.5" fill="var(--m-cup)" stroke="var(--m-ink)" stroke-width="1.1" />
    <rect data-part="plate" x="8" y="30" width="5" height="18" rx="2.5" fill="var(--m-metal-hi)" opacity="0.45" />
    <rect x="16.4" y="28.6" width="3.6" height="20.8" rx="1.8" fill="var(--m-pad)" stroke="var(--m-ink)" stroke-width="0.8" />
  </g>
  <g data-part="cup-r">
    <rect x="46" y="26" width="12" height="26" rx="5.5" fill="var(--m-cup)" stroke="var(--m-ink)" stroke-width="1.1" />
    <rect data-part="plate" x="51" y="30" width="5" height="18" rx="2.5" fill="var(--m-metal-hi)" opacity="0.45" />
    <rect x="44" y="28.6" width="3.6" height="20.8" rx="1.8" fill="var(--m-pad)" stroke="var(--m-ink)" stroke-width="0.8" />
  </g>
  <g data-part="screen">
    <rect x="21" y="23" width="22" height="28" rx="4" fill="var(--m-lcd-bg)" stroke="var(--m-ink)" stroke-width="1" />
    <g data-part="face" fill="var(--m-lcd-fg)" stroke="var(--m-lcd-fg)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <g data-part="eye-l">
        <rect data-part="eye" x="25" y="29" width="4" height="8" rx="0.6" stroke="none" />
        <g data-part="eye-eq" stroke="none">
          <rect data-part="eq-1" x="24.2" y="29" width="2.4" height="8" />
          <rect data-part="eq-2" x="27.4" y="29" width="2.4" height="8" />
        </g>
        <path data-part="eye-closed" d="M24.6 34H29.4" fill="none" />
        <path data-part="eye-happy" d="M24.4 36Q27 30.6 29.6 36" fill="none" />
        <path data-part="eye-x" d="M24.8 30.4L29.2 35.2M29.2 30.4L24.8 35.2" fill="none" />
      </g>
      <g data-part="eye-r">
        <rect data-part="eye" x="35" y="29" width="4" height="8" rx="0.6" stroke="none" />
        <g data-part="eye-eq" stroke="none">
          <rect data-part="eq-3" x="34.2" y="29" width="2.4" height="8" />
          <rect data-part="eq-4" x="37.4" y="29" width="2.4" height="8" />
        </g>
        <path data-part="eye-closed" d="M34.6 34H39.4" fill="none" />
        <path data-part="eye-happy" d="M34.4 36Q37 30.6 39.6 36" fill="none" />
        <path data-part="eye-x" d="M34.8 30.4L39.2 35.2M39.2 30.4L34.8 35.2" fill="none" />
      </g>
      <path data-part="mouth-flat" d="M28 44.4H36" fill="none" />
      <path data-part="mouth-smile" d="M27 42.6Q32 47.8 37 42.6" fill="none" />
      <path data-part="mouth-zig" d="M27 45.6L29.5 42.8L32 45.6L34.5 42.8L37 45.6" fill="none" />
      <g data-part="mouth-pause" stroke="none">
        <rect x="28.6" y="41.4" width="2.6" height="6" />
        <rect x="32.8" y="41.4" width="2.6" height="6" />
      </g>
    </g>
  </g>
  <path data-part="cable" d="M12 52C12 57.5 14 58.8 17 59" stroke="var(--m-metal)" stroke-width="1.8" stroke-linecap="round" fill="none" />
  <path data-part="cable-end" d="M17 59L21.5 59.2" stroke="var(--m-metal)" stroke-width="1.8" stroke-linecap="round" fill="none" />
  <g data-part="plug">
    <rect x="21" y="57" width="8" height="4.4" rx="1.1" fill="var(--m-cup)" stroke="var(--m-ink)" stroke-width="0.9" />
    <rect x="29" y="58.2" width="3.4" height="2" rx="0.6" fill="var(--m-metal-hi)" />
  </g>
  <path data-part="spark" transform="translate(21 54)" d="M0 -4.6L1.2 -1.2L4.6 0L1.2 1.2L0 4.6L-1.2 1.2L-4.6 0L-1.2 -1.2Z" fill="var(--m-lcd-amber)" />
</g>
