<script lang="ts">
  import ListBullets from 'phosphor-svelte/lib/ListBullets';
  import { settings } from '../../lib/stores/index.ts';
  import Box from './Box.svelte';
  import { dirtyCount, dirtyLabel, distanceLabel, isCurrent, type Worktree } from './disk.ts';
  import { dialogs } from './feed.svelte.ts';

  let { items, cwd }: { items: Worktree[]; /** Carpeta de la sesión activa. */ cwd: string } = $props();

  const dirty = $derived(items.filter((w) => dirtyCount(w) > 0).length);
</script>

<Box id="worktrees" title="Worktrees" meta={dirty > 0 ? `${items.length} · ${dirty} con cambios` : String(items.length)} tone={dirty > 0 ? 'alert' : 'plain'}>
  <button class="btn wt__open" type="button" onclick={() => (dialogs.worktrees = true)}>
    <ListBullets size={14} aria-hidden="true" />Detalle y cambios
    <span class="kbd">{settings.keymap.label('worktrees')}</span>
  </button>
  <ul class="wt">
    {#each items as w (w.path)}
      {@const here = isCurrent(w, cwd)}
      <li class="wt__row" data-here={here} data-main={w.main} aria-current={here ? 'true' : undefined} title={w.path}>
        <span class="wt__mark" aria-hidden="true">{here ? '▶' : w.main ? '◆' : '·'}</span>
        <span class="wt__name">{w.branch}</span>
        {#if dirtyLabel(w)}<span class="wt__dirty num" data-conflict={w.conflicts > 0}>{dirtyLabel(w)}</span>{/if}
        {#if distanceLabel(w)}<span class="wt__dist num">{distanceLabel(w)}</span>{/if}
      </li>
    {/each}
  </ul>
</Box>

<style>
  @layer components {
    .wt__open { height: 28px; justify-self: start; font-size: var(--fs-1); }
    .wt { display: grid; gap: 3px; }
    .wt__row { display: flex; align-items: baseline; gap: 6px; min-width: 0; font-size: var(--fs-1); color: var(--fg-muted); }
    .wt__mark { flex: none; width: 1.5ch; text-align: center; }
    .wt__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); }
    .wt__row[data-main='true'] .wt__mark { color: var(--info); }
    .wt__row[data-here='true'] { color: var(--fg); font-weight: 600; }
    .wt__row[data-here='true'] .wt__mark { color: var(--accent-text); }
    .wt__dirty { flex: none; color: var(--warn); }
    .wt__dirty[data-conflict='true'] { color: var(--danger); }
    .wt__dist { flex: none; color: var(--accent-text); }
  }
</style>
