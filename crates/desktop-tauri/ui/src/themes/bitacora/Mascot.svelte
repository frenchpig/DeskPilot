<script lang="ts">
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import PoseGlyph from '../../features/shell/PoseGlyph.svelte';
  import type { FigureProps } from '../../features/shell/mascot.ts';
  import type { MotionLevel } from '../../lib/motion/engine.ts';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import { MOTION } from './motion.config.ts';
  import type { MascotHandle } from './mascot/controller.ts';
  import { ANCHOR, GLYPH_AT, SIZE, SPARKS, dotAt, raysPath, sparkPath, variantOf } from './mascot-shapes.ts';

  /**
   * Mascotas de la bitácora. `kind` elige entre tres figuras del campamento: «malvavisco» (el del palo, que se tuesta),
   * «sonda» (exploradora con lente) y «fogata». Las tres cubren los seis estados (`mood`) y las siete poses. Los huecos
   * `md` y `sm` las dibujan en three.js (un canvas por mascota que comparte un renderizador por resolución; el módulo se
   * importa al montar y se libera al desmontar). El hueco `xs`, la falta de WebGL, el exceso de contextos y la pérdida del
   * contexto usan el SVG: en `waiting` dibuja el anillo del bucle de 22 min y en `killed` queda quieto y apagado. Todo el
   * movimiento del SVG vive en `mascot.css` (por `[data-state]`, solo transform/opacity) y se detiene sin foco, tras 10 s
   * sin uso o con movimiento nulo.
   */
  let { kind = 'bitacora-malvavisco', mood, pose = null, size = 'md' }: FigureProps = $props();

  const variant = $derived(variantOf(kind));
  const anchor = $derived(ANCHOR[variant]);
  const dot = $derived(dotAt(anchor));
  const run = $derived(mascotRun.running);
  /** Sostiene el utensilio de la pose solo mientras trabaja (como el resto de mascotas de SVG). */
  const holding = $derived(pose !== null && pose !== 'ready' && mood === 'running');
  const px = $derived(SIZE[size]);

  let cv = $state<HTMLCanvasElement>();
  let fallback = $state(false);
  let ready = $state(false);
  const canvasMode = $derived(size !== 'xs' && !fallback);
  const side = $derived(size === 'md' ? MOTION.mascot.res.md : MOTION.mascot.res.sm);

  /** Sin foco de la ventana o sin movimiento no se anima; con la interfaz en reposo baja a la mitad de ritmo. */
  const level = (): MotionLevel => (!prefs.active || prefs.effective === 'none' ? 'none' : mascotRun.running ? prefs.effective : 'subtle');

  $effect(() => mascotRun.watch());

  /**
   * Crea la mascota de three.js al montar el canvas (el módulo se importa aquí para que el inicio de la app no cargue
   * three.js) y la libera al desmontar. Si no hay WebGL o no quedan contextos, pasa al SVG.
   */
  $effect(() => {
    const canvas = cv;
    if (!canvas || size === 'xs') return;
    let mine: MascotHandle | null = null;
    let gone = false;
    void import('./mascot/controller.ts')
      .then(({ createMascot }) => {
        if (gone) return;
        mine = createMascot(canvas, { size: size === 'md' ? 'md' : 'sm', getMood: () => mood, getKind: () => kind, getLevel: level, onLost: () => { fallback = true; } });
        ready = true;
      })
      .catch(() => {
        if (!gone) fallback = true;
      });
    return () => {
      gone = true;
      ready = false;
      mine?.destroy();
    };
  });
</script>

<svg class="bm" viewBox="0 0 100 100" width={px} height={px} aria-hidden="true" focusable="false" data-kind={variant} data-state={mood} data-run={run} data-size={size} data-pose={pose}>
  {#snippet mouths(x: number, y: number)}
    <g transform="translate({x} {y})" stroke-width="1.8" stroke-linecap="round" fill="none">
      <path class="bm__mouth bm__mouth--smile" d="M-5 0q5 4.5 10 0" />
      <path class="bm__mouth bm__mouth--flat" d="M-3 1h6" />
      <path class="bm__mouth bm__mouth--grin" d="M-6 -1.5q6 8 12 0" />
      <path class="bm__mouth bm__mouth--wobble" d="M-5 3q2.5 -4 5 0t5 0" />
    </g>
  {/snippet}

  {#if canvasMode}
    <foreignObject class="bm__gl" x="0" y="0" width="100" height="100"><canvas bind:this={cv} width={side} height={side}></canvas></foreignObject>
  {/if}
  {#if !(canvasMode && ready)}
  <!-- Anillo del bucle (22 min): pista punteada + arco de progreso con su marcador. Solo se ve en «waiting». -->
  <g class="bm__loop">
    <circle class="bm__loop-track" cx={anchor.x} cy={anchor.y} r={anchor.r} stroke="currentColor" stroke-width="1.4" stroke-dasharray="1.5 3.5" stroke-linecap="round" opacity="0.7" data-detail />
    <circle class="bm__loop-arc" cx={anchor.x} cy={anchor.y} r={anchor.r} pathLength="100" stroke-width="3" stroke-dasharray="72 28" stroke-dashoffset="25" stroke-linecap="round" />
    <circle class="bm__loop-dot" cx={dot.x} cy={dot.y} r="3.6" />
  </g>

  <!-- Supernova (solo «error») -->
  <g class="bm__nova" stroke-width="3" stroke-linecap="round" fill="none">
    <circle class="bm__nova-wave" cx={anchor.x} cy={anchor.y} r={anchor.r - 3} stroke-width="2" />
    <path class="bm__nova-rays" d={raysPath(anchor)} />
  </g>

  {#if variant === 'malvavisco'}
    <g class="bm__figure">
      <path class="bm__stick" d="M22 96L58 47" stroke-width="3.4" stroke-linecap="round" />
      <path class="bm__stick-grain" d="M25 92l3-1M31 84l3-1M38 75l3-1" stroke-width="1" stroke-linecap="round" opacity="0.6" data-detail />
      <circle class="bm__halo" cx="60" cy="34" r="27" />
      <g class="bm__mallow">
        <rect class="bm__body" x="43" y="15" width="34" height="38" rx="13" stroke-width="1.6" />
        <rect class="bm__body bm__body--toast" x="43" y="15" width="34" height="38" rx="13" stroke-width="1.6" />
        <rect class="bm__shine" x="47" y="19" width="7" height="26" rx="3.5" data-detail />
        <g class="bm__char" data-detail>
          <ellipse cx="50" cy="47" rx="7.5" ry="5" />
          <ellipse cx="72" cy="45" rx="5" ry="6.5" />
          <ellipse cx="60" cy="17.5" rx="11" ry="3.2" />
          <ellipse cx="46" cy="30" rx="3" ry="6" />
        </g>
        <g class="bm__face">
          <g class="bm__eyes"><circle cx="53" cy="32" r="2" /><circle cx="67" cy="32" r="2" /></g>
          <path class="bm__eyes-x" d="M50.5 29.5l5 5m0-5l-5 5M64.5 29.5l5 5m0-5l-5 5" stroke-width="1.8" stroke-linecap="round" />
          <ellipse class="bm__cheeks" cx="49.5" cy="38.5" rx="3" ry="2" data-detail />
          <ellipse class="bm__cheeks" cx="70.5" cy="38.5" rx="3" ry="2" data-detail />
          {@render mouths(60, 40)}
        </g>
      </g>
    </g>
  {:else if variant === 'sonda'}
    <g class="bm__figure">
      <circle class="bm__halo" cx="50" cy="54" r="34" />
      <path class="bm__beam" d="M50 54L18 8H82Z" data-detail />
      <g class="bm__float">
        <path class="bm__antenna" d="M50 27V11" stroke-width="2.4" stroke-linecap="round" />
        <circle class="bm__bulb" cx="50" cy="8.5" r="3.6" stroke-width="1.2" />
        <rect class="bm__fin" x="14" y="46" width="10" height="17" rx="4" stroke-width="1.6" />
        <rect class="bm__fin" x="76" y="46" width="10" height="17" rx="4" stroke-width="1.6" />
        <g class="bm__thruster">
          <path class="bm__nozzle" d="M41 79L59 79L56 87L44 87Z" stroke-width="1.4" stroke-linejoin="round" />
          <path class="bm__flame-jet" d="M44 88Q50 104 56 88Z" />
        </g>
        <circle class="bm__body" cx="50" cy="54" r="28" stroke-width="2" />
        <path class="bm__band" d="M22.5 60Q50 74 77.5 60" stroke-width="3" stroke-linecap="round" fill="none" data-detail />
        <circle class="bm__lens-ring" cx="50" cy="52" r="16" stroke-width="2" />
        <circle class="bm__iris" cx="50" cy="52" r="11" />
        <g class="bm__eyes"><circle class="bm__pupil" cx="50" cy="52" r="5" /></g>
        <circle class="bm__glint" cx="45.5" cy="47.5" r="2.2" data-detail />
        <path class="bm__eyes-x" d="M42 44l16 16m0-16l-16 16" stroke-width="2.6" stroke-linecap="round" />
        <path class="bm__crack" d="M64 30l-6 9 5 4-4 8" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" fill="none" data-detail />
        <ellipse class="bm__cheeks" cx="31" cy="64" rx="3" ry="2" data-detail />
        <ellipse class="bm__cheeks" cx="69" cy="64" rx="3" ry="2" data-detail />
        <g class="bm__face">{@render mouths(50, 71)}</g>
      </g>
    </g>
  {:else}
    <g class="bm__figure">
      <circle class="bm__halo" cx="50" cy="60" r="32" />
      <g class="bm__smoke" fill="none" stroke-width="3" stroke-linecap="round" data-detail>
        <path class="bm__wisp" d="M44 40q-7-8 0-15t0-14" />
        <path class="bm__wisp bm__wisp--b" d="M58 36q7-8 0-15t0-12" />
      </g>
      <g class="bm__flame">
        <path class="bm__fire bm__fire--outer" d="M50 14C66 34 76 48 72 64C70 76 60 82 50 82C40 82 30 76 28 64C24 48 36 38 50 14Z" />
        <path class="bm__fire bm__fire--mid" d="M50 34C60 48 66 56 63 67C61 75 56 78 50 78C44 78 39 75 37 67C34 56 42 48 50 34Z" />
        <ellipse class="bm__fire bm__fire--heart" cx="50" cy="73" rx="9" ry="5.5" data-detail />
        <g class="bm__face">
          <g class="bm__eyes"><circle cx="44.5" cy="60" r="2" /><circle cx="55.5" cy="60" r="2" /></g>
          <path class="bm__eyes-x" d="M42 57.5l5 5m0-5l-5 5M53 57.5l5 5m0-5l-5 5" stroke-width="1.7" stroke-linecap="round" />
          <ellipse class="bm__cheeks" cx="40.5" cy="66" rx="2.6" ry="1.8" data-detail />
          <ellipse class="bm__cheeks" cx="59.5" cy="66" rx="2.6" ry="1.8" data-detail />
          {@render mouths(50, 66.5)}
        </g>
      </g>
      <ellipse class="bm__coal" cx="50" cy="78" rx="11" ry="3.4" data-detail />
      <path class="bm__log bm__log--a" d="M17 82L83 90" stroke-width="9" stroke-linecap="round" />
      <path class="bm__log bm__log--b" d="M83 82L17 90" stroke-width="9" stroke-linecap="round" />
      <ellipse class="bm__stone" cx="14" cy="91" rx="6" ry="4" data-detail />
      <ellipse class="bm__stone" cx="86" cy="91" rx="6" ry="4" data-detail />
    </g>
  {/if}

  <!-- Chispas (solo «running») -->
  <g class="bm__sparks" data-detail>
    {#each SPARKS[variant] as s, i (i)}
      <g transform="translate({s[0]} {s[1]})"><path class="bm__spark" style="animation-delay: {-i * 0.3}s" d={sparkPath(s[2])} /></g>
    {/each}
  </g>

  <!-- Destello de «ok» -->
  <path class="bm__mark-ok" d="M84 6l2.2 6.3L92.5 14.5 86.2 16.7 84 23 81.8 16.7 75.5 14.5 81.8 12.3z" stroke-width="1.2" stroke-linejoin="round" />
  {/if}

  {#if holding && pose}
    <g class="bm__tool" transform="translate({GLYPH_AT[variant][0]} {GLYPH_AT[variant][1]})" data-detail><PoseGlyph {pose} {run} /></g>
  {/if}
</svg>
