// La advertencia de sesión, y el estado real del scraper.
//
// Two questions the interface used to answer by guessing. "Which platforms will
// be searched without being signed in" was not asked at all, so a run could come
// back with half of what it should have and look perfectly healthy. And "is the
// monitor stopped or paused" was reconstructed from two booleans, which is how
// both stops ended up offering "Iniciar" *and* "Reanudar" side by side.

import { describe, expect, it } from 'vitest'
import type { MonitorStatus, SessionInfo } from '../api/config'
import { runStateOf } from '../hooks/useMonitor'
import { BUILTIN_MARKETPLACES } from './platforms'
import { platformsWithoutSession, sessionWarning } from './sessions'

function session(overrides: Partial<SessionInfo> = {}): SessionInfo {
  return {
    saved: false,
    credentials: false,
    cookies: 0,
    domains: [],
    saved_at: null,
    expires_at: null,
    source: null,
    pending: false,
    ...overrides,
  }
}

function status(overrides: Partial<MonitorStatus>): MonitorStatus {
  return {
    config_files: [],
    urls: [],
    auth_mode: 'open',
    open: true,
    paused: false,
    pause: { paused: false, since: null, force: false },
    scraping: {
      running: false,
      current: null,
      lanes: [],
      last: null,
      run_requested: null,
      cancelling: false,
      blocked: {},
    },
    phase: { name: 'idle', since: '', detail: '' },
    config_sync: {
      status: 'current',
      saved_version: null,
      loaded_version: null,
      saved_at: null,
      loaded_at: null,
      applied: null,
    },
    vnc_enabled: false,
    ...overrides,
  }
}

describe('plataformas sin sesión', () => {
  it('nombra las que no tienen ni sesión ni credenciales', () => {
    const missing = platformsWithoutSession(BUILTIN_MARKETPLACES, {
      facebook: session({ saved: true }),
      mercadolibre: session(),
    })
    expect(missing.map((platform) => platform.name)).toEqual(['mercadolibre'])
  })

  it('un usuario y una contraseña también son una forma de entrar', () => {
    const missing = platformsWithoutSession(BUILTIN_MARKETPLACES, {
      facebook: session({ credentials: true }),
      mercadolibre: session({ saved: true }),
    })
    expect(missing).toEqual([])
  })

  it('una plataforma de la que no se sabe nada cuenta como sin sesión', () => {
    const missing = platformsWithoutSession(BUILTIN_MARKETPLACES, {})
    expect(missing.map((platform) => platform.name)).toEqual(['facebook', 'mercadolibre'])
  })

  it('solo mira las plataformas que se le pasan', () => {
    // Se pregunta por las que van a participar en la ejecución, no por todas:
    // advertir de una plataforma que ninguna búsqueda usa sería ruido.
    const facebook = BUILTIN_MARKETPLACES.filter((platform) => platform.name === 'facebook')
    expect(platformsWithoutSession(facebook, {})).toHaveLength(1)
  })

  it('el mensaje nombra las plataformas y dónde arreglarlo', () => {
    const text = sessionWarning(BUILTIN_MARKETPLACES)
    expect(text).toContain('Facebook Marketplace')
    expect(text).toContain('Mercado Libre')
    expect(text).toContain('Ajustes → Sesiones del navegador')
    // Es una advertencia: dice explícitamente que se puede continuar.
    expect(text).toContain('Puedes continuar')
  })
})

describe('estado real del scraper', () => {
  it('detenido cuando la pausa cortó lo que estaba corriendo', () => {
    expect(runStateOf(status({ run_state: 'stopped' }))).toBe('stopped')
  })

  it('en pausa cuando dejó terminar', () => {
    expect(runStateOf(status({ run_state: 'paused' }))).toBe('paused')
  })

  it('ejecutando cuando no hay nada retenido', () => {
    expect(runStateOf(status({ run_state: 'running' }))).toBe('running')
  })

  it('lo reconstruye solo si el monitor no lo informa', () => {
    // Un monitor anterior a este campo: se deduce del interruptor, que es lo
    // que hay, y no de si hay una búsqueda corriendo.
    expect(
      runStateOf(status({ paused: true, pause: { paused: true, since: null, force: true } })),
    ).toBe('stopped')
    expect(
      runStateOf(status({ paused: true, pause: { paused: true, since: null, force: false } })),
    ).toBe('paused')
    expect(runStateOf(status({ paused: false }))).toBe('running')
  })

  it('una búsqueda en curso no cambia el estado', () => {
    // El error que esto evita: "hay una búsqueda corriendo" se usaba para
    // decidir si mostrar "Iniciar", que es otra pregunta.
    const running = status({
      run_state: 'paused',
      paused: true,
      pause: { paused: true, since: null, force: false },
      scraping: {
        running: true,
        current: null,
        lanes: [],
        last: null,
        run_requested: null,
        cancelling: false,
        blocked: {},
      },
    })
    expect(runStateOf(running)).toBe('paused')
  })
})
