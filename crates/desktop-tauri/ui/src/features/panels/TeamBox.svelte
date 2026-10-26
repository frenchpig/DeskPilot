<script lang="ts">
  import { settings } from '../../lib/stores/index.ts';
  import Box from './Box.svelte';
  import { ago } from './calc.ts';
  import { clock } from './feed.svelte.ts';
  import type { TeamPanel } from './model.ts';

  let { team }: { team: TeamPanel | null } = $props();

  /** Hitos recientes de la misión que se muestran (`TEAM_LOG_ROWS`). */
  const LOG_ROWS = 5;
  const timed = $derived(!!team && team.log.slice(0, LOG_ROWS).some((l) => l.atMs !== null));

  /** El reloj de un segundo solo corre mientras la caja está montada y hay hitos con marca absoluta. */
  $effect(() => (timed ? clock.watch() : undefined));

  /** Edad legible de un hito (`ahora − at_ms`), o vacío si no trae marca. */
  const age = (atMs: number | null): string => (atMs === null ? '' : ago(Math.max(0, Math.floor((clock.now - atMs) / 1000))));
</script>

<Box id="team" title="Equipo" meta={team ? team.team_name : ''}>
  {#if !team}
    <p class="box__empty">Sin equipo · <span class="kbd">{settings.keymap.label('team_menu')}</span> para elegir uno.</p>
  {:else}
    <p class="team__name">{team.team_name} <span class="team__id">({team.team_id})</span></p>
    {#if team.mission_id}<p class="team__mission">Misión {team.mission_id}{#if team.stage} · etapa {team.stage}{/if}</p>{/if}
    <ul class="team__members">
      {#each team.members as m (m.id || m.tab_key || m.label)}
        <li class="member" data-busy={m.busy} title={m.path || undefined}>
          <span class="member__dot" aria-hidden="true"></span>
          <span class="member__label">{m.label}</span>
          {#if m.tab_key}<span class="member__key kbd">{m.tab_key}</span>{/if}
          <span class="sr-only">{m.busy ? 'trabajando' : 'libre'}</span>
          {#if m.phase || m.taskState}<span class="member__phase">{m.phase ?? m.taskState}</span>{/if}
        </li>
      {/each}
    </ul>
    {#if team.log.length > 0}
      <div class="team__log">
        <p class="team__log-title">Misión</p>
        <ul>
          {#each team.log.slice(0, LOG_ROWS) as line}
            <li>{line.text}{#if line.atMs !== null} <span class="team__age num">· {age(line.atMs)}</span>{/if}</li>
          {/each}
        </ul>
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
    .team__age { color: var(--fg-subtle); }
  }
</style>
