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
import { DEFAULT_REVIEW_BATCH, defaultReview, validateReview } from '../lib/reviewSchedule'
import type { UpdatesDraft } from '../lib/updates'
import { DEFAULT_RECHECK_INTERVAL, validateUpdates } from '../lib/updates'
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
  const [showTimes, setShowTimes] = useState((initialReview?.start_at.length ?? 0) > 0)
  const [localError, setLocalError] = useState<string | null>(null)

  function submit() {
    const nextReview = { ...review, start_at: showTimes ? review.start_at : [] }
    const problem = validateUpdates(draft) ?? validateReview(nextReview)
    setLocalError(problem)
    if (!problem) onSubmit(draft, nextReview)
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

      <div className="form-grid">
        <Field
          label="Revisar mientras se buscan publicaciones nuevas"
          wide
          hint={
            <>
              <strong>Activado por defecto.</strong> La revisión corre{' '}
              <strong>en paralelo</strong>, en un navegador propio y con su propia sesión del
              perfil, así que buscar y revisar ocurren a la vez y un cambio de precio se nota
              mientras las búsquedas siguen. Desactivado, el monitor usa una sola pestaña:
              busca y, cuando le toca una revisión, la hace en esa misma pestaña — mientras
              revisa, no busca, que con una programación apretada significa casi nunca.
              {' '}
              El costo es un segundo navegador, y solo se paga cuando hay algo que revisar: el
              navegador no se abre mientras no haya publicaciones guardadas que tocar. Las dos
              partes no se pisan entre sí: una publicación que acaba de leer la búsqueda no
              entra en la cola de revisión (la cola se arma por cuánto hace que se miró cada
              una), y la que se está leyendo en ese instante queda reservada para quien llegó
              primero.
            </>
          }
        >
          <label className="checkbox">
            <input
              type="checkbox"
              checked={draft.parallel}
              onChange={(event) => setDraft({ ...draft, parallel: event.target.checked })}
            />
            <span>Revisar en paralelo, en su propio navegador</span>
          </label>
        </Field>

        <Field
          label="Publicaciones por revisión"
          hint={
            <>
              Cuántas se vuelven a abrir cada vez que toca una revisión. Por defecto{' '}
              {DEFAULT_REVIEW_BATCH}. Más publicaciones por vez es más tráfico seguido desde la
              misma sesión.
            </>
          }
        >
          <TextInput
            value={review.batch}
            onChange={(value) => setReview({ ...review, batch: value })}
            placeholder={String(DEFAULT_REVIEW_BATCH)}
          />
        </Field>

        <Field
          label="No volver a abrir una publicación antes de"
          hint={
            <>
              Cuánto tiene que hacer desde la última vez que se miró una publicación para que
              valga la pena abrirla de nuevo. No es cuándo ocurre la revisión —eso es lo de
              abajo— sino a qué publicaciones les toca. Segundos, o algo como <code>6h</code> o{' '}
              <code>1d</code>. Por defecto, {DEFAULT_RECHECK_INTERVAL}.
            </>
          }
        >
          <TextInput
            value={draft.recheckInterval}
            onChange={(value) => setDraft({ ...draft, recheckInterval: value })}
            placeholder={DEFAULT_RECHECK_INTERVAL}
          />
        </Field>
      </div>

      <h4 className="platform-config__title">Cuándo se hace la revisión</h4>
      {!initialReview && (
        <p className="form-note">
          Ahora mismo el monitor usa su valor por defecto: revisa cada minuto, en cuanto tiene la
          pestaña libre. Guarda para fijar tú la programación.
        </p>
      )}
      <SchedulePicker
        draft={review}
        onChange={setReview}
        showTimes={showTimes}
        onShowTimes={setShowTimes}
        fixedHint="Revisa cada tanto tiempo, siempre el mismo. Por ejemplo cada 30 minutos, cada 2 horas o cada 12 horas."
        randomHint="Antes de cada revisión se sortea un tiempo entre el mínimo y el máximo. Por ejemplo entre 30 y 90 minutos."
        timesHint="Revisa además a horas exactas del día — por ejemplo 09:00, 15:00 y 21:00. Se puede combinar con cualquiera de los dos intervalos, o usarse solo."
        fixedPlaceholder="2h"
        randomPlaceholders={['30m', '90m']}
      />

      <div className="form-actions form-actions--start">
        <button type="submit" className="btn btn--primary" disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </form>
  )
}
