<script lang="ts">
  import ShieldWarning from 'phosphor-svelte/lib/ShieldWarning';
  import type { Interaction, PermissionPayload } from '../../lib/types.ts';

  interface Props { interaction: Interaction; pending: number; onresolve: (id: string, allow: boolean) => void }
  let { interaction, pending, onresolve }: Props = $props();

  const req = $derived(interaction.payload as PermissionPayload);
  const command = $derived(typeof req.input.command === 'string' ? req.input.command : JSON.stringify(req.input));
  const titleId = $derived(`perm-${interaction.id}`);
</script>

<section class="card pop" role="group" aria-labelledby={titleId} data-kind="permission">
  <header class="card__head">
    <ShieldWarning size={18} weight="fill" aria-hidden="true" />
    <h3 id={titleId} class="card__title">Permiso para usar <span class="card__tool">{req.tool}</span></h3>
    {#if pending > 1}<span class="chip" data-tone="warn">{pending - 1} más en espera</span>{/if}
  </header>
  <p class="card__desc">{req.description}</p>
  <pre class="card__cmd"><code>{command}</code></pre>
  <div class="card__actions">
    <button class="btn btn--primary" type="button" onclick={() => onresolve(interaction.id, true)}>Permitir <span class="kbd">Y</span></button>
    <button class="btn" type="button" onclick={() => onresolve(interaction.id, true)}>Permitir siempre <span class="kbd">A</span></button>
    <button class="btn btn--danger" type="button" onclick={() => onresolve(interaction.id, false)}>Denegar <span class="kbd">N</span></button>
  </div>
</section>

<style>
  @layer components {
    .card { margin: 0 var(--space-4) var(--space-3); padding: var(--space-3) var(--space-4); background: var(--surface-2); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); box-shadow: var(--pane-shadow); }
    .card__head { display: flex; align-items: center; gap: var(--space-2); color: var(--warn); }
    .card__title { flex: 1; font-size: var(--fs-3); color: var(--fg); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .card__tool { color: var(--accent-text); }
    .card__desc { margin-top: var(--space-2); color: var(--fg-muted); font-size: var(--fs-2); max-width: 78ch; }
    .card__cmd { margin-top: var(--space-2); padding: var(--space-2) var(--space-3); overflow-x: auto; font-size: var(--fs-2); background: var(--code-bg); border: 1px solid var(--line); border-radius: calc(var(--btn-radius) / 1.5); }
    .card__cmd code::before { content: '$ '; color: var(--fg-subtle); }
    .card__actions { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-top: var(--space-3); }
    .card__actions .kbd { margin-left: 2px; }
  }
</style>
