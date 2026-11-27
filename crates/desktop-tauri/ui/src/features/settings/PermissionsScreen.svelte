<script lang="ts">
  import Plus from 'phosphor-svelte/lib/Plus';
  import ShieldWarning from 'phosphor-svelte/lib/ShieldWarning';
  import X from 'phosphor-svelte/lib/X';
  import type { PermissionScope } from '../../lib/ipc/types.ts';
  import { rt, sessions } from '../../lib/stores/index.ts';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import { broadRuleWarning, composeRule, LIST_COPY, ruleError, scopeAgent, scopeLists, TOOL_HINTS, type RuleList } from './permissions.ts';
  import { PermissionsEditor } from './permissions.svelte.ts';

  const editor = new PermissionsEditor();
  const cwd = $derived(sessions.active?.cwd ?? null);

  let scopeId = $state('user');
  let list = $state<RuleList>('allow');
  let tool = $state('');
  let spec = $state('');
  /** Aviso de regla amplia ya visto: el segundo clic en «Añadir» la guarda. */
  let acknowledged = $state<string | null>(null);
  /** Regla cuya eliminación espera confirmación (`ámbito:lista:regla`). */
  let removing = $state<string | null>(null);
  let filter = $state('');

  const editable = $derived(editor.scopes.filter((s) => s.editable));
  const target = $derived(editable.find((s) => s.id === scopeId) ?? editable[0]);
  const lists = $derived(target ? scopeLists(target) : []);
  const rule = $derived(composeRule(tool, spec));
  const touched = $derived(tool.trim() !== '' || spec.trim() !== '');
  const invalid = $derived(touched ? ruleError(rule) : null);
  const broad = $derived(invalid ? null : broadRuleWarning(rule, list));
  const needle = $derived(filter.trim().toLowerCase());

  $effect(() => {
    void editor.load(rt().ipc, cwd);
  });

  $effect(() => {
    if (target && !lists.includes(list)) list = lists[0];
  });

  /** Reglas visibles de una lista según el filtro. */
  const shown = (scope: PermissionScope, name: RuleList): string[] =>
    needle ? scope[name].filter((r) => r.toLowerCase().includes(needle)) : scope[name];

  async function add(): Promise<void> {
    if (!target || invalid || !touched) return;
    if (broad && acknowledged !== rule) {
      acknowledged = rule;
      return;
    }
    if (await editor.add(rt().ipc, target, list, rule)) {
      tool = '';
      spec = '';
    }
    acknowledged = null;
  }

  async function remove(scope: PermissionScope, name: RuleList, value: string): Promise<void> {
    removing = null;
    await editor.remove(rt().ipc, scope, name, value);
  }
</script>

<section class="perms" data-view="permisos" aria-labelledby="perms-title">
  <header class="perms__head" data-role="viewhead">
    <h3 id="perms-title" class="perms__title">Permisos</h3>
    <p class="perms__lead">Qué puede hacer cada agente sin preguntarte. Gana <strong>Denegar</strong> sobre <strong>Preguntar</strong> y este sobre <strong>Permitir</strong>; lo local del proyecto pesa más que lo compartido y que lo del usuario. Los cambios valen para las sesiones nuevas o reanudadas.</p>
    <p class="perms__lead">Codex no usa listas de reglas: su política se ajusta con el modo de aprobación y el sandbox.</p>
  </header>

  <div class="perms__live" aria-live="polite">
    {#if editor.notice}<p class="note" data-tone={editor.notice.tone}>{editor.notice.text}</p>{/if}
  </div>

  {#if editor.phase === 'error'}
    <p class="note" data-tone="danger" role="alert">No se pudieron leer los permisos. {editor.loadError}</p>
  {:else if editor.phase !== 'ready'}
    <Skeleton lines={6} label="Cargando los permisos" />
  {:else}
    {#if target}
      <form class="confirm add" data-role="form" aria-labelledby="add-title" onsubmit={(e) => { e.preventDefault(); void add(); }}>
        <h4 id="add-title" class="confirm__title">Nueva regla</h4>
        <div class="add__grid">
          <label class="add__field" data-role="field">
            <span class="add__label" data-role="label">Dónde</span>
            <select class="field" bind:value={scopeId}>
              {#each editable as scope (scope.id)}<option value={scope.id}>{scope.label}</option>{/each}
            </select>
          </label>
          <fieldset class="add__field">
            <legend class="add__label add__legend">Qué hace</legend>
            <div class="add__lists">
              {#each lists as name (name)}
                <label class="add__list"><input type="radio" name="perm-list" value={name} bind:group={list} />{LIST_COPY[name].name}</label>
              {/each}
            </div>
          </fieldset>
          <label class="add__field add__field--tool">
            <span class="add__label">Herramienta</span>
            <input class="field" type="text" list="perm-tools" bind:value={tool} placeholder={scopeAgent(target) === 'cursor' ? 'Shell' : 'Bash'} autocomplete="off" spellcheck="false" aria-invalid={invalid ? 'true' : undefined} />
            <datalist id="perm-tools">{#each TOOL_HINTS[scopeAgent(target)] as hint (hint)}<option value={hint}></option>{/each}</datalist>
          </label>
          <label class="add__field">
            <span class="add__label">Alcance <span class="add__optional">(opcional)</span></span>
            <input class="field" type="text" bind:value={spec} placeholder="git diff:*  ·  ~/.claude/revisiones-merge/aprobada  ·  domain:example.com" autocomplete="off" spellcheck="false" aria-invalid={invalid ? 'true' : undefined} />
          </label>
        </div>
        <p class="hint">Sin alcance, la regla cubre toda la herramienta. En rutas, <code>~/</code> es tu carpeta personal, <code>//</code> una ruta absoluta y <code>**</code> cualquier subcarpeta.</p>
        {#if touched}
          <p class="add__preview">{LIST_COPY[list].name} <code>{rule}</code> en {target.label}: {LIST_COPY[list].effect}.</p>
        {/if}
        {#if invalid}<p class="note" data-tone="danger" role="alert">{invalid}</p>{/if}
        {#if broad}
          <p class="note add__broad" data-tone="warn" role="alert"><ShieldWarning size={16} aria-hidden="true" />{broad}{acknowledged === rule ? ' Pulsa otra vez para confirmarla.' : ''}</p>
        {/if}
        <div class="confirm__row">
          <button class="btn {broad && acknowledged === rule ? 'btn--danger' : 'btn--primary'}" type="submit" disabled={!touched || invalid !== null || editor.busy !== null}>
            <Plus size={14} aria-hidden="true" />{broad && acknowledged === rule ? 'Añadir de todos modos' : 'Añadir'}
          </button>
        </div>
      </form>
    {/if}

    <label class="perms__filter">
      <span class="sr-only">Filtrar reglas</span>
      <input class="field" type="search" bind:value={filter} placeholder="Filtrar reglas" autocomplete="off" spellcheck="false" />
    </label>

    {#if editor.projectError}
      <p class="note" data-tone="warn">No se muestran los permisos del proyecto: {editor.projectError}.</p>
    {:else if !cwd}
      <p class="hint">Abre una sesión para ver también los permisos de su proyecto.</p>
    {/if}

    {#each editor.scopes as scope (scope.id)}
      <section class="block" class:block--error={!scope.editable} aria-labelledby="scope-{scope.id}">
        <h4 id="scope-{scope.id}" class="block__title">{scope.label}</h4>
        <p class="scope__path" title={scope.path}><code>{scope.path}</code>
          {#if !scope.exists}<span class="chip" data-tone="info">Se crea al añadir</span>{/if}
          {#if scope.default_mode}<span class="chip">Modo por defecto: {scope.default_mode}</span>{/if}
        </p>
        {#if scope.error}
          <p class="note" data-tone="danger">{scope.error}. No se modifica un archivo que no se puede interpretar.</p>
        {:else}
          {#each scopeLists(scope) as name (name)}
            {@const rules = shown(scope, name)}
            <div class="rules">
              <p class="rules__head"><span class="rules__name" data-list={name}>{LIST_COPY[name].name}</span><span class="hint">{LIST_COPY[name].effect} · {scope[name].length}</span></p>
              {#if rules.length === 0}
                <p class="hint">{scope[name].length === 0 ? 'Sin reglas.' : 'Ninguna coincide con el filtro.'}</p>
              {:else}
                <ul class="rules__list">
                  {#each rules as value (value)}
                    {@const key = `${scope.id}:${name}:${value}`}
                    <li class="rule">
                      <code class="rule__text">{value}</code>
                      {#if removing === key}
                        <button class="btn btn--danger rule__btn" type="button" disabled={editor.busy !== null} onclick={() => void remove(scope, name, value)}>Quitar</button>
                        <button class="btn rule__btn" type="button" onclick={() => (removing = null)}>Cancelar</button>
                      {:else}
                        <button class="btn btn--icon rule__icon" type="button" aria-label="Quitar {value}" title="Quitar" disabled={editor.busy !== null} onclick={() => (removing = key)}><X size={14} aria-hidden="true" /></button>
                      {/if}
                    </li>
                  {/each}
                </ul>
              {/if}
            </div>
          {/each}
        {/if}
      </section>
    {/each}
  {/if}
</section>

<style>
  @layer components {
    .perms { display: grid; gap: var(--space-4); align-content: start; max-width: 880px; }
    .perms__head { display: grid; gap: 2px; }
    .perms__title { font-size: var(--fs-4); }
    .perms__lead { margin-top: 2px; font-size: var(--fs-2); color: var(--fg-muted); max-width: 72ch; }
    .perms__lead strong { color: var(--fg); }
    .perms__live:empty { display: none; }
    .perms__filter { display: block; width: 280px; }
    .note { font-size: var(--fs-2); color: var(--fg-muted); }
    .note[data-tone='ok'] { color: var(--ok); }
    .note[data-tone='warn'] { color: var(--warn); }
    .note[data-tone='danger'] { color: var(--danger); }
    .hint { font-size: var(--fs-1); color: var(--fg-muted); }
    .confirm { display: grid; gap: var(--space-2); padding: var(--space-4); border: 1px solid var(--line); border-radius: var(--pane-radius); background: var(--surface-2); }
    .confirm__title { font-size: var(--fs-3); }
    .confirm__row { display: flex; justify-content: flex-end; gap: var(--space-2); }
    .add__grid { display: grid; grid-template-columns: minmax(180px, 1fr) minmax(0, 2fr); gap: var(--space-3); align-items: end; }
    .add__field { display: grid; gap: var(--space-1); min-width: 0; border: 0; margin: 0; padding: 0; }
    .add__label { font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .add__optional { font-weight: 400; text-transform: none; }
    .add__legend { float: left; width: 100%; padding: 0; margin-bottom: var(--space-1); }
    .add__lists { clear: both; display: flex; flex-wrap: wrap; gap: var(--space-3); align-items: center; min-height: var(--control-h); }
    .add__list { display: inline-flex; align-items: center; gap: var(--space-1); font-size: var(--fs-2); }
    .add__preview { font-size: var(--fs-2); }
    .add__broad { display: flex; align-items: center; gap: var(--space-2); }
    .block { display: grid; gap: var(--space-3); padding: var(--space-3); border: 1px solid var(--line); border-radius: var(--pane-radius); background: var(--surface-1); }
    .block--error { border-color: var(--danger); }
    .block__title { font-size: var(--fs-2); color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .scope__path { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); min-width: 0; }
    .scope__path code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 60ch; }
    .rules { display: grid; gap: var(--space-1); }
    .rules__head { display: flex; align-items: baseline; gap: var(--space-2); }
    .rules__name { font-size: var(--fs-2); font-weight: 600; }
    .rules__name[data-list='allow'] { color: var(--ok); }
    .rules__name[data-list='ask'] { color: var(--warn); }
    .rules__name[data-list='deny'] { color: var(--danger); }
    .rules__list { display: grid; gap: 2px; }
    .rule { display: flex; align-items: center; gap: var(--space-2); min-height: 28px; padding: 0 var(--space-1); border-radius: var(--btn-radius); }
    .rule:hover { background: var(--surface-2); }
    .rule__text { flex: 1; min-width: 0; padding: 0; overflow-wrap: anywhere; font-size: var(--fs-2); background: none; }
    .rule__btn { flex: none; padding: 2px var(--space-2); }
    .rule__icon { flex: none; width: 24px; height: 24px; min-height: 0; opacity: 0.6; }
    .rule:hover .rule__icon, .rule__icon:focus-visible { opacity: 1; }
    code { padding: 0 4px; font-size: var(--fs-1); background: var(--surface-3); border-radius: var(--chip-radius); }
  }
</style>
