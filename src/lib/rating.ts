// Si una publicación la evaluó una IA de verdad.
//
// Sin servicio de IA el monitor igual guarda una evaluación: puntaje 5,
// conclusión "Great deal" y el comentario `AIResponse.NOT_EVALUATED` de
// `ai.py`, para que el resto del flujo no tenga que preguntar si hubo IA. Leída
// tal cual, eso pintaba "IA 5/5" y una tarjeta "Evaluación de la IA" en
// publicaciones que ninguna IA miró. El marcador es ese comentario exacto.

import type { Rating } from '../api/types'

/** El comentario que el monitor escribe cuando no hubo IA (`ai.py`). */
export const NOT_EVALUATED = 'Not evaluated by AI'

export function evaluatedByAi(rating: Rating | null | undefined): rating is Rating {
  return rating !== null && rating !== undefined && rating.comment !== NOT_EVALUATED
}
