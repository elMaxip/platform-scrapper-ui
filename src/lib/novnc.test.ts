import { describe, expect, it } from 'vitest'
import { NOVNC_URL } from './novnc'

// The whole of "failed to connect to server" was one missing query parameter,
// so that parameter is what this pins. noVNC's own default is `websockify`,
// which nothing in this system serves — nginx answers it with index.html and
// the socket never upgrades.
describe('la dirección de noVNC', () => {
  const url = new URL(NOVNC_URL, 'http://localhost:8080')

  it('apunta al puente del monitor y no al websockify por defecto', () => {
    expect(url.searchParams.get('path')).toBe('ws/vnc')
  })

  it('se conecta sola', () => {
    // The Connect button asks a question the user answered by following the
    // link; a screen that needs a CAPTCHA solved does not need a second click.
    expect(url.searchParams.get('autoconnect')).toBe('1')
  })

  it('carga la página de noVNC que el contenedor sirve', () => {
    expect(url.pathname).toBe('/vnc/vnc.html')
  })

  it('no fija host, puerto ni esquema', () => {
    // noVNC derives all three from the page's own URL, which is what makes the
    // same link work on localhost:8080 and on https://<node>.ts.net without
    // this file knowing about either.
    expect(url.searchParams.get('host')).toBeNull()
    expect(url.searchParams.get('port')).toBeNull()
    expect(url.searchParams.get('encrypt')).toBeNull()
  })
})
