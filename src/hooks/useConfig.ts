// The monitor's config file, loaded and written back.
//
// Every mutation is the same three steps: ask `lib/configModel.ts` for the new
// file text, PUT the whole file, then re-read. The server runs the real config
// loader before writing, so a rejected save comes back with the loader's own
// message and nothing changes on disk.
//
// What each change does to the text lives in the model module, which is pure;
// this hook is the fetching, the state and the error messages around it.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import type { ConfigFile } from '../api/config'
import { fetchConfigFile, saveConfigFile } from '../api/config'
import type { AiServiceDraft } from '../lib/aiServices'
import { aiServiceToFields } from '../lib/aiServices'
import type { ConfigModel, Rewrite } from '../lib/configModel'
import {
  draftFor,
  itemContent,
  migrationContent,
  namedSectionContent,
  liveEditsContent,
  alertsContent,
  parallelMarketplacesContent,
  pricePatternSetContent,
  pricePatternSetUsage,
  aiServiceUsage,
  readConfig,
  regionContent,
  regionUsage,
  removeItemContent,
  removeTrackerContent,
  trackerContent,
  removeSectionContent,
  scheduleContent,
  updatesContent,
} from '../lib/configModel'
import type { LiveEditsDraft } from '../lib/liveEdits'
import type { AlertsDraft } from '../lib/alerts'
import type { PricePatternSetDraft } from '../lib/pricePatternSets'
import type { RegionDraft } from '../lib/regions'
import type { ReviewDraft } from '../lib/reviewSchedule'
import type { ScheduleDraft } from '../lib/schedule'
import type { SearchDraft } from '../lib/searchConfig'
import type { TargetMap } from '../lib/targets'
import type { TrackerDraft } from '../lib/trackers'
import { trackerGroups } from '../lib/trackers'
import { readTargets } from '../lib/targets'
import type { UpdatesDraft } from '../lib/updates'
import type { UserDraft } from '../lib/users'
import { userToFields } from '../lib/users'

export type { ItemGroup, LegacyReport } from '../lib/configModel'

export interface SaveOutcome {
  ok: boolean
  /** Why the save was refused, in the config loader's own words. */
  error?: string
}

export interface ConfigState extends ConfigModel {
  /**
   * Target prices, by folded search name and then marketplace.
   *
   * Derived here rather than in the results view because it is a reading of the
   * config file, and this is the only place that holds it.
   */
  targets: TargetMap
  /**
   * De qué grupo es cada seguimiento, por nombre de sección.
   *
   * Sale de acá y no de las publicaciones porque es una decisión que el usuario
   * tomó en el archivo: el scraper sella una página seguida con el nombre del
   * seguimiento, que para él es el ítem detrás de ella.
   */
  trackerGroups: Map<string, string>
  status: 'loading' | 'ready' | 'error'
  error: ApiError | null
  reload: () => Promise<void>
  /**
   * One search as it actually runs: its own settings, with whatever it still
   * inherits from a `[marketplace.*]` section folded in. `null` builds a new
   * one, which starts on Facebook.
   */
  draftFor: (name: string | null) => SearchDraft
  saveItem: (draft: SearchDraft, originalName: string | null) => Promise<SaveOutcome>
  deleteItem: (name: string) => Promise<SaveOutcome>
  /** Una página de producto seguida por dirección. Ver `lib/trackers.ts`. */
  saveTracker: (draft: TrackerDraft, originalName: string | null) => Promise<SaveOutcome>
  deleteTracker: (name: string) => Promise<SaveOutcome>
  saveSchedule: (draft: ScheduleDraft) => Promise<SaveOutcome>
  /** How and when stored listings are re-checked: one setting for the whole system. */
  saveUpdates: (draft: UpdatesDraft, review: ReviewDraft) => Promise<SaveOutcome>
  /** Whether the platforms search at the same time rather than one after another. */
  saveParallelMarketplaces: (on: boolean) => Promise<SaveOutcome>
  /** What editing or deleting the search under way does to it. */
  saveLiveEdits: (draft: LiveEditsDraft) => Promise<SaveOutcome>
  /** When a notification goes out, and how much of the listing it carries. */
  saveAlerts: (draft: AlertsDraft) => Promise<SaveOutcome>
  /**
   * Several rewrites in a row, each one over the file the previous one left.
   *
   * What the global "Guardar cambios" of Ajustes calls. Every rewrite splices
   * over the line ranges the server scanned, and a write moves them, so two
   * `save*` calls from the same render would compute the second one against
   * stale ranges and a stale `base_mtime` — a conflict at best, lines spliced
   * into the wrong place at worst. Each step gets the model of the file as it is
   * on disk after the step before it.
   *
   * Stops at the first refusal, and the error says which steps (by `labels`)
   * did get written: what is on disk is then half the change, and the screen
   * shows the other half still pending.
   */
  saveSteps: (
    steps: Array<(model: ConfigModel) => Rewrite>,
    labels?: string[],
  ) => Promise<SaveOutcome>
  /**
   * Save a region the user has defined, or rename one.
   *
   * A rename is carried through to every search that names the region, because
   * the monitor refuses to load a configuration whose search points at a region
   * that is not there — so a rename without that would be a save that succeeds
   * and a scraper that stops.
   */
  saveRegion: (draft: RegionDraft, originalName: string | null) => Promise<SaveOutcome>
  /** Refused while a search still uses it, naming the searches. */
  deleteRegion: (name: string) => Promise<SaveOutcome>
  /** Which searches use a saved region, by search name. */
  regionUsage: (name: string) => string[]
  /**
   * Guardar una lista de patrones de precios reutilizable, o renombrarla.
   *
   * El renombre se arrastra a cada búsqueda que la nombra, por lo mismo que en
   * las regiones: el monitor rechaza un archivo cuya búsqueda apunta a una
   * lista que no existe, así que renombrar sin eso sería un guardado que
   * funciona y un scraper que se detiene.
   */
  savePricePatternSet: (
    draft: PricePatternSetDraft,
    originalName: string | null,
  ) => Promise<SaveOutcome>
  /** Se rechaza mientras alguna búsqueda la use, nombrando cuáles. */
  deletePricePatternSet: (name: string) => Promise<SaveOutcome>
  /** Qué búsquedas usan una lista guardada, por nombre de búsqueda. */
  pricePatternSetUsage: (name: string) => string[]
  saveUser: (draft: UserDraft, originalName: string | null) => Promise<SaveOutcome>
  deleteUser: (name: string) => Promise<SaveOutcome>
  saveAiService: (draft: AiServiceDraft, originalName: string | null) => Promise<SaveOutcome>
  deleteAiService: (name: string) => Promise<SaveOutcome>
  /** Which searches pick an AI service, by search name. */
  aiServiceUsage: (name: string) => string[]
  /** Move every leftover per-platform default down into the searches. */
  migrateLegacy: () => Promise<SaveOutcome>
}

export function useConfig(): ConfigState {
  const [file, setFile] = useState<ConfigFile | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<ApiError | null>(null)
  const running = useRef<AbortController | null>(null)

  const load = useCallback(async () => {
    running.current?.abort()
    const controller = new AbortController()
    running.current = controller
    // No "loading" flip here: the first render already starts in that state,
    // and a reload triggered by a save should not blank the screen out from
    // under the form that asked for it.
    try {
      const loaded = await fetchConfigFile(controller.signal)
      if (controller.signal.aborted) return
      setFile(loaded)
      setError(null)
      setStatus('ready')
    } catch (caught) {
      if (controller.signal.aborted) return
      if (caught instanceof DOMException && caught.name === 'AbortError') return
      setError(
        caught instanceof ApiError ? caught : new ApiError('No se pudo leer la configuración', 0),
      )
      setStatus('error')
    } finally {
      if (running.current === controller) running.current = null
    }
  }, [])

  useEffect(() => {
    // `load` awaits the request before it touches state, so nothing renders
    // synchronously here; the lint rule cannot see past the async boundary.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
    return () => running.current?.abort()
  }, [load])

  const model = useMemo(() => readConfig(file), [file])

  /** PUT new file text, then re-read so line numbers stay in step with disk. */
  const commit = useCallback(
    async (rewrite: Rewrite): Promise<SaveOutcome> => {
      if (!rewrite.ok) return { ok: false, error: rewrite.error }
      if (!file) return { ok: false, error: 'La configuración todavía no está cargada.' }
      try {
        const result = await saveConfigFile(rewrite.content, file.mtime)
        if (!result.ok) {
          if (result.conflict) await load()
          return {
            ok: false,
            error: result.conflict
              ? 'Alguien más modificó el archivo de configuración mientras editabas. Se recargó: revisa y vuelve a guardar.'
              : result.error,
          }
        }
        await load()
        return { ok: true }
      } catch (caught) {
        return {
          ok: false,
          error: caught instanceof Error ? caught.message : 'No se pudo guardar la configuración.',
        }
      }
    },
    [file, load],
  )

  const saveItem = useCallback(
    (draft: SearchDraft, originalName: string | null) =>
      commit(itemContent(model, draft, originalName)),
    [model, commit],
  )

  const deleteItem = useCallback(
    (name: string) => commit(removeItemContent(model, name)),
    [model, commit],
  )

  const saveTracker = useCallback(
    (draft: TrackerDraft, originalName: string | null) =>
      commit(trackerContent(model, draft, originalName)),
    [model, commit],
  )

  const deleteTracker = useCallback(
    (name: string) => commit(removeTrackerContent(model, name)),
    [model, commit],
  )

  const saveSchedule = useCallback(
    (draft: ScheduleDraft) => commit(scheduleContent(model, draft)),
    [model, commit],
  )

  const saveUpdates = useCallback(
    (draft: UpdatesDraft, review: ReviewDraft) =>
      commit(updatesContent(model, draft, review)),
    [model, commit],
  )

  const saveParallelMarketplaces = useCallback(
    (on: boolean) => commit(parallelMarketplacesContent(model, on)),
    [model, commit],
  )

  const saveLiveEdits = useCallback(
    (draft: LiveEditsDraft) => commit(liveEditsContent(model, draft)),
    [model, commit],
  )

  const saveAlerts = useCallback(
    (draft: AlertsDraft) => commit(alertsContent(model, draft)),
    [model, commit],
  )

  const saveSteps = useCallback(
    async (
      steps: Array<(model: ConfigModel) => Rewrite>,
      labels: string[] = [],
    ): Promise<SaveOutcome> => {
      if (!file) return { ok: false, error: 'La configuración todavía no está cargada.' }
      let current = file
      let done = 0
      const failure = (error: string): SaveOutcome => {
        const saved = labels.slice(0, done)
        return {
          ok: false,
          error: saved.length
            ? `${error} Se alcanzó a guardar: ${saved.join(', ')}; lo demás sigue sin guardar.`
            : error,
        }
      }
      try {
        for (const step of steps) {
          const rewrite = step(readConfig(current))
          if (!rewrite.ok) return failure(rewrite.error)
          const result = await saveConfigFile(rewrite.content, current.mtime)
          if (!result.ok) {
            if (result.conflict) await load()
            return failure(
              result.conflict
                ? 'Alguien más modificó el archivo de configuración mientras editabas. Se recargó: revisa y vuelve a guardar.'
                : (result.error ?? 'No se pudo guardar la configuración.'),
            )
          }
          done += 1
          // Re-read rather than patch `current` with the new mtime: the next
          // step needs the server's own scan of the sections, line ranges and
          // parsed fields, which only the server can give.
          current = await fetchConfigFile()
          setFile(current)
        }
        return { ok: true }
      } catch (caught) {
        if (done > 0) await load()
        return failure(
          caught instanceof Error ? caught.message : 'No se pudo guardar la configuración.',
        )
      }
    },
    [file, load],
  )

  const saveRegion = useCallback(
    (draft: RegionDraft, originalName: string | null) =>
      commit(regionContent(model, draft, originalName)),
    [model, commit],
  )

  const deleteRegion = useCallback(
    async (name: string): Promise<SaveOutcome> => {
      // The loader refuses a search that names a region that does not exist, so
      // deleting one still in use would take the scraper down with it. Said
      // here, before the write, rather than as a rejection from the server.
      const used = regionUsage(model, name)
      if (used.length) {
        return {
          ok: false,
          error: `“${name}” la usan ${used
            .map((item) => `“${item}”`)
            .join(', ')}. Cambia esas búsquedas antes de eliminarla.`,
        }
      }
      return commit(removeSectionContent(model, 'region', name))
    },
    [model, commit],
  )

  const savePricePatternSet = useCallback(
    (draft: PricePatternSetDraft, originalName: string | null) =>
      commit(pricePatternSetContent(model, draft, originalName)),
    [model, commit],
  )

  const deletePricePatternSet = useCallback(
    async (name: string): Promise<SaveOutcome> => {
      // El monitor rechaza una búsqueda que nombra una lista que no existe, así
      // que borrar una en uso se llevaría el scraper por delante. Se dice acá,
      // antes de escribir, en vez de llegar como un rechazo del servidor.
      const used = pricePatternSetUsage(model, name)
      if (used.length) {
        return {
          ok: false,
          error: `“${name}” la usan ${used
            .map((item) => `“${item}”`)
            .join(', ')}. Cambia esas búsquedas antes de eliminarla.`,
        }
      }
      return commit(removeSectionContent(model, 'price_patterns', name))
    },
    [model, commit],
  )

  const saveUser = useCallback(
    (draft: UserDraft, originalName: string | null) =>
      commit(
        namedSectionContent(model, 'user', draft.name.trim(), userToFields(draft), originalName),
      ),
    [model, commit],
  )

  const deleteUser = useCallback(
    async (name: string): Promise<SaveOutcome> => {
      // The loader refuses a search that notifies someone who is not there, so
      // the reason is worth saying before the save is even attempted.
      const used = model.items.filter((group) => draftFor(model, group.name).notify.includes(name))
      if (used.length) {
        return {
          ok: false,
          error: `“${name}” recibe avisos de ${used
            .map((group) => `“${group.name}”`)
            .join(', ')}. Quítalo de esas búsquedas antes de eliminarlo.`,
        }
      }
      return commit(removeSectionContent(model, 'user', name))
    },
    [model, commit],
  )

  const saveAiService = useCallback(
    (draft: AiServiceDraft, originalName: string | null) =>
      commit(
        namedSectionContent(model, 'ai', draft.name.trim(), aiServiceToFields(draft), originalName),
      ),
    [model, commit],
  )

  const deleteAiService = useCallback(
    (name: string) => commit(removeSectionContent(model, 'ai', name)),
    [model, commit],
  )

  const migrateLegacy = useCallback(() => commit(migrationContent(model)), [model, commit])

  const targets = useMemo(() => readTargets(model), [model])
  const groups = useMemo(() => trackerGroups(model.trackers), [model.trackers])

  return {
    ...model,
    targets,
    trackerGroups: groups,
    status,
    error,
    reload: load,
    draftFor: useCallback((name: string | null) => draftFor(model, name), [model]),
    saveItem,
    deleteItem,
    saveTracker,
    deleteTracker,
    saveSchedule,
    saveUpdates,
    saveParallelMarketplaces,
    saveLiveEdits,
    saveAlerts,
    saveSteps,
    saveRegion,
    deleteRegion,
    regionUsage: useCallback((name: string) => regionUsage(model, name), [model]),
    savePricePatternSet,
    deletePricePatternSet,
    pricePatternSetUsage: useCallback(
      (name: string) => pricePatternSetUsage(model, name),
      [model],
    ),
    saveUser,
    deleteUser,
    saveAiService,
    deleteAiService,
    aiServiceUsage: useCallback((name: string) => aiServiceUsage(model, name), [model]),
    migrateLegacy,
  }
}
