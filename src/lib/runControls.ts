// Qué muestra la pantalla sobre las búsquedas que el usuario acaba de mandar detener.
//
// The three run controls are all requests, never acts: Playwright's objects
// belong to the scraping thread, so pressing a button raises a flag that the
// loop reads at its next checkpoint — a few seconds away, and longer if it is
// in the middle of a navigation. Every one of them therefore has a gap between
// "asked" and "happened", and what the screen shows during that gap is what
// decides whether the button feels broken.
//
// Two sources answer that, and they are merged here rather than in a component
// because getting the merge wrong is silent: the monitor's own list of standing
// stops (authoritative, but a poll behind), and what this tab asked for a moment
// ago (immediate, but only a claim). The claim covers the poll; the monitor
// takes over the instant it knows, and the claim is dropped once it does.

/** One standing stop, as `control.py` reports it. */
export interface StopRequest {
  item: string
  /** Null when the whole product was stopped rather than one of its platforms. */
  marketplace: string | null
  scope: 'search' | 'platform'
  at: string
}

/** The key a request is remembered under: the product, or the exact pair. */
export function stopKey(item: string, marketplace?: string | null): string {
  return marketplace ? `${item}:${marketplace}` : item
}

/**
 * Whether the monitor is holding a stop that covers this platform row.
 *
 * A product-wide stop answers for every platform under it — that is what makes
 * "detener esta búsqueda" reach the platforms it has not started yet, and what
 * the row has to show to explain why it is about to be skipped.
 */
export function stopCovers(
  stops: StopRequest[] | undefined,
  item: string,
  marketplace?: string | null,
): boolean {
  return (stops ?? []).some(
    (stop) =>
      stop.item === item && (stop.marketplace === null || stop.marketplace === marketplace),
  )
}

/**
 * How long an unconfirmed request keeps showing before the screen gives up on it.
 *
 * Long enough to cover a checkpoint the loop reaches between listings, short
 * enough that a request the monitor never took up (it had already moved on, or
 * it was restarted) stops claiming to be pending. The monitor's own list is
 * what carries a real stop past this.
 */
export const OPTIMISTIC_MS = 20_000

export interface Asked {
  key: string
  at: number
}

/** Drop claims the monitor has confirmed, and claims that were never picked up. */
export function pruneAsked(
  asked: Asked[],
  stops: StopRequest[] | undefined,
  now = Date.now(),
): Asked[] {
  const confirmed = new Set((stops ?? []).map((stop) => stopKey(stop.item, stop.marketplace)))
  return asked.filter((entry) => !confirmed.has(entry.key) && now - entry.at < OPTIMISTIC_MS)
}

/**
 * The product that will run next, or null for whatever the schedule decides.
 *
 * The monitor's answer wins as soon as there is one. `pending` is what this tab
 * asked for and covers only the poll in between — without it the blue border
 * appears a beat after the click, which reads as the click having missed.
 *
 * The claim expires on the same clock a pending stop does, and for a sharper
 * reason: the monitor *claims* its choice when the search starts, so once the
 * promoted search runs there is no server answer any more. A claim that never
 * expired would leave the blue border on a search that has already had its
 * turn, which is the opposite of what the border means.
 */
export function chosenNext(
  serverChoice: { item: string } | null | undefined,
  pending: Asked | null,
  now = Date.now(),
): string | null {
  if (serverChoice) return serverChoice.item
  if (pending && now - pending.at < OPTIMISTIC_MS) return pending.key
  return null
}

/**
 * Lo que se le dice a quien acaba de pedir “ejecutar ahora”.
 *
 * Tres frases distintas para tres cosas distintas, y la diferencia no es de
 * redacción: la petición no libera el interruptor de pausa —un monitor pausado
 * al que se le manda buscar estaría obedeciendo dos órdenes contrarias— y
 * prometer “empieza ahora” ahí sería mentir hasta que alguien reanude. Igual
 * con lo que se detuvo: si había algo corriendo, eso es lo primero que va a
 * pasar y quien mira la pantalla tiene que verlo nombrado.
 */
export function runNowMessage(
  item: string,
  result: { paused: boolean; stopped: { item: string }[] },
): string {
  if (result.paused) {
    return `“${item}” será la próxima búsqueda, pero el scraper está en pausa: empezará cuando lo reanudes.`
  }
  const ended = result.stopped.map((entry) => `“${entry.item}”`)
  return ended.length
    ? `Se termina ${ended.join(' y ')} en cuanto llegue a un punto seguro y empieza “${item}”.`
    : `“${item}” empieza ahora.`
}
