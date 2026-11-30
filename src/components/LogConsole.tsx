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
// One bar on top, as the design draws it: the source on the left, and on the
// right only what acts on it — the level (live only), the file picker behind a
// button, and the download. The second bar of explanations, counts and buttons
// went: the errors are the "Errores" level, following the newest line is what
// scrolling back to the bottom already does, and choosing "Archivos" re-reads
// the list and the file.

import { useEffect, useRef, useState } from 'react'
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
import { levelTone } from '../lib/scraperState'
import { Icon } from './icons'

/** Python's numeric levels, which is what the server sends to compare against. */
const LEVELS = [
  { value: 10, label: 'Todo' },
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

export function LogConsole({ logs }: { logs: Logs }) {
  const [minLevel, setMinLevel] = useState<number>(10)
  const [follow, setFollow] = useState(true)
  const [source, setSource] = useState<LogSource>(LIVE)
  const [files, setFiles] = useState<LogFileInfo[]>([])
  const [picking, setPicking] = useState(false)
  // One piece of state, not four, and it carries the name of the file it came
  // from. That is what makes "still loading" a *derived* fact — the answer in
  // hand is for a different file than the one chosen — instead of a flag that
  // has to be set synchronously inside an effect and can disagree with the
  // content beside it.
  const [answer, setAnswer] = useState<FileAnswer | null>(null)
  const [refresh, setRefresh] = useState(0)
  const pane = useRef<HTMLDivElement | null>(null)

  const shown = logs.records.filter((record) => record.levelno >= minLevel)

  // The list of files, re-read each time the picker is opened. Not on the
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
  // The answer in hand only counts while it is an answer about the file that is
  // chosen; anything else is the previous file's content and must not be shown
  // under this file's name.
  const view = !live && answer?.name === source.name ? answer : null
  const loading = !live && view === null
  const fileLines = view?.lines ?? []

  // Following the newest line only makes sense for the stream. A file does not
  // grow, so being pinned to its end after choosing it is what the reader
  // wants; being dragged back there on every re-render is not.
  useEffect(() => {
    const node = pane.current
    if (!node || !follow) return
    node.scrollTop = node.scrollHeight
  }, [logs.records, minLevel, view, follow])

  /** The reader took over: stop following unless they come back to the end. */
  function onScroll() {
    const node = pane.current
    if (!node) return
    const atBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 24
    setFollow(atBottom)
  }

  return (
    <section className="panel panel--flush console-panel">
      {/* La fuente siempre a la izquierda, en un chip: leer un archivo de hace
          una hora sin saber que lo es se ve igual que un scraper detenido. */}
      <div className="flush-head console-panel__head">
        <div className="console-panel__source">
          {live ? (
            <span
              className={`chip ${
                logs.stream === 'live'
                  ? 'chip--live chip--static'
                  : logs.stream === 'connecting'
                    ? 'chip--muted'
                    : 'badge--rise'
              }`}
            >
              {logs.stream === 'live' && <span className="chip__dot" aria-hidden="true" />}
              {logs.stream === 'live'
                ? 'En vivo'
                : logs.stream === 'connecting'
                  ? 'Conectando…'
                  : 'Sin conexión'}
            </span>
          ) : (
            <span className="chip">
              <Icon name="file" size={13} />
              {source.name}
            </span>
          )}
          <span className="console-panel__meta">
            {live
              ? `Últimos ${logs.records.length} registros en memoria`
              : viewingFile
                ? `${formatSize(viewingFile.size)}, escrito ${formatPast(modifiedMs(viewingFile))}${
                    view?.truncated ? `, últimas ${FILE_LINES} líneas` : ''
                  }`
                : ''}
          </span>
        </div>
        <div className="console-panel__tools">
          {/* El nivel solo filtra el vivo: un archivo es texto, no registros. */}
          {live && (
            <div className="segmented" role="group" aria-label="Nivel">
              {LEVELS.map((level) => (
                <button
                  type="button"
                  className={`segmented__item${minLevel === level.value ? ' is-on' : ''}`}
                  aria-pressed={minLevel === level.value}
                  onClick={() => setMinLevel(level.value)}
                  key={level.value}
                >
                  {level.label}
                </button>
              ))}
            </div>
          )}
          {(picking || !live) && (
            <label className="console-panel__file">
              <span className="sr-only">Archivo</span>
              <select
                className="select"
                value={sourceValue(source)}
                onChange={(event) => {
                  setSource(sourceFromValue(event.target.value))
                  setFollow(true)
                }}
              >
                <option value="">En vivo</option>
                {ordered.map((file) => (
                  <option value={file.name} key={file.name}>
                    {fileLabel(file)} · {formatSize(file.size)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            className={`btn btn--small${picking ? ' is-on' : ''}`}
            aria-expanded={picking}
            onClick={() => {
              if (!picking) setRefresh((count) => count + 1)
              setPicking(!picking)
            }}
          >
            <Icon name="file" size={14} />
            Archivos
          </button>
          {/* A plain link, not a fetch: the server sends the zip with a
              Content-Disposition, so the browser's own download machinery saves
              it and nothing has to hold six megabytes in a blob. */}
          {files.length > 0 && (
            <a
              className="btn btn--small"
              href={logsDownloadUrl()}
              download
              title={`Los ${files.length} archivos de registro (${formatSize(totalSize(files))}) en un zip`}
            >
              <Icon name="download" size={14} />
              Descargar
            </a>
          )}
        </div>
      </div>

      <div className="console" ref={pane} onScroll={onScroll} role="log" aria-live="off">
        {live ? (
          shown.length === 0 ? (
            <p className="console__empty">
              {logs.records.length === 0
                ? 'Sin registros todavía.'
                : 'Nada de este nivel.'}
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
