// Los servicios de IA: lo que dice su fila en Ajustes.

import { describe, expect, it } from 'vitest'
import type { ConfigFile, ConfigSection } from '../api/config'
import { aiServiceSummary, emptyAiService } from './aiServices'
import { aiServiceUsage, readConfig } from './configModel'

const BASE = `[ai.claude]
provider = "anthropic"
model = "claude-sonnet"

[ai.local]
provider = "ollama"

[item.ps5]
search_phrases = ["ps5"]
ai = ["claude"]

[item.switch]
search_phrases = ["switch"]
ai = ["claude"]

[item.bici]
search_phrases = ["bici"]
`

/** A config file as the server hands it over, sections scanned. */
function file(content: string): ConfigFile {
  const lines = content.split('\n')
  const headers: { name: string; line: number }[] = []
  lines.forEach((line, index) => {
    const match = /^\[([^\]]+)\]/.exec(line)
    if (match) headers.push({ name: match[1], line: index })
  })
  const sections: ConfigSection[] = headers.map((header, index) => {
    const [prefix, ...rest] = header.name.split('.')
    return {
      name: header.name,
      prefix,
      suffix: rest.join('.'),
      line_start: header.line,
      line_end: headers[index + 1]?.line ?? lines.length,
      // Empty on purpose: `readConfig` parses the body from the text.
      fields: {},
    }
  })
  return { content, mtime: 1, has_masked_secrets: false, mask_token: '<REDACTED>', sections }
}

describe('uso de un servicio', () => {
  it('nombra las búsquedas que lo eligen', () => {
    expect(aiServiceUsage(readConfig(file(BASE)), 'claude')).toEqual(['ps5', 'switch'])
  })

  it('un servicio que nadie elige no lo usa nadie', () => {
    expect(aiServiceUsage(readConfig(file(BASE)), 'local')).toEqual([])
  })
})

describe('resumen de una fila', () => {
  it('dice proveedor y modelo', () => {
    const summary = aiServiceSummary({ ...emptyAiService(), name: 'x', model: 'gpt-x' })
    expect(summary.endsWith(', gpt-x')).toBe(true)
  })
})
