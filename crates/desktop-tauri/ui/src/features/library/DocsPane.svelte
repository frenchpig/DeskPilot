<script lang="ts">
  import { untrack } from 'svelte';
  import MarkdownViewer from '../../lib/md/MarkdownViewer.svelte';
  import { library, rt, sessions } from '../../lib/stores/index.ts';
  import { groupDocs, groupLabel, searchEntries, sortDocs } from './docs.ts';
  import LibraryList, { type Section } from './LibraryList.svelte';

  let query = $state('');

  const entries = $derived(sortDocs(library.docs.data ?? []));
  const groups = $derived(groupDocs(searchEntries(entries, query)));
  const sections = $derived<Section[]>(
    groups.map((g) => ({
      label: groups.length > 1 || g.name !== '' ? groupLabel(g.name) : undefined,
      rows: g.entries.map((e) => ({ path: e.path, title: e.title, note: e.description ?? e.path })),
    })),
  );
  const current = $derived(entries.find((e) => e.path === library.openPath) ?? null);

  /** Primitivo derivado: el efecto solo se repite si cambia el proyecto, no con cada actualización de la sesión. */
  const activeCwd = $derived(sessions.active?.cwd ?? null);

  /** Las cargas escriben en los mismos stores que leen: se hacen sin seguirlos para no entrar en bucle. */
  $effect(() => {
    const cwd = activeCwd;
    untrack(() => {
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
  }
</style>
