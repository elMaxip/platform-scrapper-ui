// Qué significa guardar y eliminar mientras el scraper está en esa misma búsqueda.
//
// Two keys in `[monitor]`, and the awkward part is not the writing but the
// reading: a file that says nothing has to resolve to the behaviour the words
// "guardar" and "eliminar" already imply, not to whatever happens to be falsy.

import { describe, expect, it } from 'vitest'
import {
  APPLY_WHILE_RUNNING_KEY,
  ON_DELETE_RUNNING_KEY,
  defaultLiveEdits,
  liveEditsFromFields,
  liveEditsToFields,
} from './liveEdits'

describe('liveEditsFromFields', () => {
  it('un archivo que no dice nada usa lo que hace el monitor', () => {
    expect(liveEditsFromFields({})).toEqual(defaultLiveEdits())
    expect(defaultLiveEdits()).toEqual({ applyWhileRunning: true, onDeleteRunning: 'stop' })
  })

  it('solo un false explícito apaga la aplicación en caliente', () => {
    expect(liveEditsFromFields({ [APPLY_WHILE_RUNNING_KEY]: false }).applyWhileRunning).toBe(
      false,
    )
    expect(liveEditsFromFields({ [APPLY_WHILE_RUNNING_KEY]: true }).applyWhileRunning).toBe(true)
    // Anything that is not a boolean is not an answer, and the monitor's own
    // loader reads it as the default rather than as "off".
    expect(liveEditsFromFields({ [APPLY_WHILE_RUNNING_KEY]: 'no' }).applyWhileRunning).toBe(true)
  })

  it('lee la opción de borrado sin importar mayúsculas ni espacios', () => {
    expect(liveEditsFromFields({ [ON_DELETE_RUNNING_KEY]: ' Finish ' }).onDeleteRunning).toBe(
      'finish',
    )
    expect(liveEditsFromFields({ [ON_DELETE_RUNNING_KEY]: 'stop' }).onDeleteRunning).toBe('stop')
  })

  it('un valor que no existe no se inventa un comportamiento', () => {
    expect(liveEditsFromFields({ [ON_DELETE_RUNNING_KEY]: 'pause' }).onDeleteRunning).toBe('stop')
  })
})

describe('liveEditsToFields', () => {
  it('escribe siempre las dos claves, incluso las por defecto', () => {
    // They decide what happens to work in progress, so the file has to say so
    // out loud: omitting them would leave the answer to a default nobody can
    // read off the configuration.
    expect(liveEditsToFields(defaultLiveEdits())).toEqual({
      [APPLY_WHILE_RUNNING_KEY]: true,
      [ON_DELETE_RUNNING_KEY]: 'stop',
    })
  })

  it('va y vuelve sin cambiar de significado', () => {
    const draft = { applyWhileRunning: false, onDeleteRunning: 'finish' as const }
    expect(liveEditsFromFields(liveEditsToFields(draft) as Record<string, unknown>)).toEqual(
      draft,
    )
  })
})
