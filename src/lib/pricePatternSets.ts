// Patrones de precios guardados: la misma lista, escrita una vez.
//
// Los patrones de precios excluidos casi nunca son de una búsqueda. Son del
// mercado: la fila de nueves que alguien tecleó para pasar un campo obligatorio,
// el 123456 de quien caminó por el teclado, el 0 que significa que la
// publicación es en realidad un aviso. Las mismas tres o cuatro reglas se
// quieren en todas las búsquedas, y hasta ahora había que reescribirlas en cada
// una. Una regla reescrita se desvía: una búsqueda excluye `9*` y la de al lado
// excluye `99999`, y el grupo que se quedó con el relleno adentro es
// justamente aquel cuyo promedio nadie puede creer.
//
// Es la misma forma que las regiones guardadas, y a propósito: una sección con
// nombre (`[price_patterns.<nombre>]`), elegida por ese nombre desde la
// búsqueda, y resuelta a los valores reales antes de que corra nada
// (`expand_price_patterns` en config.py). Nada más abajo aprende un concepto
// nuevo — el filtro sigue leyendo una sola lista plana de patrones, y la
// pantalla de "lo que el scraper está corriendo de verdad" muestra esa lista
// resuelta y no el nombre.
//
// Por qué una referencia y no una copia. Editar el conjunto tiene que cambiar
// las búsquedas que lo usan: eso *es* lo reutilizable. Lo que no puede pasar es
// que una referencia quede rota, y de eso se encargan tres cosas, las mismas
// que protegen a las regiones: renombrar arrastra el nombre nuevo a cada
// búsqueda que lo nombraba (`renamePricePatternSetEdits`), eliminar se rechaza
// mientras alguna lo use (`pricePatternSetUsage`), y el backend rechaza por
// nombre un conjunto que no existe en vez de ignorarlo en silencio.
//
// La sintaxis de los patrones está en `pricePatterns.ts`, que no sabe nada de
// esto: compila texto y ya.

import type { ConfigSection } from '../api/config'
import type { TomlValue } from './toml'
import { validatePatterns } from './pricePatterns'

export interface PricePatternSetDraft {
  /** La clave `[price_patterns.<name>]`. Con esto la elige una búsqueda. */
  name: string
  /** Solo para que el usuario la reconozca. El filtro nunca la lee. */
  description: string
  patterns: string[]
}

export function emptyPricePatternSet(): PricePatternSetDraft {
  return { name: '', description: '', patterns: [] }
}

function asStringList(value: unknown): string[] {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) return value.map((entry) => String(entry))
  return [String(value)]
}

/** Lee una sección `[price_patterns.*]` a la forma que edita el formulario. */
export function pricePatternSetFromSection(section: ConfigSection): PricePatternSetDraft {
  const fields = section.fields ?? {}
  return {
    name: section.suffix,
    description: String(fields.description ?? ''),
    patterns: asStringList(fields.patterns),
  }
}

export function pricePatternSetToFields(
  draft: PricePatternSetDraft,
): Record<string, TomlValue | undefined> {
  const patterns = draft.patterns.map((pattern) => pattern.trim()).filter(Boolean)
  return {
    description: draft.description.trim() || undefined,
    patterns: patterns.length ? patterns : undefined,
  }
}

// El mismo alfabeto que acepta un nombre de región: es una clave TOML que
// además se escribe a mano en el archivo, y una con acentos o puntos obliga a
// comillas donde nadie las espera.
const NAME = /^[A-Za-z0-9 _-]+$/

export function validatePricePatternSet(draft: PricePatternSetDraft): string | null {
  const name = draft.name.trim()
  if (!name) return 'Ponle un nombre a la lista de patrones.'
  if (!NAME.test(name)) {
    return 'El nombre solo puede tener letras sin acento, números, espacios, guiones y guiones bajos.'
  }

  const patterns = draft.patterns.map((pattern) => pattern.trim()).filter(Boolean)
  // Una lista vacía la rechaza el backend, y con razón: una sección que no
  // excluye nada no es un ajuste, es un nombre que aparece en todos los
  // selectores y no hace nada.
  if (!patterns.length) return 'Agrega al menos un patrón.'

  const problems = validatePatterns(patterns)
  if (problems.length) return problems.join(' ')
  return null
}

/** Lo que guarda una lista, en una línea, para su fila. */
export function pricePatternSetSummary(draft: PricePatternSetDraft): string {
  if (!draft.patterns.length) return 'sin patrones'
  const shown = draft.patterns.slice(0, 4).join(', ')
  return draft.patterns.length > 4 ? `${shown} y ${draft.patterns.length - 4} más` : shown
}

/**
 * Los patrones que aportan los conjuntos elegidos, en orden y sin repetir.
 *
 * Espeja `expand_price_patterns` del backend, y sirve para lo mismo que
 * `describePattern`: mostrar en el formulario lo que la búsqueda va a excluir de
 * verdad, no el nombre de una lista que hay que ir a mirar a otra pantalla.
 */
export function resolvePatterns(
  sets: PricePatternSetDraft[],
  chosen: string[],
  own: string[] = [],
): string[] {
  const resolved: string[] = []
  for (const name of chosen) {
    const found = sets.find((set) => set.name === name)
    if (!found) continue
    resolved.push(...found.patterns)
  }
  resolved.push(...own)
  return [...new Set(resolved)]
}

/**
 * Los patrones propios que ya aporta un conjunto elegido.
 *
 * Es la inconsistencia que los conjuntos existen para quitar: una búsqueda que
 * nombra “basura” y además tiene escrito `9*` a mano. El backend deduplica al
 * resolver, así que no rompe nada — pero la copia queda en el archivo, y el día
 * que alguien saque `9*` del conjunto la búsqueda va a seguir excluyéndolo sin
 * que nada lo diga. Se avisa en el formulario, donde todavía se puede arreglar.
 */
export function duplicatedPatterns(
  sets: PricePatternSetDraft[],
  chosen: string[],
  own: string[],
): string[] {
  const fromSets = new Set(resolvePatterns(sets, chosen))
  return own.map((pattern) => pattern.trim()).filter((pattern) => fromSets.has(pattern))
}
