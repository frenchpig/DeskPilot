<script lang="ts">
  import { untrack } from 'svelte';
  import { stepVar } from '../../lib/motion/reveal.ts';
  import Box from './Box.svelte';
  import { baseName } from './calc.ts';
  import type { Typing } from './model.ts';

  let { code }: { code: Typing } = $props();

  /** Líneas que se ven del final del código (el resto queda tras el scroll). */
  const WINDOW = 14;
  const lines = $derived(code.text.replace(/\n$/, '').split('\n'));
  const shown = $derived(lines.slice(-WINDOW));
  const first = $derived(lines.length - shown.length + 1);

  /** Última línea ya pintada: lo que pase de ahí es código que acaba de escribirse y entra con animación (lo anterior no). */
  let seen = untrack(() => lines.length);
  const fresh = $derived(Math.max(0, lines.length - seen));

  $effect(() => {
    seen = lines.length;
  });
</script>

<Box id="code" title="Código" meta={baseName(code.file)}>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="code" role="region" aria-label="Último código escrito en {code.file}" tabindex="0">
    <pre class="code__pre" style:--step={stepVar(fresh)}>{#each shown as line, i (first + i)}<span class="code__line" class:reveal={first + i > lines.length - fresh} style:--k={first + i - (lines.length - fresh) - 1} data-n={first + i}>{line}{'\n'}</span>{/each}</pre>
  </div>
  <p class="code__foot num">{lines.length} {lines.length === 1 ? 'línea' : 'líneas'}{#if first > 1} · se ven las últimas {WINDOW}{/if}</p>
</Box>

<style>
  @layer components {
    .code { overflow-x: auto; background: var(--code-bg); border: 1px solid var(--line); border-radius: calc(var(--btn-radius) / 1.5); }
    .code__pre { margin: 0; padding: var(--space-2) 0; width: max-content; min-width: 100%; font-size: 11.5px; line-height: 1.6; color: var(--accent-text); }
    .code__line { display: block; padding-right: var(--space-3); }
    .code__line::before { content: attr(data-n); display: inline-block; width: 4ch; padding-right: 1ch; text-align: right; color: var(--fg-subtle); user-select: none; }
    .code__foot { font-size: var(--fs-1); color: var(--fg-subtle); }
  }
</style>
