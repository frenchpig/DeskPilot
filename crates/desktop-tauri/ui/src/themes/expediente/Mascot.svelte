<script lang="ts" module>
  import type { MascotSize } from '../../features/shell/mascot.ts';

  /** Figuras del mundo de Expediente; cada una es el `kind` de una entrada de `manifest.mascots`. */
  export type Variant = 'corbata' | 'dado' | 'placa';

  /** Lado en píxeles de la figura (la caja del dibujo es cuadrada) por hueco: pie del árbol, cabecera y chat. */
  export const SIDE: Readonly<Record<MascotSize, number>> = { md: 104, sm: 54, xs: 30 };

  /**
   * Figura que corresponde a un `kind` del catálogo.
   *
   * @param kind identificador de mascota (`expediente-corbata`, `expediente-dado`, `expediente-placa`).
   * @returns la variante; cualquier otro valor cae en la corbata, la de por defecto.
   */
  export function variantOf(kind: string | undefined): Variant {
    return kind === 'expediente-dado' ? 'dado' : kind === 'expediente-placa' ? 'placa' : 'corbata';
  }
</script>

<script lang="ts">
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import type { FigureProps } from '../../features/shell/mascot.ts';
  import PoseGlyph from '../../features/shell/PoseGlyph.svelte';
  import Corbata from './Corbata.svelte';
  import Dado from './Dado.svelte';
  import './mascot.css';
  import Placa from './Placa.svelte';

  /**
   * Mascota de Expediente: tres figuras del mismo mundo (corbata viva, dado de habilidad, placa de policía con ojo).
   * Cada una cubre los seis estados y las siete poses; las partes se mueven desde `mascot.css` según `data-state` y solo
   * mientras `data-run` es verdadero (movimiento completo, ventana activa y uso reciente). En `xs` se omiten los detalles.
   */
  let { kind, mood, pose = null, size = 'md' }: FigureProps = $props();

  const variant = $derived(variantOf(kind));
  const run = $derived(mascotRun.running);
  /** La pose solo se dibuja mientras hay una herramienta en curso. */
  const tool = $derived(pose !== null && pose !== 'ready' && mood === 'running' ? pose : null);

  $effect(() => mascotRun.watch());
</script>

<svg
  class="exm exm--{variant}"
  viewBox="0 0 100 100"
  width={SIDE[size]}
  height={SIDE[size]}
  aria-hidden="true"
  focusable="false"
  data-kind="expediente-{variant}"
  data-state={mood}
  data-pose={pose}
  data-size={size}
  data-run={run}
>
  {#if variant === 'dado'}<Dado />{:else if variant === 'placa'}<Placa />{:else}<Corbata />{/if}
  {#if tool}
    <g class="exm__tool">
      <circle cx="84" cy="82" r="12" />
      <g transform="translate(74 72)"><PoseGlyph pose={tool} {run} /></g>
    </g>
  {/if}
</svg>
