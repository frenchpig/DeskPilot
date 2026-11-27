<script lang="ts">
  import Stop from 'phosphor-svelte/lib/Stop';
  import TerminalWindow from 'phosphor-svelte/lib/TerminalWindow';
  import X from 'phosphor-svelte/lib/X';
  import { tick } from 'svelte';
  import { runStatus, terminal } from './terminal.svelte.ts';

  interface Props { session: string; cwd: string }
  let { session, cwd }: Props = $props();

  let input = $state<HTMLInputElement>();
  let log = $state<HTMLDivElement>();
  const runs = $derived(terminal.runs(session));
  const busy = $derived(terminal.running !== null);

  $effect(() => {
    void runs.length;
    void terminal.running;
    void tick().then(() => {
      if (log) log.scrollTop = log.scrollHeight;
    });
  });

  $effect(() => {
    if (terminal.open) void tick().then(() => input?.focus());
  });

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!busy) void terminal.run(session, cwd);
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      terminal.recall(session, e.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (busy) void terminal.cancel();
      else terminal.open = false;
    }
  }
</script>

<section class="term" data-role="dock-term" data-busy={busy} aria-label="Terminal">
  <header class="term__head" data-role="term-bar">
    <TerminalWindow size={14} weight="bold" aria-hidden="true" />
    <h3 class="term__title">Terminal</h3>
    <code class="term__cwd" title={cwd}>{cwd}</code>
    <span class="term__hint"><span class="kbd">Enter</span> ejecuta · <span class="kbd">Esc</span> cierra</span>
    {#if busy}
      <button class="btn btn--danger" type="button" onclick={() => void terminal.cancel()}>
        <Stop size={12} weight="fill" aria-hidden="true" />Cancelar
      </button>
    {/if}
    <button class="btn btn--icon" type="button" aria-label="Cerrar la terminal" onclick={() => (terminal.open = false)}>
      <X size={14} aria-hidden="true" />
    </button>
  </header>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="term__body" data-role="term-body">
  <div class="term__log" data-role="term-log" bind:this={log} tabindex="0" role="log" aria-live="polite" aria-relevant="additions">
    {#if runs.length === 0 && !busy}
      <p class="term__empty">Los comandos corren en esta carpeta, con tus permisos, no con los del agente.</p>
    {/if}
    {#each runs as run (run.id)}
      {@const status = runStatus(run)}
      <article class="term__run" data-tone={status.tone}>
        <p class="term__cmd"><span class="term__prompt" aria-hidden="true">$</span> {run.command}<span class="term__code" data-tone={status.tone}>{status.label}</span></p>
        {#if run.stdout}<pre class="term__out">{run.stdout}</pre>{/if}
        {#if run.stderr}<pre class="term__out term__out--err">{run.stderr}</pre>{/if}
        {#if run.truncated}<p class="term__note">Salida recortada.</p>{/if}
      </article>
    {/each}
    {#if busy}<p class="term__run term__run--live" role="status"><span class="term__prompt" aria-hidden="true">$</span> ejecutando…</p>{/if}
  </div>
  <form class="term__form" onsubmit={(e) => { e.preventDefault(); if (!busy) void terminal.run(session, cwd); }}>
    <label class="sr-only" for="term-input">Comando de la shell</label>
    <span class="term__prompt" aria-hidden="true">$</span>
    <input
      id="term-input"
      class="term__input"
      data-role="term-input"
      type="text"
      spellcheck="false"
      autocomplete="off"
      autocapitalize="off"
      placeholder="comando · no pasa por el agente"
      bind:this={input}
      bind:value={terminal.draft}
      {onkeydown}
      onfocus={() => (terminal.focused = true)}
      onblur={() => (terminal.focused = false)}
    />
    <button class="btn btn--primary" type="submit" disabled={busy || terminal.draft.trim() === ''}>Ejecutar</button>
  </form>
  </div>
</section>

<style>
  @layer components {
    .term { flex: 0 1 auto; display: grid; grid-template-rows: auto minmax(6rem, 22vh) auto; min-height: 0; max-height: min(40vh, 360px); border-top: 1px solid var(--line); background: var(--code-bg, var(--surface-2)); }
    .term__head { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-1) var(--space-4); border-bottom: 1px solid var(--line); min-height: 36px; color: var(--fg-muted); }
    .term__title { font-size: var(--fs-1); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); color: var(--fg); }
    .term__cwd { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-1); color: var(--fg-subtle); }
    .term__hint { font-size: var(--fs-1); color: var(--fg-subtle); display: none; }
    @media (min-width: 720px) { .term__hint { display: inline-flex; align-items: center; gap: 4px; } }
    .term__body { display: contents; }
    .term__log { min-height: 0; overflow: auto; padding: var(--space-2) var(--space-4); font-family: var(--font-mono); font-size: var(--fs-2); line-height: 1.45; }
    .term__empty { color: var(--fg-muted); font-family: var(--font-ui, inherit); font-size: var(--fs-2); }
    .term__run { margin-bottom: var(--space-2); }
    .term__run--live { color: var(--fg-muted); }
    .term__cmd { display: flex; gap: var(--space-2); align-items: baseline; color: var(--fg); word-break: break-word; }
    .term__prompt { flex: none; color: var(--accent-text); }
    .term__code { margin-left: auto; font-size: var(--fs-1); color: var(--fg-subtle); }
    .term__code[data-tone='ok'] { color: var(--ok); }
    .term__code[data-tone='warn'] { color: var(--warn); }
    .term__code[data-tone='danger'] { color: var(--danger); }
    .term__out { margin: 2px 0 0; white-space: pre-wrap; word-break: break-word; color: var(--fg); }
    .term__out--err { color: var(--danger); }
    .term__note { font-size: var(--fs-1); color: var(--fg-subtle); font-family: var(--font-ui, inherit); }
    .term__form { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2) var(--space-4) var(--space-3); border-top: 1px solid var(--line); background: var(--field-bg); }
    .term__input { flex: 1; min-width: 0; background: transparent; border: 0; outline: none; font-family: var(--font-mono); font-size: var(--fs-2); }
    .term__form:focus-within { outline: 2px solid var(--focus); outline-offset: -2px; }
  }
</style>
