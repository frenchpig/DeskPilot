<script lang="ts">
  import CaretLeft from 'phosphor-svelte/lib/CaretLeft';
  import Pencil from 'phosphor-svelte/lib/Pencil';
  import Plus from 'phosphor-svelte/lib/Plus';
  import Rocket from 'phosphor-svelte/lib/RocketLaunch';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import type { MissionsController } from './controller.svelte.ts';

  interface Props { ctl: MissionsController }
  let { ctl }: Props = $props();
</script>

<section class="tl" data-sub="teams" aria-labelledby="tl-title">
  <header class="tl__head" data-role="viewhead">
    <button class="btn" type="button" onclick={() => void ctl.summary()}><CaretLeft size={14} weight="bold" aria-hidden="true" />Resumen</button>
    <h2 id="tl-title" class="tl__title">Equipos</h2>
    <button class="btn btn--primary tl__new" type="button" onclick={() => void ctl.editTeam(null)}><Plus size={14} weight="bold" aria-hidden="true" />Nuevo equipo</button>
  </header>
  <p class="tl__help">Un equipo reúne proyectos, cada uno con su agente y modelo. Una misión se inicia con un equipo.</p>
  {#if ctl.teamsError}
    <p class="tl__error" role="alert">No se pudieron leer los equipos. {ctl.teamsError}</p>
  {:else if ctl.teams === null}
    <Skeleton lines={4} label="Cargando los equipos" />
  {:else if ctl.teams.length === 0}
    <p class="tl__empty">Sin equipos todavía: crea el primero.</p>
  {:else}
    <ul class="tl__list">
      {#each ctl.teams as team (team.id)}
        <li class="team" data-role="card">
          <div class="team__main">
            <h3 class="team__name">{team.name}</h3>
            <p class="team__sub">{team.members.length} {team.members.length === 1 ? 'miembro' : 'miembros'}</p>
            <ul class="team__members" aria-label="Miembros de {team.name}">
              {#each team.members as m (m.id)}
                <li><span class="team__label">{m.label}</span><span class="team__agent">{m.agent.backend} · {m.agent.model}</span><span class="team__path">{m.path}</span></li>
              {/each}
            </ul>
          </div>
          <div class="team__actions">
            <button class="btn" type="button" onclick={() => void ctl.editTeam(team)}><Pencil size={14} aria-hidden="true" />Editar<span class="sr-only"> {team.name}</span></button>
            <button class="btn btn--primary" type="button" onclick={() => void ctl.newMission(team.id)}><Rocket size={14} weight="bold" aria-hidden="true" />Iniciar misión<span class="sr-only"> con {team.name}</span></button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  @layer components {
    .tl { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--space-4); padding: var(--space-5); }
    .tl__head { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
    .tl__title { font-size: var(--fs-5); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .tl__new { margin-left: auto; }
    .tl__help, .tl__empty { font-size: var(--fs-2); color: var(--fg-muted); max-width: 70ch; }
    .tl__error { font-size: var(--fs-2); color: var(--danger); }
    .tl__list { display: grid; gap: var(--space-3); max-width: 900px; }
    .team { display: flex; gap: var(--space-4); align-items: flex-start; justify-content: space-between; flex-wrap: wrap; padding: var(--space-4); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--pane-radius); }
    .team__main { flex: 1 1 360px; min-width: 0; display: grid; gap: var(--space-1); }
    .team__name { font-size: var(--fs-4); }
    .team__sub { font-size: var(--fs-1); color: var(--fg-muted); }
    .team__members { display: grid; gap: var(--space-1); margin-top: var(--space-2); }
    .team__members li { display: grid; grid-template-columns: minmax(8em, 12em) minmax(10em, 16em) minmax(0, 1fr); gap: var(--space-3); font-size: var(--fs-2); align-items: baseline; }
    .team__label { font-weight: 600; }
    .team__agent { color: var(--fg-muted); font-family: var(--font-mono); font-size: var(--fs-1); }
    .team__path { color: var(--fg-subtle); font-family: var(--font-mono); font-size: var(--fs-1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .team__actions { display: flex; gap: var(--space-2); flex-wrap: wrap; }
    @media (max-width: 760px) { .team__members li { grid-template-columns: minmax(0, 1fr); gap: 0; margin-bottom: var(--space-2); } }
  }
</style>
