<script lang="ts">
  import FolderPlus from 'phosphor-svelte/lib/FolderPlus';
  import GithubLogo from 'phosphor-svelte/lib/GithubLogo';
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
  import Trash from 'phosphor-svelte/lib/Trash';
  import { onMount, tick } from 'svelte';
  import { palette, rt } from '../../lib/stores/index.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs } from './dialogs.svelte.ts';
  import { projects, type ProjectEntry } from './projects.svelte.ts';

  let query = $state('');
  let active = $state(0);
  /** Proyecto cuyo nombre se está editando en la propia fila. */
  let renaming = $state<string | null>(null);
  let draft = $state('');

  const rows = $derived(projects.matches(query));

  onMount(() => void projects.load(rt().ipc));

  $effect(() => {
    if (active >= rows.length) active = Math.max(0, rows.length - 1);
  });

  function pick(project: ProjectEntry): void {
    dialogs.replace('launcher', { project: { path: project.path, name: project.name } });
  }

  function startRename(project: ProjectEntry): void {
    renaming = project.path;
    draft = project.name;
    void tick().then(() => document.getElementById('pp-rename')?.focus());
  }

  async function commitRename(): Promise<void> {
    const path = renaming;
    renaming = null;
    if (path && draft.trim()) await projects.rename(rt().ipc, path, draft.trim());
  }

  /** Quita el proyecto del catálogo (no toca la carpeta) y ofrece deshacerlo. */
  async function remove(project: ProjectEntry): Promise<void> {
    const ipc = rt().ipc;
    if (!(await projects.remove(ipc, project.path))) return;
    palette.offer(`«${project.name}» quitado de los proyectos.`, { label: 'Deshacer', run: () => void projects.add(ipc, project.path, project.name) });
  }

  function onkeydown(e: KeyboardEvent): void {
    if (renaming !== null) return;
    const current = rows[active];
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, rows.length - 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); }
    else if (e.key === 'Enter' && current) { e.preventDefault(); pick(current); }
    else if (e.key === 'Delete' && current && !query) { e.preventDefault(); void remove(current); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'r' && current) { e.preventDefault(); startRename(current); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); dialogs.push('path'); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'g') { e.preventDefault(); dialogs.push('github'); }
  }
</script>

<Dialog name="projects" title="Proyectos" onclose={() => dialogs.close()} focus=".pp__input">
  <div class="pp__search">
    <MagnifyingGlass size={16} aria-hidden="true" />
    <input
      class="pp__input"
      type="text"
      role="combobox"
      aria-label="Buscar proyecto"
      aria-expanded="true"
      aria-controls="pp-list"
      aria-activedescendant={rows[active] ? `pp-${active}` : undefined}
      placeholder="Busca por nombre o ruta"
      autocomplete="off"
      spellcheck="false"
      bind:value={query}
      oninput={() => (active = 0)}
      {onkeydown}
    />
  </div>

  {#if projects.error}<p class="pp__error" role="alert">{projects.error}</p>{/if}

  {#if !projects.loaded}
    <p class="pp__empty" role="status">Cargando proyectos...</p>
  {:else if projects.items.length === 0}
    <p class="pp__empty">Aún no hay proyectos: añade una carpeta o clona un repositorio de GitHub.</p>
  {:else if rows.length === 0}
    <p class="pp__empty">Ningún proyecto coincide con «{query}».</p>
  {/if}

  {#if renaming !== null}
    <form class="pp__rename-form" onsubmit={(e) => { e.preventDefault(); void commitRename(); }}>
      <label class="pp__rename-label" for="pp-rename">Nuevo nombre</label>
      <input id="pp-rename" class="field" bind:value={draft} autocomplete="off" spellcheck="false" onkeydown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); renaming = null; } }} />
      <button class="btn btn--primary" type="submit" disabled={!draft.trim()}>Guardar</button>
      <button class="btn" type="button" onclick={() => (renaming = null)}>Cancelar</button>
    </form>
  {/if}

  <ul class="pp__list" id="pp-list" role="listbox" aria-label="Proyectos">
    {#each rows as project, i (project.path)}
      <!-- El teclado lo gestiona el campo de búsqueda (flechas y Enter); la opción atiende al puntero. -->
      <li
        id="pp-{i}"
        class="pp__row hv"
        role="option"
        tabindex="-1"
        aria-selected={i === active}
        data-active={i === active}
        onclick={() => pick(project)}
        onkeydown={(e) => { if (e.key === 'Enter') pick(project); }}
        onpointermove={() => (active = i)}
      >
        <span class="pp__name">{project.name}</span>
        <span class="pp__path">{project.path}</span>
      </li>
    {/each}
  </ul>

  {#snippet footer()}
    <button class="btn" type="button" disabled={!rows[active] || renaming !== null} onclick={() => rows[active] && startRename(rows[active])}><PencilSimple size={14} aria-hidden="true" />Renombrar <span class="kbd">Ctrl R</span></button>
    <button class="btn btn--danger" type="button" title="Quita el proyecto del catálogo; no borra archivos ni sesiones" disabled={!rows[active]} onclick={() => rows[active] && void remove(rows[active])}><Trash size={14} aria-hidden="true" />Quitar <span class="kbd">Supr</span></button>
    <span class="pp__grow"></span>
    <button class="btn" type="button" onclick={() => dialogs.push('github')}><GithubLogo size={14} aria-hidden="true" />Clonar de GitHub <span class="kbd">Ctrl G</span></button>
    <button class="btn btn--primary" type="button" onclick={() => dialogs.push('path')}><FolderPlus size={14} aria-hidden="true" />Añadir carpeta <span class="kbd">Ctrl A</span></button>
  {/snippet}
</Dialog>

<style>
  @layer components {
    .pp__search { display: flex; align-items: center; gap: var(--space-2); padding: 0 var(--space-3); min-height: var(--control-h); color: var(--fg-muted); background: var(--field-bg); border: var(--field-border); border-radius: var(--btn-radius); }
    .pp__search:focus-within { outline: 2px solid var(--focus); outline-offset: 1px; }
    .pp__input { flex: 1; min-width: 0; background: transparent; border: 0; outline: none; color: var(--fg); font-size: var(--fs-3); }
    .pp__input::placeholder { color: var(--fg-subtle); opacity: 1; }
    .pp__error { color: var(--danger); font-size: var(--fs-2); }
    .pp__empty { color: var(--fg-muted); font-size: var(--fs-2); }
    .pp__list { display: grid; gap: 2px; }
    .pp__row { display: grid; gap: 1px; padding: 6px var(--space-3); cursor: pointer; border-radius: var(--btn-radius); }
    .pp__row[data-active='true'] { background: var(--sel-row-bg, var(--accent-soft)); color: var(--sel-row-fg, var(--fg)); }
    .pp__name { font-size: var(--fs-3); font-weight: 600; }
    .pp__path { font-size: var(--fs-1); font-family: var(--font-mono); color: var(--fg-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pp__row[data-active='true'] .pp__path { color: inherit; opacity: 0.85; }
    .pp__grow { flex: 1; }
    .pp__rename-form { display: flex; align-items: center; gap: var(--space-2); }
    .pp__rename-form .field { flex: 1; min-width: 0; }
    .pp__rename-label { font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); }
  }
</style>
