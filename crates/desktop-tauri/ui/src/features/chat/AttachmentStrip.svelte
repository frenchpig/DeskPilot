<script lang="ts">
  import FilePdf from 'phosphor-svelte/lib/FilePdf';
  import Image from 'phosphor-svelte/lib/Image';
  import X from 'phosphor-svelte/lib/X';
  import { rt } from '../../lib/stores/index.ts';
  import { attachments, createUploader } from './attachments.svelte.ts';

  let { session }: { session: string } = $props();

  const list = $derived(attachments.list(session));

  function size(bytes: number): string {
    if (bytes <= 0) return '';
    return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MiB` : `${Math.max(1, Math.round(bytes / 1024))} KiB`;
  }

  function remove(key: string, failed: boolean): void {
    if (failed) attachments.dismiss(session, key);
    else void attachments.remove(createUploader(rt().ipc), session, key);
  }
</script>

{#if list.length > 0}
  <ul class="atts" data-role="strip" aria-label="Adjuntos del mensaje">
    {#each list as a (a.key)}
      <li class="att" data-status={a.status}>
        {#if a.preview}
          <img class="att__thumb" src={a.preview} alt="" />
        {:else if a.mediaType === 'application/pdf' || a.name.toLowerCase().endsWith('.pdf')}
          <FilePdf size={18} aria-hidden="true" />
        {:else}
          <Image size={18} aria-hidden="true" />
        {/if}
        <span class="att__text">
          <span class="att__name" title={a.name}>{a.name}</span>
          {#if a.status === 'uploading'}<span class="att__meta" role="status">Subiendo…</span>
          {:else if a.status === 'error'}<span class="att__meta att__meta--err" role="alert">{a.error}</span>
          {:else}<span class="att__meta num">{size(a.bytes)}</span>{/if}
        </span>
        <button class="btn btn--icon att__x" type="button" aria-label="Quitar {a.name}" onclick={() => remove(a.key, a.status === 'error')}><X size={12} weight="bold" aria-hidden="true" /></button>
      </li>
    {/each}
  </ul>
{/if}

<style>
  @layer components {
    .atts { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    .att { display: flex; align-items: center; gap: var(--space-2); max-width: 280px; padding: 4px var(--space-2); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--btn-radius); color: var(--fg-muted); }
    .att[data-status='error'] { border-color: var(--danger); }
    .att__thumb { width: 28px; height: 28px; flex: none; object-fit: cover; border-radius: calc(var(--btn-radius) / 2); }
    .att__text { display: grid; min-width: 0; }
    .att__name { font-size: var(--fs-2); color: var(--fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .att__meta { font-size: var(--fs-1); }
    .att__meta--err { color: var(--danger); white-space: normal; }
    .att__x { width: 22px; height: 22px; border-color: transparent; background: transparent; box-shadow: none; }
  }
</style>
