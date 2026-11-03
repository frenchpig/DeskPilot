<script lang="ts" module>
  import type { MascotSize } from '../../features/shell/mascot.ts';

  /** Figuras del mundo de Llama; cada una es el `kind` de una entrada de `manifest.mascots`. */
  export type Variant = 'llama' | 'disco' | 'auriculares';

  /** Lado en píxeles de la figura (la caja del dibujo es cuadrada) por hueco: pie del árbol, cabecera y chat. */
  export const SIDE: Readonly<Record<MascotSize, number>> = { md: 108, sm: 54, xs: 30 };

  /**
   * Figura que corresponde a un `kind` del catálogo.
   *
   * @param kind identificador de mascota (`llama-llama`, `llama-disco`, `llama-auriculares`).
   * @returns la variante; cualquier otro valor cae en la llama, la de por defecto.
   */
  export function variantOf(kind: string | undefined): Variant {
    return kind === 'llama-disco' ? 'disco' : kind === 'llama-auriculares' ? 'auriculares' : 'llama';
  }
</script>

<script lang="ts">
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import type { FigureProps } from '../../features/shell/mascot.ts';
  import PoseGlyph from '../../features/shell/PoseGlyph.svelte';
  import Auriculares from './Auriculares.svelte';
  import Disco from './Disco.svelte';
  import Llama from './Llama.svelte';

  /**
   * Mascota de Llama: tres figuras del mundo del reproductor (la llama que rumia, un CD con cara y unos auriculares con
   * pantalla LCD). Cada una cubre los seis estados y las siete poses; las partes se mueven desde `mascot.css` según
   * `data-state` y solo mientras `data-run` es verdadero (movimiento completo, ventana activa y uso reciente).
   * En `xs` se omiten los detalles.
   */
  let { kind, mood, pose = null, size = 'md' }: FigureProps = $props();

  const variant = $derived(variantOf(kind));
  const run = $derived(mascotRun.running);
  /** La pose solo se dibuja mientras hay una herramienta en curso. */
  const tool = $derived(pose !== null && pose !== 'ready' && mood === 'running' ? pose : null);

  $effect(() => mascotRun.watch());
</script>

<svg
  class="llm llm--{variant}"
  viewBox="0 0 64 64"
  width={SIDE[size]}
  height={SIDE[size]}
  aria-hidden="true"
  focusable="false"
  data-kind="llama-{variant}"
  data-state={mood}
  data-pose={pose}
  data-size={size}
  data-run={run}
>
  {#if variant === 'disco'}<Disco />{:else if variant === 'auriculares'}<Auriculares />{:else}<Llama />{/if}
  {#if tool}
    <g class="llm__tool">
      <rect x="1" y="1" width="19" height="19" rx="2" />
      <g transform="translate(2.6 2.6) scale(0.8)"><PoseGlyph pose={tool} {run} /></g>
    </g>
  {/if}
</svg>
