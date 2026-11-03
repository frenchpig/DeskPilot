<script lang="ts">
  import Face from './Face.svelte';

  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
</script>

<svelte:options namespace="svg" />

<!-- Perilla: un cilindro de cromo estriado sobre su placa de piedra, con la marca en la tapa y un abanico de puntos de nivel. -->
<ellipse data-part="shadow" cx="50" cy="93" rx="36" ry="3.6" fill="var(--m-shadow)" />
<g data-part="halo" fill="none" stroke="var(--m-rim)" stroke-width="1.4">
  <ellipse cx="50" cy="88" rx="34" ry="7" opacity="0.55" />
  <ellipse cx="50" cy="88" rx="43" ry="9" opacity="0.28" />
</g>
<g data-part="crumbs" fill="var(--m-mid)">
  <circle data-part="crumb-1" cx="20" cy="88" r="2.6" />
  <circle data-part="crumb-2" cx="76" cy="90" r="2" />
  <circle data-part="crumb-3" cx="84" cy="85" r="3" />
</g>
<ellipse data-part="plate" cx="50" cy="86" rx="38" ry="8" fill="var(--m-lo)" />
<ellipse data-part="plate-top" cx="50" cy="84" rx="38" ry="7" fill="var(--m-mid)" opacity="0.55" />

<g data-part="figure">
  <g data-part="ticks" fill="var(--m-rim)">
    <circle data-part="tick-1" cx="17" cy="44" r="2.4" />
    <circle data-part="tick-2" cx="21.5" cy="31" r="2.4" />
    <circle data-part="tick-3" cx="33.5" cy="21.5" r="2.4" />
    <circle data-part="tick-4" cx="50" cy="18" r="2.4" />
    <circle data-part="tick-5" cx="66.5" cy="21.5" r="2.4" />
    <circle data-part="tick-6" cx="78.5" cy="31" r="2.4" />
    <circle data-part="tick-7" cx="83" cy="44" r="2.4" />
  </g>
  <g data-part="drop">
    <path data-part="body" d="M28 38V74Q28 84 50 84Q72 84 72 74V38Z" fill="var(--m-lo)" />
    <g data-part="soft">
      <path data-part="mid" d="M30 40V73Q31 81 48 82Q60 82 64 79V40Z" fill="var(--m-mid)" />
      <path data-part="sky" d="M31.5 42V71Q31.5 73 33.5 73H36.5Q38.5 73 38.5 71V42Z" fill="var(--m-hi)" />
      <path data-part="floor" d="M60 44V74Q60 77 62.5 77H66Q69 77 69 74V44Z" fill="var(--m-rim)" opacity="0.7" />
    </g>
    <g data-part="ribs" stroke="var(--m-lo)" stroke-width="1.2" stroke-linecap="round" opacity="0.7">
      <path d="M36 72V78M42 72V80M48 72V82M54 72V82M60 72V80M66 72V78" />
    </g>
    <ellipse data-part="top" cx="50" cy="38" rx="22" ry="10" fill="var(--m-hi)" />
    <ellipse data-part="top-in" cx="50" cy="38.5" rx="19" ry="8" fill="var(--m-mid)" />
    <g transform="translate(50 38.5) scale(1 0.42)">
      <g data-part="pointer" fill="var(--m-glint)">
        <rect x="-1.8" y="-19" width="3.6" height="19" rx="1.8" />
      </g>
    </g>
    <g transform="translate(0 4)"><Face /></g>
    <g data-part="glint-g" fill="none">
      <path data-part="glint" d="M30 52V68" stroke="var(--m-glint)" stroke-width="2.6" stroke-linecap="round" opacity="0.55" />
    </g>
    <path data-part="spark" d="M66 12l2.2 5.8 5.8 2.2-5.8 2.2-2.2 5.8-2.2-5.8-5.8-2.2 5.8-2.2z" fill="var(--m-glint)" />
    <g data-part="cracks" stroke-linecap="round" stroke-linejoin="round" fill="none">
      <g data-part="crack-a" stroke="var(--m-ink)" stroke-width="1.9"><path d="M58 29L54 42L60 52L52 64L57 74L50 84" /></g>
      <g data-part="crack-b" stroke="var(--m-ink)" stroke-width="1.5"><path d="M60 52L68 56M52 64L40 68L33 76" /></g>
      <g data-part="crack-lit" stroke="var(--m-crack-lit)" stroke-width="0.8" opacity="0.7"><path d="M59.4 30L55.4 43L61.4 53L53.4 65L58.4 75L51.4 84" /></g>
    </g>
  </g>
  <circle data-part="check-bg" cx="82" cy="20" r="10" fill="var(--m-ok)" />
</g>
<path data-part="mark-ok" d="M76.5 20.5l4 4 7.5-8.5" fill="none" stroke="var(--m-ok-ink)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
