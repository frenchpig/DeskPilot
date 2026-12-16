/**
 * Decide si un clic cierra el diálogo por el fondo (`::backdrop`). Cuenta solo si la pulsación empezó y terminó
 * en el fondo: un clic cuyo botón estaba dentro y desapareció entre pulsar y soltar (la interfaz se vuelve a pintar)
 * llega con el propio `<dialog>` como destino y no debe cerrarlo.
 *
 * @param pressed destino del último `pointerdown`, o `null` si no hubo (p. ej. un clic sintético).
 * @param clicked destino del `click`.
 * @param dialog el elemento `<dialog>`.
 * @returns `true` si hay que cerrar.
 */
export function isBackdropDismiss(pressed: EventTarget | null, clicked: EventTarget | null, dialog: EventTarget | undefined): boolean {
  return dialog !== undefined && pressed === dialog && clicked === dialog;
}
