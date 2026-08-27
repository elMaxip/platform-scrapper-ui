// Lo que muestra la pantalla entre "pedido" y "hecho".
//
// Every run control is a flag the scraping loop reads at its next checkpoint,
// so there is always a gap between the click and the effect. What the screen
// shows in that gap decides whether the button feels broken, and the merge that
// decides it — the monitor's list of standing stops against what this tab just
// asked for — is what these cover.

import { describe, expect, it } from 'vitest'
import type { StopRequest } from './runControls'
import {
  OPTIMISTIC_MS,
  chosenNext,
  pruneAsked,
  runNowMessage,
  stopCovers,
  stopKey,
} from './runControls'

function stop(item: string, marketplace: string | null): StopRequest {
  return {
    item,
    marketplace,
    scope: marketplace ? 'platform' : 'search',
    at: '2026-08-22T12:00:00+00:00',
  }
}

describe('stopCovers', () => {
  it('detener una plataforma no toca a las demás', () => {
    const stops = [stop('ps5', 'facebook')]
    expect(stopCovers(stops, 'ps5', 'facebook')).toBe(true)
    expect(stopCovers(stops, 'ps5', 'mercadolibre')).toBe(false)
  })

  it('detener la búsqueda alcanza a todas sus plataformas', () => {
    // Including the ones it has not started yet — that is the difference
    // between stopping a search and stopping whichever page happens to be open.
    const stops = [stop('ps5', null)]
    expect(stopCovers(stops, 'ps5', 'facebook')).toBe(true)
    expect(stopCovers(stops, 'ps5', 'mercadolibre')).toBe(true)
  })

  it('no alcanza a otro producto', () => {
    expect(stopCovers([stop('ps5', null)], 'bici', 'facebook')).toBe(false)
  })

  it('sin lista todavía no afirma nada', () => {
    expect(stopCovers(undefined, 'ps5', 'facebook')).toBe(false)
  })
})

describe('pruneAsked', () => {
  const now = 1_000_000

  it('suelta lo que el monitor ya confirmó', () => {
    // Once the monitor is holding the stop itself, the local claim has done its
    // job — keeping it would be two sources for one fact.
    const asked = [{ key: stopKey('ps5', 'facebook'), at: now }]
    expect(pruneAsked(asked, [stop('ps5', 'facebook')], now)).toEqual([])
  })

  it('mantiene lo pedido mientras el monitor no responde', () => {
    const asked = [{ key: stopKey('ps5', 'facebook'), at: now }]
    expect(pruneAsked(asked, [], now)).toEqual(asked)
  })

  it('suelta un pedido que el monitor nunca levantó', () => {
    // It had already moved past that search, or it was restarted. Either way,
    // a row cannot go on claiming to be stopping forever.
    const asked = [{ key: stopKey('ps5', 'facebook'), at: now }]
    expect(pruneAsked(asked, [], now + OPTIMISTIC_MS + 1)).toEqual([])
  })

  it('una lista vacía no confirma nada', () => {
    const asked = [{ key: stopKey('ps5', null), at: now }]
    expect(pruneAsked(asked, undefined, now)).toEqual(asked)
  })
})

describe('chosenNext', () => {
  const now = 1_000_000
  const asked = { key: 'ps5', at: now }

  it('la respuesta del monitor manda', () => {
    expect(chosenNext({ item: 'bici' }, asked, now)).toBe('bici')
  })

  it('mientras no la haya, vale lo que pidió esta pestaña', () => {
    // Otherwise the blue border appears a poll after the click, which reads as
    // the click having missed.
    expect(chosenNext(null, asked, now)).toBe('ps5')
  })

  it('el borde no se queda pegado en una búsqueda que ya corrió', () => {
    // The monitor claims its choice when the promoted search starts, so from
    // then on there is no server answer — and a claim that never expired would
    // leave the border marking a search that has already had its turn.
    expect(chosenNext(null, asked, now + OPTIMISTIC_MS + 1)).toBeNull()
  })

  it('sin ninguna de las dos, decide la programación', () => {
    expect(chosenNext(null, null, now)).toBeNull()
    expect(chosenNext(undefined, null, now)).toBeNull()
  })
})

describe('ejecutar ahora', () => {
  it('nombra lo que se termina para llegar a esta', () => {
    expect(
      runNowMessage('bici', { paused: false, stopped: [{ item: 'ps5' }] }),
    ).toBe('Se termina “ps5” en cuanto llegue a un punto seguro y empieza “bici”.')
  })

  it('sin nada corriendo, no dice que terminó algo', () => {
    expect(runNowMessage('bici', { paused: false, stopped: [] })).toBe('“bici” empieza ahora.')
  })

  it('en pausa no promete lo que no va a pasar', () => {
    // The request deliberately does not release the pause switch, so "empieza
    // ahora" would be a lie until somebody resumes.
    expect(runNowMessage('bici', { paused: true, stopped: [] })).toContain('en pausa')
  })
})
