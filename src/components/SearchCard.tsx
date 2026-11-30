// One configured search, summarized — including where it runs and what each
// platform was told that the others were not.
//
// The platform table is the heart of the card: the same product is asked for
// differently on Facebook and in a store, and one row per platform shows that
// difference column by column. Everything on the card comes from the draft
// (`lib/searchCard.ts`), so it says what the file says and nothing it guessed.

import { useState } from 'react'
import type { MarketplaceInfo } from '../lib/platforms'
import type { SearchDraft } from '../lib/searchConfig'
import { aiText, exclusionChips, platformRows, previewList, scheduleLine } from '../lib/searchCard'
import { Icon } from './icons'

interface SearchCardProps {
  draft: SearchDraft
  /** Every configured marketplace, in file order. */
  marketplaces: MarketplaceInfo[]
  /** The global schedule in words, for a search that follows it. */
  globalSchedule: string
  /** How many listings this search has produced, when there are any. */
  resultsCount: number
  onEdit: () => void
  onDelete: () => void
  onOpenResults: () => void
}

/** A list of chips that folds after a few, with a "+N más" that unfolds it. */
function ChipList({
  values,
  label,
  tone,
}: {
  values: { text: string; title?: string }[]
  label: string
  tone?: 'no'
}) {
  const [expanded, setExpanded] = useState(false)
  const { shown, hidden } = previewList(values, expanded)
  return (
    <div className="chips">
      {shown.map((value) => (
        <span
          className={`chip search-card__chip${tone ? ` search-card__chip--${tone}` : ''}`}
          key={`${value.title ?? ''}:${value.text}`}
          title={value.title ? `${value.text} — ${value.title}` : value.text}
        >
          <span className="search-card__chip-text">{value.text}</span>
        </span>
      ))}
      {hidden > 0 && (
        <button
          type="button"
          className="chip search-card__more"
          aria-label={`Ver las ${values.length} ${label}`}
          onClick={() => setExpanded(true)}
        >
          +{hidden} más
        </button>
      )}
    </div>
  )
}

export function SearchCard({
  draft,
  marketplaces,
  globalSchedule,
  resultsCount,
  onEdit,
  onDelete,
  onOpenResults,
}: SearchCardProps) {
  const rows = platformRows(draft, marketplaces)
  const exclusions = exclusionChips(draft)
  const schedule = scheduleLine(draft, globalSchedule)
  const ai = aiText(draft)
  // The count goes in the label only when it is hidden behind "+N más":
  // otherwise it is the number of chips right below it.
  const phrasesFolded = previewList(draft.search_phrases, false).hidden > 0
  const exclusionsFolded = previewList(exclusions, false).hidden > 0

  return (
    <article className="panel search-card">
      <div className="notch">
        <button
          type="button"
          className="icon-btn icon-btn--danger"
          aria-label={`Eliminar ${draft.name}`}
          title="Eliminar búsqueda"
          onClick={onDelete}
        >
          <Icon name="trash" size={17} />
        </button>
      </div>

      <header className="search-card__head">
        <h3 className="search-card__title">{draft.name}</h3>
        {rows.length === 0 && (
          <span className="search-card__warn">
            No corre en ninguna plataforma. Edítala para activar una.
          </span>
        )}
      </header>

      {/* One search, several platforms: say which ones, and what each one
          was asked. */}
      {rows.length > 0 && (
        <div className="search-card__table-wrap">
          <table className="search-card__table">
            <thead>
              <tr>
                <th scope="col">Plataforma</th>
                <th scope="col">Precio</th>
                <th scope="col">Estado</th>
                <th scope="col">Dónde</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.name}>
                  <td className="search-card__platform">
                    <span className="search-card__dot" aria-hidden="true" />
                    {row.label}
                  </td>
                  <td>
                    <span className="num">{row.price}</span>
                    {row.priceNotes.length > 0 && (
                      <span className="search-card__note">{row.priceNotes.join(' · ')}</span>
                    )}
                  </td>
                  <td className="search-card__nowrap">{row.condition}</td>
                  <td className="search-card__where">{row.where}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="search-card__facts search-card__facts--wide">
        <div className="search-card__fact">
          <span className="search-card__label">
            Busca estas frases{phrasesFolded ? ` (${draft.search_phrases.length})` : ''}
          </span>
          {draft.search_phrases.length > 0 ? (
            <ChipList
              label="frases"
              values={draft.search_phrases.map((phrase) => ({ text: phrase }))}
            />
          ) : (
            <span className="search-card__value search-card__value--dim">Ninguna</span>
          )}
        </div>
        <div className="search-card__fact">
          <span className="search-card__label">
            Descarta si menciona{exclusionsFolded ? ` (${exclusions.length})` : ''}
          </span>
          {exclusions.length > 0 ? (
            <ChipList
              label="palabras descartadas"
              tone="no"
              values={exclusions.map((entry) => ({ text: entry.word, title: entry.scope }))}
            />
          ) : (
            <span className="search-card__value search-card__value--dim">Nada</span>
          )}
        </div>
      </div>

      <div className="search-card__facts">
        <div className="search-card__fact">
          <span className="search-card__label">Cuándo corre</span>
          {/* Propia en azul: es la que deja de seguir a Ajustes, y la que hay
              que poder encontrar cuando la global cambia y esta no. */}
          <span className={`search-card__value${schedule.own ? ' search-card__value--next' : ''}`}>
            {schedule.text}
          </span>
        </div>
        <div className="search-card__fact">
          <span className="search-card__label">Avisa a</span>
          {draft.notify.length > 0 ? (
            <span className="search-card__value">{draft.notify.join(', ')}</span>
          ) : (
            // Sin nadie marcado, el monitor avisa a todos los usuarios.
            <span className="search-card__value search-card__value--dim">Todos los usuarios</span>
          )}
        </div>
        <div className="search-card__fact">
          <span className="search-card__label">Filtro con IA</span>
          <span className={`search-card__value${ai ? '' : ' search-card__value--dim'}`}>
            {ai ?? 'Sin filtro'}
          </span>
        </div>
      </div>

      <div className="search-card__sep" aria-hidden="true" />
      <footer className="search-card__footer">
        {resultsCount > 0 ? (
          <button type="button" className="link-btn search-card__results" onClick={onOpenResults}>
            Ver {resultsCount} {resultsCount === 1 ? 'resultado' : 'resultados'}
          </button>
        ) : (
          <span className="search-card__value search-card__value--dim">Sin resultados guardados</span>
        )}
        <button type="button" className="btn btn--small" onClick={onEdit}>
          Editar
        </button>
      </footer>
    </article>
  )
}
