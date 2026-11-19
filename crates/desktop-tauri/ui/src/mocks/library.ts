import type { LibraryEntry, MissionBoard } from '../lib/ipc/types.ts';

/** Archivo de la maqueta con el frontmatter que lista la biblioteca (`title`, `description`, `order`) y su carpeta. */
interface MockFile {
  title: string;
  modified: number;
  body: string;
  description?: string;
  order?: number;
  group?: string;
  /** Origen de un plan (`claude` o `cursor`). */
  source?: string;
}

/** Contenido de la biblioteca de la maqueta: documentos (F1) y planes (F8). */
export const DOC_FILES: Record<string, MockFile> = {
  'docs/index.md': {
    title: 'Índice',
    modified: 1_791_900_000,
    description: 'Cómo se organiza esta guía',
    order: 1,
    body: `# DeskPilot

Orquesta agentes **Claude**, **Codex** y **Cursor** desde una sola interfaz. Esta página resume cómo se organiza la documentación.

## Primeros pasos

1. Arranca el servicio con \`agent-team-claude service\`.
2. Abre una sesión con F2 y elige el proyecto.
3. Usa la paleta con Ctrl+K para cualquier comando.

## Contenido

- [Arquitectura](docs/arquitectura.md): cómo hablan la TUI y el escritorio con el servicio.
- [Atajos](docs/atajos.md): la tabla completa de teclas.
- [Misiones](docs/misiones.md): coordinación entre pestañas.`,
  },
  'docs/arquitectura.md': {
    title: 'Arquitectura',
    modified: 1_791_950_000,
    description: 'Servicio, puente y escritorio',
    order: 2,
    body: `# Arquitectura

El servicio local atiende **una petición por conexión** con JSON por líneas. El escritorio no sondea: espera con \`sessions_watch\` y recibe solo diferencias.

## Flujo de una sesión

\`\`\`rust
// El supervisor reintenta solo los comandos de sesión, siempre con el mismo request_id.
const BACKOFF_MS: [u64; 5] = [250, 500, 1_000, 2_500, 5_000];
\`\`\`

## Métodos del servicio

| Método | Uso | Espera |
|:--|:--|--:|
| \`sessions_watch\` | cambios de sesiones | hasta 25 s |
| \`sessions_snapshot\` | historial y paneles | inmediata |
| \`usage_get\` | ventanas de uso | inmediata |

> El servicio nunca se reinicia desde el escritorio: si hay misiones activas se perdería su estado.

### Seguridad

- Sin red: el puente solo habla por \`wsl.exe\`.
- Lista de rechazo para \`stop\`, \`service\` y \`run\`.
- Archivos de más de 1 MiB se rechazan.`,
  },
  'docs/atajos.md': {
    title: 'Atajos',
    modified: 1_791_960_000,
    description: 'La tabla completa de teclas',
    order: 3,
    body: `# Atajos

Los atajos se leen de la sección \`[keys]\` del config y evitan los de Zellij.

| Acción | Atajo |
|:--|:--|
| Nueva sesión | F2 |
| Cerrar pestaña | Ctrl+W |
| Paleta de comandos | Ctrl+K |
| Documentación | F1 |

Puedes ir a una pestaña con **Alt+1..9**.`,
  },
  'docs/misiones/flujo.md': {
    title: 'Flujo de una misión',
    modified: 1_791_930_000,
    group: 'misiones',
    order: 1,
    description: 'Cómo avanza una misión del plan a la entrega',
    body: `# Flujo de una misión

Una misión pasa por **planificación**, **aprobación**, **ejecución** y **revisión**.

## Aprobación

El coordinador propone el plan y tú lo apruebas con su huella.`,
  },
};

/** Bloque de código de más de 20 KB: ejercita el resaltado en Worker. */
const BIG_CODE = Array.from({ length: 700 }, (_, i) => `fn paso_${i}(entrada: u64) -> u64 { entrada.wrapping_mul(${i + 3}) + ${i} } // etapa ${i}`).join('\n');
DOC_FILES['docs/ejemplo-grande.md'] = {
  title: 'Ejemplo grande',
  modified: 1_791_940_000,
  body: `# Ejemplo grande\n\nUn bloque de más de 20 KB para probar el resaltado fuera del hilo principal.\n\n\`\`\`rust\n${BIG_CODE}\n\`\`\`\n`,
};
DOC_FILES['graphify-out/GRAPH_REPORT.md'] = {
  title: 'Reporte del grafo',
  modified: 1_791_930_000,
  group: 'graphify-out',
  body: `# Graph Report - .  (2026-11-18)\n\n## Corpus Check\n- 412 archivos · ~380.000 palabras\n\n## Summary\n- 6.120 nodos · 14.300 aristas · 48 comunidades detectadas\n\n## God Nodes\n1. \`SharedSessions\` - 212 aristas\n2. \`Core\` - 160 aristas\n`,
};

export const PLAN_FILES: Record<string, MockFile> = {
  'plans/transporte-y-supervisor.md': {
    title: 'Transporte y supervisor',
    modified: 1_791_980_000,
    source: 'cursor',
    body: `# Plan: transporte y supervisor

## Objetivo

Que el escritorio hable con el servicio sin reiniciarlo y se recupere de cortes.

## Pasos

- [x] Trait \`Transport\` y tipos de error
- [x] \`UnixTransport\` para Linux
- [ ] Supervisor con backoff y \`request_id\`
- [ ] \`WslStdioTransport\` para Windows
- [ ] Prueba con puente falso y cortes

## Riesgos

1. Latencia de \`wsl.exe\` al arrancar.
2. Servicio antiguo sin \`snapshot_delta_v1\`.`,
  },
  'plans/biblioteca-y-ajustes.md': {
    title: 'Biblioteca y ajustes',
    modified: 1_791_960_000,
    source: 'claude',
    body: `# Plan: biblioteca y ajustes

## Objetivo

Planes, documentación, ajustes del servicio y apariencia dentro del escritorio.

## Pasos

- [x] Lista de documentos por frontmatter
- [ ] Visor de planes con \`LoadPlan\` e \`ImplementPlan\`
- [ ] Ajustes con control de revisión`,
  },
};

const entries = (files: Record<string, MockFile>): LibraryEntry[] =>
  Object.entries(files).map(([path, f]) => ({
    path,
    title: f.title,
    modified: f.modified,
    ...(f.source ? { source: f.source } : {}),
    ...(f.group ? { group: f.group } : {}),
    ...(f.description ? { description: f.description } : {}),
    ...(f.order === undefined ? {} : { order: f.order }),
  }));

export const DOC_ENTRIES: LibraryEntry[] = entries(DOC_FILES);
export const PLAN_ENTRIES: LibraryEntry[] = entries(PLAN_FILES);

export const MISSION_BOARD: MissionBoard = {
  revision: 7,
  activity: 3,
  missions: [
    { id: 'm1', title: 'Escritorio Tauri', state: 'executing', updated_at: 1_791_990_000 },
    { id: 'm2', title: 'Servicio ampliado', state: 'done', updated_at: 1_791_800_000 },
  ],
};
