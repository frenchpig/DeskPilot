/** Servidor simulado de lo que usa el shell: catálogo de proyectos, carpetas, GitHub, sesiones anteriores y rutas WSL. */
import { IpcError } from '../../lib/ipc/client.ts';
import { PROJECTS } from '../../mocks/fixtures.ts';
import type { MockHandler } from './boot.ts';

const HOME = '/home/wiwo';

/** Árbol de carpetas simulado (ruta canónica a nombres de subcarpetas). */
const TREE: Record<string, string[]> = {
  [HOME]: ['.config', 'Documentos', 'proyectos', 'vacio'],
  [`${HOME}/vacio`]: ['agent-team-claude', 'nuevo-proyecto', 'portal-wiwo', 'primeros-pueblos'],
  [`${HOME}/proyectos`]: ['demo', 'taller'],
  [`${HOME}/Documentos`]: [],
};

interface Project { name: string; path: string; last_used: number }

const NOW = 1_791_991_960;

function canonical(raw: string): string {
  const expanded = raw.startsWith('~') ? `${HOME}${raw.slice(1)}` : raw;
  if (!expanded.startsWith('/')) throw new IpcError('invalid_request', 'la ruta debe ser absoluta');
  if (expanded.split('/').includes('..')) throw new IpcError('invalid_request', 'la ruta no puede contener «..»');
  return expanded.replace(/\/+$/, '') || '/';
}

function exists(path: string): boolean {
  if (path === '/' || path in TREE) return true;
  const parent = path.slice(0, path.lastIndexOf('/')) || '/';
  return TREE[parent]?.includes(path.slice(path.lastIndexOf('/') + 1)) ?? false;
}

/** Referencia de GitHub a URL y nombre (`propietario/repositorio` o URL https). */
function repository(raw: string): { url: string; name: string } {
  const text = raw.trim();
  const short = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(text);
  const full = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(text);
  const m = short ?? full;
  if (!m) throw new IpcError('invalid_request', 'Referencia de GitHub inválida: usa propietario/repositorio o una URL de github.com');
  return { url: `https://github.com/${m[1]}/${m[2]}.git`, name: m[2] };
}

/** Estado del catálogo y de los clonados simulados. */
class State {
  revision = 1;
  projects: Project[] = new URLSearchParams(globalThis.location?.search ?? '').get('empty') === '1'
    ? []
    : PROJECTS.map((p, i) => ({ name: p.name, path: p.path, last_used: NOW - i * 3600 }));
  clones = new Map<string, { path: string; polls: number }>();
  jobs = 0;

  catalog(): { revision: string; projects: Project[] } {
    return { revision: `rev-${this.revision}`, projects: this.projects };
  }

  edit(revision: string, change: () => void): { revision: string; projects: Project[] } {
    if (revision !== `rev-${this.revision}`) throw new IpcError('conflict', 'el catálogo cambió; recarga los proyectos');
    change();
    this.revision += 1;
    return this.catalog();
  }
}

export function mockHandlers(): Record<string, MockHandler> {
  const state = new State();
  const previous = [
    { id: 'prev-1', label: 'Migrar el puente a NDJSON', provider: 'claude' },
    { id: 'prev-2', label: 'Revisar markdown_render', provider: 'cursor' },
    { id: 'prev-3', label: 'Probar el supervisor con cortes', provider: 'claude' },
  ];
  return {
    projects_get: () => state.catalog(),
    projects_add: (a) => state.edit(a.revision, () => {
      const path = canonical(String(a.path));
      if (!exists(path)) throw new IpcError('not_found', `no existe ${path}`);
      if (state.projects.some((p) => p.path === path)) throw new IpcError('conflict', `ya está registrada: ${path}`);
      state.projects.push({ name: String(a.name || '').trim() || path.slice(path.lastIndexOf('/') + 1), path, last_used: NOW });
    }),
    projects_rename: (a) => state.edit(a.revision, () => {
      const project = state.projects.find((p) => p.path === a.path);
      if (!project) throw new IpcError('not_found', 'proyecto desconocido');
      if (!String(a.name).trim()) throw new IpcError('invalid_request', 'el nombre no puede estar vacío');
      project.name = String(a.name).trim();
    }),
    projects_remove: (a) => state.edit(a.revision, () => {
      if (!state.projects.some((p) => p.path === a.path)) throw new IpcError('not_found', 'proyecto desconocido');
      state.projects = state.projects.filter((p) => p.path !== a.path);
    }),
    fs_dirs: (a) => {
      const path = canonical(a.path ?? '~/');
      if (!exists(path)) throw new IpcError('not_found', `carpeta no disponible: ${path}`);
      return { path, parent: path === '/' ? null : path.slice(0, path.lastIndexOf('/')) || '/', dirs: TREE[path] ?? [] };
    },
    github_repos: (a) => {
      const { url, name } = repository(String(a.repository));
      return { repository: { url, name, suggested_destination: `${HOME}/${name}` } };
    },
    github_clone: (a) => {
      repository(String(a.repository));
      const destination = canonical(String(a.destination));
      const job = `job-${++state.jobs}`;
      state.clones.set(job, { path: destination, polls: 0 });
      TREE[destination.slice(0, destination.lastIndexOf('/')) || '/']?.push(destination.slice(destination.lastIndexOf('/') + 1));
      return { job, ready: false };
    },
    github_clone_status: (a) => {
      const clone = state.clones.get(String(a.job));
      if (!clone) throw new IpcError('not_found', 'clonado desconocido');
      clone.polls += 1;
      if (clone.polls < 2) return { job: a.job, ready: false };
      state.clones.delete(String(a.job));
      return { job: a.job, ready: true, path: clone.path };
    },
    sessions_previous: () => previous,
    bridge_wslpath: (a) => {
      const path = String(a.path);
      const drive = /^([A-Za-z]):[\\/](.*)$/.exec(path);
      if (!drive) throw new IpcError('invalid_request', 'wslpath no pudo convertir la ruta');
      return { path: `/mnt/${drive[1].toLowerCase()}/${drive[2].replace(/\\/g, '/')}` };
    },
    session_command: async (args, ctx, next) => {
      const result = await next();
      if (args.command?.type !== 'create') return result;
      const list = (await ctx.base.call('sessions_list')) as { id: string }[];
      return { session: list.at(-1)?.id, revision: 0 };
    },
  };
}
