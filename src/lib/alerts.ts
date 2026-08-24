// Cómo se avisa: cuándo se manda el aviso y cuánto de la publicación lleva.
//
// Two settings, both in `[monitor]`, both about the notification rather than
// about the search that produced it. They are together because they are the
// two questions a person actually asks about avisos — "¿cuándo me entero?" and
// "¿por qué el mensaje es tan largo?" — and apart from the schedule because
// neither of them changes when the scraper searches.
//
//   notify_immediately     off by default. Off, one message at the end of each
//                          platform's search covering everything it found. On,
//                          a message per listing, the moment it passes.
//   max_description_words  25 by default. How many words of the seller's own
//                          text the message carries.
//
// Why `notify_immediately` is off by default even though the delay is the
// whole point of a monitor: the *message* is better batched. A search that
// turns up six listings sends one notification about six of them; switching
// this on turns that into six notifications. It is worth it when a platform
// takes half an hour to search and the good listing is gone in ten — which is
// a judgement about the market being watched, not something the monitor can
// make on the user's behalf.
//
// Why there is a limit at all: Mercado Libre sellers paste their whole
// catalogue, their shipping policy and their opening hours into the
// description. Telegram refuses a message over 4096 characters outright
// ("Message is too long") and delivers nothing, and even under the limit the
// price ends up buried in the middle of a wall of text. The limit is on the
// notification's copy only — what the scraper stores is the seller's text and
// stays that way, so the dashboard, the export and the AI still read all of it.
//
// Why words and not lines, which is what this counted first: a line is not a
// property of the text, it is a property of the screen showing it. The same
// "five lines" is five short lines on a desktop and fifteen wrapped ones on a
// phone — and a seller who writes one unbroken paragraph has a description of
// *one* line, so a line limit left it completely untouched. Which is exactly
// what came back: messages that had been limited and were still enormous.

import type { TomlValue } from './toml'

export interface AlertsDraft {
  /** Send as each listing passes, rather than at the end of the search. */
  immediate: boolean
  /**
   * Words of the seller's description a message carries.
   *
   * `null` is "no limit" — the setting switched off, which has to stay
   * expressible or it could not be undone.
   */
  descriptionWords: number | null
}

/** The keys this module owns inside `[monitor]`. */
export const NOTIFY_IMMEDIATELY_KEY = 'notify_immediately'
export const MAX_DESCRIPTION_WORDS_KEY = 'max_description_words'

/**
 * The key this setting used to be, counted in lines.
 *
 * Written out of the file whenever the notification settings are saved. The
 * monitor accepts and ignores it, so leaving it would be harmless and
 * confusing: a file saying five lines while the message carries 25 words.
 */
export const RETIRED_DESCRIPTION_LINES_KEY = 'max_description_lines'

/** What the monitor does when `[monitor]` says nothing about either. */
export const DEFAULT_DESCRIPTION_WORDS = 25

export function defaultAlerts(): AlertsDraft {
  return { immediate: false, descriptionWords: DEFAULT_DESCRIPTION_WORDS }
}

export function alertsFromFields(
  fields: Record<string, unknown>,
): AlertsDraft {
  const words = fields[MAX_DESCRIPTION_WORDS_KEY]
  return {
    // Only an explicit `true` turns it on, which is what the monitor's own
    // loader does with it: a key the file does not mention is the default.
    immediate: fields[NOTIFY_IMMEDIATELY_KEY] === true,
    descriptionWords: readWords(words),
  }
}

/**
 * The word limit as the form holds it: a positive number, or null for none.
 *
 * `false` and `0` are both how a file says "no limit" — the monitor accepts
 * either — and anything that is not a number at all means the file is not
 * saying anything, which is the default.
 */
function readWords(value: unknown): number | null {
  if (value === false || value === 0) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_DESCRIPTION_WORDS
  }
  return value < 1 ? null : Math.floor(value)
}

/**
 * The `[monitor]` pairs for this draft.
 *
 * Both keys are always written, defaults included: they change what arrives on
 * somebody's phone, and a file that spells them out is one whose behaviour can
 * be read off it. `undefined` here would delete the key and leave the answer
 * to a default nobody can see.
 *
 * "No limit" is written as `0` rather than `false`. The monitor understands
 * both, and a number keeps the key's type stable for anything that reads the
 * file without knowing this rule.
 */
export function alertsToFields(
  draft: AlertsDraft,
): Record<string, TomlValue | undefined> {
  return {
    [NOTIFY_IMMEDIATELY_KEY]: draft.immediate,
    [MAX_DESCRIPTION_WORDS_KEY]: draft.descriptionWords ?? 0,
    // `undefined` deletes the key, which is the point: the file should not go
    // on carrying a setting that no longer does anything.
    [RETIRED_DESCRIPTION_LINES_KEY]: undefined,
  }
}

/** What the setting says, in one phrase, for the panel heading. */
export function alertsSummary(draft: AlertsDraft): string {
  const when = draft.immediate
    ? 'aviso apenas aparece cada publicación'
    : 'un aviso al terminar cada búsqueda'
  const how =
    draft.descriptionWords === null
      ? 'con la descripción completa'
      : `con ${draft.descriptionWords} ${
          draft.descriptionWords === 1 ? 'palabra' : 'palabras'
        } de descripción`
  return `${when}, ${how}`
}
