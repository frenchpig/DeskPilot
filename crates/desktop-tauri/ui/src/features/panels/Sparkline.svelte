<script lang="ts">
  import { LEVELS, sparkLevels } from './calc.ts';

  interface Props {
    values: readonly number[];
    /** Descripción accesible, con el último valor. */
    label: string;
    /** Columnas que se dibujan como máximo (las últimas). */
    max?: number;
  }
  let { values, label, max = 24 }: Props = $props();

  const CELL = 4;
  const HEIGHT = 14;
  const shown = $derived(values.slice(-max));
  const levels = $derived(sparkLevels(shown));
  const width = $derived(Math.max(1, shown.length) * CELL);
</script>

<svg class="spark" data-role="spark" viewBox="0 0 {width} {HEIGHT}" width={width} height={HEIGHT} role="img" aria-label={label} preserveAspectRatio="none">
  {#each levels as level, i}
    {@const h = Math.max(1.5, ((level + 1) / LEVELS) * HEIGHT)}
    <rect class="spark__bar" class:spark__bar--last={i === levels.length - 1} x={i * CELL + 0.5} y={HEIGHT - h} width={CELL - 1} height={h} />
  {/each}
</svg>

<style>
  @layer components {
    .spark { display: block; flex: none; color: var(--spark-color, var(--fg-muted)); overflow: visible; }
    .spark__bar { fill: currentColor; opacity: 0.55; }
    .spark__bar--last { opacity: 1; }
  }
</style>
