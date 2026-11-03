<script lang="ts" module>
  import type { MascotSize } from '../../features/shell/mascot.ts';

  /** Figuras del mundo Unix; cada una es el `kind` de una entrada de `manifest.mascots`. */
  export type Variant = 'cubo' | 'torre' | 'demonio';

  /** Lado en píxeles de la figura (la caja del dibujo es cuadrada) por hueco: pie del árbol, cabecera y chat. */
  export const SIDE: Readonly<Record<MascotSize, number>> = { md: 112, sm: 56, xs: 28 };

  /**
   * Figura que corresponde a un `kind` del catálogo.
   *
   * @param kind identificador de mascota (`unix-cubo`, `unix-torre`, `unix-demonio`).
   * @returns la variante; cualquier otro valor cae en el cubo, el de por defecto.
   */
  export function variantOf(kind: string | undefined): Variant {
    return kind === 'unix-torre' ? 'torre' : kind === 'unix-demonio' ? 'demonio' : 'cubo';
  }
</script>

<script lang="ts">
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import type { FigureProps } from '../../features/shell/mascot.ts';
  import PoseGlyph from '../../features/shell/PoseGlyph.svelte';
  import Cubo from './Cubo.svelte';
  import Demonio from './Demonio.svelte';
  import Torre from './Torre.svelte';

  /**
   * Mascota de «unix»: cubo isométrico, torre del navegador FSN y un demonio con tridente. Cada una cubre los seis estados y
   * las siete poses; las partes se mueven desde `mascot.css` según `data-state` y solo mientras `data-run` es verdadero
   * (movimiento completo, ventana activa y uso reciente). En `xs` se omiten los detalles.
   */
  let { kind, mood, pose = null, size = 'md' }: FigureProps = $props();

  const variant = $derived(variantOf(kind));
  const run = $derived(mascotRun.running);
  /** La pose solo se dibuja mientras hay una herramienta en curso. */
  const tool = $derived(pose !== null && pose !== 'ready' && mood === 'running' ? pose : null);

  $effect(() => mascotRun.watch());
</script>

<svg
  class="uxm uxm--{variant}"
  viewBox="0 0 100 100"
  width={SIDE[size]}
  height={SIDE[size]}
  aria-hidden="true"
  focusable="false"
  data-kind="unix-{variant}"
  data-state={mood}
  data-pose={pose}
  data-size={size}
  data-run={run}
>
  {#if variant === 'torre'}<Torre />{:else if variant === 'demonio'}<Demonio />{:else}<Cubo />{/if}
  {#if tool}
    <g class="uxm__tool">
      <circle cx="84" cy="82" r="12" />
      <g transform="translate(74 72)"><PoseGlyph pose={tool} {run} /></g>
    </g>
  {/if}
</svg>
