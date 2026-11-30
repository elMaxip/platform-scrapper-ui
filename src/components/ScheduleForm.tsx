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
import { scheduleSummary } from '../lib/schedule'
import { DurationInput, Field, TextInput } from './form'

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
  /** The hints differ between searching and reviewing; a field may have none. */
  intervalHint?: string
  maxIntervalHint?: string
  timesHint?: string
  intervalLabel?: string
  maxIntervalLabel?: string
  placeholders?: [string, string, string]
  /**
   * What each field said before, for the ones that changed: the dot, the
   * orange border and the "Antes: …" under it. Absent where nothing is
   * compared — a new search has no "before".
   */
  notes?: Partial<Record<'interval' | 'maxInterval' | 'start_at', string>>
}

export function SchedulePicker<T extends IntervalDraft>({
  draft,
  onChange,
  intervalHint,
  maxIntervalHint,
  timesHint,
  intervalLabel = 'Intervalo',
  maxIntervalLabel = 'Intervalo máximo',
  placeholders = ['30m', '45m', '08:00'],
  notes = {},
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
      <Field
        label={intervalLabel}
        hint={intervalHint}
        changed={notes.interval !== undefined}
        changeNote={notes.interval}
      >
        <DurationInput
          value={draft.mode === 'off' ? '' : draft.interval}
          onChange={setInterval}
          placeholder={placeholders[0]}
          changed={notes.interval !== undefined}
        />
      </Field>
      <Field
        label={maxIntervalLabel}
        hint={maxIntervalHint}
        changed={notes.maxInterval !== undefined}
        changeNote={notes.maxInterval}
      >
        <DurationInput
          value={maxShown}
          onChange={setMaxInterval}
          placeholder={placeholders[1]}
          changed={notes.maxInterval !== undefined}
        />
      </Field>
      <Field
        label="Empezar a las"
        hint={timesHint}
        changed={notes.start_at !== undefined}
        changeNote={notes.start_at}
      >
        <TextInput
          changed={notes.start_at !== undefined}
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
  draft: ScheduleDraft
  onChange: (draft: ScheduleDraft) => void
  notes?: SchedulePickerProps<ScheduleDraft>['notes']
}

/**
 * The global schedule, as a draft the screen holds.
 *
 * No submit of its own: Ajustes saves everything changed on the page with one
 * "Guardar cambios", and a second button here would save half of it.
 */
export function ScheduleForm({ draft, onChange, notes }: ScheduleFormProps) {
  // What the three fields add up to, read from the draft and not from the
  // file: it answers "what will this do" while typing, which the "Antes: …"
  // under a changed field already covers for the other direction.
  const result = scheduleSummary(draft)
  return (
    <div className="form form--flush">
      <SchedulePicker
        draft={draft}
        onChange={onChange}
        notes={notes}
        intervalLabel="Cada"
        maxIntervalLabel="Como máximo cada"
        maxIntervalHint="Entre los dos, al azar."
        timesHint="Horas fijas, separadas por coma."
        placeholders={['30m', '45m', '08:00, 20:00']}
      />
      {result && <p className="form-field__hint set-result">Resultado: {result}.</p>}
    </div>
  )
}
