<script lang="ts">
  import ArrowClockwise from 'phosphor-svelte/lib/ArrowClockwise';
  import { untrack } from 'svelte';
  import { FEATURES, unsupportedMessage } from '../../lib/ipc/gate.ts';
  import { connection, rt, sessions } from '../../lib/stores/index.ts';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import { shortPath } from './calc.ts';
  import { branchNote, cleanup } from './cleanup.svelte.ts';
  import { dirtyLabel, distanceLabel, isCurrent, worktreesOf } from './disk.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs, disk } from './feed.svelte.ts';

  const id = $derived(sessions.activeId);
  const cwd = $derived(sessions.active?.cwd ?? '');
  const entry = $derived(disk.entry(id, 'worktrees'));
  const view = $derived(worktreesOf(entry));
  const base = $derived(view.items[0]?.branch ?? '');
  const canClean = $derived(connection.status.features.includes(FEATURES.worktreesCleanup));
  const busy = $derived(cleanup.phase === 'loading' || cleanup.phase === 'applying');
  const unsupported = unsupportedMessage('worktrees_cleanup');

  /** Relee al momento (la tecla `r` del visor): la tabla y, si el servicio lo admite, el plan de limpieza. */
  function reload(): void {
    if (!id) return;
    void untrack(() => disk.load(rt().ipc, id, 'worktrees'));
    if (canClean) void untrack(() => cleanup.plan(rt().ipc, id, true));
  }

  /** Retira lo marcado y, si el servicio aceptó la petición, relee la tabla. */
  async function confirm(): Promise<void> {
    if (!id) return;
    const ok = await cleanup.apply(rt().ipc, id);
    if (ok) void disk.load(rt().ipc, id, 'worktrees');
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'r' && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target instanceof HTMLInputElement)) reload();
  }

  $effect(() => {
    if (!dialogs.worktrees) {
      cleanup.reset();
      return;
    }
    if (id) void untrack(() => disk.load(rt().ipc, id, 'worktrees'));
    if (id && canClean) void untrack(() => cleanup.plan(rt().ipc, id));
  });
</script>

<Dialog name="worktrees" open={dialogs.worktrees} title="Worktrees del proyecto" onclose={() => (dialogs.worktrees = false)} {onkeydown}>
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
      <section class="wtc" aria-labelledby="wtc-title">
        <h3 class="wtc__title" id="wtc-title">Limpiar worktrees</h3>
        {#if !canClean}
          <p class="wtc__note" role="status">{unsupported}</p>
        {:else}
          <p class="wtc__intro">Solo se pueden retirar los worktrees sin cambios ni archivos ignorados, con commits propios ya fusionados en <code>{cleanup.base ?? base}</code>. Nunca se fuerza: lo que tiene trabajo sin guardar se queda.</p>
          {#if cleanup.phase === 'loading' && cleanup.items.length === 0}
            <Skeleton lines={3} label="Evaluando qué se puede limpiar" />
          {:else if cleanup.items.length > 0}
            <ul class="wtc__list" aria-label="Worktrees a retirar">
              {#each cleanup.items as w (w.path)}
                <li class="wtc__item" data-removable={w.removable}>
                  <label class="wtc__row">
                    <input type="checkbox" class="wtc__check" checked={cleanup.picked.has(w.path)} disabled={!w.removable || busy} aria-label={w.branch ?? w.label} onchange={() => cleanup.toggle(w.path)} />
                    <span class="wtc__branch">{w.branch ?? w.label}</span>
                    {#if w.main}<span class="chip">base</span>{:else if w.merged}<span class="chip" data-tone="ok">fusionada</span>{/if}
                    <span class="wtc__path" title={w.path}>{shortPath(w.path)}</span>
                  </label>
                  {#if !w.removable}<p class="wtc__reason">{w.reason}</p>{/if}
                </li>
              {/each}
            </ul>
          {/if}
          {#if cleanup.notice}<p class="wtc__note" role="status">{cleanup.notice}</p>{/if}
          {#if cleanup.error}<p class="wt__error" role="alert">{cleanup.error}</p>{/if}
          {#if cleanup.results.length > 0}
            <ul class="wtc__results" aria-label="Resultado de la limpieza">
              {#each cleanup.results as r (r.path)}
                <li class="wtc__result" data-ok={r.ok}>
                  <span class="wtc__path" title={r.path}>{shortPath(r.path)}</span>
                  {#if r.ok}<span>Retirado · {branchNote(r)}</span>{:else}<span>No se retiró: {r.error}</span>{/if}
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
        <div class="wtc__foot">
          <button class="btn btn--danger" type="button" disabled={!canClean || !cleanup.canApply} onclick={() => void confirm()}>{cleanup.phase === 'applying' ? 'Retirando…' : `Retirar ${cleanup.picked.size} ${cleanup.picked.size === 1 ? 'worktree' : 'worktrees'}`}</button>
        </div>
      </section>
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
    .wtc { display: grid; gap: var(--space-2); padding-top: var(--space-3); border-top: 1px solid var(--line); }
    .wtc__title { font-size: var(--fs-2); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .wtc__intro, .wtc__note { font-size: var(--fs-2); color: var(--fg-muted); }
    .wtc__list, .wtc__results { display: grid; gap: var(--space-1); list-style: none; margin: 0; padding: 0; }
    .wtc__row { display: flex; align-items: baseline; gap: var(--space-2); min-height: var(--control-h); }
    .wtc__check { accent-color: var(--accent); align-self: center; }
    .wtc__branch { font-family: var(--font-mono); font-weight: 600; font-size: var(--fs-2); }
    .wtc__path { font-family: var(--font-mono); font-size: var(--fs-1); color: var(--fg-muted); overflow-wrap: anywhere; }
    .wtc__item[data-removable='false'] .wtc__branch { color: var(--fg-muted); }
    .wtc__reason { margin-left: calc(13px + var(--space-2)); font-size: var(--fs-1); color: var(--fg-subtle); }
    .wtc__result { display: flex; flex-wrap: wrap; gap: var(--space-2); font-size: var(--fs-2); color: var(--ok); }
    .wtc__result[data-ok='false'] { color: var(--danger); }
    .wtc__foot { display: flex; justify-content: flex-end; }
  }
</style>
