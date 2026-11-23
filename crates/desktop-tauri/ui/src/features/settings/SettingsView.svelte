<script lang="ts">
  import { onMount } from 'svelte';
  import ArrowsClockwise from 'phosphor-svelte/lib/ArrowsClockwise';
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import ShieldWarning from 'phosphor-svelte/lib/ShieldWarning';
  import WarningCircle from 'phosphor-svelte/lib/WarningCircle';
  import { rt, settings } from '../../lib/stores/index.ts';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import { groupBySection, searchFields } from './catalog.ts';
  import { ConfigEditor } from './config-editor.svelte.ts';
  import SettingRow from './SettingRow.svelte';
  import PermissionsScreen from './PermissionsScreen.svelte';
  import StartupScreen from './StartupScreen.svelte';
  import { INSTALL_SECTION, PERMISSIONS_SECTION, settingsUi } from './ui-state.svelte.ts';

  const INSTALL = INSTALL_SECTION;
  const PERMISSIONS = PERMISSIONS_SECTION;

  const editor = new ConfigEditor({
    onSaved: (field) => {
      if (field.section === 'keys') void settings.load(rt().ipc);
      if (field.id === 'ui.notify') settings.setNotify(field.value);
    },
  });

  let query = $state('');

  /** Sección abierta; la comparte el menú de comandos (`config.install` abre «Instalación»). */
  const current = $derived(settingsUi.section);
  const sections = $derived(groupBySection(editor.fields));
  const searching = $derived(query.trim() !== '');
  const found = $derived(searchFields(editor.fields, query));
  const visible = $derived(searching ? groupBySection(found) : sections.filter((s) => s.id === current));
  const conflict = $derived(editor.conflict);
  const conflictField = $derived(conflict ? editor.field(conflict.id) : undefined);

  /** Una sección con cambios sin guardar. */
  const dirtyIn = (id: string): number => editor.fields.filter((f) => f.section === id && editor.isDirty(f.id)).length;

  onMount(() => {
    void editor.load(rt().ipc).then(() => {
      if (current !== INSTALL && current !== PERMISSIONS && !sections.some((s) => s.id === current)) settingsUi.section = sections[0]?.id ?? INSTALL;
    });
  });

  const save = (id: string): Promise<unknown> => editor.save(rt().ipc, id);
  const reset = (id: string): Promise<unknown> => editor.reset(rt().ipc, id);
</script>

<div class="settings" data-view="ajustes">
  <header class="settings__head" data-role="viewhead">
    <div>
      <h2 class="settings__title">Ajustes</h2>
      {#if editor.path}<p class="settings__path" title={editor.path}>{editor.path}</p>{/if}
    </div>
    <div class="settings__tools">
      <label class="settings__search" data-role="search">
        <MagnifyingGlass size={14} aria-hidden="true" />
        <input class="field settings__input" type="search" bind:value={query} placeholder="Buscar un ajuste" aria-label="Buscar un ajuste" autocomplete="off" spellcheck="false" />
      </label>
      <button class="btn" type="button" disabled={editor.phase === 'loading'} onclick={() => void editor.load(rt().ipc)}><ArrowsClockwise size={14} aria-hidden="true" />Recargar</button>
    </div>
  </header>

  <div class="settings__body" data-role="viewbody">
    <nav class="menu" aria-label="Secciones de ajustes">
      <ul>
        {#each sections as section (section.id)}
          <li>
            <button class="menu__item hv" type="button" aria-current={!searching && current === section.id ? 'true' : undefined} onclick={() => { query = ''; settingsUi.section = section.id; }}>
              <span>{section.label}</span>
              {#if dirtyIn(section.id) > 0}<span class="menu__dirty" role="img" aria-label="{dirtyIn(section.id)} sin guardar"></span>{/if}
            </button>
          </li>
        {/each}
        <li class="menu__sep">
          <button class="menu__item hv" type="button" aria-current={!searching && current === PERMISSIONS ? 'true' : undefined} onclick={() => { query = ''; settingsUi.section = PERMISSIONS; }}>Permisos</button>
        </li>
        <li>
          <button class="menu__item hv" type="button" aria-current={!searching && current === INSTALL ? 'true' : undefined} onclick={() => { query = ''; settingsUi.section = INSTALL; }}>Instalación</button>
        </li>
      </ul>
    </nav>

    <div class="panel">
      <div class="panel__live" aria-live="polite">
        {#if editor.feedback}<p class="feedback" data-tone={editor.feedback.tone}>{editor.feedback.text}</p>{/if}
      </div>

      {#if conflict && conflictField}
        <div class="alert" data-tone="warn" role="alert">
          <WarningCircle size={18} aria-hidden="true" />
          <div class="alert__body">
            <p class="alert__title">El archivo cambió fuera de la app</p>
            <p><code>{conflictField.id}</code> ahora vale <code>{conflict.theirs || '(vacío)'}</code>.
              {#if conflict.mine === null}Querías restaurar su valor por defecto.{:else}Tu cambio era <code>{conflict.mine || '(vacío)'}</code>.{/if}
              No se guardó nada.</p>
            <div class="alert__row">
              <button class="btn btn--primary" type="button" onclick={() => void editor.keepMine(rt().ipc)}>{conflict.mine === null ? 'Restaurar de todos modos' : 'Guardar el mío'}</button>
              <button class="btn" type="button" onclick={() => editor.keepTheirs()}>Quedarme con el nuevo</button>
            </div>
          </div>
        </div>
      {/if}

      {#if editor.pending}
        <div class="alert" data-tone="danger" role="alertdialog" aria-labelledby="risk-title" aria-describedby="risk-text">
          <ShieldWarning size={18} aria-hidden="true" />
          <div class="alert__body">
            <p id="risk-title" class="alert__title">Este cambio quita protecciones</p>
            <p id="risk-text">{editor.pending.risk}.</p>
            <div class="alert__row">
              <button class="btn" type="button" onclick={() => editor.cancelPending()}>Cancelar</button>
              <button class="btn btn--danger" type="button" onclick={() => void editor.confirmPending(rt().ipc)}>Confirmar y guardar</button>
            </div>
          </div>
        </div>
      {/if}

      {#if !searching && current === INSTALL}
        <StartupScreen />
      {:else if !searching && current === PERMISSIONS}
        <PermissionsScreen />
      {:else if editor.phase === 'error'}
        <p class="state state--error" role="alert">No se pudieron leer los ajustes. {editor.loadError}</p>
      {:else if editor.phase !== 'ready'}
        <Skeleton lines={6} label="Cargando los ajustes" />
      {:else if visible.length === 0}
        <p class="state">{searching ? 'Ningún ajuste coincide con la búsqueda.' : 'No hay ajustes.'}</p>
      {:else}
        {#each visible as section (section.id)}
          <section class="group" aria-labelledby="sec-{section.id}">
            <h3 id="sec-{section.id}" class="group__title">{section.label}</h3>
            {#each section.fields as field (field.id)}
              <SettingRow {field} {editor} showSection={searching} onsave={save} onreset={reset} />
            {/each}
          </section>
        {/each}
      {/if}
    </div>
  </div>
</div>

<style>
  @layer components {
    .settings { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: var(--space-5); gap: var(--space-4); }
    .settings__head { display: flex; justify-content: space-between; align-items: flex-end; gap: var(--space-4); flex-wrap: wrap; }
    .settings__title { font-size: var(--fs-5); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .settings__path { max-width: 56ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); font-size: var(--fs-1); color: var(--fg-subtle); }
    .settings__tools { display: flex; gap: var(--space-2); align-items: center; }
    .settings__search { position: relative; display: block; width: 280px; }
    .settings__search :global(svg) { position: absolute; left: var(--space-3); top: 50%; translate: 0 -50%; color: var(--fg-subtle); pointer-events: none; }
    .settings__input { padding-left: calc(var(--space-3) + 22px); }
    .settings__body { flex: 1; min-height: 0; display: flex; gap: var(--space-5); }
    .menu { flex: none; width: 180px; overflow-y: auto; }
    .menu ul { display: grid; gap: 2px; }
    .menu__item { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); width: 100%; padding: 6px var(--space-3); text-align: left; font-size: var(--fs-2); font-weight: 600; border-radius: var(--btn-radius); }
    .menu__item[aria-current='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); box-shadow: inset 0 0 0 1px var(--accent); }
    .menu__sep { margin-top: var(--space-3); padding-top: var(--space-3); border-top: 1px solid var(--line); }
    .menu__dirty { width: 8px; height: 8px; flex: none; border-radius: var(--status-radius, 50%); background: var(--warn); }
    .panel { flex: 1; min-width: 0; min-height: 0; overflow-y: auto; display: grid; align-content: start; gap: var(--space-4); padding: 0 var(--space-3) var(--space-5); }
    .panel__live:empty { display: none; }
    .feedback { font-size: var(--fs-2); color: var(--ok); }
    .group { max-width: 880px; }
    .group__title { margin-bottom: var(--space-2); font-size: var(--fs-3); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .state { font-size: var(--fs-2); color: var(--fg-muted); }
    .state--error { color: var(--danger); }
    .alert { display: flex; gap: var(--space-3); max-width: 880px; padding: var(--space-3) var(--space-4); border: 1px solid currentColor; border-radius: var(--pane-radius); background: var(--surface-2); }
    .alert[data-tone='warn'] { color: var(--warn); }
    .alert[data-tone='danger'] { color: var(--danger); }
    .alert__body { display: grid; gap: var(--space-2); font-size: var(--fs-2); color: var(--fg); }
    .alert__title { font-size: var(--fs-3); font-weight: 600; color: inherit; }
    .alert__row { display: flex; gap: var(--space-2); flex-wrap: wrap; }
    code { padding: 0 4px; font-size: var(--fs-1); background: var(--surface-3); border-radius: var(--chip-radius); }
  }
</style>
