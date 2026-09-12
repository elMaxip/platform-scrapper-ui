// The one modal: a titled surface over a darkened page, for anything that is
// too big to unfold in place.
//
// The forms that create a user, an AI service, a region or a pattern list used
// to expand inside their Settings panel. That was the wrong place for them: a
// user form with four collapsible channel sections made the right-hand column
// three screens tall, and with the panels to its left already finished, the
// page grew downward beside a wall of nothing. The same went for the recent
// errors on the Status page — five stack traces and the side column stretched
// past everything it was sitting next to.
//
// So all of those open here, in one component, so that they all behave the
// same way: `Escape` closes, the backdrop closes, the first field takes focus,
// and the page behind keeps its height. The surface never grows past the
// viewport — its height is capped and the *body* scrolls, while the header
// with the title and the footer with the buttons stay put, so "Guardar" is
// never somewhere below the fold of a form the user cannot see the end of.
//
// It is deliberately a shell and not a form: the caller renders whatever goes
// inside and passes its own buttons as `footer`. `ConfirmDialog` stays as it
// is — a question with two answers has nothing to scroll and a different
// shape — but both sit on the same `.overlay`.

import { useEffect, useRef, type ReactNode } from 'react'

interface ModalProps {
  title: string
  /** One line under the title saying what this is for. */
  subtitle?: ReactNode
  children: ReactNode
  /** The buttons. Rendered right-aligned, outside the scrolling body. */
  footer?: ReactNode
  /** `wide` for a form with two columns of fields; `narrow` for a short one. */
  size?: 'narrow' | 'default' | 'wide'
  /** While busy the modal does not close on Escape or backdrop: a save is in flight. */
  busy?: boolean
  onClose: () => void
}

export function Modal({
  title,
  subtitle,
  children,
  footer,
  size = 'default',
  busy = false,
  onClose,
}: ModalProps) {
  const surface = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Focus the first thing that can take it, so the form is typeable straight
    // away and Escape works without a click first. Falls back to the surface
    // itself for a modal that is only text.
    const node = surface.current
    if (node) {
      const first = node.querySelector<HTMLElement>(
        'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])',
      )
      ;(first ?? node).focus()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose, busy])

  // The page behind must not scroll while the modal is open: a wheel over the
  // backdrop would move the Settings page underneath, and the modal would sit
  // still over a page that had quietly changed.
  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div
        className={`modal modal--${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        ref={surface}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal__head">
          <div className="modal__titles">
            <h2 id="modal-title" className="modal__title">
              {title}
            </h2>
            {subtitle && <p className="modal__subtitle">{subtitle}</p>}
          </div>
          <button
            type="button"
            className="modal__close"
            aria-label="Cerrar"
            title="Cerrar"
            disabled={busy}
            onClick={onClose}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="m6 6 12 12M18 6 6 18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>
        <div className="modal__body">{children}</div>
        {footer && <footer className="modal__foot">{footer}</footer>}
      </div>
    </div>
  )
}
