import { mount } from 'svelte';
import './styles/main.css';
import 'virtual:springs.css';
import './themes/index.ts';
import App from './App.svelte';
import { app } from './lib/app.svelte.ts';
import { prefs } from './lib/theme/prefs.svelte.ts';

prefs.init(location.search);
app.init(location.search);

mount(App, { target: document.getElementById('app') as HTMLElement });
