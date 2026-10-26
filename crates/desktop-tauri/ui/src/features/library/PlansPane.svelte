<script lang="ts">
  import { tick, untrack } from 'svelte';
  import ArrowsClockwise from 'phosphor-svelte/lib/ArrowsClockwise';
  import PaperPlaneRight from 'phosphor-svelte/lib/PaperPlaneRight';
  import Play from 'phosphor-svelte/lib/Play';
  import WarningCircle from 'phosphor-svelte/lib/WarningCircle';
  import MarkdownViewer from '../../lib/md/MarkdownViewer.svelte';
  import { goToView } from '../../lib/stores/nav.ts';
  import { library, palette, rt, sessions } from '../../lib/stores/index.ts';
  import { firstHeading, formatAge, searchEntries } from './docs.ts';
  import LibraryList, { type Row, type Section } from './LibraryList.svelte';
  import { implementPlan, planBlockReason, readSessionPlan, type PlanTarget, type SessionPlan } from './plans.ts';

  /** Identificador de la fila del plan que la sesión ya tiene abierto (ninguna ruta real empieza así). */
  const OWN = '@sesion';
  /** Teclas del visor que implementan el plan (igual que el visor de la TUI). */
  const IMPLEMENT_KEYS = ['y', 'i', 'Enter'];

  type Notice = { tone: 'warn' | 'danger'; text: string };

  let query = $state('');
  let own = $state.raw<SessionPlan | null>(null);
  let selection = $state<string | null>(null);
  /** Carpeta para la que se cargó la lista; `undefined` mientras carga. */
  let listScope = $state<string | null | undefined>(undefined);
  let busy = $state(false);
  let notice = $state<Notice | null>(null);
  let changesOpen = $state(false);
  let changes = $state('');
  let viewer = $state<HTMLElement>();
  let generation = 0;

  const session = $derived(sessions.active);
  /** Primitivos derivados: los efectos solo se repiten si cambian de verdad, no con cada actualización de la sesión. */
  const activeId = $derived(sessions.activeId);
  const activeCwd = $derived(sessions.active?.cwd ?? null);
  const files = $derived(library.plans.data ?? []);
  const rows = $derived.by<Row[]>(() => {
    const now = library.now;
    const listed = searchEntries(files.filter((f) => f.path !== own?.path), query);
    return listed.map((f) => ({ path: f.path, title: f.title, note: formatAge(f.modified, now), chip: f.source, chipTone: 'info' }));
  });
  const ownRow = $derived.by<Row | null>(() => {
    if (!own) return null;
    const row: Row = { path: OWN, title: firstHeading(own.markdown) ?? 'Plan de la sesión', note: 'Abierto en la sesión', chip: 'Esta sesión', chipTone: 'accent' };
    return searchEntries([{ path: OWN, title: `${row.title} esta sesion`, modified: 0 }], query).length > 0 ? row : null;
  });
  const sections = $derived<Section[]>([{ rows: ownRow ? [ownRow, ...rows] : rows }]);

  const target = $derived<PlanTarget | null>(
    selection === OWN ? { kind: 'own' } : selection ? { kind: 'file', path: selection, listed: files.some((f) => f.path === selection) } : null,
  );
  const blocked = $derived(!target ? 'Elige un plan.' : listScope === undefined ? 'Cargando los planes de la sesión.' : planBlockReason({ session, scopeCwd: listScope, target }));
  const title = $derived(selection === OWN ? (own && firstHeading(own.markdown)) || 'Plan de la sesión' : (files.find((f) => f.path === selection)?.title ?? 'Plan'));
  const status = $derived(selection === OWN ? 'ready' : selection ? library.content.status : 'idle');
  const source = $derived(selection === OWN ? (own?.markdown ?? '') : (library.content.data ?? ''));
  const sourceChip = $derived(selection === OWN ? 'Esta sesión' : files.find((f) => f.path === selection)?.source);

  /**
   * Recarga la lista y el plan propio de la sesión activa; descarta lo que llegue de una carga anterior.
   *
   * @param id sesión activa.
   * @param cwd carpeta de su proyecto.
   */
  async function refresh(id: string | null, cwd: string | null): Promise<void> {
    const mine = ++generation;
    listScope = undefined;
    own = null;
    notice = null;
    library.setScope(cwd);
    const ipc = rt().ipc;
    const [, plan] = await Promise.all([library.loadPlans(ipc, true), id ? readSessionPlan(ipc, id).catch(() => null) : null]);
    if (mine !== generation) return;
    own = plan?.plan ?? null;
    listScope = cwd;
    if (selection !== OWN && !files.some((f) => f.path === selection)) selection = null;
    if (!selection) await select(own ? OWN : (files[0]?.path ?? null));
  }

  /** Las cargas escriben en los mismos stores que leen: se hacen sin seguirlos para no entrar en bucle. */
  $effect(() => {
    const id = activeId;
    const cwd = activeCwd;
    untrack(() => void refresh(id, cwd));
  });

  async function select(path: string | null, focus = false): Promise<void> {
    selection = path;
    notice = null;
    changesOpen = false;
    if (path && path !== OWN) await library.open(rt().ipc, 'plans', path);
    if (focus) {
      await tick();
      viewer?.focus();
    }
  }

  async function implement(): Promise<void> {
    if (busy || blocked || !target) return;
    busy = true;
    notice = null;
    const outcome = await implementPlan(rt().ipc, { session, scopeCwd: listScope ?? null, target });
    busy = false;
    if (outcome.ok) {
      palette.say('Plan enviado al agente.');
      await goToView('chat');
    } else {
      notice = { tone: outcome.kind === 'conflict' ? 'warn' : 'danger', text: outcome.message };
    }
  }

  async function sendChanges(): Promise<void> {
    const text = changes.trim();
    if (busy || blocked || !text) return;
    busy = true;
    const prefix = selection === OWN ? 'Cambios al plan' : `Cambios al plan ${selection}`;
    const ok = await rt().actions.send(`${prefix}: ${text}`);
    busy = false;
    if (ok) {
      changes = '';
      changesOpen = false;
      await goToView('chat');
    }
  }

  /** Teclas del visor: solo cuando el foco está en el propio visor (no en un botón ni en el cuadro de cambios). */
  function onkeydown(e: KeyboardEvent): void {
    if (e.target !== viewer || e.repeat || e.ctrlKey || e.altKey || e.metaKey || !target) return;
    if (IMPLEMENT_KEYS.includes(e.key)) {
      e.preventDefault();
      void implement();
    } else if (e.key === 'd') {
      e.preventDefault();
      changesOpen = true;
    } else if (e.key === 'Escape') {
      document.querySelector<HTMLElement>('.list [aria-current="true"]')?.focus();
    }
  }
</script>

<svelte:window {onkeydown} />

<div class="plans">
  <LibraryList
    label="Planes"
    {sections}
    current={selection}
    {query}
    status={library.plans.status}
    error={library.plans.error}
    empty="Todavía no hay planes para este proyecto."
    searchLabel="Buscar planes"
    onquery={(value) => (query = value)}
    onopen={(path) => void select(path, true)}
  />
  <div class="viewer" bind:this={viewer} tabindex="-1" role="region" aria-label="Visor de plan" aria-keyshortcuts="y i Enter d">
    {#if target}
      <header class="viewer__head">
        <div class="viewer__id">
          <p class="viewer__title">{title}</p>
          {#if sourceChip}<span class="chip" data-tone={selection === OWN ? 'accent' : 'info'}>{sourceChip}</span>{/if}
        </div>
        <div class="viewer__actions">
          <button class="btn" type="button" disabled={busy || !!blocked} aria-describedby="plan-hint" aria-expanded={changesOpen} onclick={() => (changesOpen = !changesOpen)}>
            <PaperPlaneRight size={14} aria-hidden="true" />Pedir cambios<span class="kbd" aria-hidden="true">d</span>
          </button>
          <button class="btn btn--primary" type="button" disabled={busy || !!blocked} aria-describedby="plan-hint" aria-keyshortcuts="y i Enter" onclick={() => void implement()}>
            <Play size={14} weight="fill" aria-hidden="true" />Implementar<span class="kbd" aria-hidden="true">y</span>
          </button>
        </div>
      </header>
      <p id="plan-hint" class="viewer__hint" data-blocked={blocked ? 'true' : 'false'}>
        {#if blocked}{blocked}{:else}Solo se implementa un plan de esta sesión. Teclas: <span class="kbd">y</span> <span class="kbd">i</span> <span class="kbd">Enter</span> implementan, <span class="kbd">d</span> pide cambios.{/if}
      </p>
      {#if notice}
        <div class="viewer__notice" data-tone={notice.tone} role="alert">
          <WarningCircle size={16} aria-hidden="true" />
          <span>{notice.text}</span>
          {#if notice.tone === 'warn'}
            <button class="btn" type="button" onclick={() => void refresh(activeId, activeCwd)}><ArrowsClockwise size={14} aria-hidden="true" />Recargar</button>
          {/if}
        </div>
      {/if}
      {#if changesOpen}
        <form class="changes" onsubmit={(e) => { e.preventDefault(); void sendChanges(); }}>
          <label class="changes__label" for="plan-changes">Qué debe cambiar en el plan</label>
          <textarea id="plan-changes" class="field changes__text" rows="3" bind:value={changes} placeholder="Por ejemplo: separa la migración en dos fases"></textarea>
          <div class="changes__row">
            <button class="btn" type="button" onclick={() => (changesOpen = false)}>Cancelar</button>
            <button class="btn btn--primary" type="submit" disabled={busy || !changes.trim()}>Enviar al agente</button>
          </div>
        </form>
      {/if}
      <MarkdownViewer {title} {source} {status} error={library.content.error} />
    {:else}
      <p class="viewer__empty">Elige un plan de la lista para leerlo.</p>
    {/if}
  </div>
</div>

<style>
  @layer components {
    .plans { flex: 1; min-height: 0; display: flex; gap: var(--space-5); }
    .viewer { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: var(--space-3); border-radius: var(--pane-radius); }
    .viewer:focus-visible { outline-offset: 4px; }
    .viewer__head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-4); flex-wrap: wrap; }
    .viewer__id { display: flex; align-items: center; gap: var(--space-3); min-width: 0; }
    .viewer__title { font-size: var(--fs-4); font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .viewer__actions { display: flex; gap: var(--space-2); }
    .viewer__hint { font-size: var(--fs-1); color: var(--fg-muted); }
    .viewer__hint[data-blocked='true'] { color: var(--warn); }
    .viewer__hint .kbd { margin-inline: 1px; }
    .viewer__notice { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3); font-size: var(--fs-2); border: 1px solid currentColor; border-radius: var(--btn-radius); background: var(--surface-1); }
    .viewer__notice[data-tone='warn'] { color: var(--warn); }
    .viewer__notice[data-tone='danger'] { color: var(--danger); }
    .viewer__notice span { flex: 1; color: var(--fg); }
    .viewer__empty { font-size: var(--fs-2); color: var(--fg-muted); }
    .changes { display: grid; gap: var(--space-2); padding: var(--space-3); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); background: var(--surface-1); }
    .changes__label { font-size: var(--fs-2); font-weight: 600; }
    .changes__text { resize: vertical; min-height: 72px; font: inherit; }
    .changes__row { display: flex; justify-content: flex-end; gap: var(--space-2); }
  }
</style>
