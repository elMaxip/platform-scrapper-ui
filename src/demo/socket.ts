// `/ws/stream`, in the browser.
//
// `useLogs` only touches four handlers and `close()`, so this is that much of a
// WebSocket and no more: it opens on the next tick, forwards every record the
// simulated monitor logs in the same envelope the real socket uses, and stops
// on close without firing `onclose` — the same way the hook drops its handler
// before closing a socket it asked to close.

import type { LogRecord } from '../api/scraper'
import { getWorld } from './world'

export class DemoSocket {
  onopen: ((event: Event) => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onclose: ((event: CloseEvent) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  private unsubscribe: (() => void) | null = null
  private closed = false

  constructor() {
    window.setTimeout(() => {
      if (this.closed) return
      this.onopen?.(new Event('open'))
      this.unsubscribe = getWorld().subscribe((record: LogRecord) => {
        this.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ type: 'log', record }) }))
      })
    }, 30)
  }

  close(): void {
    this.closed = true
    this.unsubscribe?.()
    this.unsubscribe = null
  }
}

/** Typed as the real thing, because to `useLogs` that is what it is. */
export function openDemoSocket(): WebSocket {
  return new DemoSocket() as unknown as WebSocket
}
