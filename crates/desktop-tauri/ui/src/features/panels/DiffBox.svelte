<script lang="ts">
  import type { DiffPanel } from '../../lib/types.ts';

  let { diff }: { diff: DiffPanel } = $props();
</script>

{#if diff.files.length === 0}<p class="diff__empty">Sin cambios en esta sesión todavía.</p>{/if}
{#each diff.files as file}
  <div class="diff">
    <p class="diff__file">
      <span class="diff__path" title={file.path}>{file.path}</span>
      <span class="diff__stat num"><span class="diff__add">+{file.add}</span> <span class="diff__del">-{file.del}</span></span>
    </p>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="diff__scroll" role="region" aria-label="Cambios en {file.path}" tabindex="0">
      <table class="diff__table">
        <tbody>
          {#each file.lines as l}
            <tr class="dl dl--{l.kind}">
              <td class="dl__n num" aria-hidden="true">{l.old ?? ''}</td>
              <td class="dl__n num" aria-hidden="true">{l.new ?? ''}</td>
              <td class="dl__sign" aria-label={l.kind === 'add' ? 'añadida' : l.kind === 'del' ? 'quitada' : undefined}>{l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ''}</td>
              <td class="dl__t">{l.text}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
{/each}

<style>
  @layer components {
    .diff__empty { font-size: var(--fs-2); color: var(--fg-muted); }
    .diff__file { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-2); font-size: var(--fs-1); margin-bottom: var(--space-2); }
    .diff__path { flex: 1; min-width: 0; font-family: var(--font-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .diff__stat { display: inline-flex; gap: 6px; flex: none; white-space: nowrap; }
    .diff__add { color: var(--ok); }
    .diff__del { color: var(--danger); }
    .diff__scroll { overflow-x: auto; background: var(--code-bg); border: 1px solid var(--line); border-radius: calc(var(--btn-radius) / 1.5); }
    .diff__table { font-family: var(--font-mono); font-size: 11.5px; line-height: 1.6; width: max-content; min-width: 100%; }
    .dl__n { width: 3ch; padding: 0 4px; text-align: right; color: var(--fg-subtle); user-select: none; }
    .dl__sign { width: 2ch; text-align: center; }
    .dl__t { padding-right: var(--space-3); white-space: pre; }
    .dl--add { background: color-mix(in srgb, var(--ok) 14%, transparent); }
    .dl--add .dl__sign { color: var(--ok); }
    .dl--del { background: color-mix(in srgb, var(--danger) 14%, transparent); }
    .dl--del .dl__sign { color: var(--danger); }
    .dl--hunk { color: var(--info); background: color-mix(in srgb, var(--info) 8%, transparent); }
  }
</style>
