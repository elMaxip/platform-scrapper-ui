/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * Set (to "1") by `--mode demo`: the app answers its own API calls in the
   * browser instead of talking to a monitor. See `src/demo/`.
   */
  readonly VITE_DEMO?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
