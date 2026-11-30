import { describe, expect, test } from 'vitest'
import { buildListing } from '../lib/normalize'
import { buildGroups } from '../lib/groups'
import { seedListings } from './seed'

const NOW = Date.parse('2026-11-30T12:00:00Z')

describe('seedListings', () => {
  test('is the same market on every visit', () => {
    const a = seedListings(NOW).map((record) => [record.key, record.price])
    const b = seedListings(NOW).map((record) => [record.key, record.price])
    expect(a).toEqual(b)
  })

  test('has unique keys and revisions in the order things were seen', () => {
    const records = seedListings(NOW)
    expect(new Set(records.map((record) => record.key)).size).toBe(records.length)
    records.forEach((record, index) => expect(record.rev).toBe(index + 1))
    for (let index = 1; index < records.length; index += 1) {
      expect(records[index].first_seen >= records[index - 1].first_seen).toBe(true)
    }
  })

  test('ends every price series on the price the listing shows', () => {
    for (const record of seedListings(NOW)) {
      expect(record.price_points.at(-1)?.price).toBe(record.price)
      expect(record.history.length).toBe(record.price_points.length - 1)
    }
  })

  test('reads through the real normalizer: every listing has a price, every search a group', () => {
    const listings = seedListings(NOW).map(buildListing)
    expect(listings.every((listing) => listing.price !== null)).toBe(true)
    const groups = buildGroups(listings, new Map([
      ['taladro-bosch-gsb-13', 'Herramientas'],
      ['atornillador-makita-df333', 'Herramientas'],
    ]))
    const kinds = Object.fromEntries(groups.map((group) => [group.name, group.kind]))
    expect(kinds).toMatchObject({
      ps5: 'search',
      'smart tv 55': 'search',
      Herramientas: 'trackerGroup',
      'freidora-oster-4l': 'tracker',
    })
  })
})
