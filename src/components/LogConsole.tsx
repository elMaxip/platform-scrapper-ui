// La consola del monitor, dentro de la interfaz.
//
// The records are the monitor's own — the same lines it prints to the terminal
// and writes to `ai-marketplace-monitor.log`, arriving over the socket the
// server already fans them out on. Nothing is re-formatted here beyond the
// colour of the level.
//
// Two behaviours that a console has to get right, and both are about not
// fighting the reader:
//
//   Autoscroll follows the newest line only while the reader is already at the
//   bottom. Scrolling up to read something is a decision, and a console that
//   yanks itself back down every second makes that decision impossible.
//
//   The filter narrows what is shown, never what is kept. Switching from ERROR
//   back to DEBUG shows the lines that were there all along instead of an empty
//   pane waiting to refill.
//
// There are now two *sources*, and the difference is the reason the header says
// which one is on screen. The live stream is the last few hundred records the
// monitor is holding in memory; a log file is a megabyte of history that
// stopped being written at some point in the past. Reading an hour-old rotated
// file without being told which it is looks exactly like a scraper that has
// stopped, so the source is named, always, and never inferred from what the
// pane happens to contain.
//
// The recent errors open from here too, in a modal. They used to be a panel on
// the Status page, and five stack traces made that page a screen taller beside
// a column that had already ended. They are the same records this console is
// holding, filtered to ERROR and up, so the button belongs beside the level
// filter — and "sin errores" is still an answer, which is why the button is
// there even when the count is zero.

import { useEffect, useMemo, useRef, useState } from 'react'
import type { LogFileInfo } from '../api/scraper'
import { fetchLogFile, fetchLogFiles, logsDownloadUrl } from '../api/scraper'
import type { Logs } from '../hooks/useLogs'
import { formatPast } from '../lib/format'
import type { LogSource } from '../lib/logFiles'
import {
  FILE_LINES,
  LIVE,
  fileLabel,
  formatSize,
  lineTone,
  modifiedMs,
  orderFiles,
  sourceFromValue,
  sourceValue,
  stripMarkup,
  totalSize,
} from '../lib/logFiles'
import { LOG_LIMIT, levelTone } from '../lib/scraperState'
import { Modal } from './Modal'

/** Python's numeric levels, which is what the server sends to compare against. */
const LEVELS = [
  { value: 10, label: 'Todo' },
  { value: 20, label: 'Info' },
  { value: 30, label: 'Avisos' },
  { value: 40, label: 'Errores' },
] as const

/** One file's contents, tagged with which file they are. */
interface FileAnswer {
  name: string
  lines: string[]
  truncated: boolean
  error: string | null
}

const STREAM_LABEL: Record<Logs['stream'], string> = {
  live: 'en vivo',
  connecting: 'conectando…',
  offline: 'sin conexión',
}

export function LogConsole({ logs }: { logs: Logs }) {
  const [minLevel, setMinLevel] = useState<number>(20)
  const [follow, setFollow] = useState(true)
  const [source, setSource] = useState<LogSource>(LIVE)
  const [files, setFiles] = useState<LogFileInfo[]>([])
  // One piece of state, not four, and it carries the name of the file it came
  // from. That is what makes "still loading" a *derived* fact — the answer in
  // hand is for a different file than the one chosen — instead of a flag that
  // has to be set synchronously inside an effect and can disagree with the
  // content beside it.
  const [answer, setAnswer] = useState<FileAnswer | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [showErrors, setShowErrors] = useState(false)
  const pane = useRef<HTMLDivElement | null>(null)

  const errors = useMemo(
    () => logs.records.filter((record) => record.levelno >= 40),
    [logs.records],
  )

  const shown = useMemo(
    () => logs.records.filter((record) => record.levelno >= minLevel),
    [logs.records, minLevel],
  )

  // The list of files, re-read when the reader asks for a reload. Not on the
  // log pulse: rotation happens once a megabyte, and re-listing a directory on
  // every line the scraper writes is a request per line.
  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    fetchLogFiles(controller.signal)
      .then((answer) => {
        if (!cancelled) setFiles(answer.files)
      })
      .catch(() => {
        // The picker simply offers nothing; the live stream still works, and a
        // second complaint beside the connection pill adds nothing.
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [refresh])

  // The chosen file's contents. A file is a snapshot: it is fetched when it is
  // chosen and when the reader asks again, and never streamed — the socket
  // carries records, not the file's bytes, and pretending otherwise would show
  // a rotated file quietly growing.
  useEffect(() => {
    // Nothing to fetch for the live stream, and nothing to clear either: the
    // pane below only renders `fileLines` while a file is chosen, so leaving
    // the last file's lines in state costs nothing and keeps this effect from
    // setting state on the synchronous path.
    if (source.kind !== 'file') return
    const name = source.name
    let cancelled = false
    const controller = new AbortController()
    fetchLogFile(name, { limit: FILE_LINES, signal: controller.signal })
      .then((content) => {
        if (!cancelled) {
          setAnswer({ name, lines: content.lines, truncated: content.truncated, error: null })
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setAnswer({
          name,
          lines: [],
          truncated: false,
          error: error instanceof Error ? error.message : 'No se pudo leer el archivo.',
        })
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [source, refresh])

  const live = source.kind === 'live'
  const viewingFile = live ? undefined : files.find((file) => file.name === source.name)
  const ordered = orderFiles(files)
  const currentFile = ordered.find((file) => file.current)
  // The answer in hand only counts while it is an answer about the file that is
  // chosen; anything else is the previous file's content and must not be shown
  // under this file's name.
  const view = !live && answer?.name === source.name ? answer : null
  const loading = !live && view === null
  const fileLines = view?.lines ?? []
  const lineCount = live ? shown.length : fileLines.length

  // Following the newest line only makes sense for the stream. A file does not
  // grow, so being pinned to its end after choosing it is what the reader
  // wants; being dragged back there on every re-render is not.
  useEffect(() => {
    const node = pane.current
    if (!node || !follow) return
    node.scrollTop = node.scrollHeight
  }, [shown, view, follow])

  /** The reader took over: stop following unless they come back to the end. */
  function onScroll() {
    const node = pane.current
    if (!node) return
    const atBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 24
    setFollow(atBottom)
  }

  return (
    <section className="panel">
      <div className="panel__head">
        <h3 className="panel__title">Registro del scraper</h3>
        {live ? (
          <span
            className={`pill pill--${logs.stream === 'live' ? 'ok' : logs.stream === 'connecting' ? 'idle' : 'bad'}`}
          >
            <span className="pill__dot" aria-hidden="true" />
            {STREAM_LABEL[logs.stream]}
          </span>
        ) : (
          <span className="pill pill--idle">
            <span className="pill__dot" aria-hidden="true" />
            archivo guardado
          </span>
        )}
      </div>
      <p className="panel__text">
        {live ? (
          <>
            Las mismas líneas que el monitor escribe en su terminal. Llegan solas: no hace falta
            recargar la página. Se guardan las últimas {LOG_LIMIT} en esta pestaña.
            {currentFile && <> En disco se está escribiendo <code>{currentFile.name}</code>.</>}
          </>
        ) : (
          <>
            Estás viendo <code>{source.name}</code>, un archivo guardado en el equipo donde corre el
            scraper. No se actualiza solo
            {viewingFile && (
              <>
                : {formatSize(viewingFile.size)}, última escritura{' '}
                {formatPast(modifiedMs(viewingFile))}
              </>
            )}
            .
          </>
        )}
      </p>

      <div className="console__tools">
        <label className="console__filter">
          <span className="form-field__label">Archivo</span>
          <select
            className="select"
            value={sourceValue(source)}
            onChange={(event) => {
              setSource(sourceFromValue(event.target.value))
              setFollow(true)
            }}
          >
            <option value="">En vivo (memoria del monitor)</option>
            {ordered.map((file) => (
              <option value={file.name} key={file.name}>
                {fileLabel(file)} · {formatSize(file.size)}
              </option>
            ))}
          </select>
        </label>
        {live && (
          <label className="console__filter">
            <span className="form-field__label">Nivel</span>
            <select
              className="select"
              value={minLevel}
              onChange={(event) => setMinLevel(Number(event.target.value))}
            >
              {LEVELS.map((level) => (
                <option value={level.value} key={level.value}>
                  {level.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="console__count">
          {live && shown.length !== logs.records.length
            ? `${shown.length} de ${logs.records.length} líneas`
            : `${lineCount} líneas`}
          {!live && view?.truncated && ` (las últimas ${FILE_LINES})`}
        </span>
        <div className="console__actions">
          <button
            type="button"
            className={`btn btn--small${errors.length ? ' btn--danger-ghost' : ''}`}
            onClick={() => setShowErrors(true)}
          >
            Ver errores{errors.length > 0 && ` · ${errors.length}`}
          </button>
          {!follow && (
            <button
              type="button"
              className="btn btn--small"
              onClick={() => {
                setFollow(true)
                const node = pane.current
                if (node) node.scrollTop = node.scrollHeight
              }}
            >
              Ir al final
            </button>
          )}
          <button
            type="button"
            className="btn btn--small"
            onClick={() => {
              setRefresh((count) => count + 1)
              if (live) void logs.reload()
            }}
          >
            Recargar
          </button>
          {live && (
            <button type="button" className="btn btn--small" onClick={logs.clear}>
              Limpiar
            </button>
          )}
          {/* A plain link, not a fetch: the server sends the zip with a
              Content-Disposition, so the browser's own download machinery saves
              it and nothing has to hold six megabytes in a blob. */}
          {files.length > 0 && (
            <a
              className="btn btn--small"
              href={logsDownloadUrl()}
              download
              title={`Descargar los ${files.length} archivos de registro (${formatSize(totalSize(files))}) en un zip`}
            >
              Descargar todo
            </a>
          )}
        </div>
      </div>

      {showErrors && (
        <ErrorsModal errors={errors} total={logs.records.length} onClose={() => setShowErrors(false)} />
      )}

      <div className="console" ref={pane} onScroll={onScroll} role="log" aria-live="off">
        {live ? (
          shown.length === 0 ? (
            <p className="console__empty">
              {logs.records.length === 0
                ? 'El monitor todavía no ha escrito nada, o no está corriendo.'
                : 'Ninguna línea de este nivel. Prueba con uno más bajo.'}
            </p>
          ) : (
            shown.map((record) => (
              <div className={`console__line console__line--${levelTone(record)}`} key={record.id}>
                <span className="console__time">{record.iso_time}</span>
                <span className="console__level">{record.level}</span>
                <span className="console__message">
                  {record.message}
                  {record.exc_text && <span className="console__trace">{record.exc_text}</span>}
                </span>
              </div>
            ))
          )
        ) : loading ? (
          <p className="console__empty">Leyendo {source.name}…</p>
        ) : view?.error ? (
          <p className="console__empty">{view.error}</p>
        ) : fileLines.length === 0 ? (
          <p className="console__empty">Este archivo está vacío.</p>
        ) : (
          fileLines.map((line, index) => (
            <div
              // The index is the key on purpose: a log file has no ids, lines
              // repeat verbatim, and the list is replaced wholesale rather than
              // reordered — so position is the only stable identity there is.
              key={index}
              className={`console__line console__line--raw${
                lineTone(line) ? ` console__line--${lineTone(line)}` : ''
              }`}
            >
              <span className="console__message">{stripMarkup(line)}</span>
            </div>
          ))
        )}
      </div>
    </section>
  )
}

/**
 * The errors in the live buffer, newest first, in a modal that scrolls.
 *
 * The number is what makes "sin errores" mean something: no errors among 300
 * lines is a different statement from no errors among 3.
 */
function ErrorsModal({
  errors,
  total,
  onClose,
}: {
  errors: Logs['records']
  total: number
  onClose: () => void
}) {
  const latest = errors[errors.length - 1]
  const recent = errors.slice().reverse()
  return (
    <Modal
      title="Errores recientes"
      subtitle={
        recent.length === 0
          ? `Sin errores en el registro en vivo (${total} ${total === 1 ? 'línea' : 'líneas'}). Los de antes están en los archivos de registro.`
          : `${recent.length === 1 ? 'Un error' : `${recent.length} errores`} en el registro en vivo (${total} líneas). El último a las ${latest.iso_time}. Los de antes están en los archivos de registro.`
      }
      size="wide"
      onClose={onClose}
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Cerrar
        </button>
      }
    >
      {recent.length > 0 && (
        <ul className="lanes">
          {recent.map((record) => (
            <li className="lane lane--log" key={record.id}>
              <span className="lane__name">
                {record.message}
                {record.exc_text && <span className="console__trace">{record.exc_text}</span>}
              </span>
              <span className="lane__facts">
                <span>{record.logger}</span>
                <span className="lane__since">{record.iso_time}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
