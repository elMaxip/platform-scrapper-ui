// The one dialog: a question with two answers.
//
// Mostly it guards a deletion — deleting goes straight to the monitor's cache
// and leaves a tombstone there, so the listing is gone for good and the scraper
// will not record it again even if a later search finds it. That is worth one
// click of friction, and worth spelling out in the body.
//
// It also carries a warning that is *not* a deletion, where the point is the
// opposite: the answer the user came for is the confirming one, and the dialog
// exists to say something they should know first. Hence `tone`, which decides
// whether confirming is painted as destruction or as the way forward.

import { useEffect, useRef } from 'react'

interface ConfirmDialogProps {
  title: string
  /** Line breaks are kept, so a list can be laid out one item per line. */
  message: string
  confirmLabel: string
  cancelLabel?: string
  /** `danger` for something irreversible, `primary` for a warning to read past. */
  tone?: 'danger' | 'primary'
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancelar',
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    confirmRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  return (
    <div className="overlay" onClick={onCancel}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="dialog-title" className="dialog__title">{title}</h2>
        <p className="dialog__message">{message}</p>
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            type="button"
            ref={confirmRef}
            className={`btn btn--${tone}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Eliminando…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
