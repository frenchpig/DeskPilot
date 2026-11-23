<script lang="ts">
  import { connection, sessions } from '../../lib/stores/index.ts';
  import { liveActivity } from '../chat/live-activity.ts';
  import Mascot from '../shell/Mascot.svelte';
  import { mascotState } from '../shell/mascot.ts';
  import { sessionPhase, shownPhase } from '../shell/phase.ts';
  import { endTone } from '../shell/session-end.ts';
  import StatusMark from '../shell/StatusMark.svelte';
  import Box from './Box.svelte';
  import type { PanelData } from './model.ts';

  /**
   * Caja del agente: mascota, estado y pensamiento en curso. El modelo, los permisos, el contexto y los límites
   * viven en la barra del agente (`AgentBar`), un único nodo para cada cosa.
   */
  let { data }: { data: PanelData } = $props();

  const session = $derived(sessions.active);
  /** Fase mostrable: con un permiso o una pregunta pendientes la sesión espera, no trabaja (igual que la TUI). */
  const phase = $derived(session ? sessionPhase(session.id, session.status) : 'starting');
  /** Lo que se pinta: igual que `phase`, salvo `unknown` mientras el enlace con el servicio está caído. */
  const shown = $derived(session ? shownPhase(session.id, session.status) : 'starting');
  const live = $derived(shown === 'busy');
  /** Mascota con la pose de la herramienta en curso; solo un fallo real del agente la deja «detenida». */
  const mood = $derived(mascotState(session ? phase : undefined, connection.online, endTone(session?.end_reason)));
  const pose = $derived(liveActivity(session?.id ?? null)?.pose ?? null);
</script>

<Box id="header" title="Agente" tone={live ? 'live' : 'plain'}>
  <div class="head">
    <div class="head__fig"><Mascot {mood} {pose} size="xs" /></div>
    <StatusMark status={shown} agents={session?.active_agents ?? 0} {mood} end={session ?? undefined} />
  </div>
  {#if live && data.thought}<p class="head__thought">{data.thought}</p>{/if}
</Box>

<style>
  @layer components {
    .head { display: flex; align-items: center; gap: var(--space-2); }
    .head__fig { flex: none; display: grid; place-items: center; min-width: 0; }
    .head :global(.status) { flex: 1; min-width: 0; font-size: var(--fs-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .head__thought { font-size: var(--fs-1); font-style: italic; color: var(--info); display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  }
</style>
