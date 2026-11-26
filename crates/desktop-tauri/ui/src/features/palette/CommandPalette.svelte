<script lang="ts">
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import { collectCommands, collectLazyCommands, filterCommands, type Command } from '../../lib/keys/registry.ts';
  import { palette, settings } from '../../lib/stores/index.ts';
  import { runCommand } from '../../lib/stores/keyboard.ts';

  let dialog = $state<HTMLDialogElement>();
  let query = $state('');
  let active = $state(0);

  /** Se vuelve a reunir al abrir: hay comandos dinámicos (las macros guardadas) que cambian entre aperturas. */
  let commands = $state.raw<Command[]>([]);
  const results = $derived(filterCommands(commands, query));

  /**
   * Reúne los comandos y, cuando termina su carga, añade los diferidos (las macros): el catálogo no entra en el JS
   * inicial, así que llegan un instante después de abrir.
   */
  function refreshCommands(): void {
    const base = collectCommands();
    commands = base;
    void collectLazyCommands().then((extra) => {
      if (extra.length > 0) commands = [...base, ...extra];
    });
  }
  refreshCommands();

  $effect(() => {
    if (!dialog) return;
    if (palette.open && !dialog.open) {
      refreshCommands();
      query = '';
      active = 0;
      dialog.showModal();
    } else if (!palette.open && dialog.open) {
      dialog.close();
    }
  });

  $effect(() => {
    const id = results[active]?.id;
    if (id) document.getElementById(`cmd-${id}`)?.scrollIntoView({ block: 'nearest' });
  });

  function run(index: number): void {
    const cmd = results[index];
    if (!cmd) return;
    palette.open = false;
    runCommand(cmd);
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, results.length - 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); }
    else if (e.key === 'Home') { e.preventDefault(); active = 0; }
    else if (e.key === 'End') { e.preventDefault(); active = Math.max(results.length - 1, 0); }
    else if (e.key === 'Enter') { e.preventDefault(); run(active); }
  }
</script>

<dialog class="palette pop" data-dialog="palette" bind:this={dialog} aria-label="Paleta de comandos" onclose={() => (palette.open = false)} onclick={(e) => { if (e.target === dialog) palette.open = false; }}>
  <div class="palette__search">
    <MagnifyingGlass size={16} aria-hidden="true" />
    <input
      class="palette__input"
      type="text"
      role="combobox"
      aria-label="Buscar comando"
      aria-expanded="true"
      aria-controls="palette-list"
      aria-activedescendant={results[active] ? `cmd-${results[active].id}` : undefined}
      placeholder="Escribe un comando"
      autocomplete="off"
      spellcheck="false"
      bind:value={query}
      oninput={() => (active = 0)}
      {onkeydown}
    />
    <span class="kbd">Esc</span>
  </div>
  <ul class="palette__list" data-role="list" id="palette-list" role="listbox" aria-label="Comandos">
    {#each results as cmd, i (cmd.id)}
      <!-- El teclado lo gestiona el combobox (flechas y Enter); la opción solo atiende al puntero. -->
      <li
        id="cmd-{cmd.id}"
        class="cmd"
        role="option"
        tabindex="-1"
        aria-selected={i === active}
        data-active={i === active}
        onclick={() => run(i)}
        onkeydown={(e) => { if (e.key === 'Enter') run(i); }}
        onpointermove={() => { if (active !== i) active = i; }}
      >
        <span class="cmd__title">{cmd.title}</span>
        <span class="cmd__meta">
          {#if cmd.key}<span class="kbd">{settings.keymap.label(cmd.key)}</span>{/if}
          <span class="cmd__group">{cmd.group}</span>
        </span>
      </li>
    {:else}
      <li class="palette__empty" role="presentation">Sin resultados para esa búsqueda.</li>
    {/each}
  </ul>
</dialog>

<style>
  @layer components {
    .palette { position: fixed; top: 14vh; margin: 0 auto; width: min(600px, calc(100vw - 32px)); padding: 0; color: var(--fg); background: var(--popover-bg, var(--surface-2)); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); box-shadow: 0 30px 80px -20px rgba(0, 0, 0, 0.6); overflow: hidden; }
    .palette::backdrop { background: var(--scrim, rgba(0, 0, 0, 0.5)); }
    .palette__search { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-3) var(--space-4); border-bottom: 1px solid var(--line); color: var(--fg-muted); }
    .palette__search:focus-within { box-shadow: inset 0 -2px 0 var(--focus); }
    .palette__input { flex: 1; min-width: 0; background: transparent; border: 0; outline: none; color: var(--fg); font-size: var(--fs-4); }
    .palette__input::placeholder { color: var(--fg-subtle); opacity: 1; }
    .palette__list { max-height: 50vh; overflow-y: auto; padding: var(--space-2); }
    .cmd { display: flex; justify-content: space-between; align-items: center; gap: var(--space-3); cursor: pointer; padding: 8px var(--space-3); border-radius: var(--btn-radius); font-size: var(--fs-3); }
    .cmd[data-active='true'] { background: var(--sel-row-bg, var(--accent-soft)); color: var(--sel-row-fg, var(--fg)); }
    .cmd__meta { display: inline-flex; align-items: center; gap: var(--space-2); }
    .cmd__group { font-size: var(--fs-1); color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .cmd[data-active='true'] .cmd__group { color: inherit; }
    .palette__empty { padding: var(--space-4); text-align: center; color: var(--fg-muted); font-size: var(--fs-2); }
  }
</style>
