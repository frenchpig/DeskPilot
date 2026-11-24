<script lang="ts" module>
  import type { MascotSize } from '../../features/shell/mascot.ts';
  import type { Figure } from './mascot/sprites.ts';

  /** Lado en píxeles de la figura (la caja del dibujo es cuadrada) por hueco: pie del árbol, cabecera y chat. */
  export const SIDE: Readonly<Record<MascotSize, number>> = { md: 104, sm: 46, xs: 28 };

  /**
   * Figura que corresponde a un `kind` del catálogo.
   *
   * @param kind identificador de mascota (`turbo-bicho`, `turbo-dialogo`, `turbo-cursor`).
   * @returns la figura; cualquier otro valor cae en el bicho, la de por defecto.
   */
  export function variantOf(kind: string | undefined): Figure {
    return kind === 'turbo-dialogo' ? 'dialogo' : kind === 'turbo-cursor' ? 'cursor' : 'bicho';
  }
</script>

<script lang="ts">
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import type { FigureProps } from '../../features/shell/mascot.ts';
  import PoseGlyph from '../../features/shell/PoseGlyph.svelte';
  import { startLife } from './mascot/life.ts';
  import { VIEW, figureMarkup } from './mascot/sprites.ts';

  /**
   * Mascota de Turbo Azul (sprites de 16 bits del prototipo): el bicho del depurador, un diálogo de Turbo Vision con cara y
   * el cursor de bloque del editor. Comparten rostro (ojos con pupila, cejas, bocas) y cambian de ánimo por `data-state`;
   * las partes se muestran y se mueven desde `mascot.css` solo mientras `data-run` es verdadero (movimiento completo,
   * ventana activa y uso reciente). Parpadean, miran al puntero y reaccionan al tocarlas (`mascot/life.ts`).
   * El marcado sale de constantes del tema (`sprites.ts`), nunca de datos del usuario.
   */
  let { kind, mood, pose = null, size = 'md' }: FigureProps = $props();

  const variant = $derived(variantOf(kind));
  const run = $derived(mascotRun.running);
  const markup = $derived(figureMarkup(variant, size === 'md'));
  /** La pose solo se dibuja mientras hay una herramienta en curso. */
  const tool = $derived(pose !== null && pose !== 'ready' && mood === 'running' ? pose : null);
  let svg: SVGSVGElement | undefined = $state();

  $effect(() => mascotRun.watch());
  $effect(() => {
    if (!svg) return;
    void markup;
    const life = startLife(svg, () => mascotRun.running);
    return () => life.stop();
  });
</script>

<svg
  bind:this={svg}
  class="tbm"
  viewBox="0 0 {VIEW} {VIEW}"
  width={SIDE[size]}
  height={SIDE[size]}
  shape-rendering="crispEdges"
  aria-hidden="true"
  focusable="false"
  data-kind="turbo-{variant}"
  data-fig={variant}
  data-state={mood}
  data-pose={pose}
  data-size={size}
  data-run={run}
>
  {@html markup}
  {#if tool}
    <g class="tbm__tool">
      <rect class="p-k" x="97" y="87" width="30" height="30" />
      <rect class="p-a" x="93" y="83" width="30" height="30" />
      <rect class="p-fr" x="95" y="85" width="26" height="26" fill="none" stroke-width="2" />
      <g class="tbm__glyph" transform="translate(96 86)"><PoseGlyph pose={tool} {run} /></g>
    </g>
  {/if}
</svg>
