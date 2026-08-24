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

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Logs } from '../hooks/useLogs'
import { LOG_LIMIT, levelTone } from '../lib/scraperState'

/** Python's numeric levels, which is what the server sends to compare against. */
const LEVELS = [
  { value: 10, label: 'Todo' },
  { value: 20, label: 'Info' },
  { value: 30, label: 'Avisos' },
  { value: 40, label: 'Errores' },
] as const

const STREAM_LABEL: Record<Logs['stream'], string> = {
  live: 'en vivo',
  connecting: 'conectando…',
  offline: 'sin conexión',
}

export function LogConsole({ logs }: { logs: Logs }) {
  const [minLevel, setMinLevel] = useState<number>(20)
  const [follow, setFollow] = useState(true)
  const pane = useRef<HTMLDivElement | null>(null)

  const shown = useMemo(
    () => logs.records.filter((record) => record.levelno >= minLevel),
    [logs.records, minLevel],
  )

  useEffect(() => {
    const node = pane.current
    if (!node || !follow) return
    node.scrollTop = node.scrollHeight
  }, [shown, follow])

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
        <span className={`pill pill--${logs.stream === 'live' ? 'ok' : logs.stream === 'connecting' ? 'idle' : 'bad'}`}>
          <span className="pill__dot" aria-hidden="true" />
          {STREAM_LABEL[logs.stream]}
        </span>
      </div>
      <p className="panel__text">
        Las mismas líneas que el monitor escribe en su terminal. Llegan solas: no hace falta
        recargar la página. Se guardan las últimas {LOG_LIMIT} en esta pestaña.
      </p>

      <div className="console__tools">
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
        <span className="console__count">
          {shown.length === logs.records.length
            ? `${shown.length} líneas`
            : `${shown.length} de ${logs.records.length} líneas`}
        </span>
        <div className="console__actions">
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
          <button type="button" className="btn btn--small" onClick={() => void logs.reload()}>
            Recargar
          </button>
          <button type="button" className="btn btn--small" onClick={logs.clear}>
            Limpiar
          </button>
        </div>
      </div>

      <div className="console" ref={pane} onScroll={onScroll} role="log" aria-live="off">
        {shown.length === 0 ? (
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
        )}
      </div>
    </section>
  )
}
