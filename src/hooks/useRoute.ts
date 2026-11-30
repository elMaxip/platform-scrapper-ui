// Hash routing, hand-rolled.
//
// A handful of screens (groups -> listings -> detail, plus searches, trackers,
// settings and status) do not justify a router dependency, but they do need real URLs: the
// browser's back button is the natural way out of a detail view, and a reload
// should land where you were.

import { useCallback, useEffect, useState } from 'react'

export type Route =
  | { view: 'groups' }
  | { view: 'group'; groupId: string }
  | { view: 'listing'; groupId: string; listingKey: string }
  | { view: 'searches' }
  | { view: 'trackers' }
  | { view: 'settings' }
  | { view: 'status' }

export function routeToHash(route: Route): string {
  switch (route.view) {
    case 'groups':
      return '#/'
    case 'searches':
      return '#/busquedas'
    case 'trackers':
      return '#/seguimientos'
    case 'settings':
      return '#/ajustes'
    case 'status':
      return '#/estado'
    case 'group':
      return `#/grupo/${encodeURIComponent(route.groupId)}`
    case 'listing':
      return `#/grupo/${encodeURIComponent(route.groupId)}/${encodeURIComponent(route.listingKey)}`
  }
}

function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  if (parts[0] === 'busquedas') return { view: 'searches' }
  if (parts[0] === 'seguimientos') return { view: 'trackers' }
  if (parts[0] === 'ajustes') return { view: 'settings' }
  if (parts[0] === 'estado') return { view: 'status' }
  if (parts[0] === 'grupo' && parts[1]) {
    if (parts[2]) return { view: 'listing', groupId: parts[1], listingKey: parts[2] }
    return { view: 'group', groupId: parts[1] }
  }
  return { view: 'groups' }
}

export function useRoute() {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash))

  useEffect(() => {
    const onHashChange = () => setRoute(parseHash(window.location.hash))
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  // Writing the hash is what drives the state: the hashchange listener above
  // then updates it, so a click and a back button take the exact same path.
  const navigate = useCallback((next: Route) => {
    const hash = routeToHash(next)
    if (window.location.hash === hash) setRoute(next)
    else window.location.hash = hash
  }, [])

  const back = useCallback(() => window.history.back(), [])

  return { route, navigate, back }
}
