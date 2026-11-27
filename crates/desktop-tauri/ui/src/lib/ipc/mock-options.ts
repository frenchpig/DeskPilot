/** Opciones del servidor simulado y su lectura de la URL. Viven aparte para no arrastrar el simulador al JS inicial. */

/** Tamaño máximo de página del servicio (`protocol::MAX_PAGE_SIZE`). */
export const MAX_PAGE_SIZE = 200;

export interface MockOptions {
  /** Entradas sintéticas previas al guion de la sesión principal. */
  history: number;
  stream: 'live' | 'frozen' | 'off';
  questionFirst: boolean;
  /** Entradas por página; el servicio real usa 200. */
  pageSize: number;
  /** Latencia simulada de cada llamada. */
  latencyMs: number;
  /** Imita un servicio antiguo: sin `snapshot_delta_v1` y con snapshots siempre completos. */
  legacy: boolean;
  /** Simula Mica/Acrylic nativos: `window_effect_set` responde `true` para los efectos translúcidos. */
  nativeFx: boolean;
  /** Primer uso: sin sesiones ni proyectos. */
  empty: boolean;
  /** Subagentes de la sesión principal (`?swarm=N`): una ronda de N, de los que trabajan los que no terminan ni fallan. */
  swarm: number;
  /** Interacciones de la sesión principal (`?perm=`): `true` solo la tarjeta de permiso, `false` ninguna, `null` el guion completo (permiso y pregunta). */
  perm: boolean | null;
  /** Relevo de sesión (`?relay=1`): la sesión principal arranca con el relevo armado y su gracia en curso. */
  relay: boolean;
}

/** Duración de la gracia del relevo simulado (ms). */
export const MOCK_RELAY_GRACE_MS = 30_000;

/** Tope de `?swarm=`. */
export const MAX_MOCK_SWARM = 60;

export const DEFAULT_MOCK_OPTIONS: Readonly<MockOptions> = { history: 120, stream: 'live', questionFirst: false, pageSize: MAX_PAGE_SIZE, latencyMs: 0, legacy: false, nativeFx: false, empty: false, swarm: 0, perm: null, relay: false };

const STREAM_MODES = ['live', 'frozen', 'off'] as const;

/**
 * Lee las opciones del servidor simulado de la URL (`?stream=frozen&history=10000&page=10000&q=1&latency=40&legacy=1&fx=native&swarm=12&perm=1&relay=1`).
 *
 * @param search cadena de consulta.
 * @returns opciones completas; los valores ausentes o inválidos usan los de por defecto.
 */
export function parseMockOptions(search: string): MockOptions {
  const p = new URLSearchParams(search);
  const int = (key: string, fallback: number, max: number): number => {
    const raw = p.get(key);
    const n = raw === null || raw.trim() === '' ? Number.NaN : Number(raw);
    return Number.isInteger(n) && n >= 0 && n <= max ? n : fallback;
  };
  const stream = p.get('stream');
  return {
    history: int('history', DEFAULT_MOCK_OPTIONS.history, 50_000),
    stream: (STREAM_MODES as readonly string[]).includes(stream ?? '') ? (stream as MockOptions['stream']) : DEFAULT_MOCK_OPTIONS.stream,
    questionFirst: p.get('q') === '1',
    pageSize: Math.max(1, int('page', DEFAULT_MOCK_OPTIONS.pageSize, 50_000)),
    latencyMs: int('latency', 0, 5_000),
    legacy: p.get('legacy') === '1',
    nativeFx: p.get('fx') === 'native',
    empty: p.get('empty') === '1',
    swarm: int('swarm', DEFAULT_MOCK_OPTIONS.swarm, MAX_MOCK_SWARM),
    perm: p.get('perm') === '1' ? true : p.get('perm') === '0' ? false : DEFAULT_MOCK_OPTIONS.perm,
    relay: p.get('relay') === '1',
  };
}
