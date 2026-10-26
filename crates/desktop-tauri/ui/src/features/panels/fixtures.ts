/**
 * Fixtures de paneles con la forma real de `panel_data` (`src/shared_sessions.rs`), tal como la serializa el servicio:
 * `Instant` como edades en ms, `PlanStatus` en `Debug`, `diff.lines` con `null` entre tramos y `Kind` como clave de mapas.
 * Las usan los tests de vitest y los de Playwright.
 */

const MD_SAID = [
  'El supervisor ya reintenta con **backoff exponencial** y conserva el `request_id`.',
  '',
  '- Antes de enviar: 2 reintentos, 250 ms.',
  '- A mitad de respuesta: 2 reintentos, 250 ms.',
  '- Servicio caído: 5 reintentos, 4,5 s.',
  '',
  'Los tres comparten el mismo contador, así que el tope de cinco se respeta en cualquier combinación.',
  '',
  'Siguiente paso: la prueba de integración contra el servicio real en Linux.',
  '',
  'Pendiente: medir la latencia de `wsl.exe` en frío.',
  '',
  'Pendiente: documentar el modo degradado.',
  '',
  'Pendiente: revisar el límite de 10 000 entradas.',
].join('\n');

const CODE = [
  'pub async fn request(&self, method: &str, params: Value) -> Result<Value> {',
  '    let id = RequestId::new();',
  '    for wait in BACKOFF_MS {',
  '        match self.inner.request_with(id, method, &params).await {',
  '            Err(e) if e.is_cut() && method == "session_command" => sleep_ms(wait).await,',
  '            other => return other,',
  '        }',
  '    }',
  '    Err(Error::Unavailable)',
  '}',
].join('\n');

/** Sesión a mitad de trabajo: plan por fases, swarm en curso, diff, código y historial de turnos. */
export const PANELS_FULL = {
  origin: 'Implementa el transporte del núcleo Tauri con supervisor, reintentos y puente persistente.',
  asked: 'Añade backoff al supervisor y conserva el request_id al reintentar.',
  said: MD_SAID,
  thought: 'Reviso cómo se deduplica el request_id en el servicio antes de cambiar el supervisor.',
  slash_commands: [],
  files: { 'src-tauri/src/transport/supervisor.rs': 6, 'src-tauri/src/transport/mod.rs': 3, 'tests/bridge_e2e.py': 2, 'docs/desktop.md': 1 },
  added: 138,
  removed: 24,
  stats: { Edit: 9, Shell: 14, Search: 11, Spawn: 3, Web: 1, Other: 2 },
  turns: 6,
  cost_usd: 0.4172,
  context_tokens: 138_240,
  context_window: 200_000,
  available_models: ['claude-opus-5-5', 'claude-sonnet-5-5'],
  diff: {
    file: 'src-tauri/src/transport/supervisor.rs',
    lines: [
      { op: 'Same', text: '    pub async fn request(&self, m: &str, p: Value) -> Result<Value> {' },
      { op: 'Del', text: '        self.inner.request(m, p).await' },
      { op: 'Add', text: '        let id = RequestId::new();' },
      { op: 'Add', text: '        for wait in BACKOFF_MS {' },
      { op: 'Add', text: '            match self.inner.request_with(id, m, &p).await {' },
      { op: 'Same', text: '    }' },
      null,
      { op: 'Same', text: '    fn cut(&self) -> bool {' },
      { op: 'Add', text: '        self.state.load(Ordering::Acquire) == CUT' },
    ],
    added: 18,
    removed: 3,
    hidden: 4,
  },
  code: { file: 'src-tauri/src/transport/supervisor.rs', text: CODE, start_frame: 120 },
  phases: [
    { title: 'Trait Transport y tipos de error', status: 'Completed', started: 1_380_000, ended: 1_100_000, tools: 8, kinds: { Edit: 3, Search: 5 }, files: { 'transport/mod.rs': 3 }, added: 42, removed: 2, agents: [] },
    { title: 'UnixTransport para Linux', status: 'Completed', started: 1_100_000, ended: 700_000, tools: 11, kinds: { Edit: 4, Shell: 5, Search: 2 }, files: { 'transport/unix.rs': 4 }, added: 60, removed: 4, agents: [{ tool_use_id: 't1', label: 'revisar sockets', model: 'haiku', done: true, said: 'Los sockets se crean con 0600.\nSin condiciones de carrera.\nOK.' }] },
    { title: 'Supervisor con backoff y request_id', status: 'InProgress', started: 700_000, ended: null, tools: 9, kinds: { Edit: 3, Shell: 4, Spawn: 2 }, files: { 'transport/supervisor.rs': 6, 'tests/bridge_e2e.py': 2 }, added: 36, removed: 18, agents: [{ tool_use_id: 't2', label: 'probar cortes', model: 'sonnet', done: false, said: '' }] },
    { title: 'WslStdioTransport para Windows', status: 'Pending', started: null, ended: null, tools: 0, kinds: {}, files: {}, added: 0, removed: 0, agents: [] },
  ],
  past_rounds: [
    [
      { task_id: 'a1', tool_use_id: 'u1', label: 'explorar el repo', kind: 'Explore', done: 'completed', tools: 14, tokens: 48_200, last_tool: 'Grep', last_kind: 'Search', summary: 'El supervisor vive en src-tauri/src/transport.', started: 1_300_000, ended: 1_240_000 },
      { task_id: 'a2', tool_use_id: 'u2', label: 'leer protocolo', kind: 'Explore', done: 'completed', tools: 6, tokens: 21_000, last_tool: 'Read', last_kind: 'Search', summary: 'Request lleva request_id opcional.', started: 1_290_000, ended: 1_215_000 },
    ],
    [
      { task_id: 'b1', tool_use_id: 'u3', label: 'revisar sockets', kind: 'Explore', done: 'completed', tools: 7, tokens: 18_400, last_tool: 'Read', last_kind: 'Search', summary: 'Los sockets se crean con 0600.', started: 1_000_000, ended: 910_000 },
      { task_id: 'b2', tool_use_id: 'u4', label: 'auditar permisos', kind: 'Review', done: 'failed', tools: 3, tokens: 9_000, last_tool: 'Bash', last_kind: 'Shell', summary: 'El agente se quedó sin presupuesto.', started: 1_000_000, ended: 940_000 },
      { task_id: 'b3', tool_use_id: 'u5', label: 'limpiar temporales', kind: 'Task', done: 'killed', tools: 1, tokens: 1_200, last_tool: 'Bash', last_kind: 'Shell', summary: '', started: 990_000, ended: 960_000 },
    ],
  ],
  plan_path: null,
  plan_markdown: null,
  plan: [
    { title: 'Trait Transport y tipos de error', status: 'Completed' },
    { title: 'UnixTransport para Linux', status: 'Completed' },
    { title: 'Supervisor con backoff y request_id', status: 'InProgress' },
    { title: 'WslStdioTransport para Windows', status: 'Pending' },
  ],
  agents: [
    { id: 'c1', label: 'probar cortes', kind: 'Test', done: null, tools: 5, tokens: 12_600, summary: '', elapsed_ms: 94_000 },
    { id: 'c2', label: 'revisar errores', kind: 'Review', done: null, tools: 2, tokens: 5_300, summary: '', elapsed_ms: 41_000 },
    { id: 'c3', label: 'buscar usos', kind: 'Explore', done: 'completed', tools: 9, tokens: 22_000, summary: 'Cuatro llamadas a request().', elapsed_ms: 38_000 },
  ],
  log: [
    { kind: 'Search', label: 'Grep request_id', sub: false },
    { kind: 'Search', label: 'Read supervisor.rs', sub: true },
    { kind: 'Edit', label: 'Edit supervisor.rs', sub: false },
    { kind: 'Shell', label: 'cargo test -p desktop-tauri', sub: false },
    { kind: 'Spawn', label: 'Agent probar cortes', sub: false },
    { kind: 'Shell', label: 'cargo clippy --all-targets', sub: true },
    { kind: 'Web', label: 'WebFetch docs.rs/tokio', sub: false },
    { kind: 'Other', label: 'TodoWrite', sub: false },
    { kind: 'Edit', label: 'Edit mod.rs', sub: false },
  ],
  recap: [
    { n: 1, asked: 'Revisa el módulo de transporte y dime qué falta', said: 'Falta el supervisor y los reintentos. El trait existe pero UnixTransport no maneja cortes.', tools: 6, ms: 41_000, failed: false },
    { n: 2, asked: 'Implementa UnixTransport', said: 'Hecho, con tests de conexión y corte.', tools: 12, ms: 128_000, failed: false },
    { n: 3, asked: 'Añade backoff al supervisor', said: 'Primer intento: el test de corte a mitad de respuesta falla.', tools: 9, ms: 96_000, failed: true },
    { n: 4, asked: 'Corrige el test de corte', said: 'Corregido: el reintento conserva el request_id.', tools: 7, ms: 64_000, failed: false },
  ],
  rate_limit: { five_hour: { utilization: 0.472, resets_at: 1_792_000_000 + 9_000 }, seven_day: { utilization: 0.813, resets_at: 1_792_000_000 + 259_200 }, updated_at: 1_792_000_000 },
  queue: [],
  history_epoch: 0,
  permission_modes: ['default', 'plan', 'force'],
};

/** Lo que el servicio aún no proyecta, para probar que la UI lo usa cuando llegue (`age_ms`, tokens, costo, inicios de agente, equipo). */
export const PANELS_EXTENDED = {
  ...PANELS_FULL,
  log: PANELS_FULL.log.map((e, i) => ({ ...e, age_ms: 4_000 + i * 6_000 })),
  recap: PANELS_FULL.recap.map((r, i) => ({ ...r, tokens_in: 12_000 + i * 3_000, tokens_out: 1_800 + i * 700, cost_usd: 0.03 + i * 0.012 })),
  agents: PANELS_FULL.agents.map((a, i) => ({ ...a, started: 94_000 - i * 20_000, ended: a.done ? 0 : null, last_tool: a.done ? '' : 'Bash cargo test' })),
  team: {
    team_id: 'tauri', team_name: 'Escritorio Tauri', mission_id: 'm-42',
    members: [
      { label: 'agent-team-claude', tab_key: 'Alt+1', busy: true, phase: 'Supervisor' },
      { label: 'docs', tab_key: 'Alt+2', busy: false, phase: null },
    ],
    log: ['agent-team-claude → docs: ¿puedes revisar el README?', 'docs → agent-team-claude: listo, sin cambios.'],
  },
};

/** Reloj fijo de las pruebas con `panel_data_v2` (epoch ms): las marcas absolutas se construyen respecto a él. */
export const FIXTURE_NOW_MS = 1_792_000_000_000;

const markOf = (age: unknown, now: number): number | null => (typeof age === 'number' ? now - age : null);

/**
 * `PANELS_FULL` con la forma de `panel_data_v2`: marcas absolutas en epoch ms (`started_at_ms`, `ended_at_ms`, `at_ms`),
 * `elapsed_ms` en 0 mientras corre un agente, tokens y costo en el recap y `team` con miembros, etapa y log con marca.
 * Se construye respecto a `now` para que las edades que ve la UI no dependan del reloj real.
 *
 * @param now epoch ms en que se «lee» el panel.
 */
export function panelsV2(now: number = FIXTURE_NOW_MS) {
  const round = (agent: Record<string, unknown>) => {
    const { started, ended, ...rest } = agent;
    return { ...rest, started_at_ms: markOf(started, now), ended_at_ms: markOf(ended, now) };
  };
  return {
    ...PANELS_FULL,
    phases: PANELS_FULL.phases.map(({ started, ended, ...p }) => ({ ...p, started_at_ms: markOf(started, now), ended_at_ms: markOf(ended, now) })),
    past_rounds: PANELS_FULL.past_rounds.map((r) => r.map(round)),
    agents: PANELS_FULL.agents.map((a, i) => ({
      ...a, started_at_ms: now - (a.elapsed_ms || 38_000), ended_at_ms: a.done ? now : null, elapsed_ms: a.done ? a.elapsed_ms : 0,
      last_tool: a.done ? '' : i === 0 ? 'Bash cargo test' : 'Read supervisor.rs',
    })),
    log: PANELS_FULL.log.map((e, i) => ({ ...e, at_ms: now - (4_000 + i * 6_000) })),
    recap: PANELS_FULL.recap.map((r, i) => ({ ...r, tokens_in: 12_000 + i * 3_000, tokens_out: 1_800 + i * 700, cost_usd: 0.03 + i * 0.012 })),
    team: {
      team_id: 'tauri', team_name: 'Escritorio Tauri', mission_id: 'm-42', stage: 'executing',
      members: [
        { id: 'agent-team-claude', label: 'agent-team-claude', path: '/home/wiwo/vacio/agent-team-claude', backend: 'claude', model: 'opus', busy: true, task_state: 'running', phase: 'Supervisor', session: 's1' },
        { id: 'docs', label: 'docs', path: '/home/wiwo/vacio/docs', backend: 'codex', model: 'gpt-5', busy: false, task_state: 'done', phase: null, session: null },
      ],
      log: [
        { kind: 'task_started', text: 'agent-team-claude empezó «Supervisor con backoff»', task_id: 't2', at_ms: now - 30_000 },
        { kind: 'task_done', text: 'docs terminó «Actualizar el README»', task_id: 't1', at_ms: now - 600_000 },
      ],
    },
  };
}

/** `panelsV2` con el reloj fijo de las pruebas. */
export const PANELS_V2 = panelsV2(FIXTURE_NOW_MS);

/** Sesión recién abierta: sin plan, sin swarm, sin actividad. */
export const PANELS_EMPTY = {
  origin: '', asked: '', said: '', thought: '', slash_commands: [], files: {}, added: 0, removed: 0, stats: {}, turns: 0, cost_usd: 0,
  context_tokens: 0, context_window: 200_000, available_models: [], diff: null, code: null, phases: [], past_rounds: [],
  plan_path: null, plan_markdown: null, plan: [], agents: [], log: [], recap: [], rate_limit: null, queue: [], history_epoch: 0, permission_modes: [],
};

/** Texto de `read_panel("worktrees")`. */
export const WORKTREES_TEXT = [
  'master\n/home/wiwo/vacio/agent-team-claude\n · \nmerge: integrar proyectos clonados desde GitHub',
  'feat/desktop-tauri\n/home/wiwo/vacio/agent-team-claude-wt-desktop-tauri\n~3 ?1 · ↑7\nfeat(desktop-ui): paneles',
  'feat/desktop-tauri-f6\n/home/wiwo/vacio/agent-team-claude-wt-tauri-f6\n+2 ~4 · ↑2 ↓1\nfeat(panels): cajas del panel lateral',
  'feat/misiones-cierre\n/home/wiwo/vacio/agent-team-claude-wt-misiones-cierre\n!1 · ↓3\nfix(misiones): cerrar revisión pausada',
].join('\n\n');

/** Texto de `read_panel("flows")`. */
export const FLOWS_TEXT = [
  'ultracode-auditoria · running\n14 herramientas · 52300 tokens\n  explorar el repo · done · Reconocimiento\n  Hallé el módulo en src/transport.\n  revisar sockets · done · Reconocimiento\n  Sin condiciones de carrera.\n  probar cortes · progress · Pruebas\n  cargo test -p desktop-tauri',
  'ultracode-docs · done\n6 herramientas · 9100 tokens\n  actualizar índice · done · Documentación\n  Índice actualizado.',
].join('\n\n');
