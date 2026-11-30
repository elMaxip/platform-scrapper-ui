// The monitor's HTTP API, answered in the browser.
//
// `request()` in `api/client.ts` sends every call here instead of to `fetch`
// when the app is built with `VITE_DEMO`. The answer is a real `Response`, with
// the status codes the real server uses — 400 and 409 on a config write, 404 on
// an unknown log file — so the client code that reads them is the production
// code, unchanged. That is the point of the demo: the interface on show is the
// real one, and only the far side of the wire is pretend.

import { getWorld } from './world'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function readBody(init: RequestInit | undefined): Record<string, unknown> {
  if (typeof init?.body !== 'string') return {}
  try {
    return JSON.parse(init.body) as Record<string, unknown>
  } catch {
    return {}
  }
}

/** A network that answers in a few dozen milliseconds, like a LAN does. */
function latency(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 40 + Math.random() * 120))
}

export async function demoFetch(input: string, init?: RequestInit): Promise<Response> {
  const signal = init?.signal
  await latency()
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')

  const world = getWorld()
  const url = new URL(input, window.location.origin)
  const path = url.pathname
  const method = (init?.method ?? 'GET').toUpperCase()
  const body = readBody(init)
  const query = url.searchParams

  if (method === 'GET' && path === '/api/listings') {
    return json(world.listings(Number(query.get('since') ?? 0), Number(query.get('limit') ?? 1000)))
  }
  if (method === 'POST' && path === '/api/listings/delete') {
    if (!Array.isArray(body.keys)) return json({ detail: "Missing 'keys' array" }, 400)
    return json(world.deleteListings(body.keys.map(String)))
  }
  if (path === '/api/config/file/primary') {
    if (method === 'GET') return json(world.configFile())
    if (method === 'PUT') {
      if (typeof body.content !== 'string') return json({ detail: "Missing 'content' field" }, 400)
      const base = typeof body.base_mtime === 'number' ? body.base_mtime : null
      const [status, answer] = world.writeConfig(body.content, base)
      return json(answer, status)
    }
  }
  if (method === 'GET' && path === '/api/status') return json(world.status())
  if (method === 'GET' && path === '/api/scraper/state') return json(world.scraperState())
  if (method === 'POST' && path === '/api/monitor/pause') {
    if (typeof body.paused !== 'boolean') return json({ detail: "Missing boolean 'paused' field" }, 400)
    return json(world.setPaused(body.paused, body.force === true))
  }
  if (method === 'POST' && path === '/api/monitor/run') return json(world.forceRun())
  if (method === 'POST' && path === '/api/monitor/restart') {
    world.forceRun()
    return json({ ok: true, message: 'Monitor despertado.' })
  }
  if (method === 'POST' && path === '/api/scraper/search/stop') {
    if (typeof body.item !== 'string') return json({ detail: "Missing 'item' field" }, 400)
    return json(world.stopSearch(body.item, typeof body.marketplace === 'string' ? body.marketplace : null))
  }
  if (method === 'POST' && path === '/api/scraper/search/next') {
    return json(world.setNext(typeof body.item === 'string' ? body.item : null))
  }
  if (method === 'POST' && path === '/api/scraper/search/run') {
    if (typeof body.item !== 'string') return json({ detail: "Missing 'item' field" }, 400)
    return json(world.runNow(body.item))
  }
  if (method === 'GET' && path === '/api/logs') {
    return json(world.logSnapshot(Number(query.get('limit') ?? 500), query.get('level') ?? 'DEBUG'))
  }
  if (method === 'GET' && path === '/api/logs/files') return json(world.logFiles())
  if (method === 'GET' && path === '/api/logs/file') {
    const name = query.get('name') ?? ''
    const content = world.logFile(name, Number(query.get('limit') ?? 2000))
    return content ? json(content) : json({ detail: `Unknown log file '${name}'` }, 404)
  }
  if (method === 'GET' && path === '/api/marketplace/sessions') return json({ sessions: world.sessionList() })
  const session = /^\/api\/marketplace\/([^/]+)\/session(\/apply)?$/.exec(path)
  if (session) {
    const marketplace = decodeURIComponent(session[1])
    if (!(marketplace in world.sessionList())) return json({ detail: `Unknown marketplace '${marketplace}'` }, 404)
    if (session[2] && method === 'POST') {
      const applied = world.reapplySession(marketplace)
      return applied ? json({ session: applied }) : json({ detail: 'No hay una sesión guardada que aplicar.' }, 404)
    }
    if (method === 'POST') {
      if (typeof body.cookies !== 'string' || !body.cookies.trim()) return json({ detail: "Missing 'cookies' text" }, 400)
      return json(world.importSession(marketplace, body.cookies))
    }
    if (method === 'DELETE') return json({ session: world.clearSession(marketplace) })
  }
  if (method === 'POST' && path === '/api/track/analyze') {
    const skip = Array.isArray(body.skip) ? body.skip.map(String) : []
    return json(world.analyze(String(body.url ?? ''), skip))
  }
  return json({ detail: `Not found: ${method} ${path} (demo)` }, 404)
}

/**
 * Where a download link points in the demo.
 *
 * The real ones are plain links the server answers with a file. A static host
 * has no server, so the file is built here and handed over as a `data:` URL —
 * the `<a download>` around it works the same either way.
 */
export function demoDownload(kind: 'csv', item: string): string
export function demoDownload(kind: 'logs'): string
export function demoDownload(kind: 'csv' | 'logs', item = ''): string {
  const world = getWorld()
  return kind === 'csv'
    ? 'data:text/csv;charset=utf-8,' + encodeURIComponent(world.csv(item))
    : 'data:text/plain;charset=utf-8,' + encodeURIComponent(world.allLogs())
}
