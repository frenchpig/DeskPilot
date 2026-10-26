import { mount } from 'svelte';
import './styles/main.css';
import 'virtual:springs.css';
import './themes/index.ts';
import App from './App.svelte';
import { createIpc } from './lib/ipc/index.ts';
import { palette, prefs, settings, startRuntime } from './lib/stores/index.ts';
import { parseView } from './lib/stores/settings.svelte.ts';

prefs.init(location.search);
const params = new URLSearchParams(location.search);
settings.view = parseView(params.get('view'));
palette.open = params.get('palette') === '1';

const ipc = createIpc(location.search);
// Las pruebas de Playwright provocan cortes del puente simulado desde la consola del navegador.
if (ipc.kind === 'mock') (window as unknown as { __mockIpc: typeof ipc }).__mockIpc = ipc;
await startRuntime(ipc);
mount(App, { target: document.getElementById('app') as HTMLElement });
