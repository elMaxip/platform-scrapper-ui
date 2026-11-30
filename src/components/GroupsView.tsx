// Main view: what is worth a look right now, then one card per product group.

import { useState } from 'react'
import type { Group } from '../lib/groups'
import { formatPrice } from '../lib/format'
import { foldText } from '../lib/normalize'
import type { GroupFilter, Opportunity } from '../lib/overview'
import {
  bestOpportunity,
  groupLowSeries,
  isLowestOf,
  matchesFilter,
  weekActivity,
} from '../lib/overview'
import { INSET, layoutSeries } from '../lib/priceChart'
import type { TargetMap } from '../lib/targets'
import { GroupCard } from './GroupCard'
import { Icon } from './icons'
import { EmptyState } from './ui'

export type { GroupFilter } from '../lib/overview'

/**
 * Los filtros, en el orden en que se ofrecen: primero los que miran el precio,
 * que son la pregunta de esta pantalla, y después los de tipo (ver
 * `GroupFilter`).
 */
const FILTERS: { value: GroupFilter; label: string }[] = [
  { value: null, label: 'Todos' },
  { value: 'under', label: 'Bajo el objetivo' },
  { value: 'drops', label: 'Con bajadas' },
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
  const ofKind = groups.filter((group) => matchesFilter(group, filter, targets))
  const visible = needle
    ? ofKind.filter((group) => foldText(group.name).includes(needle))
    : ofKind

  // Los conteos salen de `groups` y no de `ofKind`: un filtro que dice "0"
  // sobre sí mismo no se puede deshacer sin adivinar cuál era el otro.
  const tally = (value: GroupFilter) =>
    groups.filter((group) => matchesFilter(group, value, targets)).length

  // Un filtro que no separaría nada no se ofrece: uno en cero no tiene qué
  // mostrar, y uno que deja pasar a todas es "Todos" con otro nombre. El
  // elegido se queda aunque cumpla eso, para poder salir de él.
  const offered = FILTERS.filter((option) => {
    if (option.value === null || option.value === filter) return true
    const count = tally(option.value)
    return count > 0 && count < groups.length
  })
  const bar = groups.length ? (
    <div className="filterbar">
      {offered.length > 1 ? (
        <div className="filterbar__group" role="group" aria-label="Filtrar resultados">
          {offered.map((option) => (
            <button
              key={option.label}
              type="button"
              className={`filterbar__btn${option.value === filter ? ' filterbar__btn--on' : ''}`}
              aria-pressed={option.value === filter}
              onClick={() => onFilter(option.value)}
            >
              {option.label}
              {option.value !== null && (
                <span className="filterbar__count">{tally(option.value)}</span>
              )}
            </button>
          ))}
        </div>
      ) : (
        <span />
      )}
    </div>
  ) : null

  // Fixed for the life of the screen rather than read on every render: the
  // week's buckets only move at midnight, and a render must stay pure.
  const [now] = useState(() => Date.now())
  const overview = groups.length ? (
    <Overview groups={groups} targets={targets} now={now} />
  ) : null

  if (visible.length === 0) {
    return (
      <>
        {overview}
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
      {overview}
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

/**
 * La franja de arriba: la mejor oportunidad del momento y lo que entró en la
 * semana, lado a lado. Sin oportunidad (ningún grupo con dos precios que
 * comparar) la semana ocupa el ancho entero en vez de dejar un hueco.
 */
function Overview({ groups, targets, now }: { groups: Group[]; targets: TargetMap; now: number }) {
  const best = bestOpportunity(groups, targets)
  const week = weekActivity(
    groups.flatMap((group) => group.listings),
    now,
  )
  const peak = Math.max(...week.days.map((day) => day.count), 1)
  const busiest = week.total ? week.days.reduce((a, b) => (b.count > a.count ? b : a)) : null

  return (
    <div className="overview">
      {best && <BestCard best={best} now={now} />}
      <section className="panel overview__week" aria-label="Publicaciones nuevas de los últimos 7 días">
        <div>
          <span className="panel__over">Últimos 7 días</span>
          <h2 className="panel__title">Publicaciones nuevas</h2>
        </div>
        <span className="overview__total num">{week.total}</span>
        <span className="overview__drops">
          <Icon name="down" size={15} />
          <span>
            <b className="num">{week.drops}</b>{' '}
            {week.drops === 1 ? 'bajó de precio' : 'bajaron de precio'}
          </span>
        </span>
        <div className="overview__days">
          {week.days.map((day) => (
            <div
              className={`overview__day${day === busiest ? ' overview__day--peak' : ''}`}
              key={day.start}
              title={`${day.count} ${day.count === 1 ? 'nueva' : 'nuevas'}`}
            >
              <span className="overview__day-count num">{day.count}</span>
              <span
                className="overview__day-bar"
                style={{ height: `${Math.max(6, Math.round((day.count / peak) * 58))}px` }}
              />
              <span className="overview__day-label">{day.label}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

const CHART_WIDTH = 600
const CHART_HEIGHT = 120

/** "La mejor oportunidad ahora", con el mínimo del grupo de los últimos 30 días. */
function BestCard({ best, now }: { best: Opportunity; now: number }) {
  const { group, listing } = best
  const currency = group.currency
  const where = best.basis === 'target' ? best.reading.label : listing.source.label
  const low = groupLowSeries(group, now)
  const lowest = isLowestOf(low, best.price)
  // Escalones y no curva, como todo gráfico de precios de la app: un precio se
  // mantiene hasta el siguiente. A diferencia del de la ficha este sí lleva
  // relleno, porque es la pieza destacada de la pantalla y el diseño lo pinta
  // así; el color es el naranja del acento y no el verde/coral de una serie,
  // porque no dice si subió o bajó sino dónde está el piso del grupo.
  const layout =
    low.length > 0
      ? layoutSeries({ samples: low, timed: true }, CHART_WIDTH, CHART_HEIGHT - 10, now)
      : null
  const area = layout?.path ? `${layout.path} V${CHART_HEIGHT} H${INSET} Z` : ''

  return (
    <a
      className="panel panel--lit overview__best"
      href={`#/grupo/${encodeURIComponent(group.id)}/${encodeURIComponent(listing.key)}`}
    >
      <div>
        <span className="panel__over">La mejor oportunidad ahora</span>
        <h2 className="panel__title overview__best-title">
          <span className="overview__best-name">{group.name}</span> en {where}
        </h2>
      </div>
      <div className="overview__figures">
        <span className="overview__price num">
          <sup>$</sup>
          {formatPrice(best.price, currency).replace(/^\$\s?/, '')}
        </span>
        {best.basis === 'target' && (
          <div className="stat">
            <span className="stat__label">Tu objetivo</span>
            <span className="stat__value num">{formatPrice(best.reading.target, currency)}</span>
          </div>
        )}
        <div className="stat">
          <span className="stat__label">Promedio del grupo</span>
          <span className="stat__value num">{formatPrice(group.avgPrice, currency)}</span>
        </div>
        {best.basis === 'average' && (
          <div className="stat">
            <span className="stat__label">Máximo del grupo</span>
            <span className="stat__value num">{formatPrice(group.maxPrice, currency)}</span>
          </div>
        )}
      </div>
      <span className="overview__verdict">
        <Icon name="down" size={15} />
        <span>
          {best.difference === 0 ? (
            'Justo en tu objetivo'
          ) : (
            <>
              <b className="num">{formatPrice(Math.abs(best.difference), currency)}</b>
              {best.basis === 'target' ? ' bajo tu objetivo' : ' bajo el promedio del grupo'}
            </>
          )}
          {lowest && ', el más bajo en 30 días'}
        </span>
      </span>
      {layout?.path && (
        <svg
          className="overview__chart"
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="overview-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--accent)" stopOpacity="0.22" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <g transform="translate(0 6)">
            <path d={area} fill="url(#overview-fill)" />
            <path
              d={layout.path}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        </svg>
      )}
    </a>
  )
}
