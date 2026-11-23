<script lang="ts">
  import { chat, palette, rt, sessions } from '../../lib/stores/index.ts';
  import Dialog from '../shell/Dialog.svelte';
  import { toIpcError } from '../../lib/ipc/client.ts';
  import { chatMarkdown, exportFileName, saveExport } from './export.ts';
  import { chatView } from './view.svelte.ts';

  let { session }: { session: string } = $props();

  const slice = $derived(chat.slice(session));
  const summary = $derived(sessions.list.find((s) => s.id === session));
  const meta = $derived(sessions.meta[session]);
  const complete = $derived(slice.nextBefore === null);
  let name = $state(chatView.exportName);
  let loading = $state(false);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let progress = $state(0);

  /** Trae toda la historia anterior (por páginas) para que el archivo tenga la conversación entera. */
  async function loadAll(): Promise<void> {
    loading = true;
    progress = 0;
    for (let guard = 0; guard < 200 && chat.slice(session).nextBefore !== null; guard++) {
      const added = await rt().sync.loadOlder(session);
      progress = chat.slice(session).entries.length;
      if (added === 0) break;
    }
    loading = false;
  }

  async function save(): Promise<void> {
    if (saving) return;
    saving = true;
    const file = exportFileName(name, Math.floor(Date.now() / 1000));
    const title = `${summary?.project ?? 'Conversación'} · ${summary?.label ?? ''}`.trim();
    const markdown = chatMarkdown(chat.slice(session).entries, { title, model: meta?.model ?? '', cwd: summary?.cwd ?? '', truncated: !complete });
    try {
      const result = await saveExport(rt().ipc, file, markdown);
      if (result.via === 'cancelled') return;
      palette.say(result.via === 'native' ? `Conversación guardada en ${result.path}.` : `Conversación exportada como ${file}.`);
      close();
    } catch (e) {
      error = toIpcError(e).message;
    } finally {
      saving = false;
    }
  }

  function close(): void {
    chatView.exportOpen = false;
    chatView.exportName = '';
  }
</script>

<Dialog name="export" title="Exportar la conversación" subtitle={summary?.cwd} width={500} onclose={close} focus="#export-name">
  <p class="ex__info" role="status">
    {slice.entries.length} mensajes cargados{complete ? '.' : ' · hay historia anterior sin cargar.'}
  </p>
  {#if !complete}
    <button class="btn" type="button" disabled={loading} onclick={() => void loadAll()}>{loading ? `Cargando… ${progress}` : 'Cargar toda la historia'}</button>
  {/if}
  <label class="ex__field">
    <span class="ex__label">Nombre del archivo</span>
    <input id="export-name" class="field" bind:value={name} placeholder="chat-{Math.floor(Date.now() / 1000)}.md" autocomplete="off" spellcheck="false" onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void save(); } }} />
  </label>
  {#if error}<p class="ex__error" role="alert">{error}</p>{/if}
  {#snippet footer()}
    <button class="btn" type="button" onclick={close}>Cancelar</button>
    <button class="btn btn--primary" type="button" disabled={loading || saving || slice.entries.length === 0} onclick={() => void save()}>Guardar Markdown</button>
  {/snippet}
</Dialog>

<style>
  @layer components {
    .ex__info { font-size: var(--fs-2); color: var(--fg-muted); }
    .ex__error { font-size: var(--fs-2); color: var(--danger); }
    .ex__field { display: grid; gap: 4px; }
    .ex__label { font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
  }
</style>
