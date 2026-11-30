// Un tiempo escrito como número y unidad, para los campos de duración.
//
// El archivo guarda los tiempos como texto ("30m", "2h", "1d") o como número
// de segundos, y el formulario los mostraba así, tal cual. Este módulo es el
// puente entre ese texto y un campo de dos partes: la cifra y un selector de
// unidad dentro del mismo campo.
//
// Lo que se escribe siempre lleva su unidad pegada ("90m"), nunca la cifra
// sola: el monitor lee un texto con su analizador de fechas, y para él "60"
// entre comillas son cero segundos — una programación que rechaza al cargar.
// La única excepción es un campo que el backend solo acepta como entero de
// segundos (el tiempo de espera de la IA), que pide `seconds`.

/** Las cuatro unidades, con el sufijo que entiende el monitor. */
export type DurationUnit = 's' | 'm' | 'h' | 'd'

export const DURATION_UNITS: { value: DurationUnit; label: string }[] = [
  { value: 's', label: 's' },
  { value: 'm', label: 'min' },
  { value: 'h', label: 'hr' },
  { value: 'd', label: 'día' },
]

const FACTOR: Record<DurationUnit, number> = { s: 1, m: 60, h: 3600, d: 86400 }

export interface DurationParts {
  amount: string
  unit: DurationUnit
}

/** Cada forma de nombrar una unidad que puede aparecer en un archivo escrito a mano. */
const UNIT_WORDS: [RegExp, DurationUnit][] = [
  [/^(s|sec|secs|seconds?|seg|segs|segundos?)$/, 's'],
  [/^(m|min|mins|minutes?|minutos?)$/, 'm'],
  [/^(h|hr|hrs|hours?|horas?)$/, 'h'],
  [/^(d|days?|dias?|días?)$/, 'd'],
]

/**
 * La unidad más grande que expresa `seconds` con un entero.
 *
 * Es cómo se muestra un número de segundos sin unidad: "60" se lee como
 * "1 min" y no como "60 s", que es el mismo tiempo dicho de la forma en que
 * nadie lo diría.
 */
function largestExact(seconds: number): DurationParts {
  for (const unit of ['d', 'h', 'm'] as const) {
    if (seconds > 0 && seconds % FACTOR[unit] === 0) {
      return { amount: String(seconds / FACTOR[unit]), unit }
    }
  }
  return { amount: String(seconds), unit: 's' }
}

/**
 * Un tiempo del archivo partido en cifra y unidad, o `null` si no se entiende.
 *
 * Vacío es una cifra vacía con la unidad de `fallback`. Un número sin unidad
 * son segundos, que es como lo lee el monitor. Lo que no tiene esa forma
 * ("1 hour and a half", un `true`) devuelve `null`, y el campo lo muestra como
 * texto en vez de adivinar.
 */
export function splitDuration(text: string, fallback: DurationUnit): DurationParts | null {
  const raw = text.trim()
  if (!raw) return { amount: '', unit: fallback }
  const match = /^(\d+)\s*([a-zA-ZáíÁÍ]*)$/.exec(raw)
  if (!match) return null
  const [, amount, word] = match
  if (!word) return largestExact(Number(amount))
  const lower = word.toLowerCase()
  const found = UNIT_WORDS.find(([pattern]) => pattern.test(lower))
  return found ? { amount: String(Number(amount)), unit: found[1] } : null
}

/**
 * Lo que se escribe en el archivo.
 *
 * `suffix` deja la unidad pegada ("90m"); `seconds`, el total en segundos
 * ("5400") para los campos que el backend solo acepta como entero. Sin cifra
 * no hay tiempo: vacío, para que el campo vuelva a su valor por defecto.
 */
export function joinDuration(
  parts: DurationParts,
  format: 'suffix' | 'seconds' = 'suffix',
): string {
  const amount = parts.amount.trim()
  if (!amount) return ''
  if (format === 'seconds') return String(Number(amount) * FACTOR[parts.unit])
  return `${Number(amount)}${parts.unit}`
}
