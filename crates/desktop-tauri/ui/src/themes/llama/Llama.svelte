<script lang="ts">
  import Marks from './Marks.svelte';

  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. Las partes (`data-part`) las mueve `mascot.css`. */
</script>

<svelte:options namespace="svg" />

<!-- Llama: barras de espectro detrás, rumia, mira de lado a lado y escupe al fallar. -->
<g data-part="spectrum" fill="var(--m-bar)">
  <rect data-part="bar" x="6" y="14" width="4" height="44" rx="0.6" />
  <rect data-part="bar" x="13" y="14" width="4" height="44" rx="0.6" />
  <rect data-part="bar" x="20" y="14" width="4" height="44" rx="0.6" />
  <rect data-part="bar" x="27" y="14" width="4" height="44" rx="0.6" />
  <rect data-part="bar" x="34" y="14" width="4" height="44" rx="0.6" />
  <rect data-part="bar" x="41" y="14" width="4" height="44" rx="0.6" />
  <rect data-part="bar" x="48" y="14" width="4" height="44" rx="0.6" />
  <rect data-part="bar" x="55" y="14" width="4" height="44" rx="0.6" />
</g>
<g transform="translate(0.5 3) scale(0.9)">
  <ellipse data-part="shadow" cx="32" cy="61" rx="22" ry="2.4" fill="var(--m-ink)" opacity="0.28" />
  <g data-part="figure">
    <g data-part="legs" fill="var(--m-shade)">
      <rect x="20" y="49" width="4" height="11" rx="1.4" />
      <rect x="26" y="49" width="4" height="11" rx="1.4" />
      <rect x="39" y="49" width="4" height="11" rx="1.4" />
      <rect x="45" y="49" width="4" height="11" rx="1.4" />
      <g fill="var(--m-ink)">
        <rect x="20" y="58" width="4" height="2.4" rx="1" />
        <rect x="26" y="58" width="4" height="2.4" rx="1" />
        <rect x="39" y="58" width="4" height="2.4" rx="1" />
        <rect x="45" y="58" width="4" height="2.4" rx="1" />
      </g>
    </g>
    <g data-part="body" fill="var(--m-wool)" transform="translate(5.5 8) scale(0.84)">
      <ellipse cx="32" cy="44" rx="19" ry="10" />
      <circle cx="15" cy="43" r="5.5" />
      <circle cx="18" cy="36" r="6" />
      <circle cx="25" cy="32" r="7" />
      <circle cx="33" cy="30.5" r="7" />
      <circle cx="41" cy="33" r="6.5" />
      <circle cx="47" cy="39" r="6" />
      <circle cx="48" cy="46" r="5" />
      <circle cx="12" cy="49" r="4.5" />
      <ellipse data-part="belly" cx="32" cy="52" rx="15" ry="3" fill="var(--m-shade)" opacity="0.55" />
    </g>
    <g data-part="neck" fill="var(--m-wool)">
      <path d="M40 44C40 33 42 26 44 21L52 21C52 27 50.5 35 47.5 44Z" />
      <circle cx="44" cy="29" r="4" />
      <circle cx="48" cy="25.5" r="4" />
      <circle cx="50" cy="33" r="4.5" />
      <circle cx="43.5" cy="36" r="4.5" />
    </g>
    <g data-part="head">
      <g data-part="ears" fill="var(--m-face)">
        <path data-part="ear-l" d="M47.5 12C45.5 7 45.5 3.5 47.6 3.2C49.8 4 50.3 8 50.5 12Z" />
        <path data-part="ear-r" d="M52 12C51 7 52 3.6 54 3.4C55.8 5 55.4 8.5 54.8 12Z" />
      </g>
      <ellipse cx="51" cy="16.5" rx="7" ry="5.6" fill="var(--m-face)" />
      <ellipse cx="57.2" cy="18" rx="4.6" ry="3.6" fill="var(--m-snout)" />
      <ellipse cx="60.8" cy="17.3" rx="1.2" ry="0.9" fill="var(--m-ink)" />
      <path data-part="mouth" d="M55 19.6Q58 21 61 19.4" stroke="var(--m-ink)" stroke-width="0.9" stroke-linecap="round" fill="none" />
      <path data-part="jaw" d="M55.4 20Q58 22.4 60.6 20Q59.6 22.8 58 22.8Q56.4 22.8 55.4 20Z" fill="var(--m-snout)" />
      <g data-part="eyes" stroke="var(--m-ink)" stroke-width="0.9" stroke-linecap="round" fill="none">
        <g data-part="eye-open">
          <circle cx="53.6" cy="14.6" r="1.4" fill="var(--m-ink)" stroke="none" />
          <circle cx="54" cy="14.2" r="0.45" fill="var(--m-wool)" stroke="none" />
        </g>
        <path data-part="eye-closed" d="M52 14.8Q53.6 16.2 55.2 14.8" />
        <path data-part="eye-happy" d="M52 15.3Q53.6 13.2 55.2 15.3" />
        <path data-part="eye-x" d="M52.2 13.2L55 16M55 13.2L52.2 16" />
      </g>
    </g>
    <g data-part="spit" fill="var(--m-spit)">
      <circle data-part="spit-1" cx="63" cy="19.5" r="1.7" />
      <circle data-part="spit-2" cx="67" cy="17.5" r="1.3" />
      <circle data-part="spit-3" cx="70.5" cy="15.6" r="0.95" />
    </g>
  </g>
</g>
<Marks />
