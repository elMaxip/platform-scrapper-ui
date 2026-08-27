// Main view: one card per product group.

import type { Group, GroupKind } from '../lib/groups'
import { foldText } from '../lib/normalize'
import type { TargetMap } from '../lib/targets'
import { GroupCard } from './GroupCard'
import { EmptyState } from './ui'

/** Qué tarjetas se muestran. `null` es todas. */
export type GroupFilter = GroupKind | null

/**
 * Los filtros, en el orden en que se ofrecen.
 *
 * Tres tipos y no dos porque son tres cosas distintas, no dos con un matiz: las
 * publicaciones que encontró una búsqueda, los seguimientos que el usuario
 * juntó a mano, y el seguimiento suelto, que es una publicación y no un
 * conjunto de nada.
 */
const FILTERS: { value: GroupFilter; label: string }[] = [
  { value: null, label: 'Todos' },
  { value: 'search', label: 'Búsquedas' },
  { value: 'trackerGroup', label: 'Grupos de seguimientos' },
  { value: 'tracker', label: 'Seguimientos' },
]

interface GroupsViewProps {
  groups: Group[]
  /** Target prices per search and platform, read from the config. */
  targets: TargetMap
  query: string
  filter: GroupFilter
  onFilter: (filter: GroupFilter) => void
  onOpen: (group: Group) => void
  onDelete: (group: Group) => void
  onClearQuery: () => void
}

export function GroupsView({
  groups,
  targets,
  query,
  filter,
  onFilter,
  onOpen,
  onDelete,
  onClearQuery,
}: GroupsViewProps) {
  const needle = foldText(query)
  const ofKind = filter ? groups.filter((group) => group.kind === filter) : groups
  const visible = needle
    ? ofKind.filter((group) => foldText(group.name).includes(needle))
    : ofKind

  // Los conteos salen de `groups` y no de `ofKind`: un filtro que dice "0"
  // sobre sí mismo no se puede deshacer sin adivinar cuál era el otro.
  const tally = (kind: GroupFilter) =>
    kind ? groups.filter((group) => group.kind === kind).length : groups.length

  // La barra se muestra siempre que haya algo que separar. Con un solo tipo de
  // tarjeta no separa nada y solo ocupa espacio.
  const kinds = new Set(groups.map((group) => group.kind))
  const bar =
    kinds.size > 1 ? (
      <div className="filterbar" role="group" aria-label="Tipo de resultado">
        {FILTERS.map((option) => {
          const count = tally(option.value)
          if (count === 0 && option.value !== filter) return null
          return (
            <button
              key={option.label}
              type="button"
              className={`filterbar__btn${option.value === filter ? ' filterbar__btn--on' : ''}`}
              aria-pressed={option.value === filter}
              onClick={() => onFilter(option.value)}
            >
              {option.label} <span className="filterbar__count">{count}</span>
            </button>
          )
        })}
      </div>
    ) : null

  if (visible.length === 0) {
    return (
      <>
        {bar}
        {needle ? (
          <EmptyState
            title="Sin coincidencias"
            message={`Ningún grupo coincide con “${query}”.`}
            action={
              <button type="button" className="btn" onClick={onClearQuery}>
                Limpiar búsqueda
              </button>
            }
          />
        ) : filter ? (
          <EmptyState
            title="Nada de este tipo"
            message="No hay ningún resultado de esta clase todavía."
            action={
              <button type="button" className="btn" onClick={() => onFilter(null)}>
                Ver todos
              </button>
            }
          />
        ) : (
          <EmptyState
            title="Todavía no hay publicaciones"
            message="El scraper aún no ha registrado resultados, o los que había fueron eliminados. Agrega ítems de búsqueda en la configuración del monitor y déjalo correr."
          />
        )}
      </>
    )
  }

  return (
    <>
      {bar}
      <div className="grid">
        {visible.map((group) => (
          <GroupCard
            key={group.id}
            group={group}
            targets={targets}
            onOpen={() => onOpen(group)}
            onDelete={() => onDelete(group)}
          />
        ))}
      </div>
    </>
  )
}
