<script lang="ts">
  import { actionEffect, actionLabel, TASK_ACTIONS, type Action } from './actions.ts';
  import type { MissionsController } from './controller.svelte.ts';
  import { connection } from '../../lib/stores/index.ts';
  import { BACKENDS, selectableBackends, type Task } from './model.ts';

  interface Props { ctl: MissionsController; task: Task }
  let { ctl, task }: Props = $props();

  /** Acciones que piden datos antes de enviarse. */
  type FormKind = 'retry_with' | 'switch_agent' | 'resolve' | 'skip';

  let form = $state<FormKind | null>(null);
  let text = $state('');
  let backend = $state<string>(BACKENDS[0]);
  let model = $state('');
  let confirmed = $state(false);
  const suggestions = $derived(ctl.modelsFor(backend));
  const rows = $derived(TASK_ACTIONS.map((action) => ({ action, can: ctl.canTask(task, action) })));
  const anyAllowed = $derived(rows.some((r) => r.action !== 'open' && r.can.allowed));
  const textLabel = $derived(form === 'retry_with' ? 'Indicaciones para el reintento' : form === 'resolve' ? 'Qué comprobaste para darla por hecha' : 'Por qué se salta');
  const ready = $derived(form === 'switch_agent' ? model.trim() !== '' : form === 'retry_with' ? text.trim() !== '' : form === 'resolve' || form === 'skip' ? text.trim() !== '' && confirmed : false);

  function choose(action: Action): void {
    if (action === 'retry') void ctl.retry(task);
    else if (action === 'retry_fresh') void ctl.retry(task, { fresh: true });
    else if (action === 'open') void ctl.openSession(task);
    else {
      form = action as FormKind;
      text = '';
      confirmed = false;
    }
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!form || !ready) return;
    const kind = form;
    const ok =
      kind === 'retry_with' ? await ctl.retry(task, { text })
      : kind === 'switch_agent' ? await ctl.retry(task, { agent: { backend, model: model.trim() }, text })
      : await ctl.resolve(task, kind === 'resolve' ? 'completed' : 'skipped', text);
    if (ok) form = null;
  }
</script>

<section id="task-actions" class="acts" tabindex="-1" aria-label="Acciones de la tarea">
  <h4 class="acts__title">Acciones</h4>
  {#if !anyAllowed}
    <p class="acts__why">{rows[0].can.why}</p>
  {:else}
    <ul class="acts__list">
      {#each rows as { action, can }}
        {#if can.allowed}
          <li><button class="btn acts__btn" type="button" disabled={ctl.busy} aria-pressed={form === action ? true : undefined} onclick={() => choose(action)}>{actionLabel(action)}</button><span class="acts__effect">{actionEffect(action)}</span></li>
        {:else if action !== 'open' || task.provider_session || ctl.active.includes(task.id)}
          <li class="acts__off"><span class="acts__name">{actionLabel(action)}</span><span class="acts__effect">{can.why}</span></li>
        {/if}
      {/each}
    </ul>
  {/if}
  {#if form}
    <form class="acts__form" onsubmit={submit}>
      {#if form === 'switch_agent'}
        <div class="acts__row">
          <label class="acts__field"><span>Proveedor</span>
            <select class="field" bind:value={backend} onchange={() => (model = '')}>{#each selectableBackends(connection.cursorAvailable) as b}<option value={b}>{b}</option>{/each}</select>
          </label>
          <label class="acts__field"><span>Modelo</span>
            <input class="field" type="text" list="mission-models" bind:value={model} placeholder="Nombre exacto del modelo" required />
            <datalist id="mission-models">{#each suggestions as s}<option value={s}></option>{/each}</datalist>
          </label>
        </div>
      {/if}
      <label class="acts__field"><span>{form === 'switch_agent' ? 'Indicaciones (opcional)' : textLabel}</span>
        <textarea class="field" rows="3" bind:value={text} required={form !== 'switch_agent'}></textarea>
      </label>
      {#if form === 'resolve' || form === 'skip'}
        <label class="acts__check"><input type="checkbox" bind:checked={confirmed} />Confirmo que revisé los cambios de la carpeta y quiero {form === 'resolve' ? 'darla por hecha' : 'saltarla'}.</label>
      {/if}
      <div class="acts__row">
        <button class="btn btn--primary" type="submit" disabled={ctl.busy || !ready}>{form === 'resolve' ? 'Marcar como hecha' : form === 'skip' ? 'Saltar tarea' : 'Reintentar'}</button>
        <button class="btn" type="button" onclick={() => (form = null)}>Cancelar</button>
      </div>
    </form>
  {/if}
</section>

<style>
  @layer components {
    .acts { display: grid; gap: var(--space-2); }
    .acts__title { font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .acts__why { font-size: var(--fs-2); color: var(--fg-muted); }
    .acts__list { display: grid; gap: var(--space-2); }
    .acts__list li { display: grid; gap: 2px; }
    .acts__effect { font-size: var(--fs-1); color: var(--fg-muted); }
    .acts__off .acts__name { font-size: var(--fs-2); color: var(--fg-subtle); }
    .acts__btn { justify-self: start; }
    .acts__btn[aria-pressed='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); }
    .acts__form { display: grid; gap: var(--space-3); padding: var(--space-3); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--pane-radius); }
    .acts__row { display: flex; gap: var(--space-2); flex-wrap: wrap; align-items: flex-end; }
    .acts__field { display: grid; gap: 4px; flex: 1 1 160px; font-size: var(--fs-1); color: var(--fg-muted); }
    .acts__field :global(textarea) { resize: vertical; font: inherit; color: var(--fg); }
    .acts__check { display: flex; gap: var(--space-2); align-items: flex-start; font-size: var(--fs-2); }
  }
</style>
