<script lang="ts">
  import CaretLeft from 'phosphor-svelte/lib/CaretLeft';
  import Rocket from 'phosphor-svelte/lib/RocketLaunch';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import type { MissionsController } from './controller.svelte.ts';
  import { connection } from '../../lib/stores/index.ts';
  import { BACKENDS, selectableBackends } from './model.ts';

  interface Props { ctl: MissionsController }
  let { ctl }: Props = $props();

  const preset = $derived(ctl.page.kind === 'new-mission' ? ctl.page.teamId : null);
  let picked = $state<string | null>(null);
  let backend = $state<string>(BACKENDS[0]);
  let model = $state('');
  let objective = $state('');

  const teams = $derived(ctl.teams ?? []);
  const teamId = $derived(picked ?? preset ?? teams[0]?.id ?? null);
  const team = $derived(teams.find((t) => t.id === teamId) ?? null);
  const suggestions = $derived(ctl.modelsFor(backend));
  const ready = $derived(team !== null && model.trim() !== '' && objective.trim() !== '');

  /** El primer modelo conocido del agente elegido se propone si el campo está vacío. */
  $effect(() => {
    const first = suggestions[0];
    if (model === '' && first) model = first;
  });

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!team || !ready) return;
    await ctl.start(team.id, { backend, model: model.trim() }, objective);
  }
</script>

<section class="nm" data-sub="form" aria-labelledby="nm-title">
  <header class="nm__head" data-role="viewhead">
    <button class="btn" type="button" onclick={() => void ctl.summary()}><CaretLeft size={14} weight="bold" aria-hidden="true" />Resumen</button>
    <h2 id="nm-title" class="nm__title">Nueva misión</h2>
  </header>
  {#if ctl.teams === null && !ctl.teamsError}
    <Skeleton lines={4} label="Cargando los equipos" />
  {:else if ctl.teamsError}
    <p class="nm__error" role="alert">No se pudieron leer los equipos. {ctl.teamsError}</p>
  {:else if teams.length === 0}
    <div class="nm__none">
      <p>Una misión necesita un equipo: los proyectos que participan, cada uno con su agente y modelo.</p>
      <button class="btn btn--primary" type="button" onclick={() => void ctl.editTeam(null)}>Crear un equipo</button>
    </div>
  {:else}
    <form class="nm__form" data-role="form" onsubmit={submit}>
      <fieldset class="nm__teams">
        <legend class="nm__legend">Equipo</legend>
        {#each teams as t (t.id)}
          <label class="team hv" data-checked={t.id === teamId}>
            <input type="radio" name="team" value={t.id} checked={t.id === teamId} onchange={() => (picked = t.id)} />
            <span class="team__name">{t.name}</span>
            <span class="team__members">{t.members.map((m) => `${m.label} (${m.agent.backend})`).join(', ')}</span>
          </label>
        {/each}
        <button class="nm__link" type="button" onclick={() => void ctl.editTeam(null)}>Crear otro equipo</button>
      </fieldset>

      <div class="nm__row">
        <label class="nm__field" data-role="field"><span data-role="label">Agente coordinador</span>
          <select class="field" bind:value={backend} onchange={() => (model = '')}>{#each selectableBackends(connection.cursorAvailable) as b}<option value={b}>{b}</option>{/each}</select>
        </label>
        <label class="nm__field" data-role="field"><span data-role="label">Modelo del coordinador</span>
          <input class="field" type="text" list="nm-models" bind:value={model} placeholder="Nombre exacto del modelo" required />
          <datalist id="nm-models">{#each suggestions as s}<option value={s}></option>{/each}</datalist>
        </label>
      </div>

      <label class="nm__field" data-role="field"><span data-role="label">Objetivo</span>
        <textarea class="field" rows="5" bind:value={objective} placeholder="Qué debe lograr el equipo, con el criterio de cierre" required></textarea>
        <small>El coordinador reparte, alinea los planes y te pide aprobación antes de ejecutar.</small>
      </label>

      <div class="nm__actions">
        <button class="btn btn--primary" type="submit" disabled={ctl.busy || !ready}><Rocket size={14} weight="bold" aria-hidden="true" />Iniciar misión</button>
        {#if !ready}<span class="nm__hint">Elige equipo, modelo y escribe el objetivo.</span>{/if}
      </div>
    </form>
  {/if}
</section>

<style>
  @layer components {
    .nm { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--space-4); padding: var(--space-5); }
    .nm__head { display: flex; align-items: center; gap: var(--space-3); }
    .nm__title { font-size: var(--fs-5); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .nm__form { display: grid; gap: var(--space-5); max-width: 720px; }
    .nm__error { color: var(--danger); font-size: var(--fs-2); }
    .nm__none { display: grid; gap: var(--space-3); justify-items: start; max-width: 60ch; font-size: var(--fs-3); color: var(--fg-muted); }
    .nm__teams { display: grid; gap: var(--space-2); border: 0; padding: 0; min-width: 0; }
    .nm__legend { padding: 0; margin-bottom: var(--space-2); font-size: var(--fs-2); font-weight: 600; }
    .team { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--space-3); padding: var(--space-3); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--pane-radius); cursor: pointer; }
    .team[data-checked='true'] { border-color: var(--accent); background: var(--accent-soft); }
    .team input { grid-row: span 2; align-self: center; }
    .team__name { font-weight: 600; font-size: var(--fs-3); }
    .team__members { font-size: var(--fs-1); color: var(--fg-muted); overflow-wrap: anywhere; }
    .nm__link { justify-self: start; font-size: var(--fs-2); color: var(--accent-text); text-decoration: underline; text-underline-offset: 3px; }
    .nm__row { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: var(--space-3); }
    .nm__field { display: grid; gap: 4px; font-size: var(--fs-2); }
    .nm__field > span { font-weight: 600; }
    .nm__field small { color: var(--fg-muted); font-size: var(--fs-1); }
    .nm__field :global(textarea) { resize: vertical; font: inherit; color: var(--fg); }
    .nm__actions { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
    .nm__hint { font-size: var(--fs-1); color: var(--fg-muted); }
  }
</style>
