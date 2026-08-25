// Qué build está corriendo, en las dos mitades de la aplicación.
//
// The question this exists for is not "what does package.json say". It is the
// one asked from the outside, by someone who has just pushed a git tag and is
// waiting for watchtower to notice: *is the container in front of me the new
// one?* Only one number answers that — the git tag the image was built and
// published under — and both halves get it the same way, because neither has a
// git checkout to ask once it is inside an image:
//
//   UI       `VITE_APP_VERSION`, frozen into the bundle at build time
//            (Dockerfile → .github/workflows/docker.yml).
//   backend  `/api/status`, which reports `AIMM_VERSION` — the same build arg,
//            in the monitor's own image.
//
// The other number is the trap, and it is why `source` travels with the value
// instead of being flattened away here. The monitor's package version
// (pyproject.toml) is not its release: that fork still carries upstream's
// 0.10.x while its own images are tagged v1.x. Showing "0.10.2" next to a
// heading that says "versión" is what made a correctly updated container look
// stuck, so a number that is not a tag is labelled as not being a tag rather
// than being dressed up as one.

import type { MonitorVersion } from '../api/config'

/** A version as the screen shows it: the number, and how much it is worth. */
export interface RunningVersion {
  /** What to print. An em dash when there is nothing to print. */
  label: string
  /** Where the number came from, in the few words that fit under it. */
  hint: string
  /** True only when the number really is a published git tag. */
  released: boolean
}

/**
 * The tag this bundle was built from.
 *
 * Not read anywhere else: `import.meta.env` is replaced by Vite at build time,
 * so it only exists in a bundle, and keeping it to this one line is what lets
 * everything below be a plain function that a test can call.
 */
export const UI_VERSION: string = import.meta.env.VITE_APP_VERSION ?? ''

/**
 * `dev` is the Dockerfile's default build arg, not a version.
 *
 * A local `docker build` with no `--build-arg`, and `pnpm dev`, both land here.
 */
function isPlaceholder(raw: string): boolean {
  return raw === '' || raw === 'dev'
}

/** The interface's own version. */
export function describeUi(raw: string | undefined = UI_VERSION): RunningVersion {
  const value = (raw ?? '').trim()
  if (isPlaceholder(value)) {
    return { label: 'dev', hint: 'compilación local, sin tag de git', released: false }
  }
  return { label: value, hint: 'tag de git de la imagen', released: true }
}

/** The monitor's version, exactly as the monitor reports it. */
export function describeBackend(
  version: MonitorVersion | null | undefined,
): RunningVersion {
  // Absent, not empty: a monitor built before this field existed answers the
  // same poll without it. Saying so beats printing "dev", which would claim
  // something about the build that this app cannot know.
  if (!version || !version.value) {
    return {
      label: '—',
      hint: 'el monitor no informa su versión (imagen anterior a este cambio)',
      released: false,
    }
  }
  if (version.source === 'tag') {
    return { label: version.value, hint: 'tag de git de la imagen', released: true }
  }
  return {
    label: version.value,
    hint: 'versión del paquete, no es el tag de la imagen',
    released: false,
  }
}
