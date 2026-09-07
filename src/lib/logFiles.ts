// Reading the scraper's log files: which one, how big, how old.
//
// The console has always shown one thing — the live stream — and the screen
// never had to say what it was showing. Now there are two kinds of source and
// the difference matters to the reader: the stream is the last few hundred
// records the monitor is holding in memory, and a file is a megabyte of history
// that stopped being written at some point in the past. A reader who cannot
// tell them apart will read an hour-old file and conclude the scraper has
// stopped.
//
// So the source is named, always, and a rotated file says when it stopped.
// Everything here is a pure function of what the server listed, tested without
// a browser like the rest of `lib/`.

import type { LogFileInfo } from '../api/scraper'

/** What the console is reading: the live stream, or one file by name. */
export type LogSource = { kind: 'live' } | { kind: 'file'; name: string }

export const LIVE: LogSource = { kind: 'live' }

/** The value a `<select>` carries for one source, and the way back. */
export function sourceValue(source: LogSource): string {
  return source.kind === 'live' ? '' : source.name
}

export function sourceFromValue(value: string): LogSource {
  return value ? { kind: 'file', name: value } : LIVE
}

/**
 * What to call one file in the picker.
 *
 * The filename is the honest identifier and a terrible label: `.log.3` says
 * nothing about what is in it. The rotation number does — 0 is the one being
 * written, 1 is the one before it — so the label leads with that and keeps the
 * name beside it, because the name is what the download contains.
 */
export function fileLabel(file: LogFileInfo): string {
  if (file.current) return `Actual · ${file.name}`
  if (file.rotation === 1) return `Anterior · ${file.name}`
  return `${file.rotation} rotaciones atrás · ${file.name}`
}

/**
 * A file's size in the units a person uses.
 *
 * Binary units, because the rotation limit that produced these files is a
 * binary megabyte: showing "1.0 MB" for a file the handler capped at 1 MiB is
 * the one place the two conventions visibly disagree.
 */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

/**
 * The server sends seconds; everything else in this app speaks milliseconds.
 *
 * Its own function because the mistake it prevents is silent: a mtime read as
 * milliseconds lands in January 1970 and renders as "hace 56 años", which looks
 * like a broken clock rather than like a unit mix-up.
 */
export function modifiedMs(file: LogFileInfo): number {
  return Math.round(file.modified * 1000)
}

/** How many lines of the file are worth asking for in one go. */
export const FILE_LINES = 2000

/**
 * Rich's colour tags, as the monitor's `hilight` writes them.
 *
 * The server already strips these on the way out. This is for the files
 * *written before it did*: five rotations survive a deploy, so the history a
 * reader opens on the day of the upgrade is still full of `[blue]...[/blue]`,
 * and a viewer that cannot take them out shows the old half of the archive as
 * noise. Deliberately duplicated with `utils.strip_markup` in the monitor — the
 * same duplication, for the same reason, as `pricePatterns.ts` and
 * `templates.ts`: if the tag list changes there, change it here.
 */
const MARKUP = /\[\/?(?:cyan|red|blue|green|gray|grey|yellow|magenta|bold|dim)\]/g

export function stripMarkup(line: string): string {
  return line.replace(MARKUP, '')
}

/** Which level a plain file line reports, for colouring it like a live record. */
export type LineTone = 'error' | 'warn' | 'info' | 'debug'

/**
 * The level of one line of a log file.
 *
 * The file carries the level as a word in a fixed column, because that is what
 * the monitor's file formatter writes. Anything that does not match — a
 * traceback's continuation lines, or a line from a file written before the
 * formatter existed — is not guessed at: it inherits nothing and reads as plain
 * text, which is honest about the fact that the file did not say.
 */
export function lineTone(line: string): LineTone | null {
  const match = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (\w+)/.exec(line)
  if (!match) return null
  switch (match[1]) {
    case 'ERROR':
    case 'CRITICAL':
      return 'error'
    case 'WARNING':
      return 'warn'
    case 'INFO':
      return 'info'
    case 'DEBUG':
      return 'debug'
    default:
      return null
  }
}

/**
 * The files in the order the picker should offer them.
 *
 * By rotation, not by modification time. A file's mtime moves when it is
 * *rotated into*, so ordering by it is right only by coincidence — and a
 * directory that has been copied or restored loses even that coincidence,
 * leaving the picker offering ".log.4" above ".log.1".
 */
export function orderFiles(files: LogFileInfo[]): LogFileInfo[] {
  return [...files].sort((a, b) => a.rotation - b.rotation)
}

/** Total bytes of history on disk — what the download button is worth. */
export function totalSize(files: LogFileInfo[]): number {
  return files.reduce((sum, file) => sum + (Number.isFinite(file.size) ? file.size : 0), 0)
}
