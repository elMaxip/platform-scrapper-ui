// Los cuatro botones que mandan sobre la ejecución en curso, sin detener el scraper.
//
// They are all the same shape of thing and deliberately not the same thing as
// the monitor controls in `useMonitor`: those move the scraper between running,
// paused and stopped, and these leave it running throughout.
//
//   detener esta búsqueda      — this product is done for this pass, including
//                                the platforms it has not reached yet. The next
//                                search starts as soon as this one unwinds.
//   detener esta plataforma    — only that platform of that product; the rest
//                                of the product carries on.
//   ejecutar a continuación    — put a product at the head of the queue. It does
//                                *not* touch what is running: the promise is the
//                                next search, not this one.
//   ejecutar ahora             — the two above at once, which is the whole of
//                                "ahora": the promotion says what runs next and
//                                the stop is what makes "next" arrive in
//                                seconds. What it ends finishes as if it had
//                                run out, so the scraper never leaves the state
//                                it is in.
//
// None of them is an act, which is the whole reason this is a hook rather than
// four inline fetches. Each raises a flag the scraping loop reads at its next
// checkpoint, and in the seconds until then the button has visibly done nothing
// — exactly when a user presses it again. So the request is remembered the
// moment it is sent and the monitor's own account replaces it as soon as the
// next poll carries one. The merge lives in `lib/runControls.ts`, where it can
// be tested without a screen.

import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import type { ScrapingState } from '../api/config'
import { runSearchNow, setNextSearch, stopSearch } from '../api/config'
import type { Asked } from '../lib/runControls'
import { chosenNext, pruneAsked, runNowMessage, stopCovers, stopKey } from '../lib/runControls'

export interface SearchControls {
  /** True while this row's stop is asked for and not yet visibly done. */
  isStopping: (item: string, marketplace?: string | null) => boolean
  /** The product that will run next, monitor's answer first. */
  nextItem: string | null
  stop: (item: string, marketplace?: string | null) => Promise<void>
  chooseNext: (item: string | null) => Promise<void>
  /** Run this product now, ending whatever is running to get to it. */
  runNow: (item: string) => Promise<void>
  /** What the last action did, for the screen to show. Null once dismissed. */
  message: string | null
  clearMessage: () => void
  busy: boolean
}

/**
 * @param scraping The monitor's own report, which is what the claims below are
 *                 measured against and eventually replaced by.
 * @param refresh  Re-read the scraper's state, so that replacement happens as
 *                 soon as there is something to replace it with.
 */
export function useSearchControls(
  scraping: ScrapingState | null,
  refresh: () => Promise<void>,
): SearchControls {
  const [asked, setAsked] = useState<Asked[]>([])
  const [pendingNext, setPendingNext] = useState<Asked | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // Both claims are *derived*, not synchronised: a claim stops counting the
  // moment the monitor confirms it or the moment it goes stale, and both of
  // those are questions about the current render rather than events to react
  // to. An effect mirroring one state into another would be a second copy of a
  // fact that already has an owner — and this file's whole job is to have one
  // owner per fact.
  const stops = scraping?.stops
  const live = pruneAsked(asked, stops)
  const serverNext = scraping?.next_search ?? null

  const act = useCallback(
    async (run: () => Promise<string>) => {
      setBusy(true)
      try {
        setMessage(await run())
      } catch (caught) {
        setMessage(
          caught instanceof ApiError && caught.offline
            ? 'El monitor no responde. ¿Está corriendo?'
            : `No se pudo completar la acción: ${
                caught instanceof Error ? caught.message : String(caught)
              }`,
        )
      } finally {
        if (mounted.current) setBusy(false)
        await refresh()
      }
    },
    [refresh],
  )

  // `stops` is a dependency because the pruning above reads it.
  const stop = useCallback(
    (item: string, marketplace?: string | null) =>
      act(async () => {
        // Remembered before the request rather than after: the point of
        // remembering it is to cover the time the request itself takes.
        setAsked((current) => [
          // Pruned on the way in as well as on the way out, so a tab left open
          // all day cannot accumulate one entry per click.
          ...pruneAsked(current, stops),
          { key: stopKey(item, marketplace), at: Date.now() },
        ])
        await stopSearch(item, marketplace ?? null)
        return marketplace
          ? `Se detiene “${item}” en esa plataforma en cuanto llegue a un punto seguro. Las demás plataformas de la búsqueda siguen.`
          : `Se detiene “${item}” en cuanto llegue a un punto seguro y el scraper pasa a la siguiente búsqueda.`
      }),
    [act, stops],
  )

  const chooseNext = useCallback(
    (item: string | null) =>
      act(async () => {
        setPendingNext(item === null ? null : { key: item, at: Date.now() })
        await setNextSearch(item)
        return item === null
          ? 'La siguiente búsqueda vuelve a decidirla la programación.'
          : `“${item}” será la próxima búsqueda. La que está corriendo ahora no se interrumpe.`
      }),
    [act],
  )

  const runNow = useCallback(
    (item: string) =>
      act(async () => {
        // Claimed the same way a promotion is, and for the same reason: until
        // the next poll carries the monitor's own answer, this is the only
        // thing that can put the border on the card that was just clicked.
        setPendingNext({ key: item, at: Date.now() })
        return runNowMessage(item, await runSearchNow(item))
      }),
    [act],
  )

  return {
    isStopping: (item, marketplace) =>
      stopCovers(stops, item, marketplace) ||
      // Either this exact row, or the product it belongs to: "detener esta
      // búsqueda" has to make every platform under it read as stopping.
      live.some(
        (entry) => entry.key === stopKey(item, marketplace) || entry.key === stopKey(item),
      ),
    nextItem: chosenNext(serverNext, pendingNext),
    stop,
    chooseNext,
    runNow,
    message,
    clearMessage: () => setMessage(null),
    busy,
  }
}
