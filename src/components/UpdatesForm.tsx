// Cómo y cuándo el monitor revisa las publicaciones que ya tiene guardadas.
//
// The scraper does two kinds of work: it looks for new listings, and it
// re-reads the ones already stored — which is the only way a price change, a
// sold item or a dead link is ever noticed. This form is the second one, and it
// answers three separate questions that used to be one vague setting:
//
//   ¿en paralelo?    whether the review gets a browser and a thread of its own
//                    and runs *at the same time* as the searching, instead of
//                    taking turns with it on one tab.
//   ¿cuándo?         the same three modes the search schedule has: fixed
//                    interval, random range, fixed times of day.
//   ¿cuántas?        how many listings one round re-checks.
//
// The freshness window is a fourth, different question and is kept apart: it is
// not about when a round happens but about which listings that round considers
// worth opening at all.

import { useState } from 'react'
import type { ReviewDraft } from '../lib/reviewSchedule'
import { DEFAULT_REVIEW_BATCH, defaultReview, reviewSummary, validateReview } from '../lib/reviewSchedule'
import type { UpdatesDraft } from '../lib/updates'
import { DEFAULT_RECHECK_INTERVAL, updatesSummary, validateUpdates } from '../lib/updates'
import { Field, TextInput } from './form'
import { SchedulePicker } from './ScheduleForm'

interface UpdatesFormProps {
  initial: UpdatesDraft
  /** The review schedule, or null when the monitor is on its own defaults. */
  initialReview: ReviewDraft | null
  saving: boolean
  /** The server's rejection message, when the last save was refused. */
  error: string | null
  onSubmit: (draft: UpdatesDraft, review: ReviewDraft) => void
}

export function UpdatesForm({
  initial,
  initialReview,
  saving,
  error,
  onSubmit,
}: UpdatesFormProps) {
  const [draft, setDraft] = useState<UpdatesDraft>(initial)
  const [review, setReview] = useState<ReviewDraft>(initialReview ?? defaultReview())
  const [localError, setLocalError] = useState<string | null>(null)

  function submit() {
    const problem = validateUpdates(draft) ?? validateReview(review)
    setLocalError(problem)
    if (!problem) onSubmit(draft, review)
  }

  return (
    <form
      className="form"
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

      {/* Lo que rige ahora, antes de los campos, como en la programación del
          scraping: es contra lo que se compara lo que se va a escribir. */}
      <div className="panel__row">
        <span className="badge badge--accent">
          Ahora mismo: {reviewSummary(initialReview)} · {updatesSummary(initial)}
        </span>
      </div>

      <SchedulePicker
        draft={review}
        onChange={setReview}
        intervalLabel="Revisar cada"
        intervalHint="Cada cuánto se hace una ronda de revisión. Minutos (m), horas (h) o días (d)."
        maxIntervalHint="Si lo pones, cada ronda espera un tiempo al azar entre los dos."
        timesHint="Horas exactas del día, separadas por coma. Vacío es solo por intervalo."
        placeholders={['6h', '', '09:00, 21:00']}
      />

      <div className="form-grid form-grid--three">
        <Field
          label="Fichas por vez"
          hint={`Cuántas publicaciones vuelve a abrir cada ronda. Por defecto ${DEFAULT_REVIEW_BATCH}.`}
        >
          <TextInput
            value={review.batch}
            onChange={(value) => setReview({ ...review, batch: value })}
            placeholder={String(DEFAULT_REVIEW_BATCH)}
          />
        </Field>
        <Field
          label="No volver a abrir antes de"
          hint={`Cuánto tiene que hacer desde la última vez que se miró una ficha para que le toque de nuevo. Por defecto ${DEFAULT_RECHECK_INTERVAL}.`}
        >
          <TextInput
            value={draft.recheckInterval}
            onChange={(value) => setDraft({ ...draft, recheckInterval: value })}
            placeholder={DEFAULT_RECHECK_INTERVAL}
          />
        </Field>
      </div>

      {/* Un segundo Chromium, con su memoria: se dice lo que cuesta al lado de
          la casilla, que es donde se decide. */}
      <label className="checkbox checkbox--described">
        <input
          type="checkbox"
          checked={draft.parallel}
          onChange={(event) => setDraft({ ...draft, parallel: event.target.checked })}
        />
        <span>
          Revisar en paralelo, en su propio navegador
          <small>
            Activado por defecto: buscar y revisar ocurren a la vez y un cambio de precio se
            nota mientras las búsquedas siguen. Desactivado, revisa en la misma pestaña que
            busca, por turnos. El costo es un segundo navegador, solo mientras haya algo que
            revisar.
          </small>
        </span>
      </label>

      <div className="form-actions form-actions--start">
        <button type="submit" className="btn btn--primary" disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar revisión'}
        </button>
      </div>
    </form>
  )
}
