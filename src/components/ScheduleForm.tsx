// Cuándo corre el scraper — preguntado una vez, para todo lo que busca.
//
// Tres campos y no tres casillas, como en el diseño: un intervalo, un
// intervalo máximo y las horas del día. Los tres escriben las mismas tres
// claves de siempre (`search_interval`, `max_search_interval`, `start_at`) y
// el modo se deduce de lo que está escrito — un intervalo solo es fijo, dos
// distintos son el rango al azar, ninguno es "sin intervalo". Es la misma
// regla con la que `scheduleFromFields` lee el archivo, así que lo que se ve
// en el formulario es exactamente lo que se va a guardar.
//
// Los tres campos son también con lo que se configura la *revisión* de las
// publicaciones guardadas (`UpdatesForm`), así que viven acá como
// `SchedulePicker` y los dos formularios los usan. Shared as a component and
// not as a form: the two schedules answer the same question about different
// work, they write different keys, and they need different words on screen.

import { useState } from 'react'
import type { IntervalMode, ScheduleDraft } from '../lib/schedule'
import { defaultSchedule, scheduleSummary, validateSchedule } from '../lib/schedule'
import { Field, TextInput } from './form'

/** The three ways of saying when something repeats. Owned by neither schedule. */
export interface IntervalDraft {
  mode: IntervalMode
  interval: string
  maxInterval: string
  start_at: string[]
}

/**
 * The mode the two interval fields imply.
 *
 * Read from what is written, never kept apart from it: a "random" mode with an
 * empty maximum would save a fixed interval while the form said otherwise.
 */
function modeOf(interval: string, maxInterval: string): IntervalMode {
  const low = interval.trim()
  const high = maxInterval.trim()
  if (!low && !high) return 'off'
  return low && high && low !== high ? 'random' : 'fixed'
}

/** "09:30, 18:00" → the list; empty entries dropped. */
function parseTimes(text: string): string[] {
  return text
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

interface SchedulePickerProps<T extends IntervalDraft> {
  draft: T
  onChange: (draft: T) => void
  /** The hints differ between searching and reviewing. */
  intervalHint: string
  maxIntervalHint: string
  timesHint: string
  intervalLabel?: string
  placeholders?: [string, string, string]
}

export function SchedulePicker<T extends IntervalDraft>({
  draft,
  onChange,
  intervalHint,
  maxIntervalHint,
  timesHint,
  intervalLabel = 'Intervalo',
  placeholders = ['30m', '45m', '08:00'],
}: SchedulePickerProps<T>) {
  // The times are edited as one text so a half-typed "18:0" is not a value
  // yet; the list is derived from it on every change.
  const [times, setTimes] = useState(draft.start_at.join(', '))
  // Only the low end shows in a fixed schedule: the file may carry the same
  // value under both keys, and showing it twice would read as a range.
  const maxShown = draft.mode === 'random' ? draft.maxInterval : ''

  function setInterval(interval: string) {
    onChange({ ...draft, interval, mode: modeOf(interval, maxShown) })
  }
  function setMaxInterval(maxInterval: string) {
    onChange({
      ...draft,
      maxInterval: maxInterval.trim() ? maxInterval : draft.interval,
      mode: modeOf(draft.interval, maxInterval),
    })
  }

  return (
    <div className="form-grid form-grid--three">
      <Field label={intervalLabel} hint={intervalHint}>
        <TextInput
          value={draft.mode === 'off' ? '' : draft.interval}
          onChange={setInterval}
          placeholder={placeholders[0]}
        />
      </Field>
      <Field label="Intervalo máximo" hint={maxIntervalHint}>
        <TextInput value={maxShown} onChange={setMaxInterval} placeholder={placeholders[1]} />
      </Field>
      <Field label="Empezar a las" hint={timesHint}>
        <TextInput
          value={times}
          onChange={(value) => {
            setTimes(value)
            onChange({ ...draft, start_at: parseTimes(value) })
          }}
          placeholder={placeholders[2]}
        />
      </Field>
    </div>
  )
}

interface ScheduleFormProps {
  /** What the config says, or null when the monitor is on its defaults. */
  initial: ScheduleDraft | null
  saving: boolean
  error: string | null
  onSubmit: (draft: ScheduleDraft) => void
}

export function ScheduleForm({ initial, saving, error, onSubmit }: ScheduleFormProps) {
  const [draft, setDraft] = useState<ScheduleDraft>(initial ?? defaultSchedule())
  const [localError, setLocalError] = useState<string | null>(null)

  function submit() {
    const problem = validateSchedule(draft)
    setLocalError(problem)
    if (!problem) onSubmit(draft)
  }

  return (
    <form
      className="form form--flush"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      {(localError || error) && (
        <div className="form-error" role="alert">
          {localError ?? error}
        </div>
      )}

      {/* Lo que rige ahora, antes de los campos: es contra lo que se compara
          lo que se va a escribir. Sin nada en el archivo son los valores por
          defecto del monitor, y se dice. */}
      <div className="panel__row">
        <span className="badge badge--accent">
          {initial
            ? `En marcha ahora: ${scheduleSummary(initial)}`
            : `Por defecto: ${scheduleSummary(defaultSchedule())} — guarda para fijarla tú`}
        </span>
      </div>

      <SchedulePicker
        draft={draft}
        onChange={setDraft}
        intervalHint="Cada cuánto vuelve a buscar. Minutos (m), horas (h) o días (d)."
        maxIntervalHint="Si lo pones, el monitor espera un tiempo al azar entre los dos, para no parecer un robot."
        timesHint="Hora del primer ciclo del día; varias, separadas por coma. Vacío es apenas arranca."
      />

      <div className="form-actions form-actions--start">
        <button type="submit" className="btn btn--primary" disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar programación'}
        </button>
      </div>
    </form>
  )
}
