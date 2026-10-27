/**
 * Carga el CSS estático (tokens + piel) de todas las pieles. Es pequeño y evita el
 * destello al cambiar; lo pesado (fuentes, efectos, canvas) se carga bajo demanda.
 */
import.meta.glob('./*/{tokens,skin}.css', { eager: true });
