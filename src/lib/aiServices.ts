// The AI services the monitor may ask about a listing.
//
// One `[ai.*]` section is one service: which provider, which model, and the
// credentials to reach it. A search then names the ones it wants in its `ai`
// list, so adding a provider is a new section here and a checkbox there —
// never a change to how searches are written.
//
// Providers and their defaults are `supported_ai_backends` and the
// `default_model` of each backend class in ai.py.

import type { ConfigSection } from '../api/config'
import type { Choice } from './searchConfig'
import type { TomlValue } from './toml'

export interface ProviderSpec {
  id: string
  label: string
  /** The model used when the service does not name one. */
  defaultModel: string
  /** Whether the provider is reached with an API key. */
  needsApiKey: boolean
  /** Whether it is reached at an address of your own (a local server). */
  needsBaseUrl: boolean
  hint: string
}

export const PROVIDERS: ProviderSpec[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-4o',
    needsApiKey: true,
    needsBaseUrl: false,
    hint: 'La clave sale de platform.openai.com.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    defaultModel: 'claude-sonnet-4-20250514',
    needsApiKey: true,
    needsBaseUrl: false,
    hint: 'La clave sale de console.anthropic.com.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    defaultModel: 'gemini-2.5-flash',
    needsApiKey: true,
    needsBaseUrl: false,
    hint: 'Se usa a través de la API compatible con OpenAI que publica Google.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    defaultModel: 'deepseek-chat',
    needsApiKey: true,
    needsBaseUrl: false,
    hint: 'Compatible con la API de OpenAI, en api.deepseek.com.',
  },
  {
    id: 'ollama',
    label: 'Ollama (local)',
    defaultModel: 'deepseek-r1:14b',
    needsApiKey: false,
    needsBaseUrl: true,
    hint: 'Un modelo corriendo en tu máquina: la dirección suele ser http://localhost:11434/v1.',
  },
]

export const PROVIDER_CHOICES: Choice[] = PROVIDERS.map((provider) => ({
  value: provider.id,
  label: provider.label,
}))

export function providerSpec(id: string): ProviderSpec {
  return PROVIDERS.find((provider) => provider.id === id.toLowerCase()) ?? PROVIDERS[0]
}

export interface AiServiceDraft {
  /** The `[ai.<name>]` section name, and what searches refer to. */
  name: string
  provider: string
  model: string
  api_key: string
  base_url: string
  /** Seconds to wait for an answer before giving up. */
  timeout: string
  max_retries: string
  enabled: boolean
  extras: Record<string, TomlValue>
}

const MANAGED_KEYS = new Set([
  'provider', 'model', 'api_key', 'base_url', 'timeout', 'max_retries', 'enabled',
])

export function emptyAiService(name = ''): AiServiceDraft {
  return {
    name,
    provider: 'openai',
    model: '',
    api_key: '',
    base_url: '',
    timeout: '',
    max_retries: '',
    enabled: true,
    extras: {},
  }
}

function asText(value: unknown): string {
  if (value === undefined || value === null) return ''
  return String(value)
}

export function aiServiceFromSection(section: ConfigSection): AiServiceDraft {
  const fields = section.fields ?? {}
  const name = section.suffix || section.name
  const draft = emptyAiService(name)

  // A section named after its provider does not have to repeat it — that is
  // how the loader reads it too (`value.get("provider", key)`).
  draft.provider = (asText(fields.provider) || name).toLowerCase()
  draft.model = asText(fields.model)
  draft.api_key = asText(fields.api_key)
  draft.base_url = asText(fields.base_url)
  draft.timeout = asText(fields.timeout)
  draft.max_retries = asText(fields.max_retries)
  draft.enabled = fields.enabled !== false

  for (const [key, value] of Object.entries(fields)) {
    if (MANAGED_KEYS.has(key)) continue
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      Array.isArray(value)
    ) {
      draft.extras[key] = value as TomlValue
    }
  }
  return draft
}

function textOrUndefined(raw: string): string | undefined {
  const text = raw.trim()
  return text ? text : undefined
}

export function aiServiceToFields(draft: AiServiceDraft): Record<string, TomlValue | undefined> {
  const timeout = draft.timeout.trim()
  const retries = draft.max_retries.trim()
  return {
    ...draft.extras,
    // Always written, so the section name is free to be anything the user likes.
    provider: draft.provider,
    model: textOrUndefined(draft.model),
    api_key: textOrUndefined(draft.api_key),
    base_url: textOrUndefined(draft.base_url),
    timeout: timeout ? Number(timeout) : undefined,
    max_retries: retries ? Number(retries) : undefined,
    enabled: draft.enabled ? undefined : false,
  }
}

export function validateAiService(
  draft: AiServiceDraft,
  existingNames: string[],
): string | null {
  const name = draft.name.trim()
  if (!name) return 'Ponle un nombre al servicio.'
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) {
    return 'El nombre solo puede tener letras, números, puntos, guiones y guiones bajos.'
  }
  if (existingNames.includes(name)) return `Ya existe un servicio de IA llamado “${name}”.`

  const spec = providerSpec(draft.provider)
  if (spec.needsApiKey && !draft.api_key.trim()) {
    return `${spec.label} necesita una API key.`
  }
  if (spec.needsBaseUrl) {
    if (!draft.base_url.trim()) return `${spec.label} necesita la dirección del servidor.`
    if (!draft.model.trim()) return `${spec.label} necesita que indiques el modelo.`
  }
  for (const [value, label] of [
    [draft.timeout, 'El tiempo de espera'],
    [draft.max_retries, 'Los reintentos'],
  ] as const) {
    if (value.trim() && !/^\d+$/.test(value.trim())) return `${label} debe ser un número entero.`
  }
  return null
}

/** The service in one line, for the list. */
export function aiServiceSummary(draft: AiServiceDraft): string {
  const spec = providerSpec(draft.provider)
  const model = draft.model.trim() || `${spec.defaultModel} (por defecto)`
  return `${spec.label} · ${model}`
}
