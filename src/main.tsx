import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/ficha.css'
import './styles/estado.css'
import './styles/busquedas.css'
import './styles/busqueda-form.css'
import './styles/ajustes.css'
import App from './App.tsx'
import { describeUi } from './lib/version.ts'

// The interface's half of "which build is this", in the only log it has.
//
// The console in Estado is the *monitor's* log stream — a websocket carrying
// records from the other container — so the UI cannot write into it, and the
// backend has no way of knowing what was served to the browser. One line here,
// before anything renders, is what survives a screenshot of the devtools when
// something looks wrong after a deploy.
const ui = describeUi()
console.info(`[VERSION] Interfaz ${ui.label} — ${ui.hint}`)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
