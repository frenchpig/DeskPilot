<script lang="ts">
  import ArrowClockwise from 'phosphor-svelte/lib/ArrowClockwise';
  import Brain from 'phosphor-svelte/lib/Brain';
  import Columns from 'phosphor-svelte/lib/Columns';
  import Cpu from 'phosphor-svelte/lib/Cpu';
  import DownloadSimple from 'phosphor-svelte/lib/DownloadSimple';
  import ListChecks from 'phosphor-svelte/lib/ListChecks';
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import ShieldCheck from 'phosphor-svelte/lib/ShieldCheck';
  import Stop from 'phosphor-svelte/lib/Stop';
  import { untrack } from 'svelte';
  import { rt, settings } from '../../lib/stores/index.ts';
  import type { SessionSummary } from '../../lib/types.ts';
  import { dialogs } from '../shell/dialogs.svelte.ts';
  import StatusMark from '../shell/StatusMark.svelte';
  import { compactSession, FALLBACK_MODES, interruptSession, restartSession, setCollaboration, setModel, setPermissionMode } from './actions.ts';
  import { extras } from './extras.svelte.ts';
  import Menu, { type MenuItem } from './Menu.svelte';
  import { mergeModels, models as catalog } from '../shell/models.svelte.ts';
  import { search } from './search.svelte.ts';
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
  const modes = $derived<MenuItem[]>((info.permissionModes.length > 0 ? info.permissionModes : [...FALLBACK_MODES]).map((m) => ({ id: m, label: modeLabel(m) })));
  const collabs = $derived<MenuItem[]>(Object.entries(COLLAB_LABELS).map(([id, label]) => ({ id, label })));
  const canRestart = $derived(summary.status === 'ended' || summary.status === 'interrupted');
  const hint = (cmd: 'model' | 'perm_mode' | 'search' | 'chat_mode' | 'restart' | 'interrupt'): string => settings.keymap.label(cmd);
</script>

<header class="abar">
  <div class="abar__id">
    <div class="abar__line">
      <h2 class="abar__title"><button class="abar__rename" type="button" title="Renombrar ({settings.keymap.label('rename_session')})" onclick={() => dialogs.open('rename', { session: summary.id })}>{summary.label}</button></h2>
      <StatusMark status={busy ? 'busy' : summary.status} />
    </div>
    <span class="abar__cwd" title={summary.cwd}>{summary.cwd}</span>
  </div>
  <div class="abar__tools">
    <Menu label="Modelo" current={model} items={models} selected={model} icon={Cpu} hint={hint('model')} disabled={!summary.capabilities.model_selection} empty="El catálogo de modelos aún no está disponible." onpick={(id) => void setModel(id)} />
    <Menu label="Modo de permisos" current={modeLabel(mode)} items={modes} selected={mode} icon={ShieldCheck} hint={hint('perm_mode')} onpick={(id) => void setPermissionMode(id)} />
    {#if summary.capabilities.collaboration_mode}
      <Menu label="Colaboración" current={COLLAB_LABELS[collaboration] ?? collaboration} items={collabs} selected={collaboration} icon={Brain} onpick={(id) => void setCollaboration(id)} />
    {/if}
    <span class="abar__sep" aria-hidden="true"></span>
    {#if busy || summary.status === 'busy'}
      <button class="btn btn--icon btn--danger" type="button" aria-label="Interrumpir al agente" title="Interrumpir ({hint('interrupt')})" onclick={() => void interruptSession()}><Stop size={14} weight="fill" aria-hidden="true" /></button>
    {/if}
    {#if canRestart}
      <button class="btn" type="button" title="Reiniciar y retomar ({hint('restart')})" onclick={() => void restartSession()}><ArrowClockwise size={14} aria-hidden="true" />Reiniciar</button>
    {/if}
    <button class="btn btn--icon" type="button" aria-label="Compactar el contexto" title={summary.capabilities.compact ? 'Compactar el contexto' : 'Este agente gestiona su contexto por su cuenta'} aria-disabled={!summary.capabilities.compact} onclick={() => void compactSession()}><ListChecks size={16} aria-hidden="true" /></button>
    <button class="btn btn--icon" type="button" aria-label="Buscar en la conversación" aria-pressed={search.open} title="Buscar ({hint('search')})" onclick={() => search.toggle()}><MagnifyingGlass size={16} aria-hidden="true" /></button>
    <button class="btn btn--icon" type="button" aria-label="Exportar la conversación" title="Exportar a Markdown" onclick={() => (chatView.exportOpen = true)}><DownloadSimple size={16} aria-hidden="true" /></button>
    <button class="btn btn--icon" type="button" aria-label="Disposición del chat: {LAYOUT_LABELS[chatView.layout]}" title="Disposición del chat: {LAYOUT_LABELS[chatView.layout]} ({hint('chat_mode')})" onclick={() => chatView.cycleLayout()}><Columns size={16} aria-hidden="true" /></button>
  </div>
</header>

<style>
  @layer components {
    .abar { flex: none; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--space-2) var(--space-4); padding: var(--space-2) var(--space-4); border-bottom: 1px solid var(--line); min-height: 48px; }
    .abar__id { min-width: 0; flex: 1 1 200px; display: grid; }
    .abar__title { font-size: var(--fs-4); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .abar__rename { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; font: inherit; color: inherit; text-transform: inherit; letter-spacing: inherit; }
    .abar__cwd { font-size: var(--fs-1); color: var(--fg-muted); font-family: var(--font-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .abar__tools { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
    .abar :global(.menu__btn) { max-width: 160px; }
    .abar__sep { width: 1px; height: 20px; background: var(--line); }
    .abar__line { display: flex; align-items: center; gap: var(--space-3); min-width: 0; }
  }
</style>
