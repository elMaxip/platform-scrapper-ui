// Precios que no son precios: la sintaxis, validada aquí antes de guardar.
//
// Los marketplaces están llenos de números que nadie escribió como precio: el
// 999999 de quien tenía que poner algo para que el formulario lo dejara
// publicar, el 123456 de quien caminó por el teclado, el 1 que significa
// "escríbeme", el 0 que significa que la publicación es en realidad un aviso.
// Todos pasan el mínimo y el máximo sin problema — 999999 está sobre cualquier
// piso y 0 bajo cualquier techo — y cada uno envenena un número distinto del
// grupo: el 0 pasa a ser el mínimo, el 999999 el máximo, y ambos arrastran el
// promedio.
//
// Este módulo es el espejo cliente de `price_patterns.py`: valida lo que el
// usuario escribe y sabe explicar qué hace cada patrón. No filtra nada — el
// filtro corre en el scraper, que es quien ve las publicaciones. Está duplicado
// a propósito y no por descuido: el servidor rechaza un archivo inválido con su
// propio mensaje, pero eso llega recién al guardar, y un campo que no sabe si
// lo que tiene escrito sirve es un campo que no se puede usar. Si cambia la
// sintaxis del backend, cambia también aquí — igual que `PLATFORM_SPECS`.
//
// Las seis formas, que son las mismas que documenta el módulo de Python:
//
//   9*        un dígito repetido: 9, 99, 999, 9999…
//   4>        la subida completa desde ese dígito hasta el 9: 456789
//   4<        la bajada completa desde ese dígito hasta el 1: 4321
//   4*>       cualquier subida que empiece ahí: 4, 45, 456, 4567…
//   4*<       cualquier bajada que empiece ahí: 4, 43, 432, 4321
//   123456    ese monto exacto
//   gratis    ese texto exacto

/** Un patrón compilado: o excluye montos, o excluye un texto. */
export interface PricePattern {
  /** Lo que el usuario escribió, para poder nombrarlo en un mensaje. */
  source: string
  /** Los montos exactos que excluye, como cadenas de dígitos. Vacío si es texto. */
  digits: string[]
  /** El texto exacto que excluye, ya plegado. Vacío si es numérico. */
  text: string
}

/**
 * Minúsculas y sin tildes.
 *
 * "Gratis", "GRATIS" y "grátis" son la misma afirmación escrita de tres
 * maneras, y un filtro que solo atrapara la que el usuario tecleó parecería
 * roto en vez de estricto.
 */
export function fold(text: string): string {
  return (text ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
}

function run(start: number, step: number): string {
  const digits: string[] = []
  for (let value = start; value >= 1 && value <= 9; value += step) digits.push(String(value))
  return digits.join('')
}

function partialRuns(start: number, step: number): string[] {
  const full = run(start, step)
  return Array.from({ length: full.length }, (_, index) => full.slice(0, index + 1))
}

/**
 * El patrón compilado, o el motivo por el que no se puede.
 *
 * Devuelve el error en vez de lanzarlo: el campo valida cada línea mientras se
 * escribe, y ahí un error es un estado normal, no una excepción.
 */
export function compilePattern(pattern: string): PricePattern | string {
  const raw = (pattern ?? '').trim()
  if (!raw) return 'Un patrón no puede estar vacío.'

  let body = raw
  let ending = ''
  if (raw.endsWith('>') || raw.endsWith('<')) {
    ending = raw.slice(-1)
    body = raw.slice(0, -1)
    // `4*>` son dos terminaciones, y el asterisco es la de adentro.
    if (body.endsWith('*')) {
      ending = `*${ending}`
      body = body.slice(0, -1)
    }
  } else if (raw.endsWith('*')) {
    ending = '*'
    body = raw.slice(0, -1)
  }

  if (ending) {
    if (!/^\d$/.test(body)) {
      return `“${raw}”: “${ending}” tiene que ir después de un solo dígito, como 9*, 4> o 4*<.`
    }
    const digit = Number(body)
    if (digit === 0) {
      // No hay subida ni bajada que pase por el cero, y "000" es el monto 0,
      // que la forma exacta ya sabe decir.
      return `“${raw}”: para el precio cero escribe 0 a secas.`
    }
    if (ending === '*') {
      // Nueve repeticiones son 999999999 — más allá de cualquier precio que un
      // marketplace imprima, que es donde una repetición deja de significar algo.
      return {
        source: raw,
        digits: Array.from({ length: 9 }, (_, index) => body.repeat(index + 1)),
        text: '',
      }
    }
    const step = ending.endsWith('>') ? 1 : -1
    return {
      source: raw,
      digits: ending.startsWith('*') ? partialRuns(digit, step) : [run(digit, step)],
      text: '',
    }
  }

  if (/^\d+$/.test(body)) {
    // Normalizado, para que "0012" y "12" sean un mismo patrón.
    return { source: raw, digits: [String(Number(body))], text: '' }
  }

  const folded = fold(body)
  if (!folded) return `“${raw}” no tiene nada que comparar.`
  return { source: raw, digits: [], text: folded }
}

/**
 * Los problemas de una lista entera, uno por patrón malo.
 *
 * Todos y no solo el primero: a quien escribió mal dos de seis hay que
 * decírselo de una vez. Volver al formulario una vez por error es exactamente
 * cómo un formulario se gana su fama.
 */
export function validatePatterns(patterns: string[]): string[] {
  const problems: string[] = []
  for (const pattern of patterns) {
    if (!pattern.trim()) continue
    const compiled = compilePattern(pattern)
    if (typeof compiled === 'string') problems.push(compiled)
  }
  return problems
}

/**
 * Qué excluye un patrón, en palabras, para mostrarlo junto a lo que se escribe.
 *
 * Los ejemplos son la mitad de la ayuda: "un dígito repetido" es abstracto,
 * "9, 99, 999…" se entiende de una.
 */
export function describePattern(pattern: string): string {
  const compiled = compilePattern(pattern)
  if (typeof compiled === 'string') return compiled
  if (!compiled.digits.length) return `el texto exacto “${compiled.text}”`
  if (compiled.digits.length === 1) return `el monto ${compiled.digits[0]}`
  const shown = compiled.digits.slice(0, 4).join(', ')
  return `${shown}${compiled.digits.length > 4 ? '…' : ''}`
}

/** Los ejemplos que van bajo el campo. Las seis formas, una por fila. */
export const PATTERN_EXAMPLES: { pattern: string; meaning: string }[] = [
  { pattern: '9*', meaning: '9, 99, 999, 9999…' },
  { pattern: '1*', meaning: '1, 11, 111…' },
  { pattern: '4>', meaning: '456789' },
  { pattern: '4<', meaning: '4321' },
  { pattern: '4*>', meaning: '4, 45, 456, 4567…' },
  { pattern: '123456', meaning: 'ese monto exacto' },
  { pattern: 'gratis', meaning: 'ese texto exacto' },
]
