/** Rótulos del HUD del Mundo por piel: la voz de cada mundo en la cabecera, la tarjeta y la barra de chats. */
export interface WorldVocab {
  /** Insignia junto a DESKPILOT. */
  brand: string;
  /** Rótulo de la tarjeta sin torre enfocada / con torre enfocada. */
  overview: string;
  focused: string;
  /** Etiqueta de la barra de proyecto y de la de conversaciones. */
  project: string;
  sessions: string;
}

const DEFAULT: WorldVocab = { brand: 'MUNDO', overview: 'Vista general', focused: 'Torre enfocada', project: 'PROYECTO', sessions: 'CONVERSACIONES' };

const BY_SKIN: Readonly<Record<string, Partial<WorldVocab>>> = {
  crt: { brand: 'CRT-NET' },
  tui: { brand: '┤ TUI ├' },
  aero: { brand: 'AERO' },
  manivela: { brand: 'CRANK' },
  llama: { brand: "LLAMA'99" },
  turbo: { brand: 'TURBO' },
  bitacora: { brand: 'EXPEDICIÓN', overview: 'Mapa del campamento', focused: 'Atalaya vigilada', project: 'RUTA', sessions: 'DIARIO DE A BORDO' },
  expediente: { brand: 'EL CASO', overview: 'Tablero del caso', focused: 'Pista examinada', project: 'CASO', sessions: 'CARPETAS' },
  glass: { brand: 'NEO', overview: 'Vista general', focused: 'Monolito enfocado', project: 'PROYECTO', sessions: 'CONVERSACIONES' },
  golpe: { brand: 'EL TELÓN', overview: 'Escenario', focused: 'Foco sobre el actor', project: 'FUNCIÓN', sessions: 'REPARTO' },
  goo: { brand: 'TALLER', overview: 'Mesa de trabajo', focused: 'Bajo la lente', project: 'PROYECTO', sessions: 'MUESTRAS' },
  guru: { brand: 'WORKBENCH', overview: 'Cajón del sistema', focused: 'Disco seleccionado', project: 'VOLUMEN', sessions: 'DISQUETES' },
  pestana: { brand: 'PESTAÑA', overview: 'Escritorio', focused: 'Ventana activa', project: 'VOLUMEN', sessions: 'VENTANAS' },
  verbos: { brand: 'VERBOS', overview: 'Mira la bahía', focused: 'Mira la torre', project: 'ISLA', sessions: 'TRIPULACIÓN' },
};

/** Pieles cuyo HUD usa el kit `world-kit.css` (variables `--w-*` en su propio `world.css`). */
const KIT_SKINS: ReadonlySet<string> = new Set(['bitacora', 'expediente', 'glass', 'golpe', 'goo', 'guru', 'pestana', 'verbos']);

/** Rótulos de la piel dada; los que no define caen en los genéricos. */
export function worldVocab(skin: string): WorldVocab {
  return { ...DEFAULT, ...BY_SKIN[skin] };
}

/** `true` si el HUD de la piel se pinta con el kit de variables. */
export function hasWorldKit(skin: string): boolean {
  return KIT_SKINS.has(skin);
}
