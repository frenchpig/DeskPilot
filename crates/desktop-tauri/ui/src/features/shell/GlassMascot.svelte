<script lang="ts">
  import { FACES } from './aero-mascot.ts';
  import { mascotRun } from './mascot-run.svelte.ts';
  import { SVG_SIZE } from './mascot-size.ts';
  import type { FigureProps } from './mascot.ts';
  import PoseGlyph from './PoseGlyph.svelte';

  /**
   * Figuras de cristal de Glass: orbe (esfera), prisma (hexágono facetado) y lente (elipse óptica). Comparten tinte,
   * cara y utensilio; solo cambia la silueta. Se mueven con transform/opacity.
   */
  let { kind = 'orb', mood, pose = null, size = 'md' }: FigureProps = $props();
  const shape = $derived(kind === 'prism' || kind === 'lens' ? kind : 'orb');

  const uid = $props.id();
  const face = $derived(FACES[mood]);
  const run = $derived(mascotRun.running);
  const holding = $derived(pose !== null && pose !== 'ready' && mood === 'running');

  $effect(() => mascotRun.watch());
</script>

<svg class="gm" viewBox="0 0 72 84" width={SVG_SIZE[size][0]} height={SVG_SIZE[size][1]} aria-hidden="true" focusable="false" data-kind={shape} data-state={mood} data-run={run} data-size={size} data-pose={pose}>
  <defs>
    <radialGradient id="{uid}-body" cx="0.32" cy="0.26" r="0.9">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.5" />
      <stop offset="0.4" style="stop-color: var(--gm-tint)" stop-opacity="0.2" />
      <stop offset="1" style="stop-color: var(--gm-tint)" stop-opacity="0.55" />
    </radialGradient>
    <linearGradient id="{uid}-rim" x1="0.1" y1="0" x2="0.9" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.85" />
      <stop offset="0.5" stop-color="#ffffff" stop-opacity="0.12" />
      <stop offset="1" style="stop-color: var(--gm-tint)" stop-opacity="0.75" />
    </linearGradient>
    <radialGradient id="{uid}-caustic" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" style="stop-color: var(--gm-tint)" stop-opacity="0.8" />
      <stop offset="1" style="stop-color: var(--gm-tint)" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="{uid}-gloss" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.95" />
      <stop offset="1" stop-color="#ffffff" stop-opacity="0.04" />
    </linearGradient>
  </defs>

  <ellipse class="gm__shadow" cx="36" cy="77.5" rx={shape === 'lens' ? 22 : 16} ry="3" />
  <g class="gm__halo">
    <circle class="gm__ring" cx="36" cy="44" r="26" />
    <circle class="gm__ring gm__ring--b" cx="36" cy="44" r="26" />
  </g>

  <g class="gm__float">
    <g class="gm__pose">
      {#key mood}
        <g class="gm__pop">
          <g class="gm__breath">
            {#if shape === 'prism'}
              <path class="gm__body" d="M36 16 L56 28 L56 52 L36 64 L16 52 L16 28 Z" fill="url(#{uid}-body)" stroke="url(#{uid}-rim)" stroke-width="1.5" />
              <path class="gm__facet" d="M36 22 L50 31 L50 49 L36 58 L22 49 L22 31 Z" />
            {:else if shape === 'lens'}
              <ellipse class="gm__body" cx="36" cy="44" rx="30" ry="17" fill="url(#{uid}-body)" stroke="url(#{uid}-rim)" stroke-width="1.5" />
              <path class="gm__facet" d="M36 28 L36 60 M14 44 L58 44" />
            {:else}
              <circle class="gm__body" cx="36" cy="44" r="26" fill="url(#{uid}-body)" stroke="url(#{uid}-rim)" stroke-width="1.5" />
              <path class="gm__facet" d="M36 25 L52.5 34.5 L52.5 53.5 L36 63 L19.5 53.5 L19.5 34.5 Z" />
            {/if}
            <ellipse class="gm__caustic" cx="39" cy="62" rx="15" ry="6.5" fill="url(#{uid}-caustic)" />
            <g class="gm__aber"><circle class="gm__aber-c" cx="34.8" cy="44" r="21" /><circle class="gm__aber-m" cx="37.2" cy="44" r="21" /></g>

            <g class="gm__face" style="transform: translateY({face.eyes === 'up' ? -2.5 : 0}px)">
              {#each [29, 43] as x (x)}
                {#if face.eyes === 'closed'}
                  <path class="gm__lid" d="M{x - 3.2} 44.5 Q{x} {mood === 'ok' ? 40.5 : 47.5} {x + 3.2} 44.5" />
                {:else if face.eyes === 'cross'}
                  <path class="gm__lid" d="M{x - 2.6} 41.5 L{x + 2.6} 47.5 M{x + 2.6} 41.5 L{x - 2.6} 47.5" />
                {:else}
                  <g class="gm__eye"><circle class="gm__eyeglow" cx={x} cy="44" r="6.5" /><rect class="gm__pupil" x={x - 2.3} y="39.5" width="4.6" height="9" rx="2.3" /></g>
                {/if}
              {/each}
              {#if face.mouth === 'smile'}<path class="gm__lid" d="M32 53 Q36 56.5 40 53" />
              {:else if face.mouth === 'open'}<path class="gm__mouth-fill" d="M31.5 52 Q36 59 40.5 52 Z" />
              {:else if face.mouth === 'frown'}<path class="gm__lid" d="M32.5 55.5 Q36 52 39.5 55.5" />
              {:else}<path class="gm__lid" d="M33 54 L39 54" />{/if}
            </g>

            {#if mood === 'error'}<path class="gm__crack" d="M50 22 L44 33 L49 38 L41 49 L45 55" />{/if}
            <path class="gm__gloss" d="M20.5 36 C21.5 29 27 23.5 34 22 C35.5 21.7 35.6 23.4 34.3 24 C28.5 26.8 24.6 31.2 22.8 37 C22.4 38.4 20.2 37.6 20.5 36 Z" fill="url(#{uid}-gloss)" />
            <circle class="gm__spec" cx="51" cy="60" r="1.7" />
          </g>
        </g>
      {/key}
    </g>

    {#if mood === 'running' && !holding}
      <g class="gm__orbit"><circle cx="36" cy="9.5" r="2.2" /><circle cx="64.4" cy="60.5" r="1.7" /><circle cx="7.6" cy="60.5" r="1.3" /></g>
    {/if}
    {#if mood === 'waiting'}
      <g class="gm__q"><circle cx="56" cy="15" r="9" /><text x="56" y="20" text-anchor="middle">?</text></g>
    {/if}
    {#if holding && pose}
      <g class="gm__tool"><circle cx="57" cy="15" r="11" /><g transform="translate(47 5)"><PoseGlyph {pose} {run} /></g></g>
    {/if}
    {#if mood === 'ok'}
      <g class="gm__sparks">
        <path class="gm__spark" style="--dx: 0px; --dy: -14px" d="M36 6 L37.6 9 L36 12 L34.4 9 Z" />
        <path class="gm__spark" style="--dx: 14px; --dy: -8px" d="M62 22 L63.4 24.6 L62 27.2 L60.6 24.6 Z" />
        <path class="gm__spark" style="--dx: -14px; --dy: -8px" d="M10 22 L11.4 24.6 L10 27.2 L8.6 24.6 Z" />
      </g>
    {/if}
  </g>
</svg>

<style>
  @layer components {
    .gm {
      --gm-tint: var(--info, #a9dbff);
      display: block; flex: none; overflow: visible; user-select: none;
    }
    .gm[data-state='running'] { --gm-tint: var(--accent, #ff8f70); }
    .gm[data-state='waiting'] { --gm-tint: var(--warn, #ffdc8a); }
    .gm[data-state='ok'] { --gm-tint: var(--ok, #94edbd); }
    .gm[data-state='error'] { --gm-tint: var(--danger, #ffc9ce); }
    .gm[data-state='killed'] { --gm-tint: var(--fg-subtle, #c3d1d9); }

    .gm * { transform-box: fill-box; transform-origin: center; }
    .gm__shadow { fill: rgba(0, 0, 0, 0.38); }
    .gm__ring { fill: none; stroke: var(--gm-tint); stroke-width: 1.4; opacity: 0; }
    .gm[data-state='killed'] .gm__body, .gm[data-state='killed'] .gm__facet { opacity: 0.7; }
    .gm__caustic { pointer-events: none; }
    .gm__aber circle { fill: none; stroke-width: 1; opacity: 0.55; }
    .gm__aber-c { stroke: #7fe3ff; }
    .gm__aber-m { stroke: #ff8fd0; }
    .gm__facet { fill: none; stroke: #ffffff; stroke-width: 0.9; stroke-linejoin: round; opacity: 0.32; }
    .gm__eyeglow { fill: var(--gm-tint); opacity: 0.25; }
    .gm__pupil { fill: #ffffff; }
    .gm__lid { fill: none; stroke: #ffffff; stroke-width: 1.9; stroke-linecap: round; }
    .gm__mouth-fill { fill: #ffffff; }
    .gm__crack { fill: none; stroke: #ffffff; stroke-width: 1.3; stroke-linecap: round; stroke-linejoin: round; opacity: 0.85; }
    .gm__spec { fill: #ffffff; opacity: 0.7; }
    .gm .gm__orbit { transform-box: view-box; transform-origin: 36px 44px; }
    .gm__orbit circle { fill: var(--gm-tint); }
    .gm__q circle { fill: var(--warn, #ffdc8a); stroke: #ffffff; stroke-width: 1.1; }
    .gm__q text { font: 700 13px var(--font-ui, sans-serif); fill: #3a2a00; }
    .gm__tool { color: #1a2a33; }
    .gm__tool circle:first-child { fill: var(--info, #a9dbff); stroke: #ffffff; stroke-width: 1.1; }
    .gm__spark { fill: var(--gm-tint); stroke: #ffffff; stroke-width: 0.6; opacity: 0; }

    /* Animación: solo transform y opacity. Corre únicamente con data-run='true' (movimiento completo, ventana activa, uso reciente). */
    .gm[data-run='true'] .gm__float { animation: gm-float 4s ease-in-out infinite; }
    .gm[data-run='true'][data-state='running'] .gm__float { animation-duration: 2s; }
    .gm[data-run='true'] .gm__shadow { animation: gm-shadow 4s ease-in-out infinite; }
    .gm[data-run='true'][data-state='running'] .gm__shadow { animation-duration: 2s; }
    .gm[data-run='true'] .gm__pop { animation: gm-pop 0.7s var(--spring-soft, cubic-bezier(0.22, 1, 0.36, 1)) both; }
    .gm[data-run='true'] .gm__breath { animation: gm-breath 5s ease-in-out infinite; }
    .gm[data-run='true'] .gm__facet { animation: gm-spin 22s linear infinite; }
    .gm[data-run='true'][data-state='running'] .gm__facet { animation-duration: 7s; }
    .gm[data-run='true'] .gm__aber { animation: gm-spin 14s linear infinite reverse; }
    .gm[data-run='true'][data-state='running'] .gm__aber { animation-duration: 4s; }
    .gm[data-run='true'] .gm__eye { animation: gm-blink 5s ease-in-out infinite; }
    .gm[data-run='true'][data-state='running'] .gm__orbit { animation: gm-spin 2.6s linear infinite; }
    .gm[data-run='true'][data-state='waiting'] .gm__pose { animation: gm-tilt 2.8s ease-in-out infinite; }
    .gm[data-run='true'][data-state='waiting'] .gm__ring { animation: gm-halo 1.8s ease-out infinite; }
    .gm[data-run='true'][data-state='waiting'] .gm__ring--b { animation-delay: 0.9s; }
    .gm[data-run='true'][data-state='waiting'] .gm__q { animation: gm-pulse 1.4s ease-in-out infinite; }
    .gm[data-run='true'][data-state='ok'] .gm__ring { animation: gm-burst 1s ease-out both; }
    .gm[data-run='true'][data-state='ok'] .gm__spark { animation: gm-spark 1s ease-out both; }
    .gm[data-run='true'][data-state='error'] .gm__pose { animation: gm-shake 0.5s ease-in-out 3; }

    @keyframes gm-float { 50% { transform: translateY(-3px); } }
    @keyframes gm-shadow { 50% { transform: scaleX(0.86); opacity: 0.7; } }
    @keyframes gm-pop { 0% { transform: scale(0.84); opacity: 0.4; } 100% { transform: scale(1); opacity: 1; } }
    @keyframes gm-breath { 50% { transform: scale(1.035); } }
    @keyframes gm-spin { to { transform: rotate(360deg); } }
    @keyframes gm-blink { 0%, 93%, 100% { transform: scaleY(1); } 96% { transform: scaleY(0.08); } }
    @keyframes gm-tilt { 0%, 100% { transform: rotate(-4deg); } 50% { transform: rotate(4deg); } }
    @keyframes gm-halo { 0% { transform: scale(1); opacity: 0.6; } 100% { transform: scale(1.4); opacity: 0; } }
    @keyframes gm-burst { 0% { transform: scale(0.9); opacity: 0.8; } 100% { transform: scale(1.6); opacity: 0; } }
    @keyframes gm-pulse { 50% { opacity: 0.55; } }
    @keyframes gm-shake { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-2.2px); } 75% { transform: translateX(2.2px); } }
    @keyframes gm-spark { 0% { transform: translate(0, 0) scale(0.4); opacity: 0; } 30% { opacity: 1; } 100% { transform: translate(var(--dx), var(--dy)) scale(1); opacity: 0; } }

    /* Sin transparencias en el sistema: el cristal pasa a color más denso y sin reflejos translúcidos. */
    @media (prefers-reduced-transparency: reduce) {
      .gm__gloss, .gm__aber, .gm__caustic { display: none; }
      .gm__body { fill: color-mix(in srgb, var(--gm-tint), #101820 70%); }
    }
  }
</style>
