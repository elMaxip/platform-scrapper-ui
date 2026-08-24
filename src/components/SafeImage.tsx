// An image that is expected to fail.
//
// Facebook CDN URLs are signed and expire, so a listing scraped a few days ago
// very often has a dead `image`. Every image in this app therefore renders
// inside a fixed-ratio frame that keeps its shape whether the photo loads, is
// still loading, or is gone for good — cards never reflow, and a broken URL
// shows a placeholder instead of a torn icon.

import { useState } from 'react'

interface SafeImageProps {
  src: string | undefined
  alt: string
  /** `card` crops to the frame; `detail` fits the whole photo inside it. */
  variant?: 'card' | 'detail'
  className?: string
}

export function SafeImage({ src, alt, variant = 'card', className = '' }: SafeImageProps) {
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>(src ? 'loading' : 'failed')

  return (
    <div className={`frame frame--${variant} ${className}`.trim()}>
      {state !== 'failed' && (
        <img
          src={src}
          alt={alt}
          className={`frame__img${state === 'loaded' ? ' is-loaded' : ''}`}
          loading="lazy"
          decoding="async"
          // Facebook rejects requests that carry an unexpected referrer.
          referrerPolicy="no-referrer"
          onLoad={() => setState('loaded')}
          onError={() => setState('failed')}
        />
      )}
      {state === 'loading' && <div className="frame__shimmer" aria-hidden="true" />}
      {state === 'failed' && (
        <div className="frame__fallback">
          <svg viewBox="0 0 24 24" aria-hidden="true" className="frame__icon">
            <path
              d="M3 5.5A2.5 2.5 0 0 1 5.5 3h13A2.5 2.5 0 0 1 21 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-13Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
            />
            <circle cx="9" cy="9.5" r="1.6" fill="currentColor" />
            <path
              d="m4.5 17.5 4.2-4.2a1.6 1.6 0 0 1 2.2 0l2.3 2.3 1.9-1.9a1.6 1.6 0 0 1 2.2 0l2.2 2.2"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
          <span className="frame__label">Imagen no disponible</span>
        </div>
      )}
    </div>
  )
}
