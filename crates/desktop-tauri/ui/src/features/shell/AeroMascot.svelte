<script lang="ts">
  import { FACES } from './aero-mascot.ts';
  import { mascotRun } from './mascot-run.svelte.ts';
  import { SVG_SIZE, type MascotPose, type MascotSize, type MascotState } from './mascot.ts';
  import PoseGlyph from './PoseGlyph.svelte';

  /**
   * «Gota»: mascota original de la piel Frutiger Aero. Una gota de agua de cristal con cara mínima, degradados cielo/agua,
   * brillo especular y borde luminoso, coherente con las burbujas. Los seis estados (los mismos que el terminal del CRT,
   * `mascot.rs`) cambian de cara y de matiz, y se mueven solo con transform/opacity: flota, parpadea, salpica al
   * terminar bien, tiembla ante un error. Se queda quieta sin foco, tras 10 s sin uso y con movimiento sutil o nulo.
   * Con una herramienta en curso (`pose`) sostiene su utensilio. `sm` es el tamaño del chat y de las cabeceras.
   */
  interface Props { mood: MascotState; pose?: MascotPose | null; size?: MascotSize }
  let { mood, pose = null, size = 'md' }: Props = $props();

  /** Los degradados se referencian por id: único por instancia, porque sus colores salen de variables del propio `svg`. */
  const uid = $props.id();
  const face = $derived(FACES[mood]);
  const run = $derived(mascotRun.running);
  const holding = $derived(pose !== null && pose !== 'ready' && mood === 'running');

  $effect(() => mascotRun.watch());
</script>

<svg class="am" viewBox="0 0 72 84" width={SVG_SIZE[size][0]} height={SVG_SIZE[size][1]} aria-hidden="true" focusable="false" data-state={mood} data-run={run} data-size={size} data-pose={pose}>
  <defs>
    <linearGradient id="{uid}-body" x1="0.2" y1="0" x2="0.6" y2="1">
      <stop offset="0" style="stop-color: var(--am-top)" />
      <stop offset="0.55" style="stop-color: var(--am-mid)" />
      <stop offset="1" style="stop-color: var(--am-bottom)" />
    </linearGradient>
    <linearGradient id="{uid}-rim" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.95" />
      <stop offset="0.5" stop-color="#ffffff" stop-opacity="0.35" />
      <stop offset="1" stop-color="#bff1ff" stop-opacity="0.9" />
    </linearGradient>
    <radialGradient id="{uid}-glow" cx="0.5" cy="0.9" r="0.7">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.65" />
      <stop offset="1" stop-color="#ffffff" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="{uid}-gloss" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.9" />
      <stop offset="1" stop-color="#ffffff" stop-opacity="0.05" />
    </linearGradient>
  </defs>

  <g class="am__ripples">
    <ellipse class="am__ripple" cx="36" cy="77" rx="18" ry="3.4" />
    <ellipse class="am__ripple am__ripple--b" cx="36" cy="77" rx="18" ry="3.4" />
  </g>
  <ellipse class="am__shadow" cx="36" cy="77.5" rx="15" ry="3" />

  <g class="am__float">
    <g class="am__pose">
      {#key mood}
        <g class="am__pop">
          <path class="am__body" d="M36 6 C36 6 12 36 12 54 A24 24 0 0 0 60 54 C60 36 36 6 36 6 Z" fill="url(#{uid}-body)" stroke="url(#{uid}-rim)" stroke-width="1.6" />
          <path class="am__glow" d="M36 6 C36 6 12 36 12 54 A24 24 0 0 0 60 54 C60 36 36 6 36 6 Z" fill="url(#{uid}-glow)" />

          <g class="am__face" style="transform: translateY({face.eyes === 'up' ? -2 : 0}px)">
            <g class="am__eyes">
              {#each [28, 44] as x (x)}
                {#if face.eyes === 'closed'}
                  <path class="am__lid" d="M{x - 3.4} 55 Q{x} {mood === 'ok' ? 51 : 58} {x + 3.4} 55" />
                {:else if face.eyes === 'cross'}
                  <path class="am__lid" d="M{x - 2.8} 52.2 L{x + 2.8} 57.8 M{x + 2.8} 52.2 L{x - 2.8} 57.8" />
                {:else}
                  <g class="am__eye"><ellipse cx={x} cy="54.5" rx="3.3" ry="4.1" class="am__pupil" /><circle cx={x - 1} cy="52.8" r="1.15" class="am__glint" /></g>
                {/if}
              {/each}
            </g>
            {#if face.mouth === 'smile'}<path class="am__mouth" d="M31 63.5 Q36 68 41 63.5" />
            {:else if face.mouth === 'open'}<path class="am__mouth am__mouth--fill" d="M30.5 62.5 Q36 71 41.5 62.5 Z" />
            {:else if face.mouth === 'frown'}<path class="am__mouth" d="M31.5 66.5 Q36 62.5 40.5 66.5" />
            {:else}<path class="am__mouth" d="M32.5 65 L39.5 65" />{/if}
          </g>

          <path class="am__gloss" d="M24 34 C21 40 19.5 46 19.5 51 C19.5 52 21 52.2 21.6 51.2 C23 45 26 40 30 35.5 C31.2 34 29 31.5 24 34 Z" fill="url(#{uid}-gloss)" />
          <ellipse class="am__gloss am__gloss--dot" cx="47.5" cy="67" rx="2.4" ry="1.5" fill="#ffffff" />
        </g>
      {/key}
    </g>

    {#if mood === 'waiting'}
      <g class="am__q"><circle cx="55" cy="16" r="9" /><text x="55" y="21" text-anchor="middle">?</text></g>
    {/if}
    {#if holding && pose}
      <g class="am__tool"><circle cx="57" cy="15" r="11" /><g transform="translate(47 5)"><PoseGlyph {pose} {run} /></g></g>
    {/if}
    {#if mood === 'ok'}
      <g class="am__splash">
        <circle class="am__drop am__drop--a" cx="36" cy="14" r="2.4" />
        <circle class="am__drop am__drop--b" cx="15" cy="30" r="2" />
        <circle class="am__drop am__drop--c" cx="57" cy="30" r="2" />
      </g>
    {/if}
  </g>
</svg>

<style>
  @layer components {
    .am {
      --am-top: #dcf7ff; --am-mid: #5cc6f2; --am-bottom: #1b86d4;
      display: block; flex: none; overflow: visible; user-select: none;
    }
    .am[data-state='waiting'] { --am-top: #e6f7ff; --am-mid: #7fd0f0; --am-bottom: #3d93d4; }
    .am[data-state='ok'] { --am-top: #e6fff0; --am-mid: #62dba6; --am-bottom: #1b9c76; }
    .am[data-state='error'] { --am-top: #fff0ec; --am-mid: #ff9786; --am-bottom: #d4402f; }
    .am[data-state='killed'] { --am-top: #eef3f6; --am-mid: #b7c6d0; --am-bottom: #7d92a0; }

    .am * { transform-box: fill-box; transform-origin: center; }
    .am__shadow { fill: rgba(8, 60, 100, 0.28); }
    .am__ripple { fill: none; stroke: #ffffff; stroke-width: 1.2; opacity: 0; }
    .am__glow { pointer-events: none; }
    .am__pupil { fill: #0a2a4a; }
    .am__glint { fill: #ffffff; }
    .am__lid { fill: none; stroke: #0a2a4a; stroke-width: 1.9; stroke-linecap: round; }
    .am__mouth { fill: none; stroke: #0a2a4a; stroke-width: 1.9; stroke-linecap: round; }
    .am__mouth--fill { fill: #0a2a4a; stroke-width: 1; stroke-linejoin: round; }
    .am__gloss--dot { opacity: 0.7; }
    .am__q circle { fill: #fff3b0; stroke: #ffffff; stroke-width: 1.2; }
    .am__q text { font: 700 13px var(--font-sans, sans-serif); fill: #a35a00; }
    .am__drop { fill: #ffffff; stroke: #8fdcf7; stroke-width: 0.8; opacity: 0; }
    .am__tool { color: #0a4f7c; }
    .am__tool circle:first-child { fill: #f3fbff; stroke: #ffffff; stroke-width: 1.2; }

    /* Animación: solo transform y opacity, con el muelle con rebote de la piel. Solo corre con data-run='true'. */
    .am[data-run='true'] .am__float { animation: am-float 3.6s ease-in-out infinite; }
    .am[data-run='true'][data-state='running'] .am__float { animation-duration: 1.8s; }
    .am[data-run='true'] .am__shadow { animation: am-shadow 3.6s ease-in-out infinite; }
    .am[data-run='true'][data-state='running'] .am__shadow { animation-duration: 1.8s; }
    .am[data-run='true'] .am__pop { animation: am-pop 0.7s var(--spring-bounce, cubic-bezier(0.34, 1.56, 0.64, 1)) both; }
    .am[data-run='true'] .am__eye { animation: am-blink 4.4s ease-in-out infinite; }
    .am[data-run='true'][data-state='running'] .am__ripple { animation: am-ripple 1.8s ease-out infinite; }
    .am[data-run='true'][data-state='running'] .am__ripple--b { animation-delay: 0.9s; }
    .am[data-run='true'][data-state='waiting'] .am__pose { animation: am-tilt 2.8s ease-in-out infinite; }
    .am[data-run='true'][data-state='waiting'] .am__q { animation: am-pulse 1.4s ease-in-out infinite; }
    .am[data-run='true'][data-state='error'] .am__pose { animation: am-shake 0.5s ease-in-out 3; }
    .am[data-run='true'][data-state='ok'] .am__drop--a { animation: am-splash-up 1s ease-out both; }
    .am[data-run='true'][data-state='ok'] .am__drop--b { animation: am-splash-left 1s ease-out 0.05s both; }
    .am[data-run='true'][data-state='ok'] .am__drop--c { animation: am-splash-right 1s ease-out 0.05s both; }

    @keyframes am-float { 50% { transform: translateY(-3px); } }
    @keyframes am-shadow { 50% { transform: scaleX(0.86); opacity: 0.7; } }
    @keyframes am-pop { 0% { transform: scale(0.82, 1.14); } 60% { transform: scale(1.06, 0.94); } 100% { transform: scale(1); } }
    @keyframes am-blink { 0%, 93%, 100% { transform: scaleY(1); } 96% { transform: scaleY(0.08); } }
    @keyframes am-ripple { 0% { transform: scale(0.4); opacity: 0.65; } 100% { transform: scale(1.2); opacity: 0; } }
    @keyframes am-tilt { 0%, 100% { transform: rotate(-4deg); } 50% { transform: rotate(4deg); } }
    @keyframes am-pulse { 50% { opacity: 0.55; } }
    @keyframes am-shake { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-2.2px); } 75% { transform: translateX(2.2px); } }
    @keyframes am-splash-up { 0% { transform: translateY(8px); opacity: 0; } 30% { opacity: 1; } 100% { transform: translateY(-12px); opacity: 0; } }
    @keyframes am-splash-left { 0% { transform: translate(8px, 8px); opacity: 0; } 30% { opacity: 1; } 100% { transform: translate(-6px, -8px); opacity: 0; } }
    @keyframes am-splash-right { 0% { transform: translate(-8px, 8px); opacity: 0; } 30% { opacity: 1; } 100% { transform: translate(6px, -8px); opacity: 0; } }

    /* Sin transparencias en el sistema: el cristal pasa a color sólido, sin brillos translúcidos. */
    @media (prefers-reduced-transparency: reduce) {
      .am__glow, .am__gloss, .am__ripples { display: none; }
      .am__shadow { fill: rgba(8, 60, 100, 0.5); }
    }
  }
</style>
