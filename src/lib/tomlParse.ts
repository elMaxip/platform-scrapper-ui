// Read the key/value pairs of one config section out of the raw file.
//
// The API normally does this for us: every section it reports carries a
// `fields` dict parsed by tomllib. But its section scan matches headers with a
// line regex and then looks the name up in the parsed document, so a quoted
// header — `[item.'playstation 5']`, which is exactly what the monitor writes
// for a name with a space — never finds its entry and comes back with an empty
// `fields`. Opening that item in the editor would show a blank form, and saving
// it would wipe the real settings.
//
// So when `fields` is empty and the section clearly has content, its body is
// parsed here instead. Only the value shapes a config section can hold are
// supported: strings, numbers, booleans and (possibly multi-line) arrays.

/** Strip the quotes a TOML key carries when it is not a bare word. */
export function unquoteKey(key: string): string {
  const trimmed = key.trim()
  if (trimmed.length >= 2) {
    const first = trimmed[0]
    const last = trimmed[trimmed.length - 1]
    if ((first === '"' || first === "'") && first === last) {
      const inner = trimmed.slice(1, -1)
      return first === '"' ? unescapeBasic(inner) : inner
    }
  }
  return trimmed
}

function unescapeBasic(text: string): string {
  return text.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_match, code: string) => {
    switch (code[0]) {
      case 'n':
        return '\n'
      case 't':
        return '\t'
      case 'r':
        return '\r'
      case '"':
        return '"'
      case '\\':
        return '\\'
      case 'u':
        return String.fromCharCode(Number.parseInt(code.slice(1), 16))
      default:
        return code
    }
  })
}

/** Drop a trailing `# comment`, respecting quotes. */
function stripComment(line: string): string {
  let inSingle = false
  let inDouble = false
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (char === '\\' && inDouble) {
      index += 1
      continue
    }
    if (char === "'" && !inDouble) inSingle = !inSingle
    else if (char === '"' && !inSingle) inDouble = !inDouble
    else if (char === '#' && !inSingle && !inDouble) return line.slice(0, index)
  }
  return line
}

type Scalar = string | number | boolean

function parseScalar(raw: string): Scalar | undefined {
  const text = raw.trim()
  if (!text) return undefined
  if (text === 'true') return true
  if (text === 'false') return false
  if (text[0] === '"' || text[0] === "'") return unquoteKey(text)
  const numeric = Number(text.replace(/_/g, ''))
  return Number.isFinite(numeric) ? numeric : text
}

/** Split an array body on commas that are not inside a string. */
function splitEntries(body: string): string[] {
  const entries: string[] = []
  let current = ''
  let inSingle = false
  let inDouble = false
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index]
    if (char === '\\' && inDouble) {
      current += char + (body[index + 1] ?? '')
      index += 1
      continue
    }
    if (char === "'" && !inDouble) inSingle = !inSingle
    else if (char === '"' && !inSingle) inDouble = !inDouble
    if (char === ',' && !inSingle && !inDouble) {
      entries.push(current)
      current = ''
      continue
    }
    current += char
  }
  entries.push(current)
  return entries.map((entry) => entry.trim()).filter(Boolean)
}

function parseValue(raw: string): Scalar | Scalar[] | undefined {
  const text = raw.trim()
  if (text.startsWith('[')) {
    const body = text.slice(1, text.lastIndexOf(']'))
    return splitEntries(body)
      .map(parseScalar)
      .filter((entry): entry is Scalar => entry !== undefined)
  }
  return parseScalar(text)
}

const ASSIGNMENT = /^\s*("[^"]*"|'[^']*'|[A-Za-z0-9_-]+)\s*=\s*(.*)$/

/**
 * Parse the assignments between two line numbers of a TOML file.
 *
 * `start` is the line holding the `[header]` and `end` is exclusive, which is
 * exactly the range the API reports for a section.
 */
export function parseSectionBody(
  content: string,
  start: number,
  end: number,
): Record<string, Scalar | Scalar[]> {
  const lines = content.split('\n').slice(start + 1, end)
  const fields: Record<string, Scalar | Scalar[]> = {}

  for (let index = 0; index < lines.length; index += 1) {
    const line = stripComment(lines[index])
    const match = ASSIGNMENT.exec(line)
    if (!match) continue

    let raw = match[2].trim()
    // An array may run over several lines; keep pulling until the brackets
    // balance (or the section ends).
    if (raw.startsWith('[')) {
      let depth = (raw.match(/\[/g) ?? []).length - (raw.match(/\]/g) ?? []).length
      while (depth > 0 && index + 1 < lines.length) {
        index += 1
        const next = stripComment(lines[index])
        raw += ` ${next.trim()}`
        depth += (next.match(/\[/g) ?? []).length - (next.match(/\]/g) ?? []).length
      }
    }

    const value = parseValue(raw)
    if (value !== undefined) fields[unquoteKey(match[1])] = value
  }

  return fields
}
