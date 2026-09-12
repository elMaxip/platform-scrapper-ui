// Small shared pieces: the delete affordance, stats, and the three states every
// data view needs (loading, empty, unreachable monitor).

import type { ReactNode } from 'react'
import type { ApiError } from '../api/client'

interface DeleteButtonProps {
  label: string
  onClick: () => void
  className?: string
}

/** Trash affordance. Stops propagation so it never opens the card behind it. */
export function DeleteButton({ label, onClick, className = '' }: DeleteButtonProps) {
  return (
    <button
      type="button"
      className={`icon-btn ${className}`.trim()}
      title={label}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation()
        event.preventDefault()
        onClick()
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M4 7h16M9.5 7V5.4A1.4 1.4 0 0 1 10.9 4h2.2a1.4 1.4 0 0 1 1.4 1.4V7m3 0-.7 11.6a1.8 1.8 0 0 1-1.8 1.7H8.9a1.8 1.8 0 0 1-1.8-1.7L6.4 7"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    </button>
  )
}

interface StatProps {
  label: string
  value: ReactNode
  tone?: 'default' | 'accent' | 'muted' | 'drop'
}

export function Stat({ label, value, tone = 'default' }: StatProps) {
  return (
    <div className={`stat stat--${tone}`}>
      <span className="stat__label">{label}</span>
      <span className="stat__value">{value}</span>
    </div>
  )
}

export function Badge({ children, tone = 'default' }: { children: ReactNode; tone?: string }) {
  return <span className={`badge badge--${tone}`}>{children}</span>
}

/** Placeholder cards shown while the first sync walks the corpus. */
export function SkeletonGrid({ count = 8 }: { count?: number }) {
  return (
    <div className="grid" aria-busy="true" aria-label="Cargando publicaciones">
      {Array.from({ length: count }, (_, index) => (
        <div className="card card--skeleton" key={index}>
          <div className="frame frame--card">
            <div className="frame__shimmer" />
          </div>
          <div className="card__body">
            <div className="skeleton-line skeleton-line--title" />
            <div className="skeleton-line" />
            <div className="skeleton-line skeleton-line--short" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function EmptyState({ title, message, action }: {
  title: string
  message: string
  action?: ReactNode
}) {
  return (
    <div className="state">
      <svg viewBox="0 0 24 24" className="state__icon" aria-hidden="true">
        <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="m16.5 16.5 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <h2 className="state__title">{title}</h2>
      <p className="state__message">{message}</p>
      {action}
    </div>
  )
}

/**
 * The failure that actually happens: the monitor is not running, so nothing is
 * serving /api/listings. The message says how to start it rather than showing a
 * status code the user cannot act on.
 */
export function ErrorState({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  return (
    <div className="state state--error">
      <svg viewBox="0 0 24 24" className="state__icon" aria-hidden="true">
        <path d="M12 8v5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="12" cy="16.5" r="1.1" fill="currentColor" />
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>
      <h2 className="state__title">
        {error.offline ? 'No se pudo conectar con el monitor' : 'Error al cargar los datos'}
      </h2>
      <p className="state__message">{error.message}</p>
      {error.offline && (
        <p className="state__hint">
          Los datos los sirve el propio scraper. Ejecútalo con su interfaz web activa
          (queda escuchando en <code>127.0.0.1:8467</code>, que es a donde apunta el
          proxy de Vite):
          <code className="state__code">ai-marketplace-monitor --webui</code>
        </p>
      )}
      <button type="button" className="btn btn--primary" onClick={onRetry}>
        Reintentar
      </button>
    </div>
  )
}
