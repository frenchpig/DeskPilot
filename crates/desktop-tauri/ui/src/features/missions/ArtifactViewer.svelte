<script lang="ts">
  import { untrack } from 'svelte';
  import ArrowLeft from 'phosphor-svelte/lib/ArrowLeft';
  import { toIpcError } from '../../lib/ipc/client.ts';
  import Markdown from '../../lib/md/Markdown.svelte';
  import { rt } from '../../lib/stores/index.ts';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import type { Artifact } from './model.ts';

  interface Props { missionId: string; artifactId: string; name: string; onclose: () => void }
  let { missionId, artifactId, name, onclose }: Props = $props();

  let artifact = $state.raw<Artifact | null>(null);
  let error = $state<string | null>(null);

  /** Pide el artefacto completo: el tablero solo trae el último y recortado. */
  $effect(() => {
    const [mission, id] = [missionId, artifactId];
    let live = true;
    untrack(() => {
      artifact = null;
      error = null;
    });
    rt()
      .ipc.call('mission_artifact', { mission_id: mission, artifact_id: id })
      .then((value) => {
        if (live) artifact = value as Artifact;
      })
      .catch((e: unknown) => {
        if (live) error = toIpcError(e).message;
      });
    return () => {
      live = false;
    };
  });
</script>

<section class="art" aria-label="Artefacto {name}">
  <header class="art__head">
    <button class="btn" type="button" onclick={onclose}><ArrowLeft size={14} weight="bold" aria-hidden="true" />Volver a la tarea</button>
    <h3 class="art__name">{name}</h3>
  </header>
  {#if error}
    <p class="art__error" role="alert">No se pudo leer el artefacto. {error}</p>
  {:else if !artifact}
    <Skeleton lines={5} label="Cargando el artefacto" />
  {:else if artifact.parts.length === 0}
    <p class="art__empty">El artefacto no tiene contenido.</p>
  {:else}
    {#each artifact.parts as part}
      {#if part.kind === 'text'}
        <Markdown source={part.text} />
      {:else}
        <pre class="art__data">{JSON.stringify(part.data, null, 2)}</pre>
      {/if}
    {/each}
  {/if}
</section>

<style>
  @layer components {
    .art { display: grid; gap: var(--space-3); align-content: start; }
    .art__head { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
    .art__name { font-size: var(--fs-3); font-family: var(--font-mono); overflow-wrap: anywhere; }
    .art__error { color: var(--danger); font-size: var(--fs-2); }
    .art__empty { color: var(--fg-muted); font-size: var(--fs-2); }
    .art__data { margin: 0; padding: var(--space-3); overflow: auto; font: var(--fs-1) / 1.5 var(--font-mono); background: var(--code-bg, var(--surface-3)); border-radius: var(--chip-radius); }
  }
</style>
