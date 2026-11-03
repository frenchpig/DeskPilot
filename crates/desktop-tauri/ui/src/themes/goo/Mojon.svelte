<script lang="ts">
  import Face from './Face.svelte';

  /** Fragmento SVG sin estado: lo monta `Mascot.svelte` dentro de su `<svg>`. */
</script>

<svelte:options namespace="svg" />

<!-- Mojón: tres guijarros pulidos apilados. La cara va en el de abajo; el de arriba rueda al trabajar y levita al esperar. -->
<ellipse data-part="shadow" cx="50" cy="92" rx="36" ry="4" fill="var(--m-shadow)" />
<g data-part="halo" fill="none" stroke="var(--m-rim)" stroke-width="1.4">
  <ellipse cx="50" cy="89" rx="36" ry="6" opacity="0.55" />
  <ellipse cx="50" cy="89" rx="44" ry="8" opacity="0.28" />
</g>
<g data-part="crumbs" fill="var(--m-mid)">
  <circle data-part="crumb-1" cx="18" cy="88" r="2.6" />
  <circle data-part="crumb-2" cx="78" cy="90" r="2" />
  <circle data-part="crumb-3" cx="86" cy="86" r="3" />
</g>
<g data-part="figure">
  <g data-part="stone-a">
    <ellipse data-part="body" cx="50" cy="73" rx="35" ry="19" fill="var(--m-lo)" />
    <g data-part="soft">
      <ellipse data-part="mid" cx="48" cy="71" rx="29" ry="15" fill="var(--m-mid)" />
      <ellipse data-part="sky" cx="40" cy="62" rx="17" ry="5.5" fill="var(--m-hi)" />
      <ellipse data-part="floor" cx="50" cy="86" rx="20" ry="3.2" fill="var(--m-rim)" opacity="0.7" />
    </g>
    <g transform="translate(0 15)"><Face /></g>
    <g data-part="cracks" stroke-linecap="round" stroke-linejoin="round" fill="none">
      <g data-part="crack-a" stroke="var(--m-ink)" stroke-width="1.9"><path d="M60 55L55 66L62 74L53 83L58 91" /></g>
      <g data-part="crack-b" stroke="var(--m-ink)" stroke-width="1.5"><path d="M62 74L72 78M53 83L41 86" /></g>
      <g data-part="crack-lit" stroke="var(--m-crack-lit)" stroke-width="0.8" opacity="0.7"><path d="M61.4 56L56.4 67L63.4 75L54.4 84L59.4 91" /></g>
    </g>
  </g>
  <g data-part="stone-b">
    <ellipse data-part="body" cx="47" cy="50" rx="24" ry="13" fill="var(--m-lo)" />
    <g data-part="soft">
      <ellipse data-part="mid" cx="45.5" cy="48.5" rx="19.5" ry="10" fill="var(--m-mid)" />
      <ellipse data-part="sky" cx="40" cy="43" rx="11" ry="3.8" fill="var(--m-hi)" />
      <ellipse data-part="floor" cx="48" cy="59" rx="13" ry="2.4" fill="var(--m-rim)" opacity="0.7" />
    </g>
  </g>
  <g data-part="stone-c">
    <ellipse data-part="body" cx="52" cy="31" rx="15" ry="9.5" fill="var(--m-lo)" />
    <g data-part="soft">
      <ellipse data-part="mid" cx="51" cy="30" rx="12" ry="7" fill="var(--m-mid)" />
      <ellipse data-part="sky" cx="47.5" cy="26.5" rx="7" ry="2.8" fill="var(--m-hi)" />
      <ellipse data-part="floor" cx="52" cy="37" rx="8" ry="1.8" fill="var(--m-rim)" opacity="0.7" />
    </g>
    <ellipse data-part="spec" cx="46" cy="27" rx="2.2" ry="1.4" fill="var(--m-glint)" />
  </g>
  <path data-part="spark" d="M74 18l2.2 5.8 5.8 2.2-5.8 2.2-2.2 5.8-2.2-5.8-5.8-2.2 5.8-2.2z" fill="var(--m-glint)" />
  <circle data-part="check-bg" cx="82" cy="46" r="10" fill="var(--m-ok)" />
</g>
<path data-part="mark-ok" d="M76.5 46.5l4 4 7.5-8.5" fill="none" stroke="var(--m-ok-ink)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
