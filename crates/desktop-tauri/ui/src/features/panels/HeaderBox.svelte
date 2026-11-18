<script lang="ts">
  import ArrowsInLineVertical from 'phosphor-svelte/lib/ArrowsInLineVertical';
  import { connection, library, rt, sessions } from '../../lib/stores/index.ts';
  import { formatTokens } from '../../lib/format.ts';
  import { liveActivity } from '../chat/live-activity.ts';
  import Mascot from '../shell/Mascot.svelte';
  import { mascotState } from '../shell/mascot.ts';
  import { sessionPhase, shownPhase } from '../shell/phase.ts';
  import { endTone } from '../shell/session-end.ts';
  import StatusMark from '../shell/StatusMark.svelte';
  import Box from './Box.svelte';
  import { CONTEXT_HOT_PCT, CONTEXT_WARN_PCT, contextTone, usd, windowRow } from './calc.ts';
  import { clock } from './feed.svelte.ts';
  import Gauge from './Gauge.svelte';
  import type { GaugeMark, LimitWindow, PanelData } from './model.ts';

  let { data }: { data: PanelData } = $props();

  const session = $derived(sessions.active);
  const meta = $derived(session ? sessions.meta[session.id] : undefined);
  /** Fase mostrable: con un permiso o una pregunta pendientes la sesión espera, no trabaja (igual que la TUI). */
  const phase = $derived(session ? sessionPhase(session.id, session.status) : 'starting');
  /** Lo que se pinta: igual que `phase`, salvo `unknown` mientras el enlace con el servicio está caído. */
  const shown = $derived(session ? shownPhase(session.id, session.status) : 'starting');
  const live = $derived(shown === 'busy');
  /** Mascota con la pose de la herramienta en curso; solo un fallo real del agente la deja «detenida». */
  const mood = $derived(mascotState(session ? phase : undefined, connection.online, endTone(session?.end_reason)));
  const pose = $derived(liveActivity(session?.id ?? null)?.pose ?? null);
  const model = $derived(meta?.model ? meta.model.replace(/^claude-/, '') : 'iniciando…');
  const mode = $derived(meta?.permissionMode || '…');

  /** Contexto: ventana informada por el agente; si no, no hay barra. */
  const ctxPct = $derived(data.contextWindow > 0 ? Math.min(100, (data.contextTokens / data.contextWindow) * 100) : 0);
  const ctxMarks: GaugeMark[] = [
    { at: CONTEXT_WARN_PCT / 100, kind: 'threshold', label: `Aviso al ${CONTEXT_WARN_PCT} %` },
    { at: CONTEXT_HOT_PCT / 100, kind: 'threshold', label: `Crítico al ${CONTEXT_HOT_PCT} %` },
  ];
  const lastTurnCost = $derived(data.recap.at(-1)?.costUsd ?? 0);
  const ctxDetail = $derived(
    [
      `${formatTokens(data.contextTokens)} de ${formatTokens(data.contextWindow)} tokens`,
      data.costUsd > 0 ? usd(data.costUsd, 4) : '',
      lastTurnCost > 0 ? `turno ${usd(lastTurnCost)}` : '',
    ].filter(Boolean).join(' · '),
  );

  /** Límites de la cuenta: los de los paneles de la sesión y, si faltan, los de `usage_get`. */
  const limits = $derived.by((): { five: LimitWindow | null; week: LimitWindow | null } => {
    if (data.rateLimit) return { five: data.rateLimit.five_hour, week: data.rateLimit.seven_day };
    const account = library.usage.data?.agents.find((a) => a.id === session?.agent);
    return { five: account?.five_hour ?? null, week: account?.seven_day ?? null };
  });
  /** Al minuto: los reinicios se muestran en minutos, no hace falta repintar cada segundo. */
  const nowSecs = $derived(Math.floor(clock.now / 60_000) * 60);
  const rows = $derived(
    [
      limits.week ? windowRow('week', limits.week, nowSecs) : null,
      limits.five ? windowRow('five', limits.five, nowSecs) : null,
    ].filter((r) => r !== null),
  );
  const usageNote = $derived(
    !limits.week && !limits.five
      ? 'Aún no hay lectura de límites para este agente.'
      : rows.length === 0 ? 'La ventana se reinició: llega con el próximo mensaje.' : '',
  );

  $effect(() => clock.watch());
</script>

<Box id="header" title="Agente" meta={model} tone={live ? 'live' : 'plain'}>
  <div class="head">
    <div class="head__fig"><Mascot {mood} {pose} size="xs" /></div>
    <StatusMark status={shown} agents={session?.active_agents ?? 0} {mood} end={session ?? undefined} />
    {#if session}<span class="head__mode chip" data-tone={mode === 'plan' ? 'info' : mode === 'force' ? 'danger' : 'accent'} title="Modo de permisos: {mode} · {session.cwd}">{mode}</span>{/if}
    {#if session?.capabilities.compact}
      <button class="btn btn--icon head__compact" type="button" aria-label="Compactar el contexto" title="Compactar el contexto" onclick={() => void rt().actions.compact()}>
        <ArrowsInLineVertical size={14} aria-hidden="true" />
      </button>
    {/if}
  </div>
  {#if data.contextWindow > 0}
    <Gauge thin label="Contexto" value={ctxPct / 100} tone={contextTone(ctxPct)} marks={ctxMarks} detail={ctxDetail} />
  {:else}
    <p class="box__empty">Contexto sin dato: este agente no informa la ventana.</p>
  {/if}
  {#if rows.length > 0}
    <div class="head__limits">
      {#each rows as row (row.key)}
        <Gauge thin label={row.label} value={row.value} marks={row.marks} detail={row.detail} />
      {/each}
    </div>
  {/if}
  {#if usageNote}<p class="box__empty head__note">{usageNote}</p>{/if}
  {#if live && data.thought}<p class="head__thought">{data.thought}</p>{/if}
</Box>

<style>
  @layer components {
    .head { display: flex; align-items: center; gap: var(--space-2); }
    .head__fig { flex: none; display: grid; place-items: center; min-width: 0; }
    .head :global(.status) { flex: 1; min-width: 0; font-size: var(--fs-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    /* La fila no debe desbordar con ningún estado ni modo: el estado cede primero, luego el modo (con «…»); el botón es fijo. */
    .head__mode { flex: 0 1 auto; min-width: 3ch; max-width: 40%; margin-left: auto; overflow: hidden; text-overflow: ellipsis; display: block; line-height: 20px; }
    .head__compact { flex: none; width: 24px; height: 24px; min-height: 0; padding: 0; }
    /* Ventanas de la cuenta lado a lado: la cabecera queda fija y no debe robar alto a las pestañas. */
    .head__limits { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: var(--space-3); }
    .head__note { font-size: var(--fs-1); }
    .head__thought { font-size: var(--fs-1); font-style: italic; color: var(--info); display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  }
</style>
