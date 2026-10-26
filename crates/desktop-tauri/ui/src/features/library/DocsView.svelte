<script lang="ts">
  import { untrack } from 'svelte';
  import MarkdownViewer from '../../lib/md/MarkdownViewer.svelte';
  import { library, rt, sessions } from '../../lib/stores/index.ts';
  import Skeleton from '../../lib/ui/Skeleton.svelte';

  const KINDS = [
    { id: 'docs', label: 'Documentación' },
    { id: 'plans', label: 'Planes' },
  ] as const;

  const list = $derived(library.openKind === 'docs' ? library.docs : library.plans);

  /** Las cargas escriben en los mismos stores que leen: se hacen sin seguirlos para no entrar en bucle. */
  $effect(() => {
    const kind = library.openKind;
    const cwd = sessions.active?.cwd ?? null;
    untrack(() => {
      library.setScope(cwd);
      void (kind === 'docs' ? library.loadDocs(rt().ipc) : library.loadPlans(rt().ipc));
    });
  });

  /** Abre el primer archivo de la lista cuando no hay ninguno abierto. */
  $effect(() => {
    const entries = list.data;
    const path = library.openPath;
    const kind = library.openKind;
    const first = entries?.[0];
    if (first && !entries.some((e) => e.path === path)) untrack(() => void library.open(rt().ipc, kind, first.path));
  });
</script>

<div class="docs">
  <header class="docs__head">
    <h2 class="docs__title">Biblioteca</h2>
    <div class="docs__kinds" role="group" aria-label="Tipo de archivo">
      {#each KINDS as k}
        <button class="btn" type="button" aria-pressed={library.openKind === k.id} onclick={() => { library.openKind = k.id; library.openPath = null; }}>{k.label}</button>
      {/each}
    </div>
  </header>
  <div class="docs__main">
    <nav class="docs__list" aria-label="Archivos">
      {#if list.status === 'error'}
        <p class="docs__error" role="alert">No se pudo leer la lista. {list.error}</p>
      {:else if !list.data}
        <Skeleton lines={4} label="Cargando la lista" />
      {:else if list.data.length === 0}
        <p class="docs__empty">No hay archivos todavía.</p>
      {:else}
        <ul>
          {#each list.data as entry}
            <li>
              <button class="docs__item hv" type="button" aria-current={library.openPath === entry.path ? 'true' : undefined} onclick={() => void library.open(rt().ipc, library.openKind, entry.path)}>
                <span class="docs__name">{entry.title}</span>
                <span class="docs__path">{entry.path}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </nav>
    <MarkdownViewer title={library.openPath ?? 'Documento'} source={library.content.data ?? ''} status={library.openPath ? library.content.status : 'idle'} error={library.content.error} />
  </div>
</div>

<style>
  @layer components {
    .docs { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: var(--space-5); gap: var(--space-4); }
    .docs__head { display: flex; justify-content: space-between; align-items: center; gap: var(--space-3); }
    .docs__title { font-size: var(--fs-5); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .docs__kinds { display: flex; gap: var(--space-2); }
    .docs__kinds .btn[aria-pressed='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); }
    .docs__main { flex: 1; min-height: 0; display: flex; gap: var(--space-5); }
    .docs__list { flex: none; width: 240px; overflow-y: auto; }
    .docs__list ul { display: grid; gap: 2px; }
    .docs__item { display: grid; width: 100%; padding: 6px var(--space-2); text-align: left; border-radius: var(--btn-radius); }
    .docs__item[aria-current='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); }
    .docs__name { font-size: var(--fs-2); font-weight: 600; }
    .docs__path { font-size: var(--fs-1); color: var(--fg-muted); font-family: var(--font-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .docs__item[aria-current='true'] .docs__path { color: inherit; }
    .docs__empty, .docs__error { font-size: var(--fs-2); color: var(--fg-muted); }
    .docs__error { color: var(--danger); }
  }
</style>
