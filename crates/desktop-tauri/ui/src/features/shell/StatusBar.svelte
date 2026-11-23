<script lang="ts">
  import { untrack } from 'svelte';
  import { waitingSessions, workingSessions } from '../../lib/attention.ts';
  import { toIpcError } from '../../lib/ipc/client.ts';
  import { connection, library, palette, prefs, rt, sessions } from '../../lib/stores/index.ts';
  import { activeVoice } from '../../lib/theme/detail.svelte.ts';
  import { tickerOf } from '../../lib/theme/voice.ts';
  import { clock, feed } from '../panels/feed.svelte.ts';
  import { minuteSecs, resolveLimits, weekAlert } from '../panels/limits.ts';
  import { mascotState } from './mascot.ts';
  import { sessionPhase } from './phase.ts';
  import { endTone } from './session-end.ts';

  /**
   * Barra de estado: enlace con el servicio, conteos globales, aviso de la semana y el ticker de la piel.
   * El agente, el modelo, el contexto y la ruta viven en la barra del agente (`AgentBar`); la piel y el
   * movimiento, en Apariencia.
   */

  /** Conteos globales: la barra habla de todas las sesiones; lo de la sesión visible vive en su cabecera y en el inspector. */
  const waiting = $derived(waitingSessions(sessions.list).length);
  const working = $derived(workingSessions(sessions.list).length);
  const LINK_LABEL: Record<string, string> = {
    connected: 'Conectado', degraded: 'Conectado (modo degradado)', connecting: 'Conectando', reconnecting: 'Reconectando', offline: 'Sin conexión',
  };
  const link = $derived(connection.status);
  /** Sin enlace (o reconectando) el texto del estado es un enlace para reintentar, salvo que el servicio se esté reiniciando. */
  const canRetry = $derived(!connection.restartInProgress && (link.state === 'offline' || link.state === 'reconnecting'));
  let retrying = $state(false);
  /** Línea del ticker según el ánimo de la sesión visible; vacía (y sin elemento) en pieles sin `voice.ticker`. */
  const ticker = $derived(tickerOf(activeVoice(), mascotState(
    sessions.active ? sessionPhase(sessions.active.id, sessions.active.status) : undefined, connection.online, endTone(sessions.active?.end_reason),
  )));
  /** Uso de la semana de la sesión visible si supera el aviso; mismos límites que el medidor de la barra del agente. */
  const week = $derived.by(() => {
    const active = sessions.active;
    if (!active) return null;
    const limits = resolveLimits(feed.entry(active.id)?.data.rateLimit, library.usage.data?.agents.find((a) => a.id === active.agent));
    return weekAlert(limits, minuteSecs(clock.now));
  });

  /** Pide al servicio que reconecte; un fallo se dice en la paleta. */
  async function retry(): Promise<void> {
    retrying = true;
    try {
      await rt().ipc.call('link_reconnect');
    } catch (e) {
      palette.say(toIpcError(e).message);
    } finally {
      retrying = false;
    }
  }

  $effect(() => {
    untrack(() => void library.loadUsage(rt().ipc));
    return clock.watch();
  });
</script>

<footer class="sbar" data-region="status" aria-label="Barra de estado">
  <span class="sbar__item sbar__link" data-state={link.state} title={link.message ?? undefined}>
    <span class="sbar__dot" aria-hidden="true"></span>
    {#if canRetry}
      <button class="sbar__retry" type="button" disabled={retrying} title="Reintentar la conexión" onclick={() => void retry()}>{LINK_LABEL[link.state] ?? link.state}</button>
    {:else}
      {LINK_LABEL[link.state] ?? link.state}
    {/if}
    {#if link.latency_ms !== null && connection.online}<span class="num"> · {link.latency_ms} ms</span>{/if}
  </span>
  <span class="sbar__item sbar__grow sbar__counts">
    {#if waiting > 0}<span class="sbar__wait"><span class="num">{waiting}</span> {waiting === 1 ? 'te espera' : 'te esperan'}</span>{/if}
    {#if working > 0}<span><span class="num">{working}</span> trabajando</span>{/if}
    {#if waiting === 0 && working === 0}<span>{sessions.list.length === 0 ? 'Sin sesiones' : 'Todo en calma'}</span>{/if}
  </span>
  {#if week !== null}<span class="sbar__item sbar__week" role="status">Semana <span class="num">{week} %</span></span>{/if}
  {#if ticker}<span class="sbar__item sbar__ticker" aria-hidden="true">{ticker}</span>{/if}
  {#if prefs.interfaceMode === 'classic'}
    <button class="btn sbar__world" type="button" onclick={() => prefs.setInterfaceMode('world')}>Modo Mundo</button>
  {/if}
</footer>

<style>
  @layer components {
    .sbar__world { flex: none; min-height: 0; padding: 2px 8px; font-size: inherit; }
    .sbar__wait, .sbar__week { color: var(--warn); font-weight: 600; }
    .sbar__retry { padding: 0; font: inherit; color: inherit; text-transform: inherit; letter-spacing: inherit; background: none; border: 0; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
    .sbar__retry:disabled { cursor: progress; opacity: 0.7; }
    .sbar { grid-area: status; container: sbar / inline-size; display: flex; align-items: center; gap: var(--space-4); min-height: var(--status-h); padding: 0 var(--space-4); font-size: var(--fs-1); color: var(--fg-muted); background: var(--status-bg, transparent); border: var(--status-border, 0); border-radius: var(--status-radius-box, 0); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .sbar__item { flex: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sbar__grow { flex: 1 0 auto; display: flex; gap: var(--space-4); }
    .sbar__ticker { flex: 0 1 44ch; min-width: 0; font-style: italic; text-transform: none; letter-spacing: normal; }
    /* Se recorta de menos a más importante: el ticker primero. */
    @container sbar (max-width: 1180px) { .sbar__ticker { display: none; } }
    .sbar__link { display: inline-flex; align-items: center; gap: 6px; }
    .sbar__dot { width: 8px; height: 8px; flex: none; border-radius: var(--status-radius, 50%); background: var(--ok); }
    .sbar__link[data-state='connecting'] .sbar__dot, .sbar__link[data-state='reconnecting'] .sbar__dot, .sbar__link[data-state='degraded'] .sbar__dot { background: var(--warn); clip-path: polygon(50% 5%, 100% 95%, 0 95%); }
    .sbar__link[data-state='offline'] .sbar__dot { background: var(--danger); clip-path: polygon(20% 0, 50% 30%, 80% 0, 100% 20%, 70% 50%, 100% 80%, 80% 100%, 50% 70%, 20% 100%, 0 80%, 30% 50%, 0 20%); }
  }
</style>
