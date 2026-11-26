<script lang="ts">
  import FolderPlus from 'phosphor-svelte/lib/FolderPlus';
  import Plus from 'phosphor-svelte/lib/Plus';
  import { onMount } from 'svelte';
  import { connection, rt, settings } from '../../lib/stores/index.ts';
  import { dialogs } from './dialogs.svelte.ts';
  import { projects } from './projects.svelte.ts';
  import { navigate } from './registry.ts';

  onMount(() => {
    if (!projects.loaded) void projects.load(rt().ipc);
  });

  /** Sin servicio que aloje chats no hay nada que crear: se explica y se ofrece lo que sí funciona. */
  const blocked = $derived(connection.noSessions);
  const firstProject = $derived(!blocked && projects.loaded && projects.items.length === 0);
  const step = $derived(blocked ? 0 : firstProject ? 1 : 2);
</script>

<section class="first" data-view="firstrun" aria-labelledby="first-title">
  {#if blocked}
    <h2 id="first-title" class="first__title">Este servicio no puede alojar chats</h2>
    <p class="first__text">Es anterior a las sesiones compartidas. Las misiones siguen funcionando; para abrir chats, actualiza el servicio cuando no haya misiones activas.</p>
    <div class="first__actions">
      <button class="btn btn--primary" type="button" onclick={() => void navigate('missions')}>Ir a misiones</button>
    </div>
  {:else}
    <h2 id="first-title" class="first__title">{firstProject ? 'Añade tu primer proyecto' : 'Ninguna sesión abierta'}</h2>
    <p class="first__text">
      {#if firstProject}
        Un proyecto es la carpeta de tu código. Dentro de ella abrirás sesiones de Claude, Codex o Cursor.
      {:else}
        Elige un proyecto y crea una sesión con Claude, Codex o Cursor.
      {/if}
    </p>
    <ol class="first__steps" aria-label="Primeros pasos">
      <li data-state={step > 1 ? 'done' : 'now'}>Añade un proyecto</li>
      <li data-state={step === 2 ? 'now' : 'todo'}>Crea una sesión</li>
      <li data-state="todo">Escribe tu primera orden</li>
    </ol>
    <div class="first__actions">
      {#if firstProject}
        <button class="btn btn--primary" type="button" onclick={() => dialogs.open('path')}><FolderPlus size={16} aria-hidden="true" />Añadir proyecto</button>
      {:else}
        <button class="btn btn--primary" type="button" onclick={() => dialogs.open('projects')}><Plus size={16} aria-hidden="true" />Nueva sesión</button>
        <button class="btn" type="button" onclick={() => dialogs.open('path')}><FolderPlus size={16} aria-hidden="true" />Añadir proyecto</button>
      {/if}
    </div>
    <p class="first__hint">También puedes pulsar <span class="kbd">{settings.keymap.label('new_session')}</span> o abrir la paleta con <span class="kbd">Ctrl K</span>.</p>
  {/if}
</section>

<style>
  @layer components {
    .first { display: grid; align-content: center; justify-items: start; gap: var(--space-3); max-width: 52ch; margin: auto; padding: var(--space-6) var(--space-5); }
    .first__title { font-size: var(--fs-5); line-height: var(--lh-tight); color: var(--fg); }
    .first__text { color: var(--fg-muted); line-height: var(--lh-body); }
    .first__steps { display: grid; gap: var(--space-1); counter-reset: step; font-size: var(--fs-2); }
    .first__steps li { counter-increment: step; display: flex; align-items: center; gap: var(--space-2); color: var(--fg-muted); }
    .first__steps li::before { content: counter(step); display: inline-grid; place-items: center; width: 1.6em; height: 1.6em; border: 1px solid var(--line-strong, var(--line)); border-radius: 50%; font-size: var(--fs-1); }
    .first__steps li[data-state='now'] { color: var(--fg); font-weight: 600; }
    .first__steps li[data-state='now']::before { color: var(--accent-text); border-color: var(--accent); }
    .first__steps li[data-state='done'] { text-decoration: line-through; }
    .first__actions { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-top: var(--space-2); }
    .first__hint { font-size: var(--fs-1); color: var(--fg-muted); }
  }
</style>
