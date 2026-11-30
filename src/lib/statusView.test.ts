import { describe, expect, it } from 'vitest'
import type { ScraperSearch } from '../api/scraper'
import {
  cpuTemperature,
  lastRunOf,
  machineShort,
  newCount,
  nowChip,
  reviewProgress,
  ringGeometry,
  ringsOf,
  sessionLabel,
} from './statusView'

function row(partial: Partial<ScraperSearch>): ScraperSearch {
  return {
    item: 'ps5',
    marketplace: 'facebook',
    market_type: 'facebook',
    enabled: true,
    search_phrases: [],
    options: {},
    running: false,
    ...partial,
  }
}

describe('ringGeometry', () => {
  it('no dibuja nada para un porcentaje que no está', () => {
    expect(ringGeometry(null, 34)).toBeNull()
    expect(ringGeometry(undefined, 34)).toBeNull()
    expect(ringGeometry(Number.NaN, 34)).toBeNull()
  })

  it('llena la fracción de la circunferencia', () => {
    const ring = ringGeometry(25, 10)!
    expect(ring.circumference).toBeCloseTo(2 * Math.PI * 10)
    expect(ring.filled).toBeCloseTo(ring.circumference / 4)
  })

  it('acota a 0–100', () => {
    const ring = ringGeometry(130, 10)!
    expect(ring.filled).toBeCloseTo(ring.circumference)
    expect(ringGeometry(-5, 10)!.filled).toBe(0)
  })
})

describe('newCount', () => {
  it('dice cuántas en palabras', () => {
    expect(newCount(0)).toBe('sin nuevas')
    expect(newCount(1)).toBe('1 nueva')
    expect(newCount(4)).toBe('4 nuevas')
  })
})

describe('lastRunOf', () => {
  it('toma la más reciente y suma las nuevas', () => {
    const result = lastRunOf([
      row({ last_finished_at: '2026-01-01T10:00:00Z', last_found: 2 }),
      row({ marketplace: 'mercadolibre', last_finished_at: '2026-01-01T11:00:00Z', last_found: 3 }),
    ])
    expect(result).toEqual({ at: '2026-01-01T11:00:00Z', found: 5 })
  })

  it('no inventa un cero cuando ninguna informó', () => {
    expect(lastRunOf([row({})])).toEqual({ at: null, found: null })
  })
})

describe('reviewProgress', () => {
  it('dibuja la fracción mientras la ronda corre', () => {
    expect(reviewProgress({ running: true, progress: { done: 3, total: 12 } })).toEqual({
      percent: 25,
      done: 3,
      total: 12,
    })
  })

  it('no dibuja nada sin ronda o sin total', () => {
    expect(reviewProgress({ running: false, progress: { done: 3, total: 12 } })).toBeNull()
    expect(reviewProgress({ running: true, progress: null })).toBeNull()
    expect(reviewProgress({ running: true })).toBeNull()
    expect(reviewProgress({ running: true, progress: { done: 0, total: 0 } })).toBeNull()
  })

  it('acota lo hecho al total', () => {
    expect(reviewProgress({ running: true, progress: { done: 14, total: 12 } })?.percent).toBe(100)
  })
})

describe('nowChip', () => {
  it('verde solo cuando corre algo', () => {
    expect(nowChip({ searching: true, reviewing: false, phase: 'searching' })).toEqual({
      text: 'Buscando',
      tone: 'live',
    })
    expect(nowChip({ searching: false, reviewing: true, phase: 'updating' }).text).toBe('Revisando')
  })

  it('distingue pausa de corte por lo que dice el monitor', () => {
    expect(nowChip({ searching: false, reviewing: false, runState: 'paused', phase: 'paused' }).text).toBe('En pausa')
    expect(nowChip({ searching: false, reviewing: false, runState: 'stopped', phase: 'paused' }).text).toBe('Detenido')
    expect(nowChip({ searching: false, reviewing: false, runState: 'running', phase: 'idle' }).text).toBe('Esperando')
  })
})

describe('machineShort', () => {
  it('solo habla cuando hay un contenedor de por medio', () => {
    expect(machineShort({ kind: 'host', name: 'x', platform: 'Linux' })).toBe('')
    expect(machineShort(undefined)).toBe('')
    expect(machineShort({ kind: 'container', name: 'x', platform: 'Linux' })).toMatch(/anfitrión/)
  })
})

describe('ringsOf', () => {
  it('sin muestra dice no disponible, nunca 0%', () => {
    const rings = ringsOf(undefined)
    expect(rings.map((ring) => ring.label)).toEqual(['Procesador', 'Memoria', 'Disco'])
    for (const ring of rings) {
      expect(ring.available).toBe(false)
      expect(ring.percent).toBeNull()
      expect(ring.value).toBe('No disponible')
    }
  })

  it('nombra el tope del contenedor', () => {
    const [cpu, memory] = ringsOf({
      cpu: { available: true, percent: 23, cores: 8, load_average: [1.94, 1, 1] },
      memory: { available: true, percent: 50, used: 2 * 1024 ** 3, total: 4 * 1024 ** 3, limited_by: 'cgroup' },
    } as Parameters<typeof ringsOf>[0])
    expect(cpu).toMatchObject({ value: '8 núcleos', hint: 'Carga 1,9', percent: 23 })
    expect(memory.value).toBe('2.0 GB de 4.0 GB')
    expect(memory.hint).toBe('Tope del contenedor')
  })
})

describe('cpuTemperature', () => {
  it('toma el sensor más caliente del procesador', () => {
    const sensor = (component: string, celsius: number) => ({
      component,
      chip: 'k10temp',
      label: 'Tctl',
      celsius,
      high: null,
      critical: null,
    })
    expect(
      cpuTemperature({ available: true, sensors: [sensor('CPU', 55), sensor('CPU', 61), sensor('GPU', 70)] }),
    ).toBe(61)
    expect(cpuTemperature({ available: false, reason: 'sin sensores' })).toBeNull()
  })
})

describe('sessionLabel', () => {
  const info = (partial: object) => ({
    saved: true,
    cookies: 3,
    domains: [],
    saved_at: null,
    expires_at: null,
    source: null,
    pending: false,
    ...partial,
  })

  it('una tienda no la necesita', () => {
    expect(sessionLabel('lider', undefined, 0).text).toBe('No la necesita')
  })

  it('con, sin y vencida', () => {
    const now = Date.parse('2026-06-01T00:00:00Z')
    expect(sessionLabel('facebook', info({}), now)).toEqual({ text: 'Con sesión', tone: 'ok' })
    expect(sessionLabel('facebook', undefined, now).text).toBe('Sin sesión')
    expect(sessionLabel('facebook', info({ expires_at: '2026-01-01T00:00:00Z' }), now).text).toBe('Vencida')
  })
})
