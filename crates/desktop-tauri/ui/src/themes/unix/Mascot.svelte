<script lang="ts" module>
  import type { MascotSize } from '../../features/shell/mascot.ts';
  import type { Figure } from './mascot/art.ts';

  /** Figuras del mundo Unix; cada una es el `kind` de una entrada de `manifest.mascots`. */
  export type Variant = Figure;

  /** Lado en píxeles de la figura (la caja del dibujo es cuadrada) por hueco: pie del árbol, cabecera y chat. */
  export const SIDE: Readonly<Record<MascotSize, number>> = { md: 112, sm: 56, xs: 28 };

  /** Contador de instancias: cada figura rica lleva sus propios id de degradados y recortes. */
  let seq = 0;

  /**
   * Figura que corresponde a un `kind` del catálogo.
   *
   * @param kind identificador de mascota (`unix-cubo`, `unix-torre`, `unix-demonio`).
   * @returns la variante; cualquier otro valor cae en el cubo, el de por defecto.
   */
  export function variantOf(kind: string | undefined): Variant {
    return kind === 'unix-torre' ? 'torre' : kind === 'unix-demonio' ? 'demonio' : 'cubo';
  }

  /**
   * Identificador único para una instancia (prefijo de los `id` internos del SVG).
   *
   * @returns un prefijo de la forma `uxrN` que no se repite en la página.
   */
  export function nextId(): string {
    return `uxr${seq++}`;
  }
</script>

<script lang="ts">
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import type { FigureProps } from '../../features/shell/mascot.ts';
  import PoseGlyph from '../../features/shell/PoseGlyph.svelte';
  import Cubo from './Cubo.svelte';
  import Demonio from './Demonio.svelte';
  import Torre from './Torre.svelte';
  import { VIEW, figureMarkup } from './mascot/art.ts';
  import { startLife } from './mascot/life.ts';

  /**
   * Mascota de «unix»: las tres estaciones de plástico SGI del prototipo (cubo con IndyCam, torre con bandeja y ventilador,
   * demonio con tridente). En `md` y `sm` son el SVG sombreado con cara (ojos que parpadean y siguen al puntero, bocas por
   * estado) y vida propia (`mascot/life.ts`); en `xs` (junto al último mensaje) queda el SVG plano de tres tonos, sin vida.
   * Cada una cubre los seis estados y las siete poses; las partes se mueven desde `mascot.css` según `data-state` y solo
   * mientras `data-run` es verdadero (movimiento completo, ventana activa y uso reciente). El marcado sale de constantes
   * del tema (`mascot/art.ts`), nunca de datos del usuario.
   */
  let { kind, mood, pose = null, size = 'md' }: FigureProps = $props();

  const variant = $derived(variantOf(kind));
  const run = $derived(mascotRun.running);
  const id = nextId();
  const rich = $derived(size !== 'xs');
  const markup = $derived(rich ? figureMarkup(variant, id) : '');
  /** La pose solo se dibuja mientras hay una herramienta en curso. */
  const tool = $derived(pose !== null && pose !== 'ready' && mood === 'running' ? pose : null);
  let svg: SVGSVGElement | undefined = $state();

  $effect(() => mascotRun.watch());
  $effect(() => {
    if (!svg || !rich) return;
    void markup;
    const life = startLife(svg, () => mascotRun.running);
    return () => life.stop();
  });
</script>

{#if rich}
  <svg
    bind:this={svg}
    class="uxr uxr--{variant}"
    viewBox="0 0 {VIEW} {VIEW}"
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
    {@html markup}
    {#if tool}
      <g class="uxr__tool">
        <circle cx="104" cy="100" r="13" />
        <g transform="translate(94 90)"><PoseGlyph pose={tool} {run} /></g>
      </g>
    {/if}
  </svg>
{:else}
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
{/if}
