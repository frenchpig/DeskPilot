<script lang="ts">
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import type { FigureProps } from '../../features/shell/mascot.ts';
  import type { MotionLevel } from '../../lib/motion/engine.ts';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import type { MascotHandle } from './mascot/controller.ts';
  import { CANVAS_SCALE, RENDER_RATIO, SIZE_PX, orbKindOf, orbMoodOf } from './mascot/model.ts';

  /**
   * Mascota de Neo Wiwo: el Thinking Orb en three.js, con cara, antena con inercia, mirada que sigue al cursor, parpadeo,
   * salto al tocarlo y una pose por estado. Los huecos `md` y `sm` dibujan en un canvas que se crea al montar y se libera al
   * desmontar (three.js y anime.js se cargan bajo demanda, no en el inicio de la app). Los huecos `xs` (filas del chat y
   * del swarm, que pueden ser muchas), la falta de WebGL y el exceso de contextos usan un orbe de CSS de dos capas.
   */
  let { kind = 'orb', mood, pose = null, size = 'md' }: FigureProps = $props();

  const figure = $derived(orbKindOf(kind));
  const orbState = $derived(orbMoodOf(mood));
  const ancho = $derived(SIZE_PX[figure][size]);
  const lienzo = $derived(Math.round(ancho * CANVAS_SCALE));
  const run = $derived(mascotRun.running);
  let cv = $state<HTMLCanvasElement>();
  let fallback = $state(false);
  let handle: MascotHandle | null = null;

  /** Con la ventana sin foco o sin movimiento no se anima; con la interfaz en reposo baja a la mitad de fotogramas. */
  const level = (): MotionLevel => (!prefs.active || prefs.effective === 'none' ? 'none' : mascotRun.running ? prefs.effective : 'subtle');

  $effect(() => mascotRun.watch());

  /**
   * Crea el controlador al montar el canvas (el módulo se importa aquí para que el inicio de la app no cargue three.js).
   * Si el navegador no ofrece WebGL o ya hay demasiados contextos abiertos, pasa al orbe de CSS.
   */
  $effect(() => {
    const canvas = cv;
    if (!canvas || size === 'xs') return;
    let mine: MascotHandle | null = null;
    let gone = false;
    void import('./mascot/controller.ts')
      .then(({ createMascot }) => {
        if (gone) return;
        mine = createMascot(canvas, { kind: figure, mood: orbState, rich: size === 'md', size: size === 'md' ? 'md' : 'sm', level });
        handle = mine;
      })
      .catch(() => {
        if (!gone) fallback = true;
      });
    return () => {
      gone = true;
      mine?.destroy();
      handle = null;
    };
  });

  $effect(() => handle?.setMood(orbState));
  $effect(() => handle?.setKind(figure));

  const css = $derived(size === 'xs' || fallback);
  const px = $derived(Math.round(lienzo * RENDER_RATIO));
</script>

<span class="gm gm-fig" aria-hidden="true" data-kind={figure} data-state={mood} data-run={run} data-size={size} data-pose={pose} style="--gm-ancho: {ancho}px">
  {#if css}
    <span class="gm-body"><span class="gm-eye"></span><span class="gm-eye"></span></span>
  {:else}
    <canvas bind:this={cv} width={px} height={px} style="width: {lienzo}px; height: {lienzo}px"></canvas>
  {/if}
</span>

<style>
  @layer components {
    .gm {
      position: relative;
      display: block;
      flex: none;
      width: var(--gm-ancho);
      height: var(--gm-ancho);
      overflow: visible;
      user-select: none;
    }
    .gm canvas {
      position: absolute;
      left: 50%;
      top: 50%;
      translate: -50% -50%;
      max-width: none;
      max-height: none;
      pointer-events: none;
    }
    .gm-body {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 18%;
      border-radius: 50%;
      background: radial-gradient(circle at 34% 28%, #d8d8ff 0, #6e6eff 28%, #4242ff 58%, #2525c8 100%);
      box-shadow: 0 0 0 1.5px rgba(59, 255, 0, 0.55), 0 1px 4px rgba(37, 37, 200, 0.35);
      transform-origin: 50% 100%;
    }
    .gm-eye {
      width: 14%;
      height: 24%;
      border-radius: 50%;
      background: #13134d;
    }
    .gm[data-state='error'] .gm-body,
    .gm[data-state='killed'] .gm-body {
      background: radial-gradient(circle at 34% 28%, #ffd8d0 0, #e0554a 40%, #8a1f1a 100%);
      box-shadow: 0 0 0 1.5px rgba(255, 74, 61, 0.6);
    }
    .gm[data-state='waiting'] .gm-body { box-shadow: 0 0 0 2px #3bff00, 0 0 8px rgba(59, 255, 0, 0.6); }
    .gm[data-state='idle'] .gm-eye,
    .gm[data-state='ok'] .gm-eye { height: 8%; align-self: center; }
    .gm[data-run='true'][data-state='running'] .gm-body { animation: gm-breathe 1.4s ease-in-out infinite; }
    @keyframes gm-breathe {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.07, 0.95); }
    }
    @media (prefers-reduced-motion: reduce) {
      .gm-body { animation: none !important; }
    }
    :global(:root[data-motion='none']) .gm-body { animation: none !important; }
  }
</style>
