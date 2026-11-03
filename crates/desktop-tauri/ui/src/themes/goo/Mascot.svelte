<script lang="ts" module>
  import type { MascotSize } from '../../features/shell/mascot.ts';

  /** Figuras del Taller Goo; cada una es el `kind` de una entrada de `manifest.mascots`. */
  export type Variant = 'gota' | 'perilla' | 'mojon';

  /** Lado en píxeles de la figura (la caja del dibujo es cuadrada) por hueco: pie del árbol, cabecera y chat. */
  export const SIDE: Readonly<Record<MascotSize, number>> = { md: 116, sm: 56, xs: 30 };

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
  import Gota from './Gota.svelte';
  import Mojon from './Mojon.svelte';
  import Perilla from './Perilla.svelte';

  /**
   * Mascota del Taller Goo: tres figuras de mercurio y piedra (gota, perilla, mojón). Cada una cubre los seis estados y las
   * siete poses; las partes se mueven desde `mascot.css` según `data-state` y solo mientras `data-run` es verdadero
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
