// One listing inside a group.

import type { Listing } from '../lib/normalize'
import { cleanField, formatPrice, formatRelative } from '../lib/format'
import { SafeImage } from './SafeImage'
import { Sparkline } from './Sparkline'
import { Badge, DeleteButton } from './ui'

interface ListingCardProps {
  listing: Listing
  groupId: string
  /** Marks the cheapest listing of the group. */
  cheapest?: boolean
  onOpen: () => void
  onDelete: () => void
}

export function ListingCard({ listing, groupId, cheapest, onOpen, onDelete }: ListingCardProps) {
  const location = cleanField(listing.comuna || listing.location)
  const seller = cleanField(listing.seller)
  const condition = cleanField(listing.condition)
  const score = listing.rating?.score
  // Only worth the row once there is a series to draw; the component says so
  // itself in the detail view, where the space is already allocated.
  const hasTrend = (listing.price_points ?? []).length > 1

  return (
    <article className={`card card--listing${listing.matched ? '' : ' card--rejected'}`}>
      <a
        className="card__hit"
        href={`#/grupo/${encodeURIComponent(groupId)}/${encodeURIComponent(listing.key)}`}
        onClick={(event) => {
          event.preventDefault()
          onOpen()
        }}
      >
        <span className="sr-only">{`Ver detalle de ${listing.title}`}</span>
      </a>

      <div className="card__media">
        <SafeImage src={listing.image} alt={listing.title} />
        <DeleteButton
          label={`Eliminar la publicación ${listing.title}`}
          onClick={onDelete}
          className="icon-btn--overlay"
        />
        <span className={`card__price-tag${cheapest ? ' card__price-tag--best' : ''}`}>
          {formatPrice(listing.priceValue, listing.priceCurrency)}
        </span>
      </div>

      <div className="card__body">
        <h3 className="card__title card__title--clamp" title={listing.title}>
          {listing.title}
        </h3>

        <div className="card__meta">
          <Badge tone={`source-${listing.source.id}`}>{listing.source.label}</Badge>
          {/* Down is green and up is red: the badge says what the change means
              for the buyer, not merely that something changed. */}
          {listing.priceDropValue !== null && (
            <Badge tone="drop">
              {`↓ Bajó ${formatPrice(listing.priceDropValue, listing.priceCurrency)}`}
            </Badge>
          )}
          {listing.priceRiseValue !== null && (
            <Badge tone="rise">
              {`↑ Subió ${formatPrice(listing.priceRiseValue, listing.priceCurrency)}`}
            </Badge>
          )}
          {/* Only ever on screen when the group's "show rejected" is on, and
              then it has to be obvious which ones those are. */}
          {!listing.matched && <Badge tone="rise">Descartada por filtros</Badge>}
          {cheapest && <Badge tone="accent">Más barata</Badge>}
          {condition && <Badge>{condition}</Badge>}
          {typeof score === 'number' && (
            <Badge tone={score >= 4 ? 'good' : 'muted'}>{`IA ${score}/5`}</Badge>
          )}
        </div>

        {hasTrend && (
          /* Above the stretched link, so the chart gets the pointer and can
             name the price under it; the click still opens the listing, as it
             does anywhere else on the card. */
          <div className="card__trend" onClick={onOpen}>
            <Sparkline
              points={listing.price_points}
              currency={listing.priceCurrency}
              until={listing.lastSeenMs}
            />
          </div>
        )}

        {(location || seller) && (
          <dl className="card__facts">
            {location && (
              <div>
                <dt>Ubicación</dt>
                <dd>{location}</dd>
              </div>
            )}
            {seller && (
              <div>
                <dt>Vendedor</dt>
                <dd>{seller}</dd>
              </div>
            )}
          </dl>
        )}

        {listing.lastSeenMs > 0 && (
          <span className="card__timestamp">Visto {formatRelative(listing.lastSeenMs)}</span>
        )}
      </div>
    </article>
  )
}
