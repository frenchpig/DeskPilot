<script lang="ts">
  import { CLIP_FACES, clipLine } from './clip-mascot.ts';
  import { mascotRun } from './mascot-run.svelte.ts';
  import { SVG_SIZE } from './mascot-size.ts';
  import type { FigureProps } from './mascot.ts';
  import PoseGlyph from './PoseGlyph.svelte';

  /**
   * «Koi»: asistente original de la piel Frutiger Aero (id `clip` por compatibilidad con lo guardado). Un pez koi de
   * cristal redondo, con mancha en la cabeza, aletas que hacen de orejas, cola que ondea, ojos grandes y cejas
   * expresivas. En el tamaño `md` (pie del
   * árbol y Apariencia) lleva al lado una burbuja con una frase corta según el estado o la herramienta (`CLIP_LINES`); en
   * `sm` (cabecera del panel) y `xs` (chat, que ya rotula «Trabajando…») va sin burbuja, para no tapar contenido.
   * Se mueve solo con transform/opacity y solo con movimiento completo, con foco y con uso reciente.
   */
  let { mood, pose = null, size = 'md' }: FigureProps = $props();

  const uid = $props.id();
  const face = $derived(CLIP_FACES[mood]);
  const line = $derived(clipLine(mood, pose));
  const run = $derived(mascotRun.running);
  const holding = $derived(pose !== null && pose !== 'ready' && mood === 'running');

  $effect(() => mascotRun.watch());
</script>

<div class="ca-cq" data-size={size} data-run={run} aria-hidden="true"><div class="ca-wrap">
  <svg class="ca" viewBox="0 0 72 84" width={SVG_SIZE[size][0]} height={SVG_SIZE[size][1]} focusable="false" data-state={mood} data-run={run} data-size={size} data-pose={pose}>
    <defs>
      <linearGradient id="{uid}-body" x1="0.15" y1="0" x2="0.7" y2="1">
        <stop offset="0" style="stop-color: var(--ca-top)" />
        <stop offset="0.5" style="stop-color: var(--ca-mid)" />
        <stop offset="1" style="stop-color: var(--ca-bottom)" />
      </linearGradient>
      <linearGradient id="{uid}-rim" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#ffffff" stop-opacity="0.95" />
        <stop offset="0.5" stop-color="#ffffff" stop-opacity="0.35" />
        <stop offset="1" stop-color="#bff1ff" stop-opacity="0.9" />
      </linearGradient>
      <linearGradient id="{uid}-gloss" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffffff" stop-opacity="0.9" />
        <stop offset="1" stop-color="#ffffff" stop-opacity="0.05" />
      </linearGradient>
    </defs>

    <ellipse class="ca__shadow" cx="36" cy="81" rx="20" ry="2.6" />

    <g class="ca__float">
      <g class="ca__pose">
        {#key mood}
          <g class="ca__pop">
            <g class="ca__tail">
              <path class="ca__fin" d="M36 64 C27 70 14 74 6 84 C12 86 20 84 26 82 C28 85 32 86 36 82 C40 86 44 85 46 82 C52 84 60 86 66 84 C58 74 45 70 36 64 Z" fill="url(#{uid}-body)" stroke="url(#{uid}-rim)" stroke-width="1.2" stroke-linejoin="round" />
              <path class="ca__rays" d="M36 68 L14 82 M36 69 L26 83 M36 69 L36 82 M36 69 L46 83 M36 68 L58 82" />
            </g>

            <g class="ca__ear ca__ear--l"><g class="ca__earw ca__earw--l"><g class="ca__fin-at" transform="translate(12 58) rotate(-62)"><path class="ca__fin" d="M0 0 C-7 -3 -11 -12 -6 -22 C-1 -18 5 -11 4 -3 Z" fill="url(#{uid}-body)" stroke="url(#{uid}-rim)" stroke-width="1.2" stroke-linejoin="round" /><path class="ca__rays" d="M0 -1 L-5 -17 M1 -1 L-1 -16 M2 -1 L2 -12" /></g></g></g>
            <g class="ca__ear ca__ear--r"><g class="ca__earw ca__earw--r"><g class="ca__fin-at" transform="translate(60 58) rotate(62)"><path class="ca__fin" d="M0 0 C7 -3 11 -12 6 -22 C1 -18 -5 -11 -4 -3 Z" fill="url(#{uid}-body)" stroke="url(#{uid}-rim)" stroke-width="1.2" stroke-linejoin="round" /><path class="ca__rays" d="M0 -1 L5 -17 M-1 -1 L1 -16 M-2 -1 L-2 -12" /></g></g></g>

            <path class="ca__crest" d="M36 29 C32 23 29 15 24 8 C31 10 35 14 36 18 C37 14 41 10 48 8 C43 15 40 23 36 29 Z" fill="url(#{uid}-body)" stroke="url(#{uid}-rim)" stroke-width="1.2" stroke-linejoin="round" />
            <path class="ca__body" d="M36 28 C54 28 63 42 63 53 C63 66 52 75 36 75 C20 75 9 66 9 53 C9 42 18 28 36 28 Z" fill="url(#{uid}-body)" stroke="url(#{uid}-rim)" stroke-width="1.6" stroke-linejoin="round" />
            <path class="ca__blot" d="M50 55 C57 54 61 59 59 65 C56 70 49 69 47 64 C46 60 47 56 50 55 Z" />
            <path class="ca__blot ca__blot--w" d="M13 52 C18 50 22 54 20 60 C18 64 12 63 11 58 C10 55 11 53 13 52 Z" />
            <path class="ca__patch" d="M36 28.5 C44 28.5 51 32 54 38 C47 36 42 39 36 38 C30 39 25 36 18 38 C21 32 28 28.5 36 28.5 Z" />
            <path class="ca__scales" d="M20 66 Q25 62 30 66 M30 66 Q35 62 40 66 M40 66 Q45 62 50 66 M25 71 Q30 67 35 71 M35 71 Q40 67 45 71 M16 59 Q20 55 24 59 M48 59 Q52 55 56 59" />
            <path class="ca__gill" d="M13 56 C14 61 16 65 19 68 M59 56 C58 61 56 65 53 68" />
            <path class="ca__barbel" d="M29 65 C24 64 20 67 21 72 M43 65 C48 64 52 67 51 72" />
            <ellipse class="ca__cheek" cx="19.5" cy="56" rx="4" ry="2.6" />
            <ellipse class="ca__cheek" cx="52.5" cy="56" rx="4" ry="2.6" />

            <g class="ca__face" transform="translate(0 -5)">
              <path class="ca__brow ca__brow--l" d={face.brows[0]} />
              <path class="ca__brow ca__brow--r" d={face.brows[1]} />
              <g class="ca__eyes">
                {#each [29, 43] as x (x)}
                  {#if face.eyes === 'cross'}
                    <path class="ca__mark" d="M{x - 3.4} 49.8 L{x + 3.4} 57.2 M{x + 3.4} 49.8 L{x - 3.4} 57.2" />
                  {:else if face.eyes === 'closed'}
                    <path class="ca__mark" d="M{x - 4.6} 54 Q{x} 58 {x + 4.6} 54" />
                  {:else if face.eyes === 'happy'}
                    <path class="ca__mark ca__mark--thick" d="M{x - 4.6} 56 Q{x} 48.5 {x + 4.6} 56" />
                  {:else}
                    <g class="ca__eye">
                      <ellipse class="ca__sclera" cx={x} cy="53.5" rx="5.1" ry="6.2" />
                      <ellipse class="ca__pupil" cx={x + face.look[0]} cy={53.8 + face.look[1]} rx="2.9" ry="3.4" />
                      <circle class="ca__glint" cx={x + face.look[0] - 1} cy={52.2 + face.look[1]} r="1" />
                      {#if face.eyes === 'half'}<rect class="ca__lid" x={x - 5.4} y="46.6" width="10.8" height="6" />{/if}
                    </g>
                  {/if}
                {/each}
              </g>
              {#if face.mouth === 'smile'}<path class="ca__mouth" d="M32 63 Q36 66.5 40 63" />
              {:else if face.mouth === 'open'}<path class="ca__mouth ca__mouth--fill" d="M31.5 62 Q36 69.5 40.5 62 Z" />
              {:else if face.mouth === 'frown'}<path class="ca__mouth" d="M32 65.5 Q36 61.8 40 65.5" />
              {:else if face.mouth === 'small'}<ellipse class="ca__mouth ca__mouth--fill" cx="36" cy="63.6" rx="2" ry="2.4" />
              {:else}<path class="ca__mouth" d="M33 64 L39 64" />{/if}
            </g>

            <path class="ca__gloss" d="M20 42 C22 35 28 31 35 31 C29 33.5 25 38 23 45 C22 47 19.4 45 20 42 Z" fill="url(#{uid}-gloss)" />
            <ellipse class="ca__gloss ca__gloss--dot" cx="50" cy="68" rx="2.6" ry="1.5" fill="#ffffff" />
          </g>
        {/key}
      </g>

      {#if mood === 'waiting'}
        <g class="ca__q"><circle cx="36" cy="9" r="7.5" /><text x="36" y="13.6" text-anchor="middle">?</text></g>
      {/if}
      {#if holding && pose}
        <g class="ca__tool"><circle cx="63" cy="22" r="10" /><g transform="translate(53.5 12.5) scale(0.95)"><PoseGlyph {pose} {run} /></g></g>
      {/if}
      {#if mood === 'ok'}
        <g class="ca__spark">
          <path class="ca__star ca__star--a" d="M36 4 L37.6 8.4 L42 10 L37.6 11.6 L36 16 L34.4 11.6 L30 10 L34.4 8.4 Z" />
          <path class="ca__star ca__star--b" d="M8 34 L9 36.8 L11.8 37.8 L9 38.8 L8 41.6 L7 38.8 L4.2 37.8 L7 36.8 Z" />
          <path class="ca__star ca__star--c" d="M65 36 L66 38.8 L68.8 39.8 L66 40.8 L65 43.6 L64 40.8 L61.2 39.8 L64 38.8 Z" />
        </g>
      {/if}
    </g>
  </svg>
  {#if size === 'md'}
    {#key line}<p class="ca__bubble">{line}</p>{/key}
  {/if}
</div></div>

<style>
  @layer components {
    /* La burbuja va al lado del koi mientras haya sitio; en una celda estrecha pasa encima. Siempre dentro del flujo. */
    .ca-cq { flex: none; user-select: none; }
    .ca-cq[data-size='md'] { width: 100%; min-width: 0; container-type: inline-size; }
    .ca-wrap { display: flex; align-items: flex-end; gap: 10px; }

    .ca {
      --ca-top: #fff3e2; --ca-mid: #ffa14e; --ca-bottom: #e4531f; --ca-patch: #d92f2f;
      display: block; flex: none; overflow: visible;
    }
    .ca[data-state='waiting'] { --ca-top: #fff8e0; --ca-mid: #ffcb55; --ca-bottom: #e98d20; --ca-patch: #e0662a; }
    .ca[data-state='ok'] { --ca-top: #e6fff0; --ca-mid: #62dba6; --ca-bottom: #1b9c76; --ca-patch: #f2b63d; }
    .ca[data-state='error'] { --ca-top: #ffeef0; --ca-mid: #ff8793; --ca-bottom: #b8283d; --ca-patch: #7d1426; }
    .ca[data-state='killed'] { --ca-top: #eef3f6; --ca-mid: #b7c6d0; --ca-bottom: #7d92a0; --ca-patch: #5d717e; }

    .ca * { transform-box: fill-box; transform-origin: center; }
    .ca .ca__fin-at { transform-box: view-box; transform-origin: 0 0; }
    .ca__shadow { fill: rgba(8, 60, 100, 0.28); }
    .ca__patch { fill: var(--ca-patch); opacity: 0.85; }
    .ca__blot { fill: var(--ca-patch); opacity: 0.55; }
    .ca__blot--w { fill: #ffffff; opacity: 0.6; }
    .ca__fin { opacity: 0.92; }
    .ca__rays { fill: none; stroke: #ffffff; stroke-width: 0.8; stroke-linecap: round; opacity: 0.5; }
    .ca__gill { fill: none; stroke: var(--ca-bottom); stroke-width: 1.2; stroke-linecap: round; opacity: 0.5; }
    .ca__barbel { fill: none; stroke: var(--ca-bottom); stroke-width: 1.3; stroke-linecap: round; }
    .ca__scales { fill: none; stroke: #ffffff; stroke-width: 1; stroke-linecap: round; opacity: 0.45; }
    .ca__cheek { fill: #ff6f8f; opacity: 0.35; }
    .ca .ca__tail { transform-origin: 50% 0%; }
    .ca .ca__ear--l, .ca .ca__earw--l { transform-origin: 85% 92%; }
    .ca .ca__ear--r, .ca .ca__earw--r { transform-origin: 15% 92%; }
    .ca[data-state='ok'] .ca__ear--l { transform: rotate(-16deg); }
    .ca[data-state='ok'] .ca__ear--r { transform: rotate(16deg); }
    .ca[data-state='error'] .ca__ear--l, .ca[data-state='killed'] .ca__ear--l { transform: rotate(26deg); }
    .ca[data-state='error'] .ca__ear--r, .ca[data-state='killed'] .ca__ear--r { transform: rotate(-26deg); }
    .ca__gloss--dot { opacity: 0.7; }
    .ca__sclera { fill: #ffffff; stroke: rgba(10, 42, 74, 0.35); stroke-width: 0.7; }
    .ca__pupil { fill: #0a2a4a; }
    .ca__glint { fill: #ffffff; }
    .ca__lid { fill: var(--ca-mid); }
    .ca__brow, .ca__mark, .ca__mouth { fill: none; stroke: #0a2a4a; stroke-linecap: round; stroke-linejoin: round; }
    .ca__brow { stroke-width: 2.2; }
    .ca__mark, .ca__mouth { stroke-width: 1.9; }
    .ca__mark--thick { stroke-width: 2.3; }
    .ca__mouth--fill { fill: #0a2a4a; stroke-width: 1; }
    .ca__q circle { fill: #fff3b0; stroke: #ffffff; stroke-width: 1.2; }
    .ca__q text { font: 700 12px var(--font-sans, sans-serif); fill: #a35a00; }
    .ca__star { fill: #fff7c2; stroke: #ffffff; stroke-width: 0.6; opacity: 0; }
    .ca__tool { color: #0a4f7c; }
    .ca__tool circle:first-child { fill: #f3fbff; stroke: #ffffff; stroke-width: 1.2; }

    /* Burbuja de cristal: dentro del flujo, así que empuja el contenido en vez de taparlo. */
    .ca__bubble {
      position: relative; flex: 1 1 0; min-width: 0; max-width: 176px; margin: 0 0 14px; padding: 7px 10px;
      border: 1px solid rgba(255, 255, 255, 0.95); border-radius: 12px; outline: 1px solid rgba(40, 140, 200, 0.35);
      background: linear-gradient(180deg, #ffffff 0%, #e9f8ff 100%); box-shadow: 0 2px 8px rgba(8, 60, 100, 0.22);
      color: #0a2a4a; font-size: var(--fs-1); line-height: 1.3; text-wrap: balance;
    }
    .ca__bubble::before {
      content: ''; position: absolute; inset: auto auto 10px -5px; width: 9px; height: 9px;
      background: #f3fbff; border-left: 1px solid rgba(255, 255, 255, 0.95); border-bottom: 1px solid rgba(40, 140, 200, 0.35); transform: rotate(45deg);
    }
    .ca-cq[data-run='true'] .ca__bubble { animation: ca-bubble 0.4s var(--spring-bounce, cubic-bezier(0.34, 1.56, 0.64, 1)) both; }

    /* Animación: solo transform y opacity. Solo corre con data-run='true'. */
    .ca[data-run='true'] .ca__float { animation: ca-float 3.8s ease-in-out infinite; }
    .ca[data-run='true'][data-state='running'] .ca__float { animation-duration: 1.9s; }
    .ca[data-run='true'] .ca__shadow { animation: ca-shadow 3.8s ease-in-out infinite; }
    .ca[data-run='true'][data-state='running'] .ca__shadow { animation-duration: 1.9s; }
    .ca[data-run='true'] .ca__pop { animation: ca-pop 0.7s var(--spring-bounce, cubic-bezier(0.34, 1.56, 0.64, 1)) both; }
    .ca[data-run='true'] .ca__tail { animation: ca-tail 1.8s ease-in-out infinite; }
    .ca[data-run='true'][data-state='running'] .ca__tail { animation-duration: 0.7s; }
    .ca[data-run='true'] .ca__eye { animation: ca-blink 4.6s ease-in-out infinite; }
    .ca[data-run='true'][data-state='idle'] .ca__earw--l { animation: ca-ear-l 4.6s ease-in-out infinite; }
    .ca[data-run='true'][data-state='idle'] .ca__earw--r { animation: ca-ear-r 4.6s ease-in-out 0.4s infinite; }
    .ca[data-run='true'][data-state='running'] .ca__earw--l { animation: ca-ear-l 0.9s ease-in-out infinite; }
    .ca[data-run='true'][data-state='running'] .ca__earw--r { animation: ca-ear-r 0.9s ease-in-out 0.45s infinite; }
    .ca[data-run='true'][data-state='waiting'] .ca__pose { animation: ca-tilt 2.8s ease-in-out infinite; }
    .ca[data-run='true'][data-state='waiting'] .ca__brow--r { animation: ca-brow 1.6s ease-in-out infinite; }
    .ca[data-run='true'][data-state='waiting'] .ca__q { animation: ca-pulse 1.4s ease-in-out infinite; }
    .ca[data-run='true'][data-state='ok'] .ca__pose { animation: ca-hop 0.9s var(--spring-bounce, cubic-bezier(0.34, 1.56, 0.64, 1)) both; }
    .ca[data-run='true'][data-state='ok'] .ca__star--a { animation: ca-twinkle 1.1s ease-out both; }
    .ca[data-run='true'][data-state='ok'] .ca__star--b { animation: ca-twinkle 1.1s ease-out 0.15s both; }
    .ca[data-run='true'][data-state='ok'] .ca__star--c { animation: ca-twinkle 1.1s ease-out 0.3s both; }
    .ca[data-state='ok'] .ca__star { opacity: 0.9; }
    .ca[data-run='true'][data-state='ok'] .ca__star { opacity: 0; }
    .ca[data-run='true'][data-state='error'] .ca__pose { animation: ca-shake 0.5s ease-in-out 3; }

    @keyframes ca-float { 50% { transform: translateY(-3px); } }
    @keyframes ca-shadow { 50% { transform: scaleX(0.86); opacity: 0.7; } }
    @keyframes ca-pop { 0% { transform: scale(0.84, 1.12); } 60% { transform: scale(1.05, 0.95); } 100% { transform: scale(1); } }
    @keyframes ca-blink { 0%, 92%, 100% { transform: scaleY(1); } 95% { transform: scaleY(0.08); } }
    @keyframes ca-ear-l { 0%, 100% { transform: rotate(0); } 50% { transform: rotate(-7deg); } }
    @keyframes ca-ear-r { 0%, 100% { transform: rotate(0); } 50% { transform: rotate(7deg); } }
    @keyframes ca-tail { 0%, 100% { transform: rotate(-7deg); } 50% { transform: rotate(7deg); } }
    @keyframes ca-tilt { 0%, 100% { transform: rotate(-4deg); } 50% { transform: rotate(4deg); } }
    @keyframes ca-brow { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-2.2px); } }
    @keyframes ca-pulse { 50% { opacity: 0.55; } }
    @keyframes ca-hop { 0% { transform: translateY(0); } 35% { transform: translateY(-9px); } 100% { transform: translateY(0); } }
    @keyframes ca-twinkle { 0% { transform: scale(0.2); opacity: 0; } 35% { transform: scale(1.15); opacity: 1; } 100% { transform: scale(0.8); opacity: 0; } }
    @keyframes ca-shake { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-2.2px); } 75% { transform: translateX(2.2px); } }
    @keyframes ca-bubble { 0% { transform: translateY(5px) scale(0.94); opacity: 0; } 100% { transform: none; opacity: 1; } }

    /* En una celda estrecha la burbuja pasa encima del koi, con la cola hacia abajo. */
    @container (max-width: 188px) {
      .ca-wrap { flex-direction: column; align-items: center; gap: 8px; }
      .ca__bubble { order: -1; flex: none; width: 100%; margin-bottom: 0; }
      .ca__bubble::before { inset: auto auto -5px 50%; margin-left: -5px; transform: rotate(-45deg); }
    }

    /* Sin transparencias en el sistema: el cristal pasa a color sólido, sin brillos translúcidos. */
    @media (prefers-reduced-transparency: reduce) {
      .ca__gloss { display: none; }
      .ca__shadow { fill: rgba(8, 60, 100, 0.5); }
    }
  }
</style>
