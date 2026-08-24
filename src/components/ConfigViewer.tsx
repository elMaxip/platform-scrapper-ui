// Ver la configuración, sin abrir un archivo a mano.
//
// Two documents, and the tab labels are the whole point: they are not two views
// of one thing, and they are deliberately in two different formats because they
// are two different kinds of object.
//
//   Archivo guardado    `config.toml` as it sits on disk — exactly what the
//                       user last wrote, comments and all. TOML, because that
//                       is what it is. This app can read it whenever it likes,
//                       and the server masks the secrets on the way out.
//
//   Configuración       what the scraping thread actually loaded, *after*
//   efectiva            resolving: every default filled in, every option a
//                       search inherits from its platform folded into the
//                       search itself, one entry per (product, platform) pair.
//                       It is a data structure and not a file, which is why it
//                       is shown as JSON — there is no file it corresponds to,
//                       and rendering it as TOML would invite the reading that
//                       there is.
//
// So: same information, two moments and two shapes. The file is the input and
// the effective configuration is what the scraper made of it, which is why both
// are worth showing. The file answers "what did I write?"; the effective one
// answers "what is the scraper actually doing with it?" — and those two
// disagree exactly when something is wrong, which is the case this screen
// exists for. The version hashes above say whether the disagreement is only
// that the scraper has not reloaded yet.
//
// Read-only on purpose. Editing happens in Búsquedas and Ajustes, which write
// specific keys and validate through the monitor's own config loader; a free
// text box over the same file would be a second way to write it, with none of
// those checks.
//
// The highlighting is hand-rolled rather than pulled in: it is one pass over
// JSON tokens, which is a great deal less than a syntax-highlighting dependency
// costs to carry.

import { useState } from 'react'
import type { ReactNode } from 'react'

type Tab = 'saved' | 'loaded'

interface ConfigViewerProps {
  /** The config file's text, as the server serves it (secrets masked). */
  saved: string | null
  /** Where that file lives, for the caption. */
  savedPath?: string | null
  /** The resolved configuration the scraper is running, or null before it loads. */
  loaded: Record<string, unknown> | null
  /** Whether the loaded one is still behind the saved one. */
  stale: boolean
}

/** Which config file the effective one was resolved from, for the caption. */
function fileName(path: string | null | undefined): string {
  if (!path) return 'config.toml'
  return path.split(/[\\/]/).pop() || 'config.toml'
}

/** One JSON scalar or key, wrapped so CSS can colour it. */
function token(text: string, kind: string, key: string): ReactNode {
  return (
    <span className={`code__${kind}`} key={key}>
      {text}
    </span>
  )
}

/**
 * Colour a JSON document.
 *
 * A single regex pass over the serialized text: strings (distinguishing a key,
 * which is a string followed by a colon), numbers, booleans and null. Anything
 * unmatched — braces, commas, whitespace — is passed through untouched, which
 * is what keeps the output identical to the input.
 */
function highlightJson(text: string): ReactNode[] {
  const pattern = /"(?:\\.|[^"\\])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g
  const out: ReactNode[] = []
  let last = 0
  let match: RegExpExecArray | null
  let index = 0
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) out.push(text.slice(last, match.index))
    const value = match[0]
    const kind = value.startsWith('"')
      ? match[1] !== undefined
        ? 'key'
        : 'string'
      : /^(true|false|null)$/.test(value)
        ? 'literal'
        : 'number'
    out.push(token(value, kind, `t${index++}`))
    last = match.index + value.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** Colour a TOML document: comments, section headers, keys and quoted values. */
function highlightToml(text: string): ReactNode[] {
  return text.split('\n').map((line, index) => {
    const key = `l${index}`
    const newline = index === 0 ? '' : '\n'
    if (/^\s*#/.test(line)) {
      return (
        <span key={key}>
          {newline}
          <span className="code__comment">{line}</span>
        </span>
      )
    }
    if (/^\s*\[/.test(line)) {
      return (
        <span key={key}>
          {newline}
          <span className="code__section">{line}</span>
        </span>
      )
    }
    const assignment = /^(\s*)([A-Za-z0-9_'".-]+)(\s*=\s*)(.*)$/.exec(line)
    if (!assignment) return <span key={key}>{newline + line}</span>
    const [, indent, name, equals, value] = assignment
    return (
      <span key={key}>
        {newline}
        {indent}
        <span className="code__key">{name}</span>
        {equals}
        {highlightJson(value)}
      </span>
    )
  })
}

export function ConfigViewer({ saved, savedPath, loaded, stale }: ConfigViewerProps) {
  const [tab, setTab] = useState<Tab>('loaded')
  const [copied, setCopied] = useState(false)

  const loadedText = loaded === null ? null : JSON.stringify(loaded, null, 2)
  const text = tab === 'saved' ? saved : loadedText

  async function copy() {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard access can be refused; the text is on screen and selectable,
      // so there is nothing to recover from.
    }
  }

  return (
    <section className="panel">
      <div className="panel__head">
        <h3 className="panel__title">Configuración</h3>
        <div className="segmented" role="tablist" aria-label="Qué configuración mostrar">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'loaded'}
            className={`segmented__item${tab === 'loaded' ? ' is-on' : ''}`}
            onClick={() => setTab('loaded')}
          >
            Configuración efectiva
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'saved'}
            className={`segmented__item${tab === 'saved' ? ' is-on' : ''}`}
            onClick={() => setTab('saved')}
          >
            Archivo guardado
          </button>
        </div>
      </div>

      <p className="panel__text">
        {tab === 'loaded' ? (
          <>
            <strong>No es el archivo</strong>, y por eso se ve distinto: es el resultado de leerlo.
            El monitor toma <code>{fileName(savedPath)}</code>, le aplica los valores por defecto,
            baja a cada búsqueda lo que hereda de su plataforma y arma una entrada por cada par
            (producto, plataforma). Eso es lo que está corriendo, y es una estructura de datos, no
            un archivo — se muestra como JSON porque no hay ningún <code>.toml</code> al que
            corresponda. La informa el propio monitor: no se deduce del archivo desde acá.
            {stale && (
              <> Ojo: todavía no incluye los últimos cambios guardados. Cuando el monitor
              recargue, esta pestaña los reflejará.</>
            )}
          </>
        ) : (
          <>
            El archivo tal cual está en el disco{savedPath ? <> (<code>{savedPath}</code>)</> : null}:
            lo último que se guardó, con sus comentarios. Es la <strong>entrada</strong>; la otra
            pestaña es lo que el scraper hizo con ella. Las contraseñas y tokens vienen
            enmascarados por el servidor. Se muestra solo para consultarlo; para cambiarlo, usa
            Búsquedas y Ajustes.
          </>
        )}
      </p>

      <div className="code__tools">
        <button
          type="button"
          className="btn btn--small"
          disabled={!text}
          onClick={() => void copy()}
        >
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>

      {text === null ? (
        <p className="panel__text panel__text--dim">
          {tab === 'loaded'
            ? 'El scraper todavía no ha cargado ninguna configuración, así que no hay nada resuelto que mostrar.'
            : 'Todavía no se pudo leer el archivo de configuración.'}
        </p>
      ) : (
        <pre className="code">
          <code>{tab === 'saved' ? highlightToml(text) : highlightJson(text)}</code>
        </pre>
      )}
    </section>
  )
}
