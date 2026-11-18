<script lang="ts">
  import { connection, panels, prefs, sessions } from '../../lib/stores/index.ts';
  import { activeVoice } from '../../lib/theme/detail.svelte.ts';
  import { themeById } from '../../lib/theme/registry.ts';
  import { tickerOf } from '../../lib/theme/voice.ts';
  import AgentMark from './AgentMark.svelte';
  import { agentLabel } from './agents.ts';
  import { mascotState } from './mascot.ts';
  import { sessionPhase } from './phase.ts';
  import { endTone } from './session-end.ts';

  const theme = $derived(themeById(prefs.skin));
  const usage = $derived(panels.panels(sessions.activeId)?.usage ?? null);
  const ctxPct = $derived(usage && usage.context.window > 0 ? Math.round((usage.context.used / usage.context.window) * 100) : null);
  const meta = $derived(sessions.activeId ? sessions.meta[sessions.activeId] : undefined);
  const MOTION_LABEL = { full: 'Movimiento completo', subtle: 'Movimiento sutil', none: 'Sin movimiento' } as const;
  const LINK_LABEL: Record<string, string> = {
    connected: 'Conectado', degraded: 'Conectado (modo degradado)', connecting: 'Conectando', reconnecting: 'Reconectando', offline: 'Sin conexión',
  };
  const link = $derived(connection.status);
  /** Línea del ticker según el ánimo de la sesión visible; vacía (y sin elemento) en pieles sin `voice.ticker`. */
  const ticker = $derived(tickerOf(activeVoice(), mascotState(
    sessions.active ? sessionPhase(sessions.active.id, sessions.active.status) : undefined, connection.online, endTone(sessions.active?.end_reason),
  )));
</script>

<footer class="sbar" aria-label="Barra de estado">
  <span class="sbar__item sbar__link" data-state={link.state} title={link.message ?? undefined}>
    <span class="sbar__dot" aria-hidden="true"></span>
    {LINK_LABEL[link.state] ?? link.state}{#if link.latency_ms !== null && connection.online}<span class="num"> · {link.latency_ms} ms</span>{/if}
  </span>
  <span class="sbar__item sbar__cwd">{sessions.active?.cwd ?? 'Sin sesión'}</span>
  <span class="sbar__item sbar__grow">
    {#if sessions.active}<span class="sbar__agent"><AgentMark agent={sessions.active.agent} size={11} />{agentLabel(sessions.active.agent)}</span>{#if meta?.model} · {meta.model}{/if}{/if}
    {#if ctxPct !== null && prefs.interfaceMode !== 'world'}<span>Contexto <span class="num">{ctxPct}%</span></span>{/if}
  </span>
  {#if ticker}<span class="sbar__item sbar__ticker" aria-hidden="true">{ticker}</span>{/if}
  {#if prefs.interfaceMode === 'classic'}
    <button class="btn sbar__world" type="button" onclick={() => prefs.setInterfaceMode('world')}>Modo Mundo</button>
  {/if}
  <span class="sbar__item sbar__theme">{theme.name}</span>
  <span class="sbar__item sbar__motion">{MOTION_LABEL[prefs.effective]}</span>
</footer>

<style>
  @layer components {
    .sbar__world { flex: none; padding: 2px 8px; font-size: inherit; }
    .sbar { grid-area: status; container: sbar / inline-size; display: flex; align-items: center; gap: var(--space-4); min-height: var(--status-h); padding: 0 var(--space-4); font-size: var(--fs-1); color: var(--fg-muted); background: var(--status-bg, transparent); border: var(--status-border, 0); border-radius: var(--status-radius-box, 0); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .sbar__item { flex: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sbar__cwd { flex: 0 1 28ch; min-width: 0; }
    .sbar__grow { flex: 1 0 auto; display: flex; gap: var(--space-4); }
    .sbar__ticker { flex: 0 1 44ch; min-width: 0; font-style: italic; text-transform: none; letter-spacing: normal; }
    @container sbar (max-width: 1180px) { .sbar__ticker { display: none; } }
    @container sbar (max-width: 980px) { .sbar__cwd { display: none; } }
    @container sbar (max-width: 1000px) { .sbar__motion { display: none; } }
    @container sbar (max-width: 920px) { .sbar__theme { display: none; } }
    .sbar__agent { display: inline-flex; align-items: center; gap: 6px; }
    .sbar__link { display: inline-flex; align-items: center; gap: 6px; }
    .sbar__dot { width: 8px; height: 8px; flex: none; border-radius: var(--status-radius, 50%); background: var(--ok); }
    .sbar__link[data-state='connecting'] .sbar__dot, .sbar__link[data-state='reconnecting'] .sbar__dot, .sbar__link[data-state='degraded'] .sbar__dot { background: var(--warn); clip-path: polygon(50% 5%, 100% 95%, 0 95%); }
    .sbar__link[data-state='offline'] .sbar__dot { background: var(--danger); clip-path: polygon(20% 0, 50% 30%, 80% 0, 100% 20%, 70% 50%, 100% 80%, 80% 100%, 50% 70%, 20% 100%, 0 80%, 30% 50%, 0 20%); }
  }
</style>
