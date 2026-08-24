// Who gets told when something is found.
//
// A `[user.*]` section is a recipient: a name, and one or more ways to reach
// them. A search's "Notificar a" is a list of these names, so the same person
// can be on several searches and a search can wake several people.
//
// The channels are the notification classes the monitor ships
// (`email_notify.py`, `telegram.py`, `pushover.py`, `pushbullet.py`,
// `ntfy.py`): every key below is a field of one of those config classes. A
// channel can also be defined once in a `[notification.*]` section and linked
// by name with `notify_with`, which is why both exist here.

import type { ConfigSection } from '../api/config'
import type { TomlValue } from './toml'

export interface UserDraft {
  /** The `[user.<name>]` section name, and what searches refer to. */
  name: string
  email: string[]
  smtp_server: string
  smtp_port: string
  smtp_username: string
  smtp_password: string
  smtp_from: string
  telegram_token: string
  telegram_chat_id: string
  pushover_user_key: string
  pushover_api_token: string
  pushbullet_token: string
  ntfy_server: string
  ntfy_topic: string
  /** Names of `[notification.*]` sections to take the credentials from. */
  notify_with: string[]
  /** How long before an unanswered listing is notified again ("1 day"). */
  remind: string
  extras: Record<string, TomlValue>
}

/** One way of reaching someone, and what it needs to work. */
export interface ChannelSpec {
  id: string
  label: string
  /** Without these the monitor treats the channel as unconfigured. */
  required: (keyof UserDraft)[]
  hint: string
}

export const CHANNELS: ChannelSpec[] = [
  {
    id: 'email',
    label: 'Correo',
    required: ['email', 'smtp_password'],
    hint: 'Necesita la dirección y la contraseña SMTP (para Gmail, una contraseña de aplicación).',
  },
  {
    id: 'telegram',
    label: 'Telegram',
    required: ['telegram_token', 'telegram_chat_id'],
    hint: 'El token te lo da @BotFather y el chat id es la conversación donde escribe el bot.',
  },
  {
    id: 'pushover',
    label: 'Pushover',
    required: ['pushover_user_key', 'pushover_api_token'],
    hint: 'La clave de usuario y el token de la aplicación que creaste en Pushover.',
  },
  {
    id: 'pushbullet',
    label: 'Pushbullet',
    required: ['pushbullet_token'],
    hint: 'El token de acceso de tu cuenta.',
  },
  {
    id: 'ntfy',
    label: 'ntfy',
    required: ['ntfy_server', 'ntfy_topic'],
    hint: 'El servidor (por ejemplo https://ntfy.sh) y el tema al que te suscribiste.',
  },
]

const MANAGED_KEYS = new Set([
  'email', 'smtp_server', 'smtp_port', 'smtp_username', 'smtp_password', 'smtp_from',
  'telegram_token', 'telegram_chat_id', 'pushover_user_key', 'pushover_api_token',
  'pushbullet_token', 'ntfy_server', 'ntfy_topic', 'notify_with', 'remind',
])

export function emptyUser(name = ''): UserDraft {
  return {
    name,
    email: [],
    smtp_server: '',
    smtp_port: '',
    smtp_username: '',
    smtp_password: '',
    smtp_from: '',
    telegram_token: '',
    telegram_chat_id: '',
    pushover_user_key: '',
    pushover_api_token: '',
    pushbullet_token: '',
    ntfy_server: '',
    ntfy_topic: '',
    notify_with: [],
    remind: '',
    extras: {},
  }
}

function asStringList(value: unknown): string[] {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) return value.map((entry) => String(entry))
  return [String(value)]
}

function asText(value: unknown): string {
  if (value === undefined || value === null) return ''
  return String(value)
}

export function userFromSection(section: ConfigSection): UserDraft {
  const fields = section.fields ?? {}
  const draft = emptyUser(section.suffix || section.name)

  draft.email = asStringList(fields.email)
  draft.smtp_server = asText(fields.smtp_server)
  draft.smtp_port = asText(fields.smtp_port)
  draft.smtp_username = asText(fields.smtp_username)
  draft.smtp_password = asText(fields.smtp_password)
  draft.smtp_from = asText(fields.smtp_from)
  draft.telegram_token = asText(fields.telegram_token)
  draft.telegram_chat_id = asText(fields.telegram_chat_id)
  draft.pushover_user_key = asText(fields.pushover_user_key)
  draft.pushover_api_token = asText(fields.pushover_api_token)
  draft.pushbullet_token = asText(fields.pushbullet_token)
  draft.ntfy_server = asText(fields.ntfy_server)
  draft.ntfy_topic = asText(fields.ntfy_topic)
  draft.notify_with = asStringList(fields.notify_with)
  draft.remind = asText(fields.remind)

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

function listOrUndefined(values: string[]): string[] | undefined {
  const cleaned = values.map((entry) => entry.trim()).filter(Boolean)
  return cleaned.length ? cleaned : undefined
}

export function userToFields(draft: UserDraft): Record<string, TomlValue | undefined> {
  const port = draft.smtp_port.trim()
  return {
    ...draft.extras,
    email: listOrUndefined(draft.email),
    smtp_server: textOrUndefined(draft.smtp_server),
    smtp_port: port ? Number(port) : undefined,
    smtp_username: textOrUndefined(draft.smtp_username),
    // Secrets arrive masked and go back masked: the server swaps the mask for
    // the real value on write, so long as the section keeps its name.
    smtp_password: textOrUndefined(draft.smtp_password),
    smtp_from: textOrUndefined(draft.smtp_from),
    telegram_token: textOrUndefined(draft.telegram_token),
    telegram_chat_id: textOrUndefined(draft.telegram_chat_id),
    pushover_user_key: textOrUndefined(draft.pushover_user_key),
    pushover_api_token: textOrUndefined(draft.pushover_api_token),
    pushbullet_token: textOrUndefined(draft.pushbullet_token),
    ntfy_server: textOrUndefined(draft.ntfy_server),
    ntfy_topic: textOrUndefined(draft.ntfy_topic),
    notify_with: listOrUndefined(draft.notify_with),
    remind: textOrUndefined(draft.remind),
  }
}

/** The channels this recipient has fully configured. */
export function configuredChannels(draft: UserDraft): ChannelSpec[] {
  return CHANNELS.filter((channel) =>
    channel.required.every((key) => {
      const value = draft[key]
      return Array.isArray(value) ? value.length > 0 : String(value ?? '').trim() !== ''
    }),
  )
}

export function validateUser(draft: UserDraft, existingNames: string[]): string | null {
  const name = draft.name.trim()
  if (!name) return 'Ponle un nombre al usuario.'
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) {
    return 'El nombre solo puede tener letras, números, puntos, guiones y guiones bajos.'
  }
  if (existingNames.includes(name)) return `Ya existe un usuario llamado “${name}”.`

  const port = draft.smtp_port.trim()
  if (port && !/^\d+$/.test(port)) return 'El puerto SMTP debe ser un número.'

  for (const address of draft.email) {
    if (!address.includes('@')) return `“${address}” no parece una dirección de correo.`
  }

  if (!configuredChannels(draft).length && !draft.notify_with.length) {
    return 'Este usuario no tiene ninguna forma de recibir avisos: completa al menos un método.'
  }
  return null
}
