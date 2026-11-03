<script lang="ts" module>
  import type { MascotSize } from '../../features/shell/mascot.ts';

  /** Lado en píxeles de la figura (la caja del dibujo es cuadrada, de 20 celdas) por hueco: pie del árbol, cabecera y chat. */
  export const SIDE: Readonly<Record<MascotSize, number>> = { md: 104, sm: 50, xs: 30 };

  /** Estados en los que la figura del pie del árbol dice una frase suelta, como un personaje de la aventura. */
  export const SPEAKING: ReadonlySet<string> = new Set(['waiting', 'ok', 'error']);
</script>

<script lang="ts">
  import { mascotRun } from '../../features/shell/mascot-run.svelte.ts';
  import type { FigureProps } from '../../features/shell/mascot.ts';
  import { activeVoice } from '../../lib/theme/detail.svelte.ts';
  import { moodLabelOf } from '../../lib/theme/voice.ts';
  import { FIGURES, GRID, MARKS, glyphOf, variantOf } from './sprites.ts';

  /**
   * Mascota de Verbos: tres personajes de píxeles del mismo mundo (loro pirata, calavera parlanchina y cangrejo de
   * capitán). Cada uno cubre los seis estados y las siete poses; las piezas se mueven desde `mascot.css` según
   * `data-state` y solo mientras `data-run` es verdadero (movimiento completo, ventana activa y uso reciente). En `xs`
   * se omiten los detalles. En el pie del árbol (`md`) el personaje dice la frase de su ánimo, sacada de la voz de la piel.
   */
  let { kind, mood, pose = null, size = 'md' }: FigureProps = $props();

  const variant = $derived(variantOf(kind));
  const run = $derived(mascotRun.running);
  /** El utensilio de la pose solo se dibuja mientras hay una herramienta en curso. */
  const glyph = $derived(pose !== null && pose !== 'ready' && mood === 'running' ? glyphOf(pose) : null);
  const say = $derived(size === 'md' && SPEAKING.has(mood) ? moodLabelOf(activeVoice(), mood) : '');

  $effect(() => mascotRun.watch());
</script>

<span
  class="vbm vbm--{variant}"
  aria-hidden="true"
  data-kind="verbos-{variant}"
  data-state={mood}
  data-pose={pose}
  data-size={size}
  data-run={run}
>
  <svg viewBox="0 0 {GRID} {GRID}" width={SIDE[size]} height={SIDE[size]} focusable="false" shape-rendering="crispEdges">
    <g data-part="figure">
      {#each FIGURES[variant] as piece (piece.name)}
        <g data-part={piece.name}>
          {#each piece.paths as p (p.fill)}<path fill={p.fill} d={p.d} />{/each}
          {#each piece.kids as kid (kid.name)}
            <g data-part={kid.name}>{#each kid.paths as p (p.fill)}<path fill={p.fill} d={p.d} />{/each}</g>
          {/each}
        </g>
      {/each}
    </g>
    {#each MARKS as mark (mark.name)}
      <g data-part={mark.name}>{#each mark.paths as p (p.fill)}<path fill={p.fill} d={p.d} />{/each}</g>
    {/each}
    {#if glyph}
      <g data-part="glyph" data-glyph={pose}>
        {#each glyph.paths as p (p.fill)}<path fill={p.fill} d={p.d} />{/each}
        {#each glyph.kids as kid (kid.name)}
          <g data-part={kid.name}>{#each kid.paths as p (p.fill)}<path fill={p.fill} d={p.d} />{/each}</g>
        {/each}
      </g>
    {/if}
  </svg>
  {#if say}<span class="vbm__say" data-mood={mood}>{say}</span>{/if}
</span>
