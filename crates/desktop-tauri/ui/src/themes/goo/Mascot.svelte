<script lang="ts" module>
  import type { MascotSize } from '../../features/shell/mascot.ts';

  /** Figuras del Taller Goo; cada una es el `kind` de una entrada de `manifest.mascots`. */
  export type Variant = 'gota' | 'perilla' | 'mojon';

  /** Lado en píxeles de la figura (la caja del dibujo es cuadrada) por hueco: pie del árbol, cabecera y chat. */
  export const SIDE: Readonly<Record<MascotSize, number>> = { md: 124, sm: 56, xs: 28 };

  /**
   * Figura que corresponde a un `kind` del catálogo.
   *
   * @param kind identificador de mascota (`goo-gota`, `goo-perilla`, `goo-mojon`).
   * @returns la variante; cualquier otro valor cae en la gota, la de por defecto.
   */
  export function variantOf(kind: string | undefined): Variant {
    return kind === 'goo-perilla' ? 'perilla' : kind === 'goo-mojon' ? 'mojon' : 'gota';
  }
</script>

<script lang="ts">
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import type { FigureProps } from '../../features/shell/mascot.ts';
  import PoseGlyph from '../../features/shell/PoseGlyph.svelte';
  import type { MotionLevel } from '../../lib/motion/engine.ts';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import type { MascotHandle } from './mascot/controller.ts';
  import { moodOf } from './mascot/model.ts';
  import Gota from './Gota.svelte';
  import Mojon from './Mojon.svelte';
  import Perilla from './Perilla.svelte';

  /**
   * Mascota del Taller Goo: tres figuras de mercurio (gota, perilla, mojón). Los huecos `md` y `sm` dibujan en un lienzo con el
   * shader de metaballs compartido (`mascot/`, cargado bajo demanda): muelles, salto, parpadeo y mirada que sigue al cursor. Los
   * huecos `xs` (filas del chat, que pueden ser muchas) y la falta de WebGL usan la figura SVG, que cubre los seis estados y las
   * siete poses desde `mascot.css` según `data-state` y solo mientras `data-run` es verdadero.
   */
  let { kind, mood, pose = null, size = 'md' }: FigureProps = $props();

  const variant = $derived(variantOf(kind));
  const run = $derived(mascotRun.running);
  /** La pose solo se dibuja mientras hay una herramienta en curso. */
  const tool = $derived(pose !== null && pose !== 'ready' && mood === 'running' ? pose : null);

  const drawMood = $derived(moodOf(mood));
  let cv = $state<HTMLCanvasElement>();
  let fallback = $state(false);
  let handle: MascotHandle | null = null;

  /** Sin foco o sin movimiento queda quieta; con la interfaz en reposo baja a la mitad de fotogramas. */
  const level = (): MotionLevel => (!prefs.active || prefs.effective === 'none' ? 'none' : mascotRun.running ? prefs.effective : 'subtle');

  $effect(() => mascotRun.watch());

  /** Crea el controlador al montar el lienzo (el módulo se importa aquí para que el inicio no cargue three.js); sin WebGL cae al SVG. */
  $effect(() => {
    const canvas = cv;
    if (!canvas || size === 'xs') return;
    let mine: MascotHandle | null = null;
    let gone = false;
    void import('./mascot/controller.ts')
      .then(({ createMascot }) => {
        if (gone) return;
        mine = createMascot(canvas, { kind: variant, mood: drawMood, rich: size === 'md', level });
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

  $effect(() => handle?.setMood(drawMood));
  $effect(() => handle?.setKind(variant));

  const drawn = $derived(size !== 'xs' && !fallback);
</script>

{#if drawn}
  <span class="goo-m" aria-hidden="true" data-kind="goo-{variant}" data-state={mood} data-pose={pose} data-size={size} data-run={run} style="--goo-m: {SIDE[size]}px">
    <canvas bind:this={cv} style="width: {SIDE[size]}px; height: {SIDE[size]}px"></canvas>
    {#if tool}
      <svg class="goo goo-m__tool" viewBox="0 0 100 100" focusable="false">
        <g class="goo__tool">
          <circle cx="84" cy="82" r="12" />
          <g transform="translate(74 72)"><PoseGlyph pose={tool} {run} /></g>
        </g>
      </svg>
    {/if}
  </span>
{:else}

<svg
  class="goo goo--{variant}"
  viewBox="0 0 100 100"
  width={SIDE[size]}
  height={SIDE[size]}
  aria-hidden="true"
  focusable="false"
  data-kind="goo-{variant}"
  data-state={mood}
  data-pose={pose}
  data-size={size}
  data-run={run}
>
  {#if variant === 'perilla'}<Perilla />{:else if variant === 'mojon'}<Mojon />{:else}<Gota />{/if}
  {#if tool}
    <g class="goo__tool">
      <circle cx="84" cy="82" r="12" />
      <g transform="translate(74 72)"><PoseGlyph pose={tool} {run} /></g>
    </g>
  {/if}
</svg>
{/if}
