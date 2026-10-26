<script lang="ts">
  import Folder from 'phosphor-svelte/lib/Folder';
  import { library, rt, sessions } from '../../lib/stores/index.ts';
  import { formatTokens } from '../../lib/format.ts';
  import Box from './Box.svelte';
  import { CONTEXT_HOT_PCT, CONTEXT_WARN_PCT, contextTone, shortPath, usd, windowRow } from './calc.ts';
  import { clock } from './feed.svelte.ts';
  import Gauge from './Gauge.svelte';
  import type { GaugeMark, LimitWindow, PanelData } from './model.ts';

  let { data }: { data: PanelData } = $props();

  const session = $derived(sessions.active);
  const meta = $derived(session ? sessions.meta[session.id] : undefined);
  const live = $derived(session?.status === 'busy');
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
    <span class="status" data-s={session?.status ?? 'starting'}>
      <span class="status__mark" aria-hidden="true"></span>
      <span class="head__state">{live ? 'Trabajando' : session?.status === 'waiting' ? 'Esperando tu respuesta' : session?.status === 'ended' ? 'Terminada' : 'En espera'}</span>
    </span>
    {#if session}<span class="head__mode chip" data-tone={mode === 'plan' ? 'info' : mode === 'force' ? 'danger' : 'accent'} title="Modo de permisos">{mode}</span>{/if}
  </div>
  {#if session}
    <p class="head__cwd" title={session.cwd}><Folder size={13} aria-hidden="true" /><span>{shortPath(session.cwd)}</span></p>
  {/if}
  {#if data.contextWindow > 0}
    <Gauge thin label="Contexto" value={ctxPct / 100} tone={contextTone(ctxPct)} marks={ctxMarks} detail={ctxDetail} />
  {:else}
    <p class="box__empty">Contexto sin dato: este agente no informa la ventana.</p>
  {/if}
  {#each rows as row (row.key)}
    <Gauge thin label={row.label} value={row.value} marks={row.marks} detail={row.detail} />
  {/each}
  {#if usageNote}<p class="box__empty">{usageNote}</p>{/if}
  {#if live && data.thought}<p class="head__thought">{data.thought}</p>{/if}
  {#if session}
    <div class="head__actions">
      {#if session.capabilities.compact}<button class="btn" type="button" onclick={() => void rt().actions.compact()}>Compactar</button>{/if}
      {#if live}<button class="btn btn--danger" type="button" onclick={() => void rt().actions.interrupt()}>Interrumpir</button>{/if}
    </div>
  {/if}
</Box>

<style>
  @layer components {
    .head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
    .head__state { font-size: var(--fs-2); }
    .head__cwd { display: flex; align-items: center; gap: 6px; min-width: 0; font-family: var(--font-mono); font-size: var(--fs-1); color: var(--fg-muted); }
    .head__cwd span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .head__thought { font-size: var(--fs-1); font-style: italic; color: var(--info); display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
    .head__actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    .head__actions .btn { height: 26px; font-size: var(--fs-1); }
  }
</style>
