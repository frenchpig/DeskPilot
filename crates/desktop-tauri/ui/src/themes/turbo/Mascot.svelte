<script lang="ts" module>
  import type { MascotSize } from '../../features/shell/mascot.ts';

  /** Figuras del mundo de Turbo Azul; cada una es el `kind` de una entrada de `manifest.mascots`. */
  export type Variant = 'bicho' | 'dialogo' | 'cursor';

  /** Lado en píxeles de la figura (la caja del dibujo es cuadrada) por hueco: pie del árbol, cabecera y chat. */
  export const SIDE: Readonly<Record<MascotSize, number>> = { md: 104, sm: 54, xs: 30 };

  /**
   * Figura que corresponde a un `kind` del catálogo.
   *
   * @param kind identificador de mascota (`turbo-bicho`, `turbo-dialogo`, `turbo-cursor`).
   * @returns la variante; cualquier otro valor cae en el bicho, la de por defecto.
   */
  export function variantOf(kind: string | undefined): Variant {
    return kind === 'turbo-dialogo' ? 'dialogo' : kind === 'turbo-cursor' ? 'cursor' : 'bicho';
  }
</script>

<script lang="ts">
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import type { FigureProps } from '../../features/shell/mascot.ts';
  import PoseGlyph from '../../features/shell/PoseGlyph.svelte';
  import Bicho from './Bicho.svelte';
  import Cursor from './Cursor.svelte';
  import Dialogo from './Dialogo.svelte';

  /**
   * Mascota de Turbo Azul: tres figuras del IDE de DOS (bicho del depurador, diálogo de Turbo Vision, cursor de bloque).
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
  class="tbm tbm--{variant}"
  viewBox="0 0 100 100"
  width={SIDE[size]}
  height={SIDE[size]}
  shape-rendering="crispEdges"
  aria-hidden="true"
  focusable="false"
  data-kind="turbo-{variant}"
  data-state={mood}
  data-pose={pose}
  data-size={size}
  data-run={run}
>
  {#if variant === 'dialogo'}<Dialogo />{:else if variant === 'cursor'}<Cursor />{:else}<Bicho />{/if}
  {#if tool}
    <g class="tbm__tool">
      <rect data-part="tool-shade" x="75" y="71" width="25" height="25" />
      <rect data-part="tool-face" x="73" y="69" width="26" height="26" />
      <g transform="translate(76 72)"><PoseGlyph pose={tool} {run} /></g>
    </g>
  {/if}
</svg>
