// Wire types for the monitor's listing feed.
//
// These mirror `serialize_record` in
// ai_marketplace_monitor/webui/listings_api.py one field for one field: the
// stored `Listing` snapshot is flattened into the top level of the record,
// alongside the observation bookkeeping (first/last seen, price series, AI
// rating, ...). Nothing here is invented — every field is produced by the
// server.

/** The AI verdict for a listing, when one was recorded. */
export interface Rating {
  score: number
  comment: string
  conclusion: string
  name: string
  ts?: string
}

/** One timestamped set of field changes between two sightings. */
export interface HistoryEntry {
  ts: string
  changes: Record<string, { from: unknown; to: unknown }>
}

/** One point of the recorded price series (only grows when the price moves). */
export interface PricePoint {
  ts: string
  price: string
}

/** A listing as the server sends it. */
export interface ListingRecord {
  /** `"<marketplace>:<id>"` — the identity used for deletes. */
  key: string
  marketplace: string
  id: string
  rev: number
  /** Tombstone marker: the row carries no other field when true. */
  deleted?: boolean

  first_seen: string
  last_seen: string
  seen_count: number
  matched: boolean
  /** Search items (from config.toml) this listing turned up under. */
  items: string[]
  history: HistoryEntry[]
  price_points: PricePoint[]
  rating: Rating | null
  /** user -> ISO timestamp of the notification. */
  notified: Record<string, string>

  // Flattened Listing snapshot.
  title: string
  price: string
  description: string
  location: string
  seller: string
  condition: string
  image: string
  post_url: string
  /** The search item name stored on the snapshot itself. */
  name: string
}

/** One page of `GET /api/listings`. */
export interface SyncResponse {
  epoch: string
  revision: number
  cursor: number
  more: boolean
  count: number
  records: ListingRecord[]
}

/** The answer to `POST /api/listings/delete`. */
export interface DeleteResponse {
  deleted: number
  requested: number
  skipped: number
  revision: number
}
