import { mount } from 'svelte';
import './styles/main.css';
import 'virtual:springs.css';
import './themes/index.ts';
import App from './App.svelte';
import { composeIpc } from './features/shell/boot.ts';
import { startDialogTrace } from './features/shell/dialog-trace.ts';
import { dialogs } from './features/shell/dialogs.svelte.ts';
import { parseViewId } from './features/shell/registry.ts';
import { trackInputKind } from './lib/dom/input-kind.ts';
import { gateFeatures } from './lib/ipc/gate.ts';
import { createIpc } from './lib/ipc/index.ts';
import { hydrateUi, installReloadShortcut, startPersist } from './lib/persist/index.ts';
import { connection, palette, prefs, settings, startRuntime } from './lib/stores/index.ts';

prefs.init(location.search);
const params = new URLSearchParams(location.search);
settings.view = parseViewId(params.get('view'));
palette.open = params.get('palette') === '1';
// Recargar la interfaz (o Vite en desarrollo) no pierde vista, pestañas, sesión visible ni scroll.
hydrateUi(location.search, { parseView: parseViewId });
installReloadShortcut(window);
trackInputKind(document);

const ipc = gateFeatures(await composeIpc(await createIpc(location.search)), () => connection.status.features);
// Las pruebas de Playwright provocan cortes del puente simulado desde la consola del navegador.
if (ipc.kind === 'mock') (window as unknown as { __mockIpc: typeof ipc }).__mockIpc = ipc;
void prefs.bindWindow((effect) => ipc.call('window_effect_set', { effect }));
await startRuntime(ipc);
mount(App, { target: document.getElementById('app') as HTMLElement });
void startPersist();
// Diagnóstico de diálogos: solo con el archivo marcador `debug-dialogs`; sin él no engancha nada.
if (ipc.kind !== 'mock') void startDialogTrace(ipc, { win: window, doc: document, skin: () => prefs.skin }, dialogs);
// Laboratorio visual: solo en desarrollo con el puente simulado y nunca bajo Playwright (no tapa las pruebas).
if (import.meta.env.DEV && ipc.kind === 'mock' && !navigator.webdriver) void import('./features/lab/mount.ts').then((m) => m.mountLab());
