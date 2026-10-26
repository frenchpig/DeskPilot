<script lang="ts">
  import ShieldWarning from 'phosphor-svelte/lib/ShieldWarning';
  import type { Interaction } from '../../lib/types.ts';
  import { resolvePermission } from './actions.ts';
  import { cardKey } from './card-keys.ts';
  import { counts, hunks, lineDiff } from './diff.ts';
  import DenyReasonDialog from './DenyReasonDialog.svelte';
  import { permissionView, rulesFor } from './interactions.ts';

  interface Props { interaction: Interaction; pending: number }
  let { interaction, pending }: Props = $props();

  const DESCRIPTION_MAX = 300;
  const EDIT_CONTEXT = 2;

  let asking = $state(false);

  const view = $derived(permissionView(interaction));
  const sessionRules = $derived(rulesFor(view.suggestions, true));
  const savedRules = $derived(rulesFor(view.suggestions, false));
  const titleId = $derived(`perm-${interaction.id}`);
  const description = $derived(view.description.slice(0, DESCRIPTION_MAX));

  /** Qué mostrar según la herramienta: diff de una edición, comando de shell o los datos de entrada. */
  const body = $derived.by(() => {
    const input = view.input;
    const str = (k: string): string => (typeof input[k] === 'string' ? (input[k] as string) : '');
    if (['Edit', 'MultiEdit', 'Write'].includes(view.tool) && str('file_path')) {
      const pairs: [string, string][] =
        view.tool === 'Write' ? [['', str('content')]]
        : view.tool === 'MultiEdit' ? (Array.isArray(input.edits) ? (input.edits as Record<string, unknown>[]).map((e): [string, string] => [String(e.old_string ?? ''), String(e.new_string ?? '')]) : [])
        : [[str('old_string'), str('new_string')]];
      const diffs = pairs.map(([a, b]) => lineDiff(a, b));
      const total = diffs.reduce((acc, d) => ({ add: acc.add + counts(d).add, del: acc.del + counts(d).del }), { add: 0, del: 0 });
      return { kind: 'edit' as const, file: str('file_path'), add: total.add, del: total.del, hunks: diffs.map((d) => hunks(d, EDIT_CONTEXT)) };
    }
    if (view.tool === 'Bash') return { kind: 'command' as const, text: str('command') };
    const picked = ['file_path', 'path', 'url', 'pattern', 'query'].map(str).find((v) => v !== '');
    return { kind: 'text' as const, text: picked ?? JSON.stringify(input, null, 2) };
  });

  function choose(kind: 'allow' | 'session' | 'saved' | 'deny'): void {
    if (kind === 'allow') void resolvePermission(interaction, { kind: 'allow' });
    else if (kind === 'session') void resolvePermission(interaction, { kind: 'rules', rules: sessionRules });
    else if (kind === 'saved') void resolvePermission(interaction, { kind: 'rules', rules: savedRules });
    else void resolvePermission(interaction, { kind: 'deny' });
  }

  /** Y permite; S y A recuerdan las reglas propuestas; N deniega; D pide el motivo. */
  function onkeydown(e: KeyboardEvent): void {
    const key = cardKey(e);
    if (!key) return;
    const act =
      key === 'y' ? () => choose('allow')
      : key === 's' && sessionRules.length > 0 ? () => choose('session')
      : key === 'a' && savedRules.length > 0 ? () => choose('saved')
      : key === 'n' ? () => choose('deny')
      : key === 'd' ? () => { asking = true; }
      : null;
    if (!act) return;
    e.preventDefault();
    act();
  }
</script>

<svelte:window {onkeydown} />

<section class="card pop" role="group" aria-labelledby={titleId} data-kind="permission">
  <p class="sr-only" role="alert">El agente pide permiso para usar {view.tool}. Y permite, N deniega, D deniega con un motivo.</p>
  <header class="card__head">
    <ShieldWarning size={18} weight="fill" aria-hidden="true" />
    <h3 id={titleId} class="card__title">Permiso para usar <span class="card__tool">{view.tool}</span></h3>
    {#if pending > 1}<span class="chip" data-tone="warn">{pending - 1} más en espera</span>{/if}
  </header>
  {#if description}<p class="card__desc">{description}</p>{/if}
  <!-- Las regiones con desplazamiento reciben el foco para poder leerlas con el teclado. -->
  {#if body.kind === 'edit'}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="card__diff" tabindex="0" role="region" aria-label="Cambios propuestos en {body.file}">
      <p class="diff__file"><span class="diff__path">{body.file}</span><span class="diff__add num">+{body.add}</span><span class="diff__del num">−{body.del}</span></p>
      {#each body.hunks as group, gi (gi)}
        {#if gi > 0}<p class="diff__gap" aria-hidden="true">⋯</p>{/if}
        <pre class="diff__lines">{#each group as line, li (li)}{#if line}<span class="dl dl--{line.op}"><span class="dl__mark" aria-hidden="true">{line.op === 'add' ? '+' : line.op === 'del' ? '−' : ' '}</span>{line.text}</span>{:else}<span class="dl dl--gap" aria-hidden="true">  ⋯</span>{/if}{/each}</pre>
      {/each}
    </div>
  {:else if body.kind === 'command'}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <pre class="card__cmd" tabindex="0" aria-label="Comando"><code>{body.text}</code></pre>
  {:else}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <pre class="card__cmd card__cmd--plain" tabindex="0" aria-label="Datos de entrada"><code>{body.text}</code></pre>
  {/if}
  <div class="card__actions">
    <button class="btn btn--primary" type="button" onclick={() => choose('allow')}>Permitir <span class="kbd">Y</span></button>
    {#if sessionRules.length > 0}<button class="btn" type="button" onclick={() => choose('session')}>Permitir en esta sesión <span class="kbd">S</span></button>{/if}
    {#if savedRules.length > 0}<button class="btn" type="button" onclick={() => choose('saved')}>Permitir siempre aquí <span class="kbd">A</span></button>{/if}
    <button class="btn btn--danger" type="button" onclick={() => choose('deny')}>Denegar <span class="kbd">N</span></button>
    <button class="btn btn--danger" type="button" onclick={() => (asking = true)}>Denegar con motivo… <span class="kbd">D</span></button>
  </div>
</section>

{#if asking}
  <DenyReasonDialog tool={view.tool} onsubmit={(reason) => { asking = false; void resolvePermission(interaction, { kind: 'deny', reason }); }} oncancel={() => (asking = false)} />
{/if}

<style>
  @layer components {
    .card { margin: 0 var(--space-4) var(--space-3); padding: var(--space-3) var(--space-4); background: var(--surface-2); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); box-shadow: var(--pane-shadow); }
    .card__head { display: flex; align-items: center; gap: var(--space-2); color: var(--warn); }
    .card__title { flex: 1; font-size: var(--fs-3); color: var(--fg); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .card__tool { color: var(--accent-text); }
    .card__desc { margin-top: var(--space-2); color: var(--fg-muted); font-size: var(--fs-2); max-width: 78ch; }
    .card__cmd { margin-top: var(--space-2); padding: var(--space-2) var(--space-3); max-height: 30vh; overflow: auto; font-size: var(--fs-2); background: var(--code-bg); border: 1px solid var(--line); border-radius: calc(var(--btn-radius) / 1.5); white-space: pre-wrap; word-break: break-word; }
    .card__cmd code::before { content: '$ '; color: var(--fg-subtle); }
    .card__cmd--plain code::before { content: none; }
    .card__diff { margin-top: var(--space-2); max-height: 30vh; overflow: auto; background: var(--code-bg); border: 1px solid var(--line); border-radius: calc(var(--btn-radius) / 1.5); }
    .diff__file { display: flex; gap: var(--space-3); padding: var(--space-1) var(--space-3); font-size: var(--fs-1); border-bottom: 1px solid var(--line); position: sticky; top: 0; background: var(--code-bg); }
    .diff__path { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); }
    .diff__add { color: var(--ok); }
    .diff__del { color: var(--danger); }
    .diff__gap { padding: 0 var(--space-3); color: var(--fg-subtle); }
    .diff__lines { margin: 0; padding: var(--space-1) 0; font-size: var(--fs-1); line-height: 1.5; white-space: pre; }
    .dl { display: block; padding: 0 var(--space-3); }
    .dl__mark { display: inline-block; width: 1.5ch; user-select: none; }
    .dl--add { color: var(--ok); background: color-mix(in srgb, var(--ok), transparent 90%); }
    .dl--del { color: var(--danger); background: color-mix(in srgb, var(--danger), transparent 90%); }
    .dl--gap { color: var(--fg-subtle); }
    .card__actions { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-top: var(--space-3); }
    .card__actions .kbd { margin-left: 2px; }
  }
</style>
