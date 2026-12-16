<script lang="ts">
  import { untrack } from 'svelte';
  import CaretLeft from 'phosphor-svelte/lib/CaretLeft';
  import Plus from 'phosphor-svelte/lib/Plus';
  import Trash from 'phosphor-svelte/lib/Trash';
  import { blankMember, type MissionsController } from './controller.svelte.ts';
  import { connection } from '../../lib/stores/index.ts';
  import { selectableBackends, type Team } from './model.ts';
  import { teamProblems } from './team-form.ts';

  interface Props { ctl: MissionsController; initial: Team; isNew: boolean }
  let { ctl, initial, isNew }: Props = $props();

  /** Copia editable: el equipo del servicio no cambia hasta guardar. */
  let team = $state<Team>(untrack(() => structuredClone($state.snapshot(initial))));
  let tried = $state(false);
  const problems = $derived(teamProblems(team));
  const DEFAULT_LABEL = blankMember().label;

  /** Elegir un proyecto registrado nombra al miembro nuevo con el del proyecto. */
  function pickProject(index: number): void {
    const member = team.members[index];
    const known = ctl.projects.find((p) => p.path === member.path);
    if (known && member.label === DEFAULT_LABEL) member.label = known.name;
  }

  function changeBackend(index: number): void {
    team.members[index].agent.model = '';
  }

  function addMember(): void {
    team.members.push(blankMember());
  }

  function removeMember(index: number): void {
    team.members.splice(index, 1);
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    tried = true;
    if (problems.length > 0) return;
    await ctl.saveTeam($state.snapshot(team) as Team);
  }
</script>

<section class="te" data-sub="team-edit" aria-labelledby="te-title">
  <header class="te__head" data-role="viewhead">
    <button class="btn" type="button" onclick={() => void ctl.showTeams()}><CaretLeft size={14} weight="bold" aria-hidden="true" />Equipos</button>
    <h2 id="te-title" class="te__title">{isNew ? 'Equipo nuevo' : `Editar ${initial.name}`}</h2>
  </header>

  <form class="te__form" data-role="form" onsubmit={submit} novalidate>
    <label class="te__field" data-role="field"><span data-role="label">Nombre del equipo</span>
      <input class="field" type="text" bind:value={team.name} required />
    </label>

    <datalist id="te-projects">{#each ctl.projects as p (p.path)}<option value={p.path}>{p.name}</option>{/each}</datalist>

    {#each team.members as member, i (member.id)}
      <fieldset class="member">
        <legend class="member__legend">Miembro {i + 1}</legend>
        <div class="member__grid">
          <label class="te__field" data-role="field"><span data-role="label">Nombre</span><input class="field" type="text" bind:value={member.label} required /></label>
          <label class="te__field" data-role="field"><span data-role="label">Agente</span>
            <select class="field" bind:value={member.agent.backend} onchange={() => changeBackend(i)}>{#each selectableBackends(connection.cursorAvailable) as b}<option value={b}>{b}</option>{/each}</select>
          </label>
          <label class="te__field member__wide" data-role="field"><span data-role="label">Proyecto</span>
            <input class="field" type="text" list="te-projects" bind:value={member.path} onchange={() => pickProject(i)} placeholder="/ruta/absoluta o ~/proyecto" required />
          </label>
          <label class="te__field member__wide" data-role="field"><span data-role="label">Modelo</span>
            <input class="field" type="text" list="te-models-{i}" bind:value={member.agent.model} placeholder="Nombre exacto del modelo" required />
            <datalist id="te-models-{i}">{#each ctl.modelsFor(member.agent.backend) as s}<option value={s}></option>{/each}</datalist>
          </label>
        </div>
        {#if team.members.length > 1}
          <button class="btn btn--danger member__remove" type="button" onclick={() => removeMember(i)}><Trash size={14} aria-hidden="true" />Quitar<span class="sr-only"> a {member.label}</span></button>
        {/if}
      </fieldset>
    {/each}

    <button class="btn te__add" type="button" onclick={addMember}><Plus size={14} weight="bold" aria-hidden="true" />Añadir miembro</button>

    {#if tried && problems.length > 0}
      <ul class="te__problems" role="alert" aria-label="Qué falta">{#each problems as p}<li>{p}</li>{/each}</ul>
    {/if}
    <div class="te__actions">
      <button class="btn btn--primary" type="submit" disabled={ctl.busy}>Guardar equipo</button>
      <button class="btn" type="button" onclick={() => void ctl.showTeams()}>Cancelar</button>
    </div>
  </form>
</section>

<style>
  @layer components {
    .te { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--space-4); padding: var(--space-5); }
    .te__head { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
    .te__title { font-size: var(--fs-5); text-wrap: balance; }
    .te__form { display: grid; gap: var(--space-4); max-width: 820px; }
    .te__field { display: grid; gap: 4px; font-size: var(--fs-2); min-width: 0; }
    .te__field > span { font-weight: 600; }
    .member { position: relative; display: grid; gap: var(--space-3); padding: var(--space-4); margin: 0; min-width: 0; background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--pane-radius); }
    .member__legend { padding: 0 var(--space-2); font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .member__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3); }
    .member__wide { grid-column: 1 / -1; }
    .member__remove { justify-self: start; }
    .te__add { justify-self: start; }
    .te__problems { display: grid; gap: 2px; font-size: var(--fs-2); color: var(--danger); }
    .te__actions { display: flex; gap: var(--space-2); }
    @media (max-width: 640px) { .member__grid { grid-template-columns: minmax(0, 1fr); } }
  }
</style>
