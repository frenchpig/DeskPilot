import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'steps',
  fonts: ['IBM Plex Sans Condensed', 'IBM Plex Mono', 'Old Standard TT', 'Rozha One', 'UnifrakturCook', 'VT323'],
  ramBudgetMiB: 130,
  voice: {
    brand: 'Consejo Municipal',
    prompt: 'Alcalde › ',
    assistant: 'Asesora de Finanzas',
    user: '›',
    live: 'Obras en curso',
    idle: 'Sin novedad en la ciudad',
    waiting: 'El pleno espera su voto',
    titles: { agents: 'Asesores', context: 'Presupuesto', sessions: 'Distritos', swarm: 'Cuadrilla' },
    moodLabels: {
      running: 'Obras en curso',
      waiting: 'El pleno espera su voto',
      idle: 'Sin novedad en la ciudad',
      ok: 'Obra inaugurada',
      error: 'Incendio en el centro',
      killed: 'Obras paralizadas',
    },
    ticker: {
      running: 'OBRAS EN MARCHA · LA EXCAVADORA DEL ALCALDE TRABAJA A DESTAJO · CLAUDE REVISA EL PRESUPUESTO',
      waiting: 'ÚLTIMA HORA · EL PLENO DEBE VOTAR UN PERMISO DE OBRA · SE RUEGA AL ALCALDE QUE RESPONDA',
      idle: 'CALMA EN EL CONSEJO · EL TRÁFICO FLUYE POR LA AVENIDA PRINCIPAL · SIN INCIDENTES',
      ok: 'INAUGURACIÓN · EL ALCALDE CORTA LA CINTA · LOS VECINOS APLAUDEN · EL PRESUPUESTO CIERRA EN VERDE',
      error: 'EXTRA · INCENDIO EN EL CENTRO · SE PIERDE EL ENLACE CON EL SERVICIO · LOS BOMBEROS ESTÁN EN CAMINO',
      killed: 'OBRAS PARALIZADAS · EL ALCALDE DETIENE LA MAQUINARIA · SE REANUDARÁN CUANDO HAYA ORDEN',
    },
    toolPrefix: { running: 'Orden de obra', ok: 'Obra entregada', error: 'Obra siniestrada' },
  },
  mascotTexts: {
    'consejo-alcalde': 'El alcalde con banda: mira pasar el tráfico en reposo, maneja la excavadora al trabajar, espera junto a la puerta del despacho, corta la cinta al terminar y se lleva las manos a la cabeza ante el incendio.',
    'consejo-semaforo': 'Un semáforo de tres luces: en verde parpadea mientras trabaja, en ámbar espera tu voto, en rojo avisa del error y se apaga si las obras se paralizan.',
    'consejo-torre': 'Un rascacielos isométrico en obras: la grúa gira al trabajar, una bandera pide el voto del pleno, las ventanas se encienden al inaugurarlo y arde si el servicio cae.',
  },
  backdrops: ['#bec1c4', '#dcdee0', '#f6edcf'],
};

export default detail;
