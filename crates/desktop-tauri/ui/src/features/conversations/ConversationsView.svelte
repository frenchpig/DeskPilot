<!-- Catálogo de conversaciones conservadas por DeskPilot. Usado por el shell; no importa ni borra historiales externos. -->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { connection, rt, sessions } from '../../lib/stores/index.ts';
  import { dialogs } from '../shell/dialogs.svelte.ts';
  import { navigate } from '../shell/registry.ts';
  import { endText } from '../shell/session-end.ts';
  import AgentMark from '../shell/AgentMark.svelte';
  import { agentLabel } from '../shell/agents.ts';
  import { toIpcError } from '../../lib/ipc/client.ts';
  let query = $state('');
  let filter = $state('all');
  let searching = $state(false);
  let matches = $state<string[] | null>(null);
  let error = $state<string | null>(null);
  let generation = 0;
  onDestroy(() => { generation++; });
  const rows = $derived(sessions.list.filter((s) =>
    (filter === 'all' || (s.status === 'ended') === (filter === 'closed')) &&
    (matches ? matches.includes(s.id) : `${s.label} ${s.project} ${s.cwd} ${s.agent}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))));

  function open(id: string): void { sessions.open(id); void navigate('chat'); }
  function changed(): void { generation++; matches = null; searching = false; error = null; }

  /** Busca en los historiales completos con concurrencia acotada; una respuesta vieja nunca reemplaza la búsqueda nueva. */
  async function searchContents(): Promise<void> {
    const text = query.trim();
    if (!text || searching) return;
    const mine = ++generation;
    searching = true; error = null;
    const ids = sessions.list.map((s) => s.id);
    const found: string[] = [];
    try {
      for (let i = 0; i < ids.length; i += 4) {
        const batch = await Promise.all(ids.slice(i, i + 4).map(async (session) => ({ session, page: await rt().ipc.call('session_search', { session, query: text }) })));
        if (mine !== generation) return;
        found.push(...batch.filter((r) => r.page.entries.length > 0).map((r) => r.session));
      }
      matches = found;
    } catch (e) { if (mine === generation) error = toIpcError(e).message; }
    finally { if (mine === generation) searching = false; }
  }
</script>

<section class="conversations" data-view="conv" aria-labelledby="conversations-title">
  <header data-role="viewhead"><h1 id="conversations-title">Conversaciones</h1><p>Consulta y retoma tus conversaciones de Claude, Codex y Cursor. Abrir una conversación cerrada no inicia al agente; enviar un mensaje o reiniciarla sí.</p></header>
  <form class="filters" data-role="form" onsubmit={(e) => { e.preventDefault(); void searchContents(); }}>
    <label>Buscar<input class="field" type="search" bind:value={query} oninput={changed} placeholder="Nombre, proyecto o proveedor" /></label>
    <label>Estado<select class="field" bind:value={filter}><option value="all">Todas</option><option value="active">Abiertas</option><option value="closed">Cerradas</option></select></label>
    <button class="btn" type="submit" disabled={searching || !query.trim() || !connection.online}>{searching ? 'Buscando…' : 'Buscar también en mensajes'}</button>
  </form>
  {#if error}<p role="alert">{error}</p>{/if}
  <p role="status">{rows.length} {rows.length === 1 ? 'conversación' : 'conversaciones'}{matches ? ' con coincidencias en su historial' : ''}.</p>
  <ul class="conversations__list">
    {#each rows as row (row.id)}
      <li>
        <button class="conversation" type="button" onclick={() => open(row.id)}><strong>{row.label}</strong><span class="conversation__meta"><span class="agent-badge" aria-hidden="true"><AgentMark agent={row.agent} /></span>{row.project} · {agentLabel(row.agent)} · {row.status === 'ended' ? 'Cerrada' : row.status === 'interrupted' ? endText('interrupted', row) : 'Abierta'}</span><small>{row.cwd}</small></button>
        <div class="conversation-actions"><button class="btn" type="button" disabled={!connection.online} onclick={() => dialogs.open('rename', { session: row.id })}>Renombrar</button><button class="btn" type="button" onclick={() => dialogs.open('close', { session: row.id })}>{row.status === 'ended' ? 'Eliminar…' : 'Cerrar…'}</button></div>
      </li>
    {:else}<li class="empty" data-role="empty">No hay conversaciones que coincidan. Las sesiones nuevas aparecerán aquí automáticamente.</li>{/each}
  </ul>
</section>

<style>
  @layer components {
    .conversations { padding: var(--space-5); overflow: auto; display: grid; align-content: start; gap: var(--space-4); min-width: 0; }
    header { display: grid; gap: var(--space-2); } header p { max-width: 70ch; color: var(--fg-muted); }
    .filters { display: flex; flex-wrap: wrap; align-items: end; gap: var(--space-3); }
    label { display: grid; gap: var(--space-1); } label:first-child { flex: 1; min-width: 12rem; }
    .conversations__list { display: grid; } li { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); border-bottom: 1px solid var(--line); padding-block: var(--space-3); }
    .conversation { display: grid; gap: var(--space-1); text-align: start; flex: 1; min-width: 12rem; overflow-wrap: anywhere; padding: var(--space-2); }
    .conversation__meta { display: inline-flex; align-items: center; gap: var(--space-2); }
    .conversation span, small, .empty { color: var(--fg-muted); } .conversation-actions { display: flex; gap: var(--space-2); }
  }
</style>
