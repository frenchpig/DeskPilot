<script lang="ts">
  import Box from './Box.svelte';
  import { baseName } from './calc.ts';
  import type { DiffPreview } from './model.ts';

  let { diff }: { diff: DiffPreview } = $props();

  const SIGN = { Add: '+', Del: '−', Same: '' } as const;
  const SIGN_LABEL = { Add: 'añadida', Del: 'quitada', Same: '' } as const;
</script>

<Box id="diff" title="Diff">
  <p class="diff__file" title={diff.file}>
    <span class="diff__path"><span class="diff__at" aria-hidden="true">@@</span> {baseName(diff.file)}</span>
    <span class="diff__stat num"><span class="diff__add">+{diff.added}</span> <span class="diff__del">−{diff.removed}</span></span>
  </p>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="diff__scroll" role="region" aria-label="Última edición de {diff.file}" tabindex="0">
    <div class="diff__lines">
      {#each diff.lines as line}
        {#if line}
          <div class="dl dl--{line.op}"><span class="dl__sign" aria-hidden="true">{SIGN[line.op]}</span><span class="dl__t">{#if line.op !== 'Same'}<span class="sr-only">{SIGN_LABEL[line.op]}: </span>{/if}{line.text}</span></div>
        {:else}
          <div class="dl dl--gap" aria-hidden="true"><span class="dl__sign"></span><span class="dl__t">⋯</span></div>
        {/if}
      {/each}
      {#if diff.hidden > 0}<div class="dl dl--more"><span class="dl__sign"></span><span class="dl__t">… +{diff.hidden} líneas</span></div>{/if}
    </div>
  </div>
</Box>

<style>
  @layer components {
    .diff__file { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-2); font-size: var(--fs-1); }
    .diff__path { flex: 1; min-width: 0; font-family: var(--font-mono); font-weight: 600; color: var(--info); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .diff__at { color: var(--fg-subtle); font-weight: 400; }
    .diff__stat { display: inline-flex; gap: 6px; flex: none; white-space: nowrap; }
    .diff__add { color: var(--ok); }
    .diff__del { color: var(--danger); }
    .diff__scroll { overflow-x: auto; background: var(--code-bg); border: 1px solid var(--line); border-radius: calc(var(--btn-radius) / 1.5); }
    .diff__lines { display: grid; width: max-content; min-width: 100%; font-family: var(--font-mono); font-size: 11.5px; line-height: 1.6; }
    .dl { display: flex; }
    .dl__sign { flex: none; width: 2ch; text-align: center; }
    .dl__t { padding-right: var(--space-3); white-space: pre; }
    .dl--Add { background: color-mix(in srgb, var(--ok) 14%, transparent); }
    .dl--Add .dl__sign { color: var(--ok); }
    .dl--Del { background: color-mix(in srgb, var(--danger) 14%, transparent); }
    .dl--Del .dl__sign { color: var(--danger); }
    .dl--gap, .dl--more { color: var(--fg-subtle); }
  }
</style>
