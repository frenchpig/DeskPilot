<script lang="ts">
  import Folder from 'phosphor-svelte/lib/Folder';
  import FolderOpen from 'phosphor-svelte/lib/FolderOpen';
  import { onDestroy, onMount } from 'svelte';
  import { toIpcError } from '../../lib/ipc/client.ts';
  import { connection, rt } from '../../lib/stores/index.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs } from './dialogs.svelte.ts';
  import { looksWindows, matchDirs, parentPath, separatorOf, splitInput, type DirListing } from './path-pick.ts';
  import { projects } from './projects.svelte.ts';

  const LIST_DELAY_MS = 120;
  const inTauri = '__TAURI_INTERNALS__' in globalThis;

  let text = $state('~/');
  let active = $state(0);
  let error = $state<string | null>(null);
  let busy = $state(false);
  let listing = $state<DirListing | null>(null);
  let listedBase = '';
  /** Explicación cuando el servicio no lista carpetas: la ruta se escribe completa y se valida al añadirla. */
  let manual = $state<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Respuestas tardías de una base que ya no es la escrita se descartan. */
  let generation = 0;

  const parts = $derived(splitInput(text));
  const dirs = $derived(listing ? matchDirs(listing.dirs, parts.filter) : []);
  const rows = $derived(dirs.length + 1);

  /** Lee las subcarpetas de la base escrita (sin releer si no cambió). */
  async function refresh(): Promise<void> {
    const base = parts.base;
    if (manual !== null || (base === listedBase && listing)) return;
    const mine = ++generation;
    try {
      const value = await rt().ipc.call('fs_dirs', { path: base || null });
      if (mine !== generation) return;
      listing = value;
      listedBase = base;
      error = null;
    } catch (e) {
      if (mine !== generation) return;
      listing = null;
      listedBase = base;
      const failure = toIpcError(e);
      // Un servicio sin listado de carpetas no es un error de la persona: se escribe la ruta a mano.
      if (failure.code === 'unsupported') manual = failure.message;
      else error = failure.message;
    }
  }

  function schedule(): void {
    clearTimeout(timer);
    timer = setTimeout(() => void refresh(), LIST_DELAY_MS);
  }

  function setText(next: string): void {
    text = next;
    active = 0;
    error = null;
    schedule();
  }

  function enter(name: string): void {
    setText(`${parts.base}${name}${separatorOf(parts.base)}`);
  }

  function up(): void {
    const next = parentPath(text, listing?.parent && listedBase === '~/' ? listing.parent : null);
    if (next !== null) setText(next);
  }

  /** Convierte una ruta de Windows a la del servicio con `wslpath`. */
  async function toService(path: string): Promise<string> {
    // El servicio nativo de Windows ya habla en rutas de Windows: no hay nada que convertir.
    if (connection.status.transport === 'native' || !looksWindows(path)) return path;
    const { path: converted } = await rt().ipc.call('bridge_wslpath', { path, to: 'linux' });
    if (!converted) throw new Error('no se pudo convertir la ruta de Windows');
    return converted;
  }

  async function add(): Promise<void> {
    const raw = text.trim();
    if (!raw || busy) return;
    busy = true;
    error = null;
    // Un listado pendiente (tecleo reciente) no debe borrar después el motivo del rechazo.
    clearTimeout(timer);
    generation += 1;
    try {
      const path = await toService(raw);
      const project = await projects.add(rt().ipc, path);
      if (project) dialogs.replace('launcher', { project: { path: project.path, name: project.name } });
      else error = projects.error ?? 'No se pudo añadir la carpeta.';
    } catch (e) {
      error = toIpcError(e).message;
    } finally {
      busy = false;
    }
  }

  /** Diálogo del sistema para elegir una carpeta de Windows (solo en la app de escritorio). */
  async function chooseWindowsFolder(): Promise<void> {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const picked = await invoke<string | null>('plugin:dialog|open', { options: { directory: true, multiple: false, title: 'Elegir carpeta del proyecto' } });
      if (typeof picked === 'string' && picked) {
        setText(await toService(picked));
      }
    } catch (e) {
      error = toIpcError(e).message;
    }
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, rows - 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); }
    else if (e.key === 'Enter') { e.preventDefault(); if (active === 0) void add(); else enter(dirs[active - 1]); }
    else if ((e.key === 'Tab' || e.key === 'ArrowRight') && !e.shiftKey && dirs.length > 0 && (e.key === 'Tab' || (e.currentTarget as HTMLInputElement).selectionStart === text.length)) {
      e.preventDefault();
      enter(dirs[Math.max(active - 1, 0)]);
    } else if (e.key === 'Backspace' && parts.filter === '') { e.preventDefault(); up(); }
  }

  onMount(() => void refresh());
  onDestroy(() => clearTimeout(timer));
</script>

<Dialog name="path" title="Añadir carpeta" subtitle={connection.status.transport === 'native' ? 'Elige una carpeta de este equipo' : 'Elige una carpeta del lado del servicio (WSL)'} onclose={() => dialogs.pop()} focus=".pk__input">
  <div class="pk__box">
    <Folder size={16} aria-hidden="true" />
    <input
      class="pk__input"
      type="text"
      role="combobox"
      aria-label="Ruta de la carpeta"
      aria-expanded="true"
      aria-controls="pk-list"
      aria-activedescendant="pk-{active}"
      autocomplete="off"
      spellcheck="false"
      value={text}
      oninput={(e) => setText(e.currentTarget.value)}
      {onkeydown}
    />
  </div>
  {#if error}<p class="pk__error" role="alert">{error}</p>{/if}

  <ul class="pk__list" id="pk-list" role="listbox" aria-label="Subcarpetas">
    <!-- El teclado lo gestiona el campo de la ruta (flechas, Tab, Enter); las opciones atienden al puntero. -->
    <li id="pk-0" class="pk__row hv" role="option" tabindex="-1" aria-selected={active === 0} data-active={active === 0} onclick={() => void add()} onkeydown={(e) => { if (e.key === 'Enter') void add(); }} onpointermove={() => (active = 0)}>
      <FolderOpen size={14} aria-hidden="true" /><span>Añadir <span class="pk__typed">{text.trim() || '…'}</span></span>
    </li>
    {#each dirs as name, i (name)}
      <li id="pk-{i + 1}" class="pk__row hv" role="option" tabindex="-1" aria-selected={active === i + 1} data-active={active === i + 1} onclick={() => enter(name)} onkeydown={(e) => { if (e.key === 'Enter') enter(name); }} onpointermove={() => (active = i + 1)}>
        <Folder size={14} aria-hidden="true" /><span>{name}</span>
      </li>
    {/each}
  </ul>
  {#if manual}
    <p class="pk__hint" data-manual>{manual}</p>
  {:else}
  <p class="pk__hint"><span class="kbd">Tab</span> entra en la carpeta · <span class="kbd">Retroceso</span> sube un nivel · <span class="kbd">Enter</span> añade la ruta</p>
  {/if}

  {#snippet footer()}
    {#if inTauri}<button class="btn" type="button" onclick={() => void chooseWindowsFolder()}>Elegir carpeta de Windows…</button>{/if}
    <button class="btn" type="button" onclick={() => dialogs.pop()}>Cancelar</button>
    <button class="btn btn--primary" type="button" disabled={busy || !text.trim()} onclick={() => void add()}>Añadir proyecto</button>
  {/snippet}
</Dialog>

<style>
  @layer components {
    .pk__box { display: flex; align-items: center; gap: var(--space-2); padding: 0 var(--space-3); min-height: var(--control-h); color: var(--fg-muted); background: var(--field-bg); border: var(--field-border); border-radius: var(--btn-radius); }
    .pk__box:focus-within { outline: 2px solid var(--focus); outline-offset: 1px; }
    .pk__input { flex: 1; min-width: 0; background: transparent; border: 0; outline: none; color: var(--fg); font-family: var(--font-mono); font-size: var(--fs-3); }
    .pk__error { color: var(--danger); font-size: var(--fs-2); }
    .pk__list { display: grid; gap: 1px; max-height: 38vh; overflow-y: auto; }
    .pk__row { display: flex; align-items: center; gap: var(--space-2); padding: 6px var(--space-3); cursor: pointer; font-size: var(--fs-2); border-radius: var(--btn-radius); }
    .pk__row[data-active='true'] { background: var(--sel-row-bg, var(--accent-soft)); color: var(--sel-row-fg, var(--fg)); }
    .pk__typed { font-family: var(--font-mono); }
    .pk__hint { font-size: var(--fs-1); color: var(--fg-muted); display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
  }
</style>
