// Las palabras que repiten las listas de Ajustes.

/** "3 búsquedas", "1 búsqueda", "Ninguna" — cuántas búsquedas nombran algo guardado. */
export function usageLabel(count: number): string {
  if (count <= 0) return 'Ninguna'
  return `${count} ${count === 1 ? 'búsqueda' : 'búsquedas'}`
}

const NUMBER_WORDS = ['', 'Una', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis', 'Siete', 'Ocho', 'Nueve', 'Diez']

/**
 * "Dos búsquedas tienen el suyo." — cuántas búsquedas no siguen la
 * programación global, o nada cuando todas la siguen.
 *
 * Un número y no los nombres: la lista de nombres crecía con cada búsqueda y
 * empujaba la descripción hasta tapar los campos de al lado. Sin esta frase,
 * la sección afirmaría que lo que dice es lo que corre, y para algunas no.
 */
export function ownSchedulesSentence(count: number): string {
  if (count <= 0) return ''
  if (count === 1) return 'Una búsqueda tiene el suyo.'
  const amount = count < NUMBER_WORDS.length ? NUMBER_WORDS[count] : String(count)
  return `${amount} búsquedas tienen el suyo.`
}
