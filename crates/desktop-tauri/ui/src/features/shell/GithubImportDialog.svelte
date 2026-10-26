<script lang="ts">
  import { onDestroy } from 'svelte';
  import { toIpcError } from '../../lib/ipc/client.ts';
  import { rt } from '../../lib/stores/index.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs } from './dialogs.svelte.ts';
  import { projects } from './projects.svelte.ts';

  const POLL_MS = 1000;

  interface Proposal { url: string; name: string; suggested_destination: string | null }
  type Phase = 'form' | 'cloning' | 'done';

  let repository = $state('');
  let destination = $state('');
  let proposal = $state<Proposal | null>(null);
  let phase = $state<Phase>('form');
  let error = $state<string | null>(null);
  let clonedPath = $state<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let checking = 0;
  /** Último destino propuesto por el servicio: solo se sustituye si el usuario no lo editó. */
  let lastSuggested = '';

  const canClone = $derived(proposal !== null && destination.trim() !== '' && phase === 'form');

  /** Valida la referencia con el servicio y propone nombre y destino. */
  async function check(): Promise<void> {
    const value = repository.trim();
    const mine = ++checking;
    if (!value) {
      proposal = null;
      return;
    }
    try {
      const out = (await rt().ipc.call('github_repos', { repository: value })) as { repository?: Proposal };
      if (mine !== checking || !out.repository) return;
      proposal = out.repository;
      if (!destination.trim() || destination === lastSuggested) destination = out.repository.suggested_destination ?? destination;
      lastSuggested = out.repository.suggested_destination ?? '';
      error = null;
    } catch (e) {
      if (mine !== checking) return;
      proposal = null;
      error = toIpcError(e).message;
    }
  }

  function onRepository(): void {
    clearTimeout(timer);
    timer = setTimeout(() => void check(), 300);
  }

  async function start(): Promise<void> {
    if (!canClone) return;
    error = null;
    try {
      const out = (await rt().ipc.call('github_clone', { repository: repository.trim(), destination: destination.trim() })) as { job: string };
      phase = 'cloning';
      await poll(out.job);
    } catch (e) {
      phase = 'form';
      error = toIpcError(e).message;
    }
  }

  /** Consulta el clonado hasta que termina (el resultado se entrega una sola vez). */
  async function poll(job: string): Promise<void> {
    try {
      const out = (await rt().ipc.call('github_clone_status', { job })) as { ready: boolean; path?: string };
      if (!out.ready) {
        timer = setTimeout(() => void poll(job), POLL_MS);
        return;
      }
      clonedPath = out.path ?? destination.trim();
      phase = 'done';
      await register();
    } catch (e) {
      phase = 'form';
      error = toIpcError(e).message;
    }
  }

  /** Registra el clon como proyecto; si falla, el clon se conserva y se puede reintentar. */
  async function register(): Promise<void> {
    if (!clonedPath) return;
    const project = await projects.add(rt().ipc, clonedPath);
    if (project) dialogs.replace('launcher', { project: { path: project.path, name: project.name } });
    else error = projects.error ?? 'No se pudo registrar el proyecto.';
  }

  onDestroy(() => clearTimeout(timer));
</script>

<Dialog title="Clonar de GitHub" subtitle="Se clona en el servicio y se añade a los proyectos" onclose={() => dialogs.pop()} focus="#gh-repo">
  <form class="gh" onsubmit={(e) => { e.preventDefault(); void (phase === 'done' ? register() : start()); }}>
    <label class="gh__field">
      <span class="gh__label">Repositorio</span>
      <input id="gh-repo" class="field" bind:value={repository} oninput={onRepository} placeholder="propietario/repositorio o URL de GitHub" autocomplete="off" spellcheck="false" disabled={phase !== 'form'} />
    </label>
    {#if proposal}
      <p class="gh__found" role="status">Se clonará <span class="gh__mono">{proposal.url}</span> como «{proposal.name}».</p>
    {/if}
    <label class="gh__field">
      <span class="gh__label">Destino</span>
      <input class="field gh__mono" bind:value={destination} placeholder="~/carpeta" autocomplete="off" spellcheck="false" disabled={phase !== 'form'} />
    </label>
    {#if phase === 'cloning'}<p class="gh__busy" role="status">Clonando... puede tardar unos minutos. Si cierras este diálogo el clonado sigue en el servicio.</p>{/if}
    {#if error}<p class="gh__error" role="alert">{error}</p>{/if}
    <button class="sr-only" type="submit" tabindex="-1">Clonar</button>
  </form>

  {#snippet footer()}
    <button class="btn" type="button" onclick={() => dialogs.pop()}>{phase === 'cloning' ? 'Cerrar' : 'Cancelar'}</button>
    {#if phase === 'done'}
      <button class="btn btn--primary" type="button" onclick={() => void register()}>Reintentar registro</button>
    {:else}
      <button class="btn btn--primary" type="button" disabled={!canClone} onclick={() => void start()}>Clonar y añadir</button>
    {/if}
  {/snippet}
</Dialog>

<style>
  @layer components {
    .gh { display: grid; gap: var(--space-3); }
    .gh__field { display: grid; gap: 4px; }
    .gh__label { font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .gh__mono { font-family: var(--font-mono); }
    .gh__found, .gh__busy { font-size: var(--fs-2); color: var(--fg-muted); }
    .gh__error { font-size: var(--fs-2); color: var(--danger); }
  }
</style>
