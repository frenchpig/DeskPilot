<script lang="ts">
  import { mascotRun } from './mascot-run.svelte.ts';
  import { MONITOR_SIZE } from './mascot-size.ts';
  import type { FigureProps } from './mascot.ts';
  import PoseGlyph from './PoseGlyph.svelte';

  /**
   * «Monitor»: mascota original de la piel Frutiger Aero, un monitor CRT de carcasa translúcida aqua al estilo de los
   * iMac de 1998 y los fondos de Vista: brillo especular, burbujas atrapadas en el plástico y una cara fosforescente en
   * la pantalla. Trabajando escribe líneas con cursor; esperando parpadea el cursor y aparece «?»; al terminar sonríe y
   * destella; con error enseña estática y un glitch breve; detenida se apaga en una línea; inactiva respira. Se mueve
   * solo con transform/opacity y solo con movimiento completo, con foco y con uso reciente. Con una herramienta en
   * curso (`pose`) lleva su utensilio en una chapa.
   */
  let { mood, pose = null, size = 'md' }: FigureProps = $props();

  const uid = $props.id();
  const run = $derived(mascotRun.running);
  const holding = $derived(pose !== null && pose !== 'ready' && mood === 'running');

  $effect(() => mascotRun.watch());
</script>

<svg class="cm" viewBox="0 0 84 80" width={MONITOR_SIZE[size][0]} height={MONITOR_SIZE[size][1]} aria-hidden="true" focusable="false" data-state={mood} data-run={run} data-size={size} data-pose={pose}>
  <defs>
    <linearGradient id="{uid}-body" x1="0.15" y1="0" x2="0.7" y2="1">
      <stop offset="0" style="stop-color: var(--cm-top)" />
      <stop offset="0.5" style="stop-color: var(--cm-mid)" />
      <stop offset="1" style="stop-color: var(--cm-bottom)" />
    </linearGradient>
    <linearGradient id="{uid}-rim" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.95" />
      <stop offset="0.5" stop-color="#ffffff" stop-opacity="0.35" />
      <stop offset="1" stop-color="#bff1ff" stop-opacity="0.9" />
    </linearGradient>
    <radialGradient id="{uid}-screen" cx="0.5" cy="0.45" r="0.75">
      <stop offset="0" style="stop-color: var(--cm-screen-hi)" />
      <stop offset="1" stop-color="#05182a" />
    </radialGradient>
    <linearGradient id="{uid}-gloss" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.9" />
      <stop offset="1" stop-color="#ffffff" stop-opacity="0.05" />
    </linearGradient>
    <linearGradient id="{uid}-glare" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.42" />
      <stop offset="1" stop-color="#ffffff" stop-opacity="0" />
    </linearGradient>
  </defs>

  <ellipse class="cm__shadow" cx="42" cy="77" rx="25" ry="2.8" />

  <g class="cm__rise" aria-hidden="true">
    <circle class="cm__bub cm__bub--a" cx="26" cy="5" r="1.8" />
    <circle class="cm__bub cm__bub--b" cx="58" cy="4" r="1.3" />
    <circle class="cm__bub cm__bub--c" cx="42" cy="3" r="1" />
  </g>

  <g class="cm__float">
    <g class="cm__pose">
      {#key mood}
        <g class="cm__pop">
          <path class="cm__stand" d="M27 65 H57 L62 72.5 Q62.6 75 60 75 H24 Q21.4 75 22 72.5 Z" />
          <rect class="cm__case" x="5" y="4" width="74" height="63" rx="17" fill="url(#{uid}-body)" stroke="url(#{uid}-rim)" stroke-width="1.6" />
          <rect class="cm__tube" x="10.5" y="9.5" width="63" height="49" rx="12" />
          <g class="cm__bubbles">
            <circle cx="9.5" cy="24" r="2" /><circle cx="9.5" cy="36" r="1.2" /><circle cx="74.5" cy="30" r="1.8" /><circle cx="74.5" cy="43" r="1.1" />
            <circle cx="64" cy="61" r="1.6" /><circle cx="14" cy="62" r="1.1" />
          </g>

          <rect class="cm__bezel" x="14" y="13" width="56" height="40" rx="11" fill="url(#{uid}-screen)" />
          <g class="cm__screen">
            {#if mood === 'killed'}
              <rect class="cm__off" x="19" y="32.2" width="46" height="1.6" rx="0.8" />
              <circle class="cm__off-dot" cx="42" cy="33" r="1.4" />
            {:else}
              <g class="cm__face">
                {#if mood === 'ok'}
                  <path class="cm__stroke cm__stroke--thick" d="M28.5 29.5 Q33 22 37.5 29.5 M46.5 29.5 Q51 22 55.5 29.5" />
                  <path class="cm__fill" d="M33 37 Q42 47.5 51 37 Z" />
                {:else if mood === 'error'}
                  <path class="cm__stroke cm__stroke--thick" d="M29.6 22.6 L36.4 30.6 M36.4 22.6 L29.6 30.6 M47.6 22.6 L54.4 30.6 M54.4 22.6 L47.6 30.6" />
                  <path class="cm__stroke" d="M35 42 Q42 36.5 49 42" />
                {:else if mood === 'running'}
                  <g class="cm__eyes cm__eyes--read">
                    <ellipse class="cm__eye" cx="33" cy="21" rx="3.2" ry="3.6" /><ellipse class="cm__eye" cx="51" cy="21" rx="3.2" ry="3.6" />
                  </g>
                {:else}
                  <g class="cm__eyes">
                    <ellipse class="cm__eye" cx="33" cy="26" rx="3.6" ry="5" /><ellipse class="cm__eye" cx="51" cy="26" rx="3.6" ry="5" />
                  </g>
                  {#if mood === 'idle'}<path class="cm__stroke" d="M35.5 38 Q42 43.5 48.5 38" />{/if}
                {/if}
              </g>

              {#if mood === 'running'}
                <g class="cm__lines">
                  <rect class="cm__ln cm__ln--a" x="21" y="29.5" width="26" height="2.8" rx="1.4" />
                  <rect class="cm__ln cm__ln--b" x="21" y="35" width="38" height="2.8" rx="1.4" />
                  <rect class="cm__ln cm__ln--c" x="21" y="40.5" width="18" height="2.8" rx="1.4" />
                  <rect class="cm__cursor" x="41.5" y="40" width="4.4" height="4.2" />
                </g>
              {:else if mood === 'waiting'}
                <rect class="cm__cursor" x="38.6" y="39.5" width="6.8" height="3.4" />
                <g class="cm__q"><text x="59.5" y="25" text-anchor="middle">?</text></g>
              {:else if mood === 'error'}
                <g class="cm__noise">
                  <rect x="16" y="16" width="52" height="2" /><rect x="20" y="24.5" width="40" height="3" /><rect x="16" y="34" width="52" height="1.6" />
                  <rect x="24" y="44" width="40" height="2.4" /><rect x="16" y="49" width="30" height="1.6" />
                </g>
              {:else if mood === 'ok'}
                <rect class="cm__flash" x="14" y="13" width="56" height="40" rx="11" />
              {/if}
            {/if}
            <path class="cm__glare" d="M20 15 H46 L31 29 Q23 32 17.5 24 Z" fill="url(#{uid}-glare)" />
          </g>

          <g class="cm__chin">
            <path d="M20 59.5 V63.5 M24 59.5 V63.5 M28 59.5 V63.5 M32 59.5 V63.5" />
            <circle class="cm__led" cx="64" cy="61.5" r="1.9" />
          </g>

          <path class="cm__gloss" d="M20 6.8 H58 Q66 6.8 60 10.6 H22 Q12 10.6 20 6.8 Z" fill="url(#{uid}-gloss)" />
          <ellipse class="cm__gloss cm__gloss--dot" cx="71" cy="58" rx="2.4" ry="1.4" fill="#ffffff" />
          {#if mood === 'ok'}
            <g class="cm__spark">
              <path class="cm__star cm__star--a" d="M13 12 L14.6 16.4 L19 18 L14.6 19.6 L13 24 L11.4 19.6 L7 18 L11.4 16.4 Z" />
              <path class="cm__star cm__star--b" d="M71 46 L72.2 49 L75.2 50.2 L72.2 51.4 L71 54.4 L69.8 51.4 L66.8 50.2 L69.8 49 Z" />
            </g>
          {/if}
        </g>
      {/key}
    </g>

    {#if holding && pose}
      <g class="cm__tool"><circle cx="72" cy="10" r="10" /><g transform="translate(62.5 0.5) scale(0.95)"><PoseGlyph {pose} {run} /></g></g>
    {/if}
  </g>
</svg>

<style>
  @layer components {
    .cm {
      --cm-top: #e9fbff; --cm-mid: #84d9f4; --cm-bottom: #2f9dd8;
      --cm-glow: #8ff0ff; --cm-screen-hi: #123f5c; --cm-led: #7dffb2;
      display: block; flex: none; overflow: visible; user-select: none;
    }
    .cm[data-state='running'] { --cm-glow: #9dffc9; --cm-screen-hi: #0f4a45; }
    .cm[data-state='waiting'] { --cm-glow: #ffe27a; --cm-screen-hi: #43431a; --cm-led: #ffd45e; }
    .cm[data-state='ok'] { --cm-glow: #8dffb8; --cm-screen-hi: #0f5a3c; --cm-top: #e8fff1; --cm-mid: #7be3b5; --cm-bottom: #28a884; }
    .cm[data-state='error'] { --cm-glow: #ff9a8a; --cm-screen-hi: #581a1f; --cm-led: #ff5a48; --cm-top: #fff0ec; --cm-mid: #ffa395; --cm-bottom: #d9503f; }
    .cm[data-state='killed'] { --cm-glow: #cfe7f2; --cm-screen-hi: #0a1c2a; --cm-led: #5b7482; --cm-top: #f0f4f7; --cm-mid: #bccad3; --cm-bottom: #81959f; }

    .cm * { transform-box: fill-box; transform-origin: center; }
    .cm__shadow { fill: rgba(8, 60, 100, 0.28); }
    .cm__stand { fill: var(--cm-mid); opacity: 0.8; stroke: rgba(255, 255, 255, 0.6); stroke-width: 1; }
    .cm__tube { fill: rgba(6, 60, 100, 0.26); }
    .cm__bubbles circle { fill: rgba(255, 255, 255, 0.35); stroke: rgba(255, 255, 255, 0.9); stroke-width: 0.7; }
    .cm__bezel { stroke: rgba(255, 255, 255, 0.7); stroke-width: 1.2; }
    .cm__eye, .cm__fill { fill: var(--cm-glow); }
    .cm__stroke { fill: none; stroke: var(--cm-glow); stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .cm__stroke--thick { stroke-width: 2.6; }
    .cm__ln { fill: var(--cm-glow); opacity: 0.9; }
    .cm__cursor { fill: var(--cm-glow); }
    .cm__q text { font: 800 15px var(--font-sans, sans-serif); fill: var(--cm-glow); }
    .cm__off { fill: #ffffff; opacity: 0.9; }
    .cm__off-dot { fill: #ffffff; opacity: 0.6; }
    .cm__noise rect { fill: var(--cm-glow); opacity: 0.4; }
    .cm__flash { fill: #ffffff; opacity: 0; }
    .cm__glare { pointer-events: none; }
    .cm__chin path { fill: none; stroke: rgba(8, 60, 100, 0.4); stroke-width: 1.5; stroke-linecap: round; }
    .cm__led { fill: var(--cm-led); stroke: rgba(255, 255, 255, 0.85); stroke-width: 0.7; }
    .cm__gloss--dot { opacity: 0.7; }
    .cm__bub { fill: rgba(255, 255, 255, 0.5); stroke: #8fdcf7; stroke-width: 0.7; opacity: 0; }
    .cm__star { fill: #fff7c2; stroke: #ffffff; stroke-width: 0.6; opacity: 0.9; }
    .cm__tool { color: #0a4f7c; }
    .cm__tool circle:first-child { fill: #f3fbff; stroke: #ffffff; stroke-width: 1.2; }

    /* Animación: solo transform y opacity, con el muelle con rebote de la piel. Solo corre con data-run='true'. */
    .cm[data-run='true'] .cm__float { animation: cm-float 3.8s ease-in-out infinite; }
    .cm[data-run='true'][data-state='running'] .cm__float { animation-duration: 1.9s; }
    .cm[data-run='true'] .cm__shadow { animation: cm-shadow 3.8s ease-in-out infinite; }
    .cm[data-run='true'] .cm__pop { animation: cm-pop 0.7s var(--spring-bounce, cubic-bezier(0.34, 1.56, 0.64, 1)) both; }
    .cm[data-run='true'][data-state='idle'] .cm__case { animation: cm-breathe 4.2s ease-in-out infinite; }
    .cm[data-run='true'][data-state='idle'] .cm__eyes, .cm[data-run='true'][data-state='waiting'] .cm__eyes { animation: cm-blink 4.4s ease-in-out infinite; }
    .cm[data-run='true'][data-state='running'] .cm__ln { animation: cm-type 2.4s steps(7, end) infinite; transform-origin: left center; }
    .cm[data-run='true'][data-state='running'] .cm__ln--b { animation-delay: 0.6s; }
    .cm[data-run='true'][data-state='running'] .cm__ln--c { animation-delay: 1.2s; }
    .cm[data-run='true'] .cm__cursor { animation: cm-caret 1s steps(1) infinite; }
    .cm[data-run='true'][data-state='running'] .cm__bub--a { animation: cm-rise 1.9s ease-out infinite; }
    .cm[data-run='true'][data-state='running'] .cm__bub--b { animation: cm-rise 1.9s ease-out 0.7s infinite; }
    .cm[data-run='true'][data-state='running'] .cm__bub--c { animation: cm-rise 1.9s ease-out 1.3s infinite; }
    .cm[data-run='true'][data-state='waiting'] .cm__q { animation: cm-pulse 1.3s ease-in-out infinite; }
    .cm[data-run='true'][data-state='ok'] .cm__flash { animation: cm-flash 0.9s ease-out both; }
    .cm[data-run='true'][data-state='ok'] .cm__star--a { animation: cm-twinkle 1.1s ease-out both; }
    .cm[data-run='true'][data-state='ok'] .cm__star--b { animation: cm-twinkle 1.1s ease-out 0.2s both; }
    .cm[data-run='true'][data-state='error'] .cm__pose { animation: cm-shake 0.5s ease-in-out 3; }
    .cm[data-run='true'][data-state='error'] .cm__noise { animation: cm-glitch 0.7s steps(2, end) 3; }
    .cm[data-run='true'][data-state='killed'] .cm__off { animation: cm-off 0.6s ease-in both; }
    .cm[data-run='true'][data-state='killed'] .cm__off-dot { animation: cm-dot 1.2s ease-out both; }

    @keyframes cm-float { 50% { transform: translateY(-2.5px); } }
    @keyframes cm-shadow { 50% { transform: scaleX(0.88); opacity: 0.7; } }
    @keyframes cm-pop { 0% { transform: scale(0.86, 1.1); } 60% { transform: scale(1.05, 0.95); } 100% { transform: scale(1); } }
    @keyframes cm-breathe { 50% { transform: scale(1.025, 1.035); } }
    @keyframes cm-blink { 0%, 92%, 100% { transform: scaleY(1); } 95% { transform: scaleY(0.08); } }
    @keyframes cm-type { 0% { transform: scaleX(0.04); } 85%, 100% { transform: scaleX(1); } }
    @keyframes cm-caret { 50% { opacity: 0; } }
    @keyframes cm-rise { 0% { transform: translateY(6px) scale(0.6); opacity: 0.8; } 100% { transform: translateY(-9px) scale(1.1); opacity: 0; } }
    @keyframes cm-pulse { 50% { opacity: 0.4; } }
    @keyframes cm-flash { 0% { opacity: 0.85; } 100% { opacity: 0; } }
    @keyframes cm-twinkle { 0% { transform: scale(0.2); opacity: 0; } 35% { transform: scale(1.2); opacity: 1; } 100% { transform: scale(0.85); opacity: 0; } }
    @keyframes cm-shake { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-2px); } 75% { transform: translateX(2px); } }
    @keyframes cm-glitch { 0% { transform: translateX(-3px); opacity: 0.9; } 50% { transform: translateX(3px); opacity: 0.2; } 100% { transform: translateX(0); opacity: 0.6; } }
    @keyframes cm-off { 0% { transform: scaleY(22); opacity: 1; } 55% { transform: scaleY(1); opacity: 1; } 100% { transform: scaleX(0.92); opacity: 0.9; } }
    @keyframes cm-dot { 0%, 55% { transform: scale(1); opacity: 0; } 70% { transform: scale(1.6); opacity: 1; } 100% { transform: scale(1); opacity: 0.6; } }

    /* Sin transparencias en el sistema: el cristal pasa a color sólido, sin brillos translúcidos. */
    @media (prefers-reduced-transparency: reduce) {
      .cm__gloss, .cm__glare, .cm__tube, .cm__bubbles { display: none; }
      .cm__shadow { fill: rgba(8, 60, 100, 0.5); }
    }
  }
</style>
