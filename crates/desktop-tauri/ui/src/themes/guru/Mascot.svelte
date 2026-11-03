<script lang="ts" module>
  import type { MascotSize } from '../../features/shell/mascot.ts';

  /** Figuras del mundo de Gurú; cada una es el `kind` de una entrada de `manifest.mascots`. */
  export type Variant = 'boing' | 'disquete' | 'puntero';

  /** Lado en píxeles de la figura (la caja del dibujo es cuadrada) por hueco: pie del árbol, cabecera y chat. */
  export const SIDE: Readonly<Record<MascotSize, number>> = { md: 104, sm: 54, xs: 30 };

  /**
   * Figura que corresponde a un `kind` del catálogo.
   *
   * @param kind identificador de mascota (`guru-boing`, `guru-disquete`, `guru-puntero`).
   * @returns la variante; cualquier otro valor cae en la bola Boing, la de por defecto.
   */
  export function variantOf(kind: string | undefined): Variant {
    return kind === 'guru-disquete' ? 'disquete' : kind === 'guru-puntero' ? 'puntero' : 'boing';
  }
</script>

<script lang="ts">
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import type { FigureProps } from '../../features/shell/mascot.ts';
  import PoseGlyph from '../../features/shell/PoseGlyph.svelte';
  import Boing from './Boing.svelte';
  import Disquete from './Disquete.svelte';
  import Puntero from './Puntero.svelte';

  /**
   * Mascota de Gurú: tres figuras del Amiga (bola Boing, disquete, puntero del Workbench). Cada una cubre los seis estados
   * y las siete poses; las partes se mueven desde `mascot.css` según `data-state` y solo mientras `data-run` es verdadero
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
  class="gum gum--{variant}"
  viewBox="0 0 100 100"
  width={SIDE[size]}
  height={SIDE[size]}
  aria-hidden="true"
  focusable="false"
  data-kind="guru-{variant}"
  data-state={mood}
  data-pose={pose}
  data-size={size}
  data-run={run}
>
  {#if variant === 'disquete'}<Disquete />{:else if variant === 'puntero'}<Puntero />{:else}<Boing />{/if}
  {#if tool}
    <g class="gum__tool">
      <circle cx="84" cy="82" r="12" />
      <g transform="translate(74 72)"><PoseGlyph pose={tool} {run} /></g>
    </g>
  {/if}
</svg>
