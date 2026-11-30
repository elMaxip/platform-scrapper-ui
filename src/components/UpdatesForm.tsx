// Cómo y cuándo el monitor revisa las publicaciones que ya tiene guardadas.
//
// The scraper does two kinds of work: it looks for new listings, and it
// re-reads the ones already stored — which is the only way a price change, a
// sold item or a dead link is ever noticed. This form is the second one, and it
// answers two separate questions that used to be one vague setting:
//
//   ¿cuándo?         the same three modes the search schedule has: fixed
//                    interval, random range, fixed times of day.
//   ¿cuántas?        how many listings one round re-checks.
//
// The freshness window is a third, different question and is kept apart: it is
// not about when a round happens but about which listings that round considers
// worth opening at all.
//
// Whether the review runs in parallel is a fourth one, and lives under
// "Rendimiento" with the other parallel switch: both trade memory for speed,
// and that is the decision the user is making when they touch either.
//
// None of it saves by itself: the screen holds the draft and saves it with
// everything else changed on the page, from the bar at the bottom.

import type { ReviewDraft } from '../lib/reviewSchedule'
import { DEFAULT_REVIEW_BATCH } from '../lib/reviewSchedule'
import type { UpdatesDraft } from '../lib/updates'
import { DEFAULT_RECHECK_INTERVAL } from '../lib/updates'
import { DurationInput, Field, TextInput } from './form'
import { SchedulePicker } from './ScheduleForm'

interface UpdatesFormProps {
  draft: UpdatesDraft
  review: ReviewDraft
  onChange: (draft: UpdatesDraft, review: ReviewDraft) => void
  /** What a changed field said before, by `review.*` / `updates.*` key. */
  noteOf?: (key: string) => string | undefined
}

export function UpdatesForm({
  draft,
  review,
  onChange,
  noteOf = () => undefined,
}: UpdatesFormProps) {
  const batchNote = noteOf('review.batch')
  const recheckNote = noteOf('updates.recheckInterval')

  return (
    <div className="form">
      <SchedulePicker
        draft={review}
        onChange={(next) => onChange(draft, next)}
        notes={{
          interval: noteOf('review.interval'),
          maxInterval: noteOf('review.maxInterval'),
          start_at: noteOf('review.start_at'),
        }}
        intervalLabel="Cada"
        maxIntervalLabel="Como máximo cada"
        timesHint="Horas fijas, separadas por coma."
        placeholders={['6h', '', '09:00, 21:00']}
      />

      <div className="form-grid form-grid--three">
        <Field
          label="Fichas por vez"
          changed={batchNote !== undefined}
          changeNote={batchNote}
        >
          <TextInput
            value={review.batch}
            onChange={(value) => onChange(draft, { ...review, batch: value })}
            placeholder={String(DEFAULT_REVIEW_BATCH)}
            changed={batchNote !== undefined}
          />
        </Field>
        <Field
          label="No volver a abrir antes de"
          hint="Para no releer la misma ficha seguido."
          changed={recheckNote !== undefined}
          changeNote={recheckNote}
        >
          <DurationInput
            value={draft.recheckInterval}
            onChange={(value) => onChange({ ...draft, recheckInterval: value }, review)}
            placeholder={DEFAULT_RECHECK_INTERVAL}
            changed={recheckNote !== undefined}
          />
        </Field>
      </div>
    </div>
  )
}
