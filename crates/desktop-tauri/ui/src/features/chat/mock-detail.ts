/** Detalle simulado de las herramientas (`session_tool_detail`) para el servidor de maqueta, las pruebas y las capturas. */
import type { ToolDetail } from '../../lib/types.ts';

interface ToolRef { id: string; name: string; label: string; detail: string }

const json = (value: unknown): string => JSON.stringify(value, null, 2);

const BUILD_LOG = [
  ...Array.from({ length: 6 }, (_, i) => `   Compiling crate-${i + 1} v0.${i + 1}.0`),
  '… 118 líneas omitidas …',
  'test supervisor::corte_antes_de_enviar ... ok',
  'test supervisor::corte_a_mitad_de_respuesta ... ok',
  'test supervisor::servicio_caido ... ok',
  '',
  'test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 4.52s',
].join('\n');

/** Entrada y salida por id de herramienta de la conversación de la maqueta (`mocks/fixtures.ts`). */
const KNOWN: Readonly<Record<string, { input: unknown; output: string; bytes?: [number, number] }>> = {
  h1: { input: { pattern: 'sessions_watch', path: 'src/' }, output: 'src/shared_sessions.rs:244:    pub async fn sessions_watch(&self, ...)\nsrc/service.rs:88:        "sessions_watch" => self.watch(params).await,' },
  h3: { input: { file_path: 'crates/desktop-tauri/src-tauri/src/transport/mod.rs', old_string: 'pub trait Transport {\n    fn request(&self);\n}', new_string: '#[async_trait]\npub trait Transport: Send + Sync {\n    async fn request(&self, method: &str, params: Value) -> Result<Value, TransportError>;\n    fn close(&self);\n}' }, output: 'The file has been updated.' },
  h4: { input: { command: 'cargo check -p desktop-tauri', description: 'Compila el crate del escritorio' }, output: 'error[E0433]: failed to resolve: use of undeclared crate or module `async_trait`\n  --> src/transport/mod.rs:3:3\n   |\n3  | #[async_trait]\n   |   ^^^^^^^^^^^ use of undeclared crate or module `async_trait`\n\nerror: could not compile `desktop-tauri` (lib) due to 1 previous error' },
  h10: { input: { skill: 'commit', args: 'fase 1: transporte y supervisor' }, output: 'Launching skill: commit' },
  h11: { input: { questions: [{ header: 'Backoff', question: '¿Qué política de reintento usa el supervisor?', multiSelect: false, options: [{ label: 'Exponencial 250 ms a 5 s', description: '' }, { label: 'Fija de 1 s', description: '' }] }, { header: 'Alcance', question: '¿Qué comandos reintenta?', multiSelect: true, options: [{ label: 'session_command', description: '' }] }] }, output: 'User has answered your questions: "¿Qué política de reintento usa el supervisor?"="Exponencial 250 ms a 5 s", "¿Qué comandos reintenta?"="session_command".' },
  h12: { input: { libraryName: 'tauri', query: 'invoke channel' }, output: '- /tauri-apps/tauri (Tauri v2, 1.2k snippets)\n- /tauri-apps/plugins-workspace (plugins oficiales)' },
  h13: { input: { command: 'cargo test -p desktop-tauri supervisor -- --nocapture', description: 'Pruebas del supervisor' }, output: BUILD_LOG, bytes: [112, 31_744] },
  h14: { input: { file_path: 'crates/desktop-tauri/src-tauri/src/transport/supervisor.rs', old_string: '        self.inner.request(m, p).await', new_string: '        let id = RequestId::new();\n        for wait in BACKOFF_MS {\n            match self.inner.request_with(id, m, &p).await {\n                Err(e) if e.is_cut() => sleep_ms(wait).await,\n                other => return other,\n            }\n        }' }, output: 'The file has been updated.' },
  h15: { input: { todos: [{ content: 'Trait Transport', status: 'completed' }, { content: 'Supervisor con backoff', status: 'in_progress' }, { content: 'Prueba con cortes', status: 'pending' }] }, output: 'Todos have been modified successfully.' },
};

/**
 * Detalle simulado de una herramienta: el escrito a mano si la conoce; si no, uno genérico con su etiqueta.
 *
 * @param tool herramienta de la conversación.
 */
export function mockToolDetail(tool: ToolRef): ToolDetail {
  const known = KNOWN[tool.id];
  const input = json(known?.input ?? { description: tool.label });
  const output = known?.output ?? (tool.detail || 'ok');
  const [inputBytes, outputBytes] = known?.bytes ?? [input.length, output.length];
  return { id: tool.id, name: tool.name, input, output, input_bytes: inputBytes, output_bytes: outputBytes, truncated: known?.bytes !== undefined };
}
