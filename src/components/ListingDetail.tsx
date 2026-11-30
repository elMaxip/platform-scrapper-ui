// Everything the scraper knows about one listing.
//
// The observation record carries more than the marketplace snapshot: when it
// was first and last seen, how many sightings, which searches turned it up, the
// AI verdict, who was notified, the price series and a diff log of every field
// that changed between sightings. All of it is shown, and only what the record
// actually holds — empty fields are dropped rather than filled in.
//
// The layout is the «Ficha» of the design: the photo in its own panel on the
// left, with the way out to the marketplace in its notch; on the right the
// title, the big price, the two actions, the price history in the lit panel and
// then the facts as a two-column list. What the mock-up does not draw (the AI
// verdict, the change log, the raw price) keeps its place below, in the same
// system.

import type { ReactNode } from 'react'
import type { Listing } from '../lib/normalize'
import { cleanField, formatDateTime, formatPrice, formatRelative } from '../lib/format'
import { toSeries } from '../lib/priceChart'
import { changeSinceFirst, spanDays, spanLabel, splitPrice } from '../lib/priceHistory'
import { Icon } from './icons'
import { SafeImage } from './SafeImage'
import { Sparkline } from './Sparkline'
import { evaluatedByAi } from '../lib/rating'

/** A long scraped value, shortened for the change log. */
function shorten(value: unknown, max = 90): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return '—'
  return text.length > max ? `${text.slice(0, max)}…` : text
}

const FIELD_LABELS: Record<string, string> = {
  title: 'Título',
  price: 'Precio',
  description: 'Descripción',
  location: 'Ubicación',
  seller: 'Vendedor',
  condition: 'Estado',
  image: 'Imagen',
}

interface FactProps {
  label: string
  children: ReactNode
  wide?: boolean
}

function Fact({ label, children, wide }: FactProps) {
  return (
    <div className={`fact${wide ? ' fact--wide' : ''}`}>
      <dt className="fact__label">{label}</dt>
      <dd className="fact__value">{children}</dd>
    </div>
  )
}

interface ListingDetailProps {
  listing: Listing
  onDelete: () => void
}

export function ListingDetail({ listing, onDelete }: ListingDetailProps) {
  const description = cleanField(listing.description)
  const location = cleanField(listing.location)
  const seller = cleanField(listing.seller)
  const condition = cleanField(listing.condition)
  // Only an evaluation an AI actually made: without one the monitor stores a
  // placeholder (score 5, "Not evaluated by AI"), see lib/rating.ts.
  const rating = evaluatedByAi(listing.rating) ? listing.rating : null
  const notified = Object.entries(listing.notified ?? {})
  const pricePoints = listing.price_points ?? []
  const history = listing.history ?? []
  const currency = listing.priceCurrency
  const price = formatPrice(listing.priceValue, currency)
  // The symbol is set small beside the digits, as in the design's big figure;
  // a price without one ("450.000", "Sin precio") is shown exactly as written.
  const priceParts = splitPrice(price)

  // The two sentences above the chart are read off the same series it draws,
  // so the words and the line cannot disagree. With fewer than two readings
  // the chart says so itself and there is no change to put in words.
  const series = toSeries(pricePoints)
  const span = spanLabel(spanDays(series, listing.lastSeenMs))
  const sinceFirst = changeSinceFirst(series)

  return (
    <article className="ficha">
      <div className="ficha__media">
        <div className="ficha__photo">
          {/* The way out sits in the photo's notch, as in the design; the full
              button stays among the actions for whoever looks there first. */}
          {listing.post_url && (
            <div className="notch">
              <a
                className="icon-btn"
                href={listing.post_url}
                target="_blank"
                rel="noreferrer noopener"
                title={`Abrir en ${listing.source.label}`}
                aria-label={`Abrir en ${listing.source.label}`}
              >
                <Icon name="external" size={17} />
              </a>
            </div>
          )}
          <SafeImage src={listing.image} alt={listing.title} variant="detail" />
        </div>
      </div>

      <div className="ficha__main">
        <header className="ficha__header">
          <h1 className="ficha__title">{listing.title}</h1>
          <div className="ficha__price">
            <span className="detail__price-value num">
              {priceParts.symbol && <sup>{priceParts.symbol}</sup>}
              {priceParts.amount}
            </span>
            {listing.priceDropValue !== null && (
              <span className="ficha__move ficha__move--down">
                <Icon name="down" size={15} />
                {`Bajó ${formatPrice(listing.priceDropValue, currency)} desde `}
                {formatPrice(listing.previousPriceValue, currency)}
              </span>
            )}
            {listing.priceRiseValue !== null && (
              <span className="ficha__move ficha__move--up">
                <Icon name="up" size={15} />
                {`Subió ${formatPrice(listing.priceRiseValue, currency)} desde `}
                {formatPrice(listing.previousPriceValue, currency)}
              </span>
            )}
          </div>
          {/* Lo único que no se ve en otra parte de la ficha: que los filtros
              de la búsqueda la descartaron. La plataforma, el grupo, el estado
              y el puntaje ya están en la miga, en los datos o en su panel. */}
          {!listing.matched && (
            <p className="ficha__price-notes">Descartada por los filtros de la búsqueda</p>
          )}
        </header>

        <div className="detail__actions">
          {listing.post_url && (
            <a
              className="btn btn--primary"
              href={listing.post_url}
              target="_blank"
              rel="noreferrer noopener"
            >
              <Icon name="external" size={16} />
              Abrir en {listing.source.label}
            </a>
          )}
          <button type="button" className="btn btn--danger" onClick={onDelete}>
            <Icon name="trash" size={16} />
            Eliminar
          </button>
        </div>

        {pricePoints.length > 0 && (
          <section className="panel panel--lit ficha__chart">
            <div>
              {span && <span className="panel__over">{span}</span>}
              <h2 className="panel__title">Historial de precios</h2>
            </div>
            {sinceFirst !== 0 && (
              <span className={`ficha__since ficha__since--${sinceFirst < 0 ? 'down' : 'up'}`}>
                {`${formatPrice(Math.abs(sinceFirst), currency)} ${
                  sinceFirst < 0 ? 'menos' : 'más'
                } que cuando apareció`}
              </span>
            )}
            {/* The same chart as on the card, with room to breathe. It reads
                the series the record already carries, so opening a listing
                costs no extra request — and every point of it is reachable
                with the cursor, which is why the list that used to repeat the
                series underneath is gone. */}
            <div className="detail__trend">
              <Sparkline
                points={pricePoints}
                currency={currency}
                variant="detail"
                until={listing.lastSeenMs}
              />
            </div>
          </section>
        )}

        <section aria-labelledby="ficha-datos">
          <h2 className="sr-only" id="ficha-datos">
            Datos de la publicación
          </h2>
          <dl className="facts ficha__facts">
            {/* The raw line already reads "comuna, región"; splitting it out
                again below would just repeat half of it. */}
            {location && <Fact label="Ubicación">{location}</Fact>}
            {seller && <Fact label="Vendedor">{seller}</Fact>}
            {condition && <Fact label="Estado">{condition}</Fact>}
            <Fact label="Vista por primera vez">{formatRelative(listing.firstSeenMs)}</Fact>
            <Fact label="Última revisión">{formatRelative(listing.lastSeenMs)}</Fact>
            {listing.priceChanges > 0 && (
              <Fact label="Cambios de precio">{listing.priceChanges}</Fact>
            )}
            {notified.length > 0 && (
              <Fact label="Avisada a" wide>
                {notified.map(([user, when]) => `${user}, el ${formatDateTime(when)}`).join(' · ')}
              </Fact>
            )}
          </dl>
        </section>

        {description && (
          <>
            <div className="ficha__sep" />
            <section className="ficha__section">
              <h2 className="panel__title">Descripción</h2>
              <p className="detail__description">{description}</p>
            </section>
          </>
        )}

        {rating && (
          <section className="panel ficha__panel">
            <h2 className="panel__title">Evaluación de la IA</h2>
            <dl className="facts ficha__facts">
              {typeof rating.score === 'number' && (
                <Fact label="Puntaje">{`${rating.score}/5`}</Fact>
              )}
              {cleanField(rating.name) && <Fact label="Modelo">{rating.name}</Fact>}
              {rating.ts && <Fact label="Evaluada el">{formatDateTime(rating.ts)}</Fact>}
              {cleanField(rating.conclusion) && (
                <Fact label="Conclusión" wide>
                  {rating.conclusion}
                </Fact>
              )}
              {cleanField(rating.comment) && (
                <Fact label="Comentario" wide>
                  {rating.comment}
                </Fact>
              )}
            </dl>
          </section>
        )}

        {history.length > 0 && (
          <section className="panel ficha__panel">
            <h2 className="panel__title">Cambios detectados</h2>
            <ul className="timeline">
              {history.map((entry, index) => (
                <li className="timeline__row timeline__row--stacked" key={`${entry.ts}-${index}`}>
                  <span className="timeline__when">{formatDateTime(entry.ts)}</span>
                  <ul className="timeline__changes">
                    {Object.entries(entry.changes ?? {}).map(([field, change]) => (
                      <li key={field}>
                        <strong>{FIELD_LABELS[field] ?? field}:</strong>{' '}
                        <span className="timeline__from">{shorten(change.from)}</span>
                        {' → '}
                        <span>{shorten(change.to)}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </article>
  )
}
