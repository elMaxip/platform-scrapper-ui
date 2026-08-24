// Cuándo corre el scraper — preguntado una vez, para todo lo que busca.
//
// Two of the three options are alternatives (a fixed interval or a random one,
// never both) and the third is not: fixed times can be added on top of either,
// or used on their own.
//
// The three blocks are also what the *review* of stored listings is configured
// with (`UpdatesForm`), so they live here as `SchedulePicker` and both forms
// use them. Shared as a component and not as a form: the two schedules answer
// the same question about different work, they write different keys, and they
// need different words on screen. Folding them into one form would mean a flag
// saying which of the two it currently meant, which is exactly the sort of
// thing that ends up setting the wrong one.

import { useState } from 'react'
import type { IntervalMode, ScheduleDraft } from '../lib/schedule'
import {
  DEFAULT_INTERVAL,
  DEFAULT_MAX_INTERVAL,
  defaultSchedule,
  validateSchedule,
} from '../lib/schedule'
import { Field, TagInput, TextInput } from './form'

/** The three ways of saying when something repeats. Owned by neither schedule. */
export interface IntervalDraft {
  mode: IntervalMode
  interval: string
  maxInterval: string
  start_at: string[]
}

interface SchedulePickerProps<T extends IntervalDraft> {
  draft: T
  onChange: (draft: T) => void
  /** Whether the fixed-times block is open. Held by the parent so it survives. */
  showTimes: boolean
  onShowTimes: (show: boolean) => void
  /** Placeholders and hints differ between searching and reviewing. */
  fixedHint: string
  randomHint: string
  timesHint: string
  fixedPlaceholder?: string
  randomPlaceholders?: [string, string]
}

export function SchedulePicker<T extends IntervalDraft>({
  draft,
  onChange,
  showTimes,
  onShowTimes,
  fixedHint,
  randomHint,
  timesHint,
  fixedPlaceholder = '30m',
  randomPlaceholders = ['5m', '15m'],
}: SchedulePickerProps<T>) {
  /** The two interval modes exclude each other: turning one on turns the other off. */
  function toggleMode(mode: 'fixed' | 'random') {
    onChange({
      ...draft,
      mode: draft.mode === mode ? 'off' : mode,
      interval: draft.interval || DEFAULT_INTERVAL,
      maxInterval: draft.maxInterval || DEFAULT_MAX_INTERVAL,
    })
  }

  return (
    <>
      <div className="schedule-option">
        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.mode === 'fixed'}
            onChange={() => toggleMode('fixed')}
          />
          <span>Intervalo fijo</span>
        </label>
        <p className="form-field__hint">{fixedHint}</p>
        {draft.mode === 'fixed' && (
          <div className="form-grid">
            <Field label="Cada" hint="Segundos, o texto como “5m”, “30m”, “1h”.">
              <TextInput
                value={draft.interval}
                onChange={(value) => onChange({ ...draft, interval: value })}
                placeholder={fixedPlaceholder}
              />
            </Field>
          </div>
        )}
      </div>

      <div className="schedule-option">
        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.mode === 'random'}
            onChange={() => toggleMode('random')}
          />
          <span>Intervalo aleatorio por rango</span>
        </label>
        <p className="form-field__hint">{randomHint}</p>
        {draft.mode === 'random' && (
          <div className="form-grid">
            <Field label="Tiempo mínimo" hint="Segundos, o texto como “5m”.">
              <TextInput
                value={draft.interval}
                onChange={(value) => onChange({ ...draft, interval: value })}
                placeholder={randomPlaceholders[0]}
              />
            </Field>
            <Field label="Tiempo máximo">
              <TextInput
                value={draft.maxInterval}
                onChange={(value) => onChange({ ...draft, maxInterval: value })}
                placeholder={randomPlaceholders[1]}
              />
            </Field>
          </div>
        )}
      </div>

      <div className="schedule-option">
        <label className="checkbox">
          <input
            type="checkbox"
            checked={showTimes}
            onChange={(event) => onShowTimes(event.target.checked)}
          />
          <span>Horario fijo</span>
        </label>
        <p className="form-field__hint">{timesHint}</p>
        {showTimes && (
          <div className="form-grid">
            <Field
              label="Horarios"
              wide
              hint="Formatos: HH:MM (todos los días a esa hora), HH:MM:SS, *:MM (cada hora, en ese minuto) o *:*:SS (cada minuto, en ese segundo)."
            >
              <TagInput
                values={draft.start_at}
                onChange={(values) => onChange({ ...draft, start_at: values })}
                placeholder="09:30, 18:00…"
              />
            </Field>
          </div>
        )}
      </div>
    </>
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
  const [showTimes, setShowTimes] = useState((initial?.start_at.length ?? 0) > 0)
  const [localError, setLocalError] = useState<string | null>(null)

  function submit() {
    const next = { ...draft, start_at: showTimes ? draft.start_at : [] }
    const problem = validateSchedule(next)
    setLocalError(problem)
    if (!problem) onSubmit(next)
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

      {!initial && (
        <p className="form-note">
          Ahora mismo el monitor usa sus valores por defecto: espera entre 30 minutos y 1 hora
          entre búsquedas. Guarda para fijar la programación tú.
        </p>
      )}

      <SchedulePicker
        draft={draft}
        onChange={setDraft}
        showTimes={showTimes}
        onShowTimes={setShowTimes}
        fixedHint="Busca cada tanto tiempo, siempre el mismo."
        randomHint="Antes de cada búsqueda se sortea un tiempo entre el mínimo y el máximo, así el ritmo no es siempre el mismo."
        timesHint="Busca además a horas exactas del día. Se puede combinar con cualquiera de los dos intervalos, o usarse solo."
      />

      <div className="form-actions">
        <button type="submit" className="btn btn--primary" disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar programación'}
        </button>
      </div>
    </form>
  )
}
