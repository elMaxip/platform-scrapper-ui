// One listing inside a group.
//
// Built like the cards of «Resultados» in the design: the photo with the price
// tag on it, the delete button in the card's notch rather than on the photo,
// and a foot under a gradient rule that says when it was last seen and how its
// price moved.

import type { Listing } from '../lib/normalize'
import { cleanField, formatPrice, formatRelative } from '../lib/format'
import { evaluatedByAi } from '../lib/rating'
import { Icon } from './icons'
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
  // Sin IA el monitor guarda un 5 de relleno: no es un puntaje (lib/rating.ts).
  const score = evaluatedByAi(listing.rating) ? listing.rating.score : undefined
  const currency = listing.priceCurrency
  // Only worth the row once there is a series to draw; the component says so
  // itself in the detail view, where the space is already allocated.
  const hasTrend = (listing.price_points ?? []).length > 1
  const seen = listing.lastSeenMs > 0
  const moved = listing.priceDropValue !== null || listing.priceRiseValue !== null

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

      {/* In the notch, not over the photo: a button never covers the picture
          or the price, and it sits above the stretched link. */}
      <div className="notch">
        <DeleteButton label={`Eliminar la publicación ${listing.title}`} onClick={onDelete} />
      </div>

      <div className="card__media">
        <SafeImage src={listing.image} alt={listing.title} />
        <span className={`card__price-tag num${cheapest ? ' card__price-tag--best' : ''}`}>
          {formatPrice(listing.priceValue, currency)}
        </span>
      </div>

      <div className="card__body">
        <h3 className="card__title card__title--clamp" title={listing.title}>
          {listing.title}
        </h3>

        <div className="card__meta">
          <Badge tone={`source-${listing.source.id}`}>{listing.source.label}</Badge>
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
            <Sparkline points={listing.price_points} currency={currency} until={listing.lastSeenMs} />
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

        {/* The same sentence as the listing's own page ("Bajó $X desde $Y"),
            on a line of its own: squeezed into the foot beside "Visto hace…"
            it broke in two on any card narrower than the text. Down is green
            and up is coral — what the change means for the buyer, not merely
            that something changed. */}
        {moved && (
          <p
            className={`card__move card__move--${listing.priceDropValue !== null ? 'down' : 'up'}`}
          >
            <Icon name={listing.priceDropValue !== null ? 'down' : 'up'} size={15} />
            <span>
              {listing.priceDropValue !== null
                ? `Bajó ${formatPrice(listing.priceDropValue, currency)}`
                : `Subió ${formatPrice(listing.priceRiseValue, currency)}`}
              {listing.previousPriceValue !== null &&
                ` desde ${formatPrice(listing.previousPriceValue, currency)}`}
            </span>
          </p>
        )}

        {seen && (
          <div className="card__foot">
            <span className="card__foot-count">{`Visto ${formatRelative(listing.lastSeenMs)}`}</span>
          </div>
        )}
      </div>
    </article>
  )
}
