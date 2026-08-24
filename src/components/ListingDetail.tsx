// Everything the scraper knows about one listing.
//
// The observation record carries more than the marketplace snapshot: when it
// was first and last seen, how many sightings, which searches turned it up, the
// AI verdict, who was notified, the price series and a diff log of every field
// that changed between sightings. All of it is shown, and only what the record
// actually holds — empty fields are dropped rather than filled in.

import type { ReactNode } from 'react'
import type { Listing } from '../lib/normalize'
import { cleanField, formatDateTime, formatPrice, formatRelative } from '../lib/format'
import { parsePrice } from '../lib/normalize'
import { SafeImage } from './SafeImage'
import { Sparkline } from './Sparkline'
import { Badge } from './ui'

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
}

function Fact({ label, children }: FactProps) {
  return (
    <div className="fact">
      <dt className="fact__label">{label}</dt>
      <dd className="fact__value">{children}</dd>
    </div>
  )
}

interface ListingDetailProps {
  listing: Listing
  groupName: string
  onDelete: () => void
}

export function ListingDetail({ listing, groupName, onDelete }: ListingDetailProps) {
  const description = cleanField(listing.description)
  const location = cleanField(listing.location)
  const seller = cleanField(listing.seller)
  const condition = cleanField(listing.condition)
  const rating = listing.rating
  const notified = Object.entries(listing.notified ?? {})
  const pricePoints = listing.price_points ?? []
  const history = listing.history ?? []
  const price = formatPrice(listing.priceValue, listing.priceCurrency)
  // The raw string is kept alongside the parsed number: it is what the
  // marketplace actually printed, and it also carries the struck-through
  // original price when there was one ("$180.000 | $200.000").
  const rawPrice = cleanField(listing.price)
  const showRaw = rawPrice !== null && rawPrice !== price
  const lowerBefore =
    listing.priceLowestEver !== null &&
    listing.priceValue !== null &&
    listing.priceLowestEver < listing.priceValue

  return (
    <article className="detail">
      <div className="detail__media">
        <SafeImage src={listing.image} alt={listing.title} variant="detail" />
      </div>

      <div className="detail__main">
        <header className="detail__header">
          <h1 className="detail__title">{listing.title}</h1>
          <div className="detail__price">
            <span className="detail__price-value">{price}</span>
            {showRaw && <span className="detail__price-raw">registrado como “{rawPrice}”</span>}
            {lowerBefore && (
              <span className="detail__price-raw">
                mínimo histórico {formatPrice(listing.priceLowestEver, listing.priceCurrency)}
              </span>
            )}
            {listing.priceDropValue !== null && (
              <span className="detail__price-move detail__price-move--down">
                {`↓ Bajó ${formatPrice(listing.priceDropValue, listing.priceCurrency)} desde `}
                {formatPrice(listing.previousPriceValue, listing.priceCurrency)}
              </span>
            )}
            {listing.priceRiseValue !== null && (
              <span className="detail__price-move detail__price-move--up">
                {`↑ Subió ${formatPrice(listing.priceRiseValue, listing.priceCurrency)} desde `}
                {formatPrice(listing.previousPriceValue, listing.priceCurrency)}
              </span>
            )}
          </div>
          <div className="detail__badges">
            <Badge tone={`source-${listing.source.id}`}>{listing.source.label}</Badge>
            <Badge tone="muted">{groupName}</Badge>
            {condition && <Badge>{condition}</Badge>}
            {!listing.matched && <Badge tone="muted">No coincide con el filtro</Badge>}
            {typeof rating?.score === 'number' && (
              <Badge tone={rating.score >= 4 ? 'good' : 'muted'}>{`IA ${rating.score}/5`}</Badge>
            )}
          </div>
        </header>

        <div className="detail__actions">
          {listing.post_url && (
            <a
              className="btn btn--primary"
              href={listing.post_url}
              target="_blank"
              rel="noreferrer noopener"
            >
              Abrir en {listing.source.label}
            </a>
          )}
          <button type="button" className="btn btn--danger" onClick={onDelete}>
            Eliminar publicación
          </button>
        </div>

        <section className="panel">
          <h2 className="panel__title">Datos de la publicación</h2>
          <dl className="facts">
            {/* The raw line already reads "comuna, región"; splitting it out
                again below would just repeat half of it. */}
            {location && <Fact label="Ubicación">{location}</Fact>}
            {seller && <Fact label="Vendedor">{seller}</Fact>}
            {condition && <Fact label="Estado">{condition}</Fact>}
            <Fact label="Marketplace">{listing.source.label}</Fact>
            <Fact label="ID">{listing.id}</Fact>
            {listing.items?.length > 0 && (
              <Fact label="Encontrada en">{listing.items.join(', ')}</Fact>
            )}
            <Fact label="Primera vez vista">
              {formatDateTime(listing.first_seen)}
              <span className="fact__hint">{formatRelative(listing.firstSeenMs)}</span>
            </Fact>
            <Fact label="Última vez vista">
              {formatDateTime(listing.last_seen)}
              <span className="fact__hint">{formatRelative(listing.lastSeenMs)}</span>
            </Fact>
            <Fact label="Veces vista">{listing.seen_count}</Fact>
            {listing.priceChanges > 0 && (
              <Fact label="Cambios de precio">{listing.priceChanges}</Fact>
            )}
            {notified.length > 0 && (
              <Fact label="Notificado a">
                {notified.map(([user, when]) => `${user} (${formatDateTime(when)})`).join(', ')}
              </Fact>
            )}
            {listing.post_url && (
              <Fact label="URL">
                <a
                  className="link"
                  href={listing.post_url}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {listing.post_url.split('?')[0]}
                </a>
              </Fact>
            )}
          </dl>
        </section>

        {description && (
          <section className="panel">
            <h2 className="panel__title">Descripción</h2>
            <p className="detail__description">{description}</p>
          </section>
        )}

        {rating && (
          <section className="panel">
            <h2 className="panel__title">Evaluación de la IA</h2>
            <dl className="facts">
              {typeof rating.score === 'number' && (
                <Fact label="Puntaje">{`${rating.score}/5`}</Fact>
              )}
              {cleanField(rating.conclusion) && (
                <Fact label="Conclusión">{rating.conclusion}</Fact>
              )}
              {cleanField(rating.comment) && <Fact label="Comentario">{rating.comment}</Fact>}
              {cleanField(rating.name) && <Fact label="Modelo">{rating.name}</Fact>}
              {rating.ts && <Fact label="Evaluada el">{formatDateTime(rating.ts)}</Fact>}
            </dl>
          </section>
        )}

        {pricePoints.length > 0 && (
          <section className="panel">
            <h2 className="panel__title">Historial de precios</h2>
            {/* The same sparkline as on the card, with room to breathe. It
                reads the series the record already carries, so opening a
                listing costs no extra request. */}
            <div className="detail__trend">
              <Sparkline
                points={pricePoints}
                currency={listing.priceCurrency}
                variant="detail"
              />
            </div>
            <ul className="timeline">
              {pricePoints.map((point, index) => {
                const parsed = parsePrice(point.price)
                return (
                  <li className="timeline__row" key={`${point.ts}-${index}`}>
                    <span className="timeline__when">{formatDateTime(point.ts)}</span>
                    <span className="timeline__what">
                      {formatPrice(parsed.value, parsed.currency || listing.priceCurrency)}
                    </span>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {history.length > 0 && (
          <section className="panel">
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
