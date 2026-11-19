import type {
  ChatEntry, Interaction, MockSnapshot, PermissionPayload, ProjectNode, QuestionPayload, SessionSummary, ToolKind,
} from '../lib/types.ts';
import { asJson } from '../lib/types.ts';

type ChatItem = ChatEntry['item'];

const CAPS = { compact: true, permissions: true, questions: true, images: true, model_selection: true, collaboration_mode: true, accepts_while_busy: true };

/** "Ahora" fijo de la maqueta (epoch en segundos) para que los reinicios de ventana sean deterministas. */
export const MOCK_NOW = 1_791_991_960;

/**
 * Sesión de la maqueta.
 *
 * @param end cómo terminó o si está en silencio: `end_reason`, `end_detail` y `silent_since` (epoch en ms).
 */
function session(
  id: string, label: string, project: string, agent: SessionSummary['agent'], status: SessionSummary['status'],
  end: Partial<Pick<SessionSummary, 'end_reason' | 'end_detail' | 'silent_since'>> = {},
): SessionSummary {
  return {
    id, label, project, cwd: `/home/wiwo/vacio/${project}`, agent, status, active_agents: 0, revision: 12, capabilities: CAPS,
    end_reason: null, end_detail: null, silent_since: null, ...end,
  };
}

/** Uso por agente para la vista de uso. Cursor no tiene fuente de ventanas en el CLI. */
export const AGENT_USAGE: {
  id: string;
  name: string;
  five_hour?: { utilization: number; resets_at: number };
  seven_day?: { utilization: number; resets_at: number };
  context?: { used: number; window: number };
}[] = [
  {
    id: 'claude',
    name: 'Claude',
    five_hour: { utilization: 0.472, resets_at: MOCK_NOW + 8_040 },
    seven_day: { utilization: 0.813, resets_at: MOCK_NOW + 408_040 },
    context: { used: 138_240, window: 200_000 },
  },
  {
    id: 'codex',
    name: 'Codex',
    five_hour: { utilization: 0.231, resets_at: MOCK_NOW + 12_600 },
    seven_day: { utilization: 0.964, resets_at: MOCK_NOW + 95_400 },
    context: { used: 61_330, window: 258_400 },
  },
  { id: 'cursor', name: 'Cursor', context: { used: 22_870, window: 200_000 } },
];

/** Árbol de proyectos y sesiones de la maqueta. */
export const PROJECTS: ProjectNode[] = [
  {
    name: 'agent-team-claude',
    path: '/home/wiwo/vacio/agent-team-claude',
    sessions: [
      session('s1', 'escritorio tauri', 'agent-team-claude', 'claude', 'busy'),
      session('s2', 'puente stdio', 'agent-team-claude', 'codex', 'waiting'),
      session('s3', 'revisión del servicio', 'agent-team-claude', 'cursor', 'idle'),
    ],
  },
  {
    name: 'primeros-pueblos',
    path: '/home/wiwo/vacio/primeros-pueblos',
    sessions: [
      session('s4', 'bloque de directorio', 'primeros-pueblos', 'claude', 'idle'),
      session('s5', 'migración de medios', 'primeros-pueblos', 'codex', 'ended'),
    ],
  },
  {
    name: 'portal-wiwo',
    path: '/home/wiwo/vacio/portal-wiwo',
    sessions: [
      session('s6', 'formulario de contacto', 'portal-wiwo', 'cursor', 'interrupted', { end_reason: 'agent_crash', end_detail: 'código 1: el proceso del agente terminó sin cerrar el turno' }),
      session('s7', 'migración de estilos', 'portal-wiwo', 'claude', 'interrupted', { end_reason: 'service_shutdown' }),
      session('s8', 'pruebas de carga', 'portal-wiwo', 'codex', 'busy', { silent_since: (MOCK_NOW - 420) * 1000 }),
    ],
  },
];

const tool = (id: string, name: string, label: string, kind: ToolKind, status: 'Running' | 'Done' | 'Failed', detail = ''): ChatItem =>
  ({ Tool: { id, name, label, kind, status, detail } });

/** Razonamiento persistido; el cast sale al regenerar `ipc/gen` con `ChatItem::Thinking`. */
const thinking = (text: string): ChatItem => ({ Thinking: text }) as unknown as ChatItem;

const ASSISTANT_TABLE = `Leí el protocolo y esto es lo que la interfaz necesita del servicio:

| Método | Hoy | Hace falta |
|:--|:--|--:|
| \`sessions_watch\` | responde al instante | espera de 25 s |
| \`sessions_snapshot\` | snapshot completo | delta por \`after_sequence\` |
| \`plans_list\` | solo en disco | método nuevo |
| \`usage_get\` | solo en disco | método nuevo |

El cambio más urgente es la **espera larga**: sin ella la app sondea cada 250 ms y la CPU en reposo no baja del 1 %.`;

const ASSISTANT_CODE = `Dejé el esqueleto del transporte. El trait queda así:

\`\`\`rust
/// Canal bidireccional hacia el servicio, sin importar si es un socket o \`wsl.exe\`.
#[async_trait]
pub trait Transport: Send + Sync {
    async fn request(&self, method: &str, params: Value) -> Result<Value, TransportError>;
    fn close(&self);
}

// El supervisor reintenta con backoff de 250 ms a 5 s
const BACKOFF_MS: [u64; 5] = [250, 500, 1_000, 2_500, 5_000];
\`\`\`

Solo \`session_command\` se reintenta, siempre con el mismo \`request_id\`, porque el servicio deduplica por él.`;

const TEMPLATES: ((n: number) => ChatItem)[] = [
  (n) => ({ User: `Revisa el módulo ${n} y dime si el reintento es idempotente.` }),
  (n) => tool(`t${n}a`, 'Grep', `rg "request_id" src/ (${n % 9 + 3} coincidencias)`, 'Search', 'Done'),
  (n) => tool(`t${n}b`, 'Read', `src/service.rs:${200 + n}-${260 + n}`, 'Search', 'Done'),
  (n) => ({ Assistant: `El reintento es idempotente: el servicio guarda el \`request_id\` durante la sesión y devuelve la respuesta anterior sin volver a ejecutar la orden. Lo comprobé en la línea ${200 + n}.` }),
  (n) => ({ Note: `Contexto compactado (${40 + (n % 20)} mensajes).` }),
];

/**
 * Historial sintético anterior a los mensajes escritos a mano.
 *
 * @param count número de entradas.
 * @param firstSequence secuencia de la primera entrada.
 * @returns entradas con secuencias consecutivas.
 */
export function makeHistory(count: number, firstSequence = 1): ChatEntry[] {
  return Array.from({ length: count }, (_, i) => ({
    sequence: firstSequence + i,
    item: TEMPLATES[i % TEMPLATES.length](i),
  }));
}

const HAND_WRITTEN: ChatItem[] = [
  { User: 'Necesito que el escritorio nuevo hable con el servicio sin reiniciarlo. ¿Cuál es el camino más corto?' },
  tool('h1', 'Grep', 'rg "sessions_watch" src/ crates/ (6 coincidencias)', 'Search', 'Done'),
  tool('h2', 'Read', 'src/shared_sessions.rs:244-251', 'Search', 'Done'),
  { Assistant: ASSISTANT_TABLE },
  { User: 'Perfecto. Empieza por el transporte y deja los tipos de Rust listos.' },
  tool('h3', 'Edit', 'crates/desktop-tauri/src-tauri/src/transport/mod.rs', 'Edit', 'Done'),
  tool('h4', 'Bash', 'cargo check -p desktop-tauri', 'Shell', 'Failed', 'error[E0433]: failed to resolve: use of undeclared crate or module `async_trait`\n  --> src/transport/mod.rs:3:3'),
  { Error: 'La compilación falló: falta la dependencia async-trait. Agrégala a Cargo.toml del crate.' },
  tool('h5', 'Edit', 'crates/desktop-tauri/src-tauri/Cargo.toml', 'Edit', 'Done'),
  tool('h6', 'Bash', 'cargo check -p desktop-tauri', 'Shell', 'Done'),
  { Assistant: ASSISTANT_CODE },
  thinking('El supervisor debe reintentar solo session_command, porque es la única orden que el servicio deduplica por request_id.\nSi reintentara lecturas largas sin tope, un servicio caído acumularía peticiones.\nConviene fijar el tope de cinco intentos y probar los tres cortes antes de tocar el transporte de Windows.'),
  tool('h10', 'Skill', 'commit · fase 1: transporte y supervisor', 'Other', 'Done'),
  tool('h11', 'AskUserQuestion', '¿Qué política de reintento usa el supervisor? (+1)', 'Other', 'Done'),
  tool('h12', 'mcp__context7__resolve-library-id', 'context7 · resolve-library-id tauri', 'Other', 'Done'),
  tool('h13', 'Bash', 'cargo test -p desktop-tauri supervisor -- --nocapture', 'Shell', 'Done'),
  tool('h14', 'Edit', 'crates/desktop-tauri/src-tauri/src/transport/supervisor.rs', 'Edit', 'Done'),
  tool('h15', 'TodoWrite', '3 tareas, en curso: Supervisor con backoff', 'Other', 'Done'),
  { Assistant: 'Listo el supervisor: reintenta `session_command` con el mismo `request_id` y las pruebas de corte pasan.' },
  tool('h7', 'Agent', 'Revisar la lista de rechazo del puente (stop, service, run)', 'Spawn', 'Done'),
  tool('h8', 'WebFetch', 'v2.tauri.app/reference/config', 'Web', 'Done'),
  { Note: 'Rama feat/desktop-tauri, 3 commits por delante de master.' },
  { User: 'Ahora prepara la prueba del supervisor con cortes a mitad de respuesta.' },
  tool('h9', 'Bash', 'cargo test -p desktop-tauri supervisor', 'Shell', 'Running'),
];

const PERMISSION: Interaction = {
  id: 'i1',
  revision: 3,
  kind: 'permission',
  payload: asJson({
    request_id: 'req-7f3a',
    tool: 'Bash',
    input: { command: 'cargo test -p desktop-tauri supervisor -- --nocapture', description: 'Ejecuta las pruebas del supervisor con cortes simulados' },
    suggestions: [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'cargo test:*' }] }],
    description: 'Claude quiere ejecutar las pruebas del supervisor. Escribe en target/ y abre un socket local.',
  } satisfies PermissionPayload),
};

const QUESTION: Interaction = {
  id: 'i2',
  revision: 3,
  kind: 'question',
  payload: asJson({
    questions: [
      {
        header: 'Backoff',
        question: '¿Qué política de reintento usa el supervisor del transporte?',
        multiSelect: false,
        options: [
          { label: 'Exponencial 250 ms a 5 s', description: 'Duplica la espera en cada fallo y se detiene en el tope.' },
          { label: 'Fija de 1 s', description: 'Más simple, pero satura el servicio si cae por mucho tiempo.' },
          { label: 'Con jitter', description: 'Exponencial más variación aleatoria para evitar sincronía entre clientes.' },
        ],
      },
      {
        header: 'Alcance',
        question: '¿Qué comandos reintenta automáticamente?',
        multiSelect: true,
        options: [
          { label: 'session_command', description: 'Con el mismo request_id; el servicio deduplica.' },
          { label: 'sessions_watch', description: 'Es una lectura y se puede repetir sin efectos.' },
          { label: 'bridge_put_file', description: 'Sube por trozos; reintentar duplicaría datos.' },
        ],
      },
    ],
  } satisfies QuestionPayload),
};

/** Texto que el stream simulado emite despacio, con un bloque cerrado y una tabla. */
export const STREAM_SCRIPT = `Voy a cubrir tres casos de corte en el supervisor:

1. **Corte antes de enviar**: la petición se reintenta tal cual.
2. **Corte a mitad de respuesta**: se descarta el trozo parcial y se repite con el mismo \`request_id\`.
3. **Corte con el servicio caído**: el supervisor espera el backoff y reabre el puente.

\`\`\`rust
#[tokio::test]
async fn corte_a_mitad_de_respuesta_reintenta_con_el_mismo_id() {
    let (bridge, seen) = FakeBridge::cutting_after(12);
    let supervisor = Supervisor::new(bridge, BACKOFF_MS);
    let reply = supervisor.session_command("s1", "hola").await.unwrap();
    assert_eq!(seen.request_ids().len(), 2);
    assert_eq!(seen.request_ids()[0], seen.request_ids()[1]);
    assert!(reply.ok);
}
\`\`\`

| Caso | Intentos | Espera total |
|:--|--:|--:|
| Antes de enviar | 2 | 250 ms |
| A mitad de respuesta | 2 | 250 ms |
| Servicio caído | 5 | 4,5 s |

Los tres comparten el mismo contador de intentos, así que el tope de cinco se respeta en cualquier combinación. Si te parece bien, sigo con la prueba de integración contra el servicio real en Linux.`;

const SWARM_KINDS = ['Explore', 'Review', 'Test', 'Plan'] as const;
const SWARM_NAMES = ['buscar usos', 'revisar errores', 'probar cortes', 'trazar plan', 'leer logs', 'medir latencia'] as const;

/**
 * Cómo va el subagente `i` de una ronda simulada: cada sexto termina bien (desde el tercero) y cada sexto falla (desde el quinto).
 *
 * @param i posición del subagente en la ronda.
 * @returns `null` si trabaja, `completed` o `failed`.
 */
function swarmDone(i: number): string | null {
  if (i % 6 === 2) return 'completed';
  return i % 6 === 4 ? 'failed' : null;
}

/**
 * Ronda simulada de `n` subagentes en el formato de `panel_data` (`panels.agents`), mezclando los que trabajan, los que
 * terminan y los que fallan.
 *
 * @param n cuántos subagentes (0 = ninguno).
 */
export function swarmAgents(n: number): Record<string, unknown>[] {
  return Array.from({ length: n }, (_, i) => {
    const kind = SWARM_KINDS[i % SWARM_KINDS.length];
    const done = swarmDone(i);
    return {
      id: `sw${i}`, label: `${SWARM_NAMES[i % SWARM_NAMES.length]} ${i + 1}`, kind, done, tools: 2 + i, tokens: 3_000 + i * 700,
      summary: done === 'failed' ? 'cargo test: 2 pruebas fallaron en supervisor::cortes' : done ? 'Sin usos fuera del supervisor.' : '',
      elapsed_ms: 20_000 + i * 4_000, last_tool: done ? '' : 'Bash cargo test', last_kind: 'Shell', trace: swarmTrace(i, done),
    };
  });
}

/** Pasos simulados de un subagente: lecturas y búsquedas hechas, una nota y el paso en curso (o el desenlace). */
function swarmTrace(i: number, done: string | null): Record<string, unknown>[] {
  const steps: Record<string, unknown>[] = [
    { type: 'tool', label: `Read crates/service/src/supervisor.rs:${40 + i * 12}`, status: 'done' },
    { type: 'tool', label: `Grep «retry_budget» en crates/ (${3 + i} coincidencias)`, status: 'done' },
    { type: 'text', text: 'El presupuesto de reintentos se comparte entre los tres caminos.' },
    { type: 'tool', label: 'Read crates/service/src/transport.rs', status: 'done' },
  ];
  steps.push({ type: 'tool', label: 'Bash cargo test -p service supervisor', status: done === 'failed' ? 'failed' : done ? 'done' : 'running' });
  return steps.slice(i % 2);
}

/**
 * Cuántos subagentes de una ronda simulada siguen trabajando (lo que publica `active_agents`).
 *
 * @param n tamaño de la ronda.
 */
export function swarmWorking(n: number): number {
  return Array.from({ length: n }, (_, i) => swarmDone(i)).filter((d) => d === null).length;
}

/**
 * Snapshot completo de la sesión visible.
 *
 * @param opts `history`: entradas sintéticas previas; `streaming`: texto parcial; `questionFirst`: la pregunta pasa por delante del permiso.
 * @returns una instantánea con la forma de `SessionSnapshot` y los paneles ya en forma de vista.
 */
export function makeSnapshot(opts: { history?: number; streaming?: string; questionFirst?: boolean } = {}): MockSnapshot {
  const filler = makeHistory(opts.history ?? 120);
  const tail = HAND_WRITTEN.map((item, i) => ({ sequence: filler.length + 1 + i, item }));
  return {
    summary: PROJECTS[0].sessions[0],
    history: { entries: [...filler, ...tail], next_before: null },
    interactions: opts.questionFirst ? [QUESTION, PERMISSION] : [PERMISSION, QUESTION],
    model: 'claude-opus-5-5',
    permission_mode: 'plan',
    collaboration_mode: 'default',
    streaming: opts.streaming ?? '',
    thinking: '',
    panels: {
      plan: {
        title: 'Transporte y supervisor',
        steps: [
          { text: 'Trait Transport y tipos de error', status: 'done' },
          { text: 'UnixTransport para Linux', status: 'done' },
          { text: 'Supervisor con backoff y request_id', status: 'active' },
          { text: 'WslStdioTransport para Windows', status: 'pending' },
          { text: 'Prueba con puente falso y cortes', status: 'pending' },
        ],
      },
      diff: {
        files: [
          {
            path: 'src-tauri/src/transport/supervisor.rs',
            add: 18,
            del: 3,
            lines: [
              { kind: 'hunk', text: '@@ -41,7 +41,22 @@ impl Supervisor' },
              { kind: 'ctx', text: '    pub async fn request(&self, m: &str, p: Value) -> Result<Value> {', old: 41, new: 41 },
              { kind: 'del', text: '        self.inner.request(m, p).await', old: 42 },
              { kind: 'add', text: '        let id = RequestId::new();', new: 42 },
              { kind: 'add', text: '        for wait in BACKOFF_MS {', new: 43 },
              { kind: 'add', text: '            match self.inner.request_with(id, m, &p).await {', new: 44 },
              { kind: 'add', text: '                Err(e) if e.is_cut() && m == "session_command" => sleep_ms(wait).await,', new: 45 },
              { kind: 'add', text: '                other => return other,', new: 46 },
              { kind: 'ctx', text: '    }', old: 43, new: 47 },
            ],
          },
        ],
      },
      usage: {
        five_hour: { utilization: 0.472, resets_at: 1_792_000_000 },
        seven_day: { utilization: 0.813, resets_at: 1_792_400_000 },
        context: { used: 138_240, window: 200_000 },
      },
    },
  };
}
