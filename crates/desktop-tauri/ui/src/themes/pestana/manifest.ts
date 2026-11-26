import type { ThemeManifest } from '../../lib/theme/types.ts';

const figure = () => import('./Mascot.svelte');

const pestana: ThemeManifest = {
  id: 'pestana',
  order: 15,
  family: 'alma',
  name: 'Pestaña Amarilla',
  tagline: 'BeOS: cada sesión es una ventana con su pestaña amarilla y un hilo por tarea.',
  scheme: 'light',
  window: 'opaque',
  mascot: 'pestana-ventana',
  mascots: [
    { kind: 'pestana-ventana', name: 'Ventana', load: figure },
    { kind: 'pestana-caja', name: 'Caja', load: figure },
    { kind: 'pestana-pila', name: 'Pila', load: figure },
  ],
  swatch: ['#336699', '#ffcb03', '#d8d8d8'],
  effects: () => import('./effects.ts'),
};

export default pestana;
