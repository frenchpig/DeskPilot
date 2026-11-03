<script lang="ts" module>
  import type { MascotSize } from '../../features/shell/mascot.ts';

  /** Figuras del mundo del Consejo; cada una es el `kind` de una entrada de `manifest.mascots`. */
  export type Variant = 'alcalde' | 'semaforo' | 'torre';

  /** Lado en píxeles de la figura (la caja del dibujo es cuadrada) por hueco: pie del árbol, cabecera y chat. */
  export const SIDE: Readonly<Record<MascotSize, number>> = { md: 112, sm: 56, xs: 30 };

  /**
   * Figura que corresponde a un `kind` del catálogo.
   *
   * @param kind identificador de mascota (`consejo-alcalde`, `consejo-semaforo`, `consejo-torre`).
   * @returns la variante; cualquier otro valor cae en el alcalde, el de por defecto.
   */
  export function variantOf(kind: string | undefined): Variant {
    return kind === 'consejo-semaforo' ? 'semaforo' : kind === 'consejo-torre' ? 'torre' : 'alcalde';
  }
</script>

<script lang="ts">
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import type { FigureProps } from '../../features/shell/mascot.ts';
  import PoseGlyph from '../../features/shell/PoseGlyph.svelte';
  import Alcalde from './Alcalde.svelte';
  import Semaforo from './Semaforo.svelte';
  import Torre from './Torre.svelte';

  /**
   * Mascota del Consejo: tres figuras de la ciudad (el alcalde con banda, un semáforo y un rascacielos en obras). Cada una
   * cubre los seis estados y las siete poses; las partes se mueven desde `mascot.css` según `data-state` y solo mientras
   * `data-run` es verdadero (movimiento completo, ventana activa y uso reciente). En `xs` se omiten los detalles.
   */
  let { kind, mood, pose = null, size = 'md' }: FigureProps = $props();

  const variant = $derived(variantOf(kind));
  const run = $derived(mascotRun.running);
  /** La pose solo se dibuja mientras hay una herramienta en curso. */
  const tool = $derived(pose !== null && pose !== 'ready' && mood === 'running' ? pose : null);

  /** Centro de la insignia de la herramienta: la esquina libre de cada figura (la torre tiene la grúa arriba). */
  const badge = $derived(variant === 'torre' ? { x: 14, y: 62 } : { x: 86, y: 16 });

  $effect(() => mascotRun.watch());
</script>

<svg
  class="cnm cnm--{variant}"
  viewBox="0 0 100 100"
  width={SIDE[size]}
  height={SIDE[size]}
  aria-hidden="true"
  focusable="false"
  data-kind="consejo-{variant}"
  data-state={mood}
  data-pose={pose}
  data-size={size}
  data-run={run}
>
  {#if variant === 'semaforo'}<Semaforo />{:else if variant === 'torre'}<Torre />{:else}<Alcalde {mood} />{/if}
  {#if tool}
    <g class="cnm__tool">
      <circle cx={badge.x} cy={badge.y} r="12" />
      <g transform="translate({badge.x - 10} {badge.y - 10})"><PoseGlyph pose={tool} {run} /></g>
    </g>
  {/if}
</svg>
