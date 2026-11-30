import { describe, expect, test } from 'vitest'
import { draftFor, itemContent, readConfig, removeItemContent } from '../lib/configModel'
import { platformsOf, readDemoConfig, scanSections, splitDotted, splitLines, validateDemoConfig } from './configFile'
import { SEED_CONFIG } from './seed'

/** The demo's file the way `GET /api/config/file/primary` serves it. */
function served(content: string) {
  return { content, mtime: 1, has_masked_secrets: true, mask_token: '<REDACTED>', sections: scanSections(content) }
}

describe('scanSections', () => {
  test('counts lines the way splitlines() does: no phantom line after the last newline', () => {
    expect(splitLines('a\nb\n')).toEqual(['a', 'b'])
    const sections = scanSections('# head\n\n[monitor]\nx = 1\n\n[item.ps5]\nsearch_phrases = ["ps5"]\n')
    expect(sections.map(({ name, line_start, line_end }) => [name, line_start, line_end])).toEqual([
      ['monitor', 2, 5],
      ['item.ps5', 5, 7],
    ])
  })

  test('parses the fields of a quoted header too, which the real scan leaves empty', () => {
    const [section] = scanSections('[item."nintendo switch"]\nsearch_phrases = ["switch"]\n')
    expect(section.suffix).toBe('"nintendo switch"')
    expect(section.fields).toEqual({ search_phrases: ['switch'] })
  })
})

describe('splitDotted', () => {
  test('keeps a dot inside quotes as part of the name', () => {
    expect(splitDotted('item."ps5 v2.0".facebook')).toEqual(['item', 'ps5 v2.0', 'facebook'])
  })
})

describe('the seed file', () => {
  test('is a file the demo server accepts', () => {
    expect(validateDemoConfig(SEED_CONFIG)).toBeNull()
  })

  test('runs stores only where a search asks for them', () => {
    const config = readDemoConfig(SEED_CONFIG)
    expect(platformsOf(config.items.get('ps5')!)).toEqual(['facebook', 'mercadolibre'])
    expect(platformsOf(config.items.get('smart tv 55')!)).toEqual(['lider', 'sodimac'])
    expect(platformsOf(config.items.get('bicicleta de ruta')!)).toEqual(['facebook'])
  })

  test('survives the real client rewriting it, twice in a row', () => {
    // The demo is only honest if the production splice works against the
    // demo's scan: a save, a re-read, and a second save over the new ranges.
    const model = readConfig(served(SEED_CONFIG))
    const draft = { ...draftFor(model, null), name: 'guitarra', search_phrases: ['guitarra electrica'] }
    const first = itemContent(model, draft, null)
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(validateDemoConfig(first.content)).toBeNull()

    const again = readConfig(served(first.content))
    expect(again.items.map((group) => group.name)).toContain('guitarra')
    const second = removeItemContent(again, 'ps5')
    expect(second.ok).toBe(true)
    if (!second.ok) return
    const config = readDemoConfig(second.content)
    expect([...config.items.keys()]).not.toContain('ps5')
    expect([...config.items.keys()]).toContain('guitarra')
    // Everything outside the edited sections is untouched, masks included.
    expect(second.content).toContain('api_key = "<REDACTED>"')
  })
})

describe('validateDemoConfig', () => {
  test('refuses a search that names a region that does not exist', () => {
    const broken = SEED_CONFIG.replace('search_region = ["santiago"]', 'search_region = ["temuco"]')
    expect(validateDemoConfig(broken)).toMatch(/region "temuco" is not defined/)
  })

  test('refuses a tracker group named like a search', () => {
    const broken = SEED_CONFIG.replace('group = "Herramientas"', 'group = "ps5"')
    expect(validateDemoConfig(broken)).toMatch(/same name as a search/)
  })

  test('refuses the same section twice', () => {
    expect(validateDemoConfig(SEED_CONFIG + '\n[item.ps5]\nsearch_phrases = ["x"]\n')).toMatch(/twice/)
  })
})
