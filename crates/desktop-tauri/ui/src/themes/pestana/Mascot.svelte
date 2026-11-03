<script lang="ts" module>
  import type { MascotSize } from '../../features/shell/mascot.ts';

  /** Figuras del mundo de Pestaña Amarilla; cada una es el `kind` de una entrada de `manifest.mascots`. */
  export type Variant = 'ventana' | 'caja' | 'pila';

  /** Lado en píxeles de la figura (la caja del dibujo es cuadrada) por hueco: pie del árbol, cabecera y chat. */
  export const SIDE: Readonly<Record<MascotSize, number>> = { md: 104, sm: 54, xs: 30 };

  /**
   * Figura que corresponde a un `kind` del catálogo.
   *
   * @param kind identificador de mascota (`pestana-ventana`, `pestana-caja`, `pestana-pila`).
   * @returns la variante; cualquier otro valor cae en la ventana, la de por defecto.
   */
  export function variantOf(kind: string | undefined): Variant {
    return kind === 'pestana-caja' ? 'caja' : kind === 'pestana-pila' ? 'pila' : 'ventana';
  }
</script>

<script lang="ts">
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import type { FigureProps } from '../../features/shell/mascot.ts';
  import PoseGlyph from '../../features/shell/PoseGlyph.svelte';
  import Caja from './Caja.svelte';
  import Marcas from './Marcas.svelte';
  import Pila from './Pila.svelte';
  import Ventana from './Ventana.svelte';

  /**
   * Mascota de Pestaña Amarilla: tres figuras del mismo mundo (ventana con pestaña, caja con LED y pila de pestañas).
   * Cada una cubre los seis estados y las siete poses; las partes se mueven desde `mascot.css` según `data-state` y solo
   * mientras `data-run` es verdadero (movimiento completo, ventana activa y uso reciente). En `xs` se omiten los detalles.
   */
  let { kind, mood, pose = null, size = 'md' }: FigureProps = $props();

  const variant = $derived(variantOf(kind));
  const run = $derived(mascotRun.running);
  /** La pose solo se dibuja mientras hay una herramienta en curso y la figura es lo bastante grande. */
  const tool = $derived(pose !== null && pose !== 'ready' && mood === 'running' && size !== 'xs' ? pose : null);

  $effect(() => mascotRun.watch());
</script>

<svg
  class="pem pem--{variant}"
  viewBox="0 0 100 100"
  width={SIDE[size]}
  height={SIDE[size]}
  aria-hidden="true"
  focusable="false"
  data-kind="pestana-{variant}"
  data-state={mood}
  data-pose={pose}
  data-size={size}
  data-run={run}
>
  {#if variant === 'caja'}<Caja />{:else if variant === 'pila'}<Pila />{:else}<Ventana />{/if}
  <Marcas />
  {#if tool}
    <g class="pem__tool">
      <circle cx="85" cy="82" r="11.5" />
      <g transform="translate(75 72)"><PoseGlyph pose={tool} {run} /></g>
    </g>
  {/if}
</svg>
