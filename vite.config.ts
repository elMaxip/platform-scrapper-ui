import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'

// The listing data comes from the monitor's own FastAPI server
// (ai-marketplace-monitor --webui, default 127.0.0.1:8467). It sends no CORS
// headers, so /api is proxied instead of fetched cross-origin. Proxying also
// keeps the request on loopback, which is what puts that server in "open"
// mode — no login, no CSRF token needed.
const MONITOR_API = process.env.VITE_MONITOR_API ?? 'http://127.0.0.1:8467'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] })
  ],
  server: {
    proxy: {
      '/api': {
        target: MONITOR_API,
        changeOrigin: false,
      },
      // The log console reads the monitor's own broadcast socket. Same server,
      // so it goes through the same proxy -- but a websocket only upgrades if
      // the proxy is told to expect one.
      '/ws': {
        target: MONITOR_API,
        changeOrigin: false,
        ws: true,
      },
    },
  },
})
