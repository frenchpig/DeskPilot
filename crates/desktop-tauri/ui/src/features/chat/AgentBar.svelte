<script lang="ts">
  import ArrowClockwise from 'phosphor-svelte/lib/ArrowClockwise';
  import ArrowsClockwise from 'phosphor-svelte/lib/ArrowsClockwise';
  import Brain from 'phosphor-svelte/lib/Brain';
  import Columns from 'phosphor-svelte/lib/Columns';
  import Cpu from 'phosphor-svelte/lib/Cpu';
  import DownloadSimple from 'phosphor-svelte/lib/DownloadSimple';
  import ListChecks from 'phosphor-svelte/lib/ListChecks';
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import ShieldCheck from 'phosphor-svelte/lib/ShieldCheck';
  import Stop from 'phosphor-svelte/lib/Stop';
  import TerminalWindow from 'phosphor-svelte/lib/TerminalWindow';
  import { untrack } from 'svelte';
  import { connection, library, rt, settings } from '../../lib/stores/index.ts';
  import ThemedTitle from '../../lib/theme/ThemedTitle.svelte';
  import type { SessionSummary } from '../../lib/types.ts';
  import { dialogs } from '../shell/dialogs.svelte.ts';
  import { mascotState } from '../shell/mascot.ts';
  import { phaseOf, sessionPending } from '../shell/phase.ts';
  import { confirmedPhase, endTone, isSilent } from '../shell/session-end.ts';
  import StatusMark from '../shell/StatusMark.svelte';
  import { compactSession, FALLBACK_MODES, interruptSession, relaySession, restartSession, setCollaboration, setModel, setPermissionMode } from './actions.ts';
  import { relayBlockedReason } from './relay.ts';
  import { clock, feed } from '../panels/feed.svelte.ts';
  import { minuteSecs, resolveLimits } from '../panels/limits.ts';
  import ActionMenu, { type ActionItem } from './ActionMenu.svelte';
  import ContextMeter from './ContextMeter.svelte';
  import { extras } from './extras.svelte.ts';
  import Menu, { type MenuItem } from './Menu.svelte';
  import { mergeModels, models as catalog } from '../shell/models.svelte.ts';
  import { search } from './search.svelte.ts';
  import { terminal } from './terminal.svelte.ts';
  import { chatView, COLLAB_LABELS, LAYOUT_LABELS, modeLabel } from './view.svelte.ts';

  interface Props { summary: SessionSummary; model: string; mode: string; collaboration: string; busy: boolean }
  let { summary, model, mode, collaboration, busy }: Props = $props();

  const info = $derived(extras.of(summary.id));
  const models = $derived<MenuItem[]>(
    mergeModels(model ? [model] : [], info.models, catalog.of(summary.agent)?.models ?? []).map((m) => ({ id: m, label: m, detail: catalog.of(summary.agent)?.current.includes(m) ? 'en uso' : undefined })),
  );

  /** El catálogo del agente (`models_list`) se lee al mostrar la sesión; sin `models_v1` queda con los modelos de los paneles. */
  $effect(() => {
    const agent = summary.agent;
    untrack(() => void catalog.load(rt().ipc, agent));
  });
  /** Contexto y límites de la cuenta: los paneles de la sesión y, si faltan, `usage_get` (igual que el resto de la app). */
  const panelData = $derived(feed.entry(summary.id)?.data);
  const limits = $derived(resolveLimits(panelData?.rateLimit, library.usage.data?.agents.find((a) => a.id === summary.agent)));
  const nowSecs = $derived(minuteSecs(clock.now));

  /** El panel lateral puede estar oculto y no haber pedido `usage_get`; el reloj hace falta para los reinicios. */
  $effect(() => {
    untrack(() => void library.loadUsage(rt().ipc));
    return clock.watch();
  });
  const modes = $derived<MenuItem[]>((info.permissionModes.length > 0 ? info.permissionModes : [...FALLBACK_MODES]).map((m) => ({ id: m, label: modeLabel(m) })));
  const collabs = $derived<MenuItem[]>(Object.entries(COLLAB_LABELS).map(([id, label]) => ({ id, label })));
  /** Con un permiso o una pregunta pendientes la barra dice «esperando», no «trabajando». */
  const phase = $derived(phaseOf(busy ? 'busy' : summary.status, sessionPending(summary.id, summary.status)));
  /** Lo que se pinta: igual que `phase`, salvo `unknown` mientras el enlace con el servicio está caído. */
  const shown = $derived(confirmedPhase(phase, !connection.linkLost));
  /** Ánimo de la sesión: da la etiqueta temática del estado en las pieles con `voice.moodLabels`. */
  const mood = $derived(mascotState(phase, connection.online, endTone(summary.end_reason)));
  /** Lo que el agente está pensando mientras trabaja; reemplaza a la ruta en la segunda línea de la barra. */
  const thought = $derived(shown === 'busy' ? (panelData?.thought ?? '') : '');
  /** Ocupada pero sin señales: el agente puede estar colgado, así que también se ofrece reiniciarlo. */
  const silent = $derived(isSilent(shown, summary.silent_since));
  const canRestart = $derived(summary.status === 'ended' || summary.status === 'interrupted' || silent);
  const hint = (cmd: 'model' | 'perm_mode' | 'search' | 'chat_mode' | 'restart' | 'interrupt'): string => settings.keymap.label(cmd);
  const interrupting = $derived(chatView.interrupting.has(summary.id));
  const relayBlocked = $derived(relayBlockedReason(summary, busy));
  /** Acciones de uso menos frecuente, agrupadas para que la barra quepa en una sola fila. */
  const moreActions = $derived<ActionItem[]>([
    { id: 'search', label: 'Buscar en la conversación', icon: MagnifyingGlass, hint: hint('search'), pressed: search.open, run: () => search.toggle() },
    { id: 'terminal', label: terminal.open ? 'Cerrar la terminal' : 'Abrir la terminal', icon: TerminalWindow, pressed: terminal.open, run: () => terminal.toggle() },
    { id: 'export', label: 'Exportar a Markdown', icon: DownloadSimple, run: () => (chatView.exportOpen = true) },
    { id: 'layout', label: `Disposición del chat: ${LAYOUT_LABELS[chatView.layout]}`, icon: Columns, hint: hint('chat_mode'), run: () => chatView.cycleLayout() },
    {
      id: 'compact', label: 'Compactar el contexto', icon: ListChecks,
      unavailable: summary.capabilities.compact ? undefined : 'Este agente gestiona su contexto por su cuenta',
      run: () => void compactSession(),
    },
    {
      id: 'relay', label: 'Relevar a una sesión nueva', icon: ArrowsClockwise,
      unavailable: relayBlocked ?? undefined,
      run: () => void relaySession(),
    },
  ]);
</script>

<header class="abar" data-role="head">
  <div class="abar__id">
    <div class="abar__line">
      <h2 class="abar__title"><button class="abar__rename" data-role="title" type="button" title="Renombrar ({settings.keymap.label('rename_session')})" onclick={() => dialogs.open('rename', { session: summary.id })}><ThemedTitle text={summary.label} /></button></h2>
      <StatusMark status={shown} agents={summary.active_agents} {mood} end={summary} />
    </div>
    {#if thought}
      <span class="abar__thought head__thought" title={thought}>{thought}</span>
    {:else}
      <span class="abar__cwd" title={summary.cwd}>{summary.cwd}</span>
    {/if}
  </div>
  <div class="abar__tools" data-role="tools">
    <Menu name="model" label="Modelo" current={model} items={models} selected={model} icon={Cpu} hint={hint('model')} disabled={!summary.capabilities.model_selection} empty="El catálogo de modelos aún no está disponible." onpick={(id) => void setModel(id)} />
    <Menu name="mode" label="Modo de permisos" current={modeLabel(mode)} items={modes} selected={mode} icon={ShieldCheck} hint={hint('perm_mode')} onpick={(id) => void setPermissionMode(id)} />
    {#if summary.capabilities.collaboration_mode}
      <Menu label="Colaboración" current={COLLAB_LABELS[collaboration] ?? collaboration} items={collabs} selected={collaboration} icon={Brain} onpick={(id) => void setCollaboration(id)} />
    {/if}
    <ContextMeter contextTokens={panelData?.contextTokens ?? 0} contextWindow={panelData?.contextWindow ?? 0} {limits} now={nowSecs} relay={summary.relay} />
    <span class="abar__sep" data-role="sep" aria-hidden="true"></span>
    {#if busy || summary.status === 'busy'}
      <button class="btn btn--danger abar__stop" type="button" disabled={interrupting} aria-label={interrupting ? 'Interrumpiendo…' : 'Interrumpir al agente'} title="Interrumpir ({hint('interrupt')})" onclick={() => void interruptSession()}>
        <Stop size={14} weight="fill" aria-hidden="true" /><span class="abar__stoptext">{interrupting ? 'Interrumpiendo…' : 'Interrumpir'}</span>
      </button>
    {/if}
    {#if canRestart}
      <button class="btn" type="button" title="Reiniciar y retomar ({hint('restart')})" onclick={() => void restartSession()}><ArrowClockwise size={14} aria-hidden="true" />Reiniciar</button>
    {/if}
    <ActionMenu label="Más acciones" items={moreActions} />
  </div>
</header>

<style>
  @layer components {
    .abar__stop { flex: none; }
    .abar { flex: none; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--space-2) var(--space-4); padding: var(--space-2) var(--space-4); border-bottom: 1px solid var(--line); min-height: 48px; }
    .abar__id { min-width: 0; flex: 1 1 140px; display: grid; }
    .abar__title { font-size: var(--fs-4); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .abar__rename { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; font: inherit; color: inherit; text-transform: inherit; letter-spacing: inherit; }
    .abar__cwd { font-size: var(--fs-1); color: var(--fg-muted); font-family: var(--font-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .abar__thought { font-size: var(--fs-1); font-style: italic; color: var(--info); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .abar__tools { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
    .abar :global(.menu__btn) { max-width: 160px; }
    .abar__sep { width: 1px; height: 20px; background: var(--line); }
    .abar__line { display: flex; align-items: center; gap: var(--space-3); min-width: 0; }
    /* Con el chat estrecho (contenedor `chat`, declarado en ChatView) la barra cabe en una sola fila: los selectores quedan en icono + flecha (el valor sigue en el aria-label y el título), la ruta (ya visible en el título) se oculta, «Interrumpir» queda en icono (su aria-label y título no cambian) y el estado recorta su texto. */
    /* El umbral (900 px) cubre el chat de una ventana de 900 px sin columnas laterales (cajones): con el layout completo (~830 px) la barra pasaría a dos filas. */
    @container chat (max-width: 900px) {
      .abar { padding-block: var(--space-1); min-height: 0; }
      .abar__id { flex-basis: 100px; }
      .abar__stoptext { display: none; }
      .abar__tools :global(.menu__current), .abar__cwd, .abar__thought { display: none; }
      .abar__line :global(.status) { min-width: 0; }
      .abar__line :global(.status__text) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    }
  }
</style>
