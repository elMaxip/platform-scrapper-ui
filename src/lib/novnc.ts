// La dirección de la vista noVNC, que no es simplemente la página de noVNC.
//
// noVNC's page decides for itself where its websocket is: host and port from
// the page it was loaded from, and *path* from a setting whose default is
// `websockify`. The monitor does not serve `/websockify` — it bridges the VNC
// socket at `/ws/vnc` — so the page loaded plainly asked for a path nginx
// answers with `index.html` (the SPA fallback), the handshake was not a
// websocket handshake, and noVNC said the only thing it can say about that:
// "Failed to connect to server". Nothing was wrong with Xvfb, x11vnc, the
// published port or Tailscale, which is why looking there found nothing.
//
// So the path is passed in the query string, along with the settings that make
// the link behave like a link rather than like a form:
//
//   path=ws/vnc     where the bridge actually is
//   autoconnect=1   connect on load; the "Connect" button asks a question the
//                   user already answered by clicking through to here
//   reconnect=1     the monitor restarts its browser between searches
//   resize=scale    the container's screen is 1280x800 and the reader's is not
//
// Host, port and ws/wss are deliberately *not* set: noVNC derives them from the
// page's own URL, which is what makes the same link work on localhost:8080 and
// on https://<node>.ts.net without knowing either.
export const NOVNC_URL = '/vnc/vnc.html?path=ws%2Fvnc&autoconnect=1&reconnect=1&resize=scale'
