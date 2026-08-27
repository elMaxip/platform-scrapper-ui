// Quedarse con cero búsquedas es un estado válido.
//
// The rewrite that deletes a search never had a "you must keep one" rule; the
// refusal came from the monitor's config loader, which insisted on an `[item]`
// section and rejected the write. These pin this side of it: the text produced
// for "delete the last one" is a file with no searches and everything else
// intact, and a search can be added again on top of it.

import { describe, expect, it } from 'vitest'
import type { ConfigFile, ConfigSection } from '../api/config'
import { draftFor, itemContent, readConfig, removeItemContent } from './configModel'

/** A config file as the server would hand it over. */
function file(content: string): ConfigFile {
  const lines = content.split('\n')
  const starts: number[] = []
  lines.forEach((line, index) => {
    if (/^\s*\[[^\]]+\]\s*$/.test(line)) starts.push(index)
  })
  const sections: ConfigSection[] = starts.map((start, index) => {
    const name = lines[start].trim().slice(1, -1)
    const [prefix, ...rest] = name.split('.')
    return {
      name,
      prefix,
      suffix: rest.join('.'),
      line_start: start,
      line_end: starts[index + 1] ?? lines.length,
      fields: {},
    }
  })
  return { content, mtime: 1, has_masked_secrets: false, mask_token: '<REDACTED>', sections }
}

const ONE_SEARCH = `[marketplace.facebook]
market_type = "facebook"
language = "es_LA"

[item.ps5]
search_phrases = "playstation 5"

[item.ps5.facebook]
max_price = "500000"

[user.me]
pushbullet_token = "<REDACTED>"
`

describe('removing the last search', () => {
  it('leaves a file with no searches at all', () => {
    const model = readConfig(file(ONE_SEARCH))
    const rewrite = removeItemContent(model, 'ps5')

    expect(rewrite.ok).toBe(true)
    if (!rewrite.ok) return
    expect(rewrite.content).not.toContain('[item.ps5]')
    // Its per-platform block goes with it, or the file keeps a search the item
    // section no longer declares.
    expect(rewrite.content).not.toContain('[item.ps5.facebook]')
  })

  it('leaves the platform and the user alone', () => {
    const model = readConfig(file(ONE_SEARCH))
    const rewrite = removeItemContent(model, 'ps5')

    expect(rewrite.ok).toBe(true)
    if (!rewrite.ok) return
    expect(rewrite.content).toContain('[marketplace.facebook]')
    expect(rewrite.content).toContain('[user.me]')
  })

  it('reads back as a configuration with zero searches', () => {
    const model = readConfig(file(ONE_SEARCH))
    const rewrite = removeItemContent(model, 'ps5')
    if (!rewrite.ok) throw new Error(rewrite.error)

    const emptied = readConfig(file(rewrite.content))

    expect(emptied.items).toEqual([])
    // The platforms are built in, so emptying the searches cannot empty them:
    // every one of them is still on offer for the next search.
    expect(emptied.marketplaces.map((marketplace) => marketplace.name)).toEqual([
      'facebook',
      'mercadolibre',
      'lider',
      'sodimac',
    ])
  })

  it('accepts a new search on top of an emptied file', () => {
    const model = readConfig(file(ONE_SEARCH))
    const removed = removeItemContent(model, 'ps5')
    if (!removed.ok) throw new Error(removed.error)
    const emptied = readConfig(file(removed.content))

    // The same starting point the "Nueva búsqueda" form uses, which is what
    // makes this the path the user actually takes.
    const draft = draftFor(emptied, null)
    const added = itemContent(
      emptied,
      { ...draft, name: 'bici', search_phrases: ['bicicleta'] },
      null,
    )

    expect(added.ok).toBe(true)
    if (!added.ok) return
    expect(readConfig(file(added.content)).items.map((group) => group.name)).toEqual(['bici'])
  })
})
