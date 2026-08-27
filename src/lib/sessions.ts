// Which platforms the monitor would be searching without being signed in.
//
// Not every platform: only the ones where it makes a difference. A shop
// publishes its catalogue to anybody, so it is left out — see `needsSession`.
//
// Neither marketplace refuses an anonymous visitor outright, so this is never a
// reason to stop a run — it is the reason a run can come back with less than it
// should. Facebook hides parts of a listing from a visitor it does not know,
// Mercado Libre starts answering "create an account" after enough pages, and
// both of them can tell they are talking to an automated browser. None of that
// is visible in the results: the search runs, finds little, and looks fine.
//
// So it is said out loud every time a run is started, naming the platforms it
// applies to, and pointing at the way that actually works — pasting the cookies
// from a browser that is already signed in, rather than trying to sign in from
// inside the automated one.

import type { SessionInfo } from '../api/config'
import type { MarketplaceInfo } from './platforms'
import { specOf } from './platforms'

/**
 * The platforms with no way in: no stored session, and no credentials either.
 *
 * `credentials` is the second door — Facebook can still sign itself in from a
 * username and password in the config — so a platform that has them is not
 * warned about even with an empty session store.
 */
export function platformsWithoutSession(
  platforms: MarketplaceInfo[],
  sessions: Record<string, SessionInfo | undefined>,
): MarketplaceInfo[] {
  return platforms.filter((platform) => {
    if (!specOf(platform.kind).needsSession) return false
    const info = sessions[platform.name]
    return !info?.saved && !info?.credentials
  })
}

/** The warning, in the words the user needs to act on it. */
export function sessionWarning(platforms: MarketplaceInfo[]): string {
  const names = platforms.map((platform) => specOf(platform.kind).label)
  const list = names.map((name) => `• ${name}`).join('\n')
  return (
    `${
      names.length === 1
        ? 'Esta plataforma no tiene una sesión configurada:'
        : 'Estas plataformas no tienen una sesión configurada:'
    }\n\n${list}\n\n` +
    'Puedes continuar: se buscará igual. Pero sin sesión las plataformas pueden ' +
    'limitar lo que muestran, esconder parte de la publicación o pedir una cuenta ' +
    'después de unas cuantas páginas, y además detectan que se está usando un ' +
    'navegador automatizado — por eso iniciar sesión desde ese navegador suele fallar.\n\n' +
    'Lo que sí funciona es traer la sesión desde tu navegador normal: ' +
    'Ajustes → Sesiones del navegador.'
  )
}
