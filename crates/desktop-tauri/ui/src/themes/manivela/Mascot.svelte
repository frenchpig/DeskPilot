<script lang="ts">
  import './mascot.css';
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import type { FigureProps, MascotSize } from '../../features/shell/mascot.ts';
  import { FRAME, OFF, SHELL_CURSOR, SPARKS, SPEED, THINK_DOTS, ZZZ, glyphPath, variantOf } from './sprites.ts';

  /**
   * Los juguetes de cuerda de «manivela»: pato, gato y robot de píxeles en dos tintas. `kind` elige el juguete; cada uno
   * cubre los seis estados (la animación vive en `mascot.css`, por `data-state`) y las siete poses (el utensilio que
   * sostiene mientras trabaja). Con tamaño `xs` se ocultan los detalles finos. Se queda quieto sin foco o sin uso reciente.
   */
  let { kind = 'manivela-pato', mood, pose = null, size = 'md' }: FigureProps = $props();

  /** Lado en píxeles por tamaño: múltiplos enteros de la rejilla de 32 para que los píxeles no se difuminen. */
  const SIDE: Readonly<Record<MascotSize, number>> = { md: 96, sm: 64, xs: 32 };

  const variant = $derived(variantOf(kind));
  const side = $derived(SIDE[size]);
  const run = $derived(mascotRun.running);
  const glyph = $derived(pose && pose !== 'ready' && mood === 'running' ? glyphPath(pose) : '');

  $effect(() => mascotRun.watch());
</script>

<svg
  class="mn"
  viewBox="0 0 32 32"
  width={side}
  height={side}
  aria-hidden="true"
  focusable="false"
  data-kind={kind}
  data-state={mood}
  data-pose={pose}
  data-size={size}
  data-run={run}
>
  <g data-part="mark-error"><path class="mn-i" d={FRAME} /></g>
  {#each variant.ground as part (part.name)}
    <g data-part={part.name}>{#if part.ink}<path class="mn-i" d={part.ink} />{/if}</g>
  {/each}
  <g transform={variant.run === 'left' ? undefined : 'matrix(-1 0 0 1 32 0)'}>
    <g data-part="mark-run"><path class="mn-i" d={SPEED} /></g>
  </g>
  <g data-part="figure">
    {#each variant.figure as part (part.name)}
      <g data-part={part.name}>
        {#if part.paper}<path class="mn-p" d={part.paper} />{/if}
        {#if part.ink}<path class="mn-i" d={part.ink} />{/if}
      </g>
    {/each}
  </g>
  <g data-part="mark-waiting" transform="translate({variant.zzz[0]} {variant.zzz[1]})">
    {#each ZZZ as z (z.name)}<g data-part={z.name}><path class="mn-i" d={z.ink} /></g>{/each}
  </g>
  <g data-part="mark-ok"><path class="mn-i" d={SPARKS} /></g>
  <g data-part="mark-off" transform="translate({variant.glyph[0]} {variant.glyph[1]})"><path class="mn-i" d={OFF} /></g>
  {#if glyph}
    <g data-part="glyph" transform="translate({variant.glyph[0]} {variant.glyph[1]})">
      <g data-part="glyph-art" data-glyph={pose}>
        {#if pose === 'think'}
          {#each THINK_DOTS as dot, i (i)}<path class="mn-i" data-part="dot" data-i={i} d={dot} />{/each}
        {:else}
          <path class="mn-i" d={glyph} />
          {#if pose === 'shell'}<path class="mn-i" data-part="cursor" d={SHELL_CURSOR} />{/if}
        {/if}
      </g>
    </g>
  {/if}
</svg>
