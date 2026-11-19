<script lang="ts">
  import { untrack } from 'svelte';
  import ArrowSquareOut from 'phosphor-svelte/lib/ArrowSquareOut';
  import Graph from 'phosphor-svelte/lib/Graph';
  import WarningCircle from 'phosphor-svelte/lib/WarningCircle';
  import MarkdownViewer from '../../lib/md/MarkdownViewer.svelte';
  import { library, palette, rt, sessions } from '../../lib/stores/index.ts';
  import { GRAPH_REPORT, groupDocs, groupLabel, hasGraph, openGraph, searchEntries, sortDocs } from './docs.ts';
  import LibraryList, { type Section } from './LibraryList.svelte';

  let query = $state('');
  let graphBusy = $state(false);
  let graphError = $state<string | null>(null);

  const entries = $derived(sortDocs(library.docs.data ?? []));
  const groups = $derived(groupDocs(searchEntries(entries, query)));
  const sections = $derived<Section[]>(
    groups.map((g) => ({
      label: groups.length > 1 || g.name !== '' ? groupLabel(g.name) : undefined,
      rows: g.entries.map((e) => ({ path: e.path, title: e.title, note: e.description ?? e.path })),
    })),
  );
  const current = $derived(entries.find((e) => e.path === library.openPath) ?? null);
  const graph = $derived(hasGraph(entries));

  /** Abre el grafo interactivo en el navegador; el fallo queda junto al botón. */
  async function showGraph(): Promise<void> {
    if (graphBusy) return;
    graphBusy = true;
    graphError = null;
    const outcome = await openGraph(rt().ipc, activeCwd);
    graphBusy = false;
    if (outcome.ok) palette.say('Grafo abierto en el navegador.');
    else graphError = outcome.message;
  }

  /** Primitivo derivado: el efecto solo se repite si cambia el proyecto, no con cada actualización de la sesión. */
  const activeCwd = $derived(sessions.active?.cwd ?? null);

  /** Las cargas escriben en los mismos stores que leen: se hacen sin seguirlos para no entrar en bucle. */
  $effect(() => {
    const cwd = activeCwd;
    untrack(() => {
      graphError = null;
      library.setScope(cwd);
      void library.loadDocs(rt().ipc);
    });
  });

  /** Abre el primer documento cuando no hay ninguno abierto. */
  $effect(() => {
    const first = entries[0];
    const path = library.openPath;
    if (first && !entries.some((e) => e.path === path)) untrack(() => void library.open(rt().ipc, 'docs', first.path));
  });
</script>

<div class="docs">
  <LibraryList
    label="Documentos"
    {sections}
    current={library.openPath}
    {query}
    status={library.docs.status}
    error={library.docs.error}
    empty="Este proyecto no tiene README ni carpeta docs."
    searchLabel="Buscar en la documentación"
    onquery={(value) => (query = value)}
    onopen={(path) => void library.open(rt().ipc, 'docs', path)}
  />
  <div class="docs__reader">
    {#if graph}
      <div class="docs__graph" role="group" aria-label="Grafo de código">
        <Graph size={16} aria-hidden="true" />
        <span class="docs__graph-text">Este proyecto tiene grafo de código (graphify).</span>
        {#if library.openPath !== GRAPH_REPORT}
          <button class="btn" type="button" onclick={() => void library.open(rt().ipc, 'docs', GRAPH_REPORT)}>Ver reporte</button>
        {/if}
        <button class="btn btn--primary" type="button" disabled={graphBusy} aria-describedby={graphError ? 'graph-error' : undefined} onclick={() => void showGraph()}>
          <ArrowSquareOut size={14} aria-hidden="true" />{graphBusy ? 'Abriendo…' : 'Abrir grafo interactivo'}
        </button>
      </div>
      {#if graphError}
        <p id="graph-error" class="docs__graph-error" role="alert"><WarningCircle size={16} aria-hidden="true" />{graphError}</p>
      {/if}
    {/if}
    {#if current}
      <header class="docs__head">
        <p class="docs__title">{current.title}</p>
        <p class="docs__path">{current.path}</p>
        {#if current.description}<p class="docs__desc">{current.description}</p>{/if}
      </header>
    {/if}
    <MarkdownViewer title={current?.title ?? 'Documento'} source={library.content.data ?? ''} status={library.openPath ? library.content.status : 'idle'} error={library.content.error} />
  </div>
</div>

<style>
  @layer components {
    .docs { flex: 1; min-height: 0; display: flex; gap: var(--space-5); }
    .docs__reader { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: var(--space-3); }
    .docs__head { display: grid; gap: 2px; padding-bottom: var(--space-3); border-bottom: 1px solid var(--line); }
    .docs__title { font-size: var(--fs-4); }
    .docs__path { font-family: var(--font-mono); font-size: var(--fs-1); color: var(--fg-subtle); }
    .docs__desc { font-size: var(--fs-2); color: var(--fg-muted); }
    .docs__graph { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-3); padding: var(--space-2) var(--space-3); border: 1px solid var(--line); border-radius: var(--pane-radius); background: var(--surface-1); color: var(--accent); }
    .docs__graph-text { flex: 1; min-width: 12rem; font-size: var(--fs-2); color: var(--fg-muted); }
    .docs__graph-error { display: flex; align-items: center; gap: var(--space-2); font-size: var(--fs-2); color: var(--danger); }
  }
</style>
