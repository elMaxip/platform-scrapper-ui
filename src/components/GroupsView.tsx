// Main view: one card per product group.

import type { Group } from '../lib/groups'
import { foldText } from '../lib/normalize'
import type { TargetMap } from '../lib/targets'
import { GroupCard } from './GroupCard'
import { EmptyState } from './ui'

interface GroupsViewProps {
  groups: Group[]
  /** Target prices per search and platform, read from the config. */
  targets: TargetMap
  query: string
  onOpen: (group: Group) => void
  onDelete: (group: Group) => void
  onClearQuery: () => void
}

export function GroupsView({
  groups,
  targets,
  query,
  onOpen,
  onDelete,
  onClearQuery,
}: GroupsViewProps) {
  const needle = foldText(query)
  const visible = needle ? groups.filter((group) => foldText(group.name).includes(needle)) : groups

  if (visible.length === 0) {
    return needle ? (
      <EmptyState
        title="Sin coincidencias"
        message={`Ningún grupo coincide con “${query}”.`}
        action={
          <button type="button" className="btn" onClick={onClearQuery}>
            Limpiar búsqueda
          </button>
        }
      />
    ) : (
      <EmptyState
        title="Todavía no hay publicaciones"
        message="El scraper aún no ha registrado resultados, o los que había fueron eliminados. Agrega ítems de búsqueda en la configuración del monitor y déjalo correr."
      />
    )
  }

  return (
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
  )
}
