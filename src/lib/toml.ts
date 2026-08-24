// Just enough TOML to rewrite one section of the monitor's config file.
//
// The API takes the whole file as text, so an edit is: render the section's
// key/value pairs, then splice those lines over the old ones using the line
// range the server already reported. Everything outside the edited section is
// byte-for-byte untouched, including the `<REDACTED>` masks the server swaps
// back for real secrets on write.
//
// Only the value shapes the config schema actually uses are supported: strings,
// integers, booleans and arrays of those. That is the whole surface of an
// `[item.*]` or `[marketplace.*]` section.

export type TomlValue = string | number | boolean | (string | number | boolean)[]

/** Escape a string into a TOML basic string. */
export function tomlString(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
    // Any other control character has to go out as an escape too: TOML
    // forbids them raw inside a basic string, so matching them is the point.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f]/g, (char) =>
      `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
    )
  return `"${escaped}"`
}

export function tomlValue(value: TomlValue): string {
  if (Array.isArray(value)) return `[${value.map((entry) => tomlValue(entry)).join(', ')}]`
  if (typeof value === 'string') return tomlString(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return String(value)
}

/**
 * A bare key stays bare; anything else is quoted.
 *
 * Item names are free text ("playstation 5"), and TOML only allows letters,
 * digits, underscores and dashes unquoted.
 */
export function tomlKey(key: string): string {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : tomlString(key)
}

/** Render `[prefix.name]` plus its key/value lines. */
export function renderSection(
  header: string,
  fields: Record<string, TomlValue | undefined>,
): string[] {
  const lines = [`[${header}]`]
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue
    if (Array.isArray(value) && value.length === 0) continue
    lines.push(`${tomlKey(key)} = ${tomlValue(value)}`)
  }
  return lines
}

/**
 * Replace lines `[start, end)` of `content` with `replacement`.
 *
 * Passing an empty replacement deletes the range, which is how a section is
 * removed. The file keeps its trailing newline either way.
 */
export function spliceLines(
  content: string,
  start: number,
  end: number,
  replacement: string[],
): string {
  const lines = content.split('\n')
  const hadTrailingNewline = lines.length > 0 && lines[lines.length - 1] === ''
  if (hadTrailingNewline) lines.pop()

  const next = [...lines.slice(0, start), ...replacement, ...lines.slice(end)]
  return next.join('\n') + (hadTrailingNewline || next.length > 0 ? '\n' : '')
}

/** Append a section at the end of the file, separated by a blank line. */
export function appendSection(content: string, section: string[]): string {
  const trimmed = content.replace(/\s*$/, '')
  return `${trimmed}\n\n${section.join('\n')}\n`
}

/**
 * Remove some keys from a section, leaving every other line as it was.
 *
 * Used to retire an option that moved elsewhere: rewriting the whole section
 * would work but would also drop its comments, and a section being cleaned up
 * is exactly the one whose comments still explain something.
 *
 * An assignment whose value is an array may run over several lines, so the
 * removal keeps going until the brackets balance. Returns `null` when the
 * section has none of those keys.
 */
export function dropKeysEdit(
  content: string,
  start: number,
  end: number,
  keys: string[],
): LineEdit | null {
  const lines = content.split('\n').slice(start, end)
  const wanted = new Set(keys)
  const kept: string[] = []
  let removed = false

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const match = /^\s*("[^"]*"|'[^']*'|[A-Za-z0-9_-]+)\s*=\s*(.*)$/.exec(line)
    const key = match ? match[1].replace(/^["']|["']$/g, '') : null
    if (!key || !wanted.has(key)) {
      kept.push(line)
      continue
    }
    removed = true
    let depth =
      (match![2].match(/\[/g) ?? []).length - (match![2].match(/\]/g) ?? []).length
    while (depth > 0 && index + 1 < lines.length) {
      index += 1
      depth += (lines[index].match(/\[/g) ?? []).length - (lines[index].match(/\]/g) ?? []).length
    }
  }

  return removed ? { start, end, lines: kept } : null
}

/**
 * Rewrite the value of some keys in a section, leaving every other line alone.
 *
 * The sibling of `dropKeysEdit`, and for the same reason: rewriting the whole
 * section would work and would also throw its comments away. Used when one
 * value has to change everywhere it appears — renaming a saved region, whose
 * name every search that uses it repeats.
 *
 * A key not present in the section is not added: this changes what is there,
 * it does not decide what should be. Returns `null` when nothing matched.
 */
export function replaceKeysEdit(
  content: string,
  start: number,
  end: number,
  values: Record<string, TomlValue | undefined>,
): LineEdit | null {
  const lines = content.split('\n').slice(start, end)
  const kept: string[] = []
  let changed = false

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const match = /^(\s*)("[^"]*"|'[^']*'|[A-Za-z0-9_-]+)(\s*=\s*)(.*)$/.exec(line)
    const key = match ? match[2].replace(/^["']|["']$/g, '') : null
    if (!key || !(key in values)) {
      kept.push(line)
      continue
    }
    changed = true
    // An array value may run over several lines; skip to the end of it before
    // carrying on, or its tail would be left behind as stray text.
    let depth = (match![4].match(/\[/g) ?? []).length - (match![4].match(/\]/g) ?? []).length
    while (depth > 0 && index + 1 < lines.length) {
      index += 1
      depth += (lines[index].match(/\[/g) ?? []).length - (lines[index].match(/\]/g) ?? []).length
    }
    const value = values[key]
    if (value !== undefined) kept.push(`${match![1]}${match![2]}${match![3]}${tomlValue(value)}`)
  }

  return changed ? { start, end, lines: kept } : null
}

/** One replacement of a line range, as reported by the server's section scan. */
export interface LineEdit {
  start: number
  /** Exclusive. */
  end: number
  /** The lines to put there; empty removes the range. */
  lines: string[]
}

/**
 * Apply several line-range edits to one file.
 *
 * Bottom-up, because every edit changes the line numbers of everything after
 * it and the ranges came from a single scan of the original text. Ranges must
 * not overlap — sections never do.
 */
export function applyEdits(content: string, edits: LineEdit[]): string {
  return [...edits]
    .sort((a, b) => b.start - a.start)
    .reduce((text, edit) => spliceLines(text, edit.start, edit.end, edit.lines), content)
}
