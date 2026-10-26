<script lang="ts">
  import ArrowClockwise from 'phosphor-svelte/lib/ArrowClockwise';
  import { untrack } from 'svelte';
  import { rt, sessions } from '../../lib/stores/index.ts';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import { shortPath } from './calc.ts';
  import { dirtyLabel, distanceLabel, isCurrent, parseWorktrees } from './disk.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs, disk } from './feed.svelte.ts';

  const id = $derived(sessions.activeId);
  const cwd = $derived(sessions.active?.cwd ?? '');
  const entry = $derived(disk.entry(id, 'worktrees'));
  const view = $derived(parseWorktrees(entry?.text ?? ''));
  const base = $derived(view.items[0]?.branch ?? '');

  /** Relee al momento (la tecla `r` del visor). */
  function reload(): void {
    if (id) void untrack(() => disk.load(rt().ipc, id, 'worktrees'));
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'r' && !e.ctrlKey && !e.metaKey && !e.altKey) reload();
  }

  $effect(() => {
    if (dialogs.worktrees) reload();
  });
</script>

<Dialog open={dialogs.worktrees} title="Worktrees del proyecto" onclose={() => (dialogs.worktrees = false)} {onkeydown}>
  {#snippet actions()}
    <button class="btn" type="button" onclick={reload}><ArrowClockwise size={14} aria-hidden="true" />Releer <span class="kbd">r</span></button>
  {/snippet}
  <div class="wt">
    {#if !id}
      <p class="box__empty">Abre una pestaña de un proyecto para ver sus worktrees.</p>
    {:else if !entry || (entry.status === 'loading' && !entry.text)}
      <Skeleton lines={4} label="Leyendo los worktrees" />
    {:else if view.error}
      <p class="wt__error" role="alert">No se pudieron leer los worktrees de {cwd}. {view.error}</p>
    {:else}
      <p class="wt__intro">Repo de <code>{shortPath(cwd)}</code> · base <code>{base}</code> · {view.items.length} {view.items.length === 1 ? 'worktree' : 'worktrees'}</p>
      {#if entry.status === 'error'}<p class="wt__error" role="alert">No se pudo actualizar: {entry.error}. Se muestra la última lectura.</p>{/if}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="wt__scroll" role="region" aria-label="Tabla de worktrees" tabindex="0">
        <table class="wt__table">
          <thead>
            <tr><th scope="col"><span class="sr-only">Actual</span></th><th scope="col">Rama</th><th scope="col">Cambios</th><th scope="col">Frente a la base</th><th scope="col">Último commit</th><th scope="col">Carpeta</th></tr>
          </thead>
          <tbody>
            {#each view.items as w (w.path)}
              {@const here = isCurrent(w, cwd)}
              <tr data-here={here} aria-current={here ? 'true' : undefined}>
                <td class="wt__mark" aria-hidden="true">{here ? '▶' : w.main ? '◆' : '·'}</td>
                <th scope="row" class="wt__branch">{w.branch}{#if w.main}<span class="chip">base</span>{/if}</th>
                <td class="num" data-conflict={w.conflicts > 0}>{dirtyLabel(w) || 'limpio'}</td>
                <td class="num">{distanceLabel(w) || (w.main ? '—' : 'al día')}</td>
                <td class="wt__subject">{w.subject}</td>
                <td class="wt__path" title={w.path}>{shortPath(w.path)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <p class="wt__legend"><span class="num">+</span> en el índice · <span class="num">~</span> modificados · <span class="num">?</span> sin seguimiento · <span class="num">!</span> en conflicto · <span class="num">↑↓</span> commits por delante y por detrás.</p>
    {/if}
  </div>
</Dialog>

<style>
  @layer components {
    .wt { display: grid; gap: var(--space-3); }
    .wt__intro { font-size: var(--fs-2); color: var(--fg-muted); }
    .wt__error { font-size: var(--fs-2); color: var(--danger); }
    .wt__scroll { overflow-x: auto; }
    .wt__table { width: 100%; border-collapse: collapse; font-size: var(--fs-2); }
    .wt__table th, .wt__table td { padding: 6px var(--space-3) 6px 0; text-align: left; vertical-align: baseline; border-bottom: 1px solid var(--line); }
    .wt__table thead th { font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .wt__mark { width: 2ch; color: var(--info); }
    .wt__branch { font-family: var(--font-mono); font-weight: 600; white-space: nowrap; }
    .wt__branch .chip { margin-left: var(--space-2); }
    tr[data-here='true'] { color: var(--accent-text); }
    tr[data-here='true'] .wt__mark { color: var(--accent-text); }
    td[data-conflict='true'] { color: var(--danger); }
    .wt__subject { min-width: 14ch; overflow-wrap: anywhere; }
    .wt__path { font-family: var(--font-mono); font-size: var(--fs-1); color: var(--fg-muted); white-space: nowrap; }
    .wt__legend { font-size: var(--fs-1); color: var(--fg-subtle); }
  }
</style>
