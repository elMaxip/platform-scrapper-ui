// Tiempos que nunca contradicen su etiqueta.
//
// The bug these pin was on the Estado screen: "Última ejecución — en 8 minutos"
// and "Próxima ejecución — hace 8 minutos". Both are sentences that cannot be
// true, and both were reachable from real state — a scheduled slot sits in the
// past for as long as something else is running, and a clock a few seconds out
// puts a moment that has just happened slightly in the future.
//
// The causes are fixed in the monitor (offsets on the wire, an explicit
// `due_now`). These cover what is left: a label that has already committed to a
// direction gets a value on that side of "now", whatever the timestamp says.

import { describe, expect, it } from 'vitest'
import { formatFuture, formatPast, formatRelative } from './format'

const MINUTE = 60_000

/** An ISO timestamp `ms` from now — positive for the future. */
function at(ms: number): string {
  return new Date(Date.now() + ms).toISOString()
}

describe('formatPast', () => {
  it('dice hace cuánto fue', () => {
    expect(formatPast(at(-8 * MINUTE))).toBe('hace 8 minutos')
  })

  it('nunca dice que algo pasado va a ocurrir', () => {
    // A monitor whose clock is a minute ahead of the browser's. The event did
    // happen; saying "en 1 minuto" under "Última ejecución" is the one thing
    // that must not come out of here.
    expect(formatPast(at(2 * MINUTE))).toBe('recién')
  })


  it('sin marca de tiempo no inventa una', () => {
    expect(formatPast(null)).toBe('—')
    expect(formatPast(undefined)).toBe('—')
    expect(formatPast('')).toBe('—')
  })

  it('un texto que no es una fecha no se rinde en silencio', () => {
    expect(formatPast('mañana por la tarde')).toBe('—')
  })
})

describe('formatFuture', () => {
  it('dice en cuánto será', () => {
    expect(formatFuture(at(8 * MINUTE))).toBe('en 8 minutos')
  })

  it('un turno ya vencido está esperando, no atrasado', () => {
    // The scheduler holds a slot for every search whether or not anything can
    // run right now, so one queued behind a long search carries a next_run in
    // the past. It is due, not late.
    expect(formatFuture(at(-8 * MINUTE))).toBe('en cualquier momento')
  })

  it('un turno vencido hace segundos tampoco se rinde en pasado', () => {
    // The case this was actually caught on, live: "Próxima revisión — hace 20
    // segundos". A tolerance window either side of now looks like kindness and
    // is exactly the band where a label and its value contradict each other.
    expect(formatFuture(at(-20_000))).toBe('en cualquier momento')
    expect(formatFuture(at(-1))).toBe('en cualquier momento')
  })

  it('acepta epoch en milisegundos igual que un ISO', () => {
    expect(formatFuture(Date.now() + 8 * MINUTE)).toBe('en 8 minutos')
  })
})

describe('formatRelative', () => {
  it('sigue rindiendo los dos sentidos, que es para lo que está', () => {
    expect(formatRelative(Date.now() - 3 * MINUTE)).toBe('hace 3 minutos')
    expect(formatRelative(Date.now() + 3 * MINUTE)).toBe('en 3 minutos')
  })
})
