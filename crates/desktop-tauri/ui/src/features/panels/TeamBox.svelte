<script lang="ts">
  import { settings } from '../../lib/stores/index.ts';
  import Box from './Box.svelte';
  import type { TeamPanel } from './model.ts';

  let { team }: { team: TeamPanel | null } = $props();

  /** Entradas recientes del log A2A que se muestran (`TEAM_LOG_ROWS`). */
  const LOG_ROWS = 5;
</script>

<Box id="team" title="Equipo" meta={team ? team.team_name : ''}>
  {#if !team}
    <p class="box__empty">Sin equipo · <span class="kbd">{settings.keymap.label('team_menu')}</span> para elegir uno.</p>
  {:else}
    <p class="team__name">{team.team_name} <span class="team__id">({team.team_id})</span></p>
    {#if team.mission_id}<p class="team__mission">Misión {team.mission_id}</p>{/if}
    <ul class="team__members">
      {#each team.members as m (m.tab_key || m.label)}
        <li class="member" data-busy={m.busy}>
          <span class="member__dot" aria-hidden="true"></span>
          <span class="member__label">{m.label}</span>
          <span class="member__key kbd">{m.tab_key}</span>
          <span class="sr-only">{m.busy ? 'trabajando' : 'libre'}</span>
          {#if m.phase}<span class="member__phase">{m.phase}</span>{/if}
        </li>
      {/each}
    </ul>
    {#if team.log.length > 0}
      <div class="team__log">
        <p class="team__log-title">A2A</p>
        <ul>{#each team.log.slice(0, LOG_ROWS) as line}<li>{line}</li>{/each}</ul>
      </div>
    {/if}
  {/if}
</Box>

<style>
  @layer components {
    .team__name { font-size: var(--fs-2); font-weight: 600; color: var(--accent-text); }
    .team__id { font-weight: 400; color: var(--fg-muted); }
    .team__mission { font-size: var(--fs-1); color: var(--fg-muted); }
    .team__members { display: grid; gap: 3px; }
    .member { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: var(--fs-1); color: var(--fg-muted); }
    .member__dot { width: 8px; height: 8px; flex: none; border: 1.5px solid currentColor; border-radius: var(--status-radius, 50%); }
    .member[data-busy='true'] { color: var(--accent-text); }
    .member[data-busy='true'] .member__dot { background: currentColor; }
    .member__label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .member__phase { margin-left: auto; color: var(--fg-subtle); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .team__log { display: grid; gap: 2px; font-size: var(--fs-1); color: var(--fg-subtle); }
    .team__log-title { font-weight: 600; }
  }
</style>
