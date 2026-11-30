// "Ajustes": everything that is true for the whole system rather than for one
// search — when to scrape, how stored listings are re-checked, the regions to
// reuse, the browser sessions, who gets notified, and which AI services exist.
//
// Nothing here is a search filter, and nothing here decides *where* to search.
// The platforms are built into the program, so there is no list to maintain:
// what to look for, on which of them, and with what filters is asked once, in
// the search itself.
//
// The screen is four tabs, each a column of sections (what it is on the left,
// the panel that does it on the right). One long page put "who gets notified"
// three screens below "when to search", and nobody looking for one of them
// wanted to scroll past the other.
//
// What is edited in place on the page is a draft, saved with one "Guardar
// cambios" from the bar at the bottom (lib/settingsChanges). Every switch used
// to write the file the moment it moved, so a misclick was already in the
// scraper before it could be taken back, and three changes were three reloads
// of the monitor. The lists edited in a modal (users, regions, pattern lists,
// AI services) still save from their modal: that is where it is decided
// whether what was typed is valid, and the page behind it does not change.

import { useState } from 'react'
import type { ConfigState } from '../hooks/useConfig'
import type { AlertsDraft } from '../lib/alerts'
import { specOf } from '../lib/platforms'
import { hasSchedule } from '../lib/schedule'
import { ownSchedulesSentence } from '../lib/settingsLabels'
import type { SettingsDraft } from '../lib/settingsChanges'
import {
  PART_LABELS,
  changedParts,
  settingsChangeIndex,
  settingsChanges,
  settingsFromModel,
  settingsSteps,
  validateSettings,
} from '../lib/settingsChanges'
import { AiServicesPanel } from './AiServicesPanel'
import { PricePatternsPanel } from './PricePatternsPanel'
import { RegionsPanel } from './RegionsPanel'
import { Field } from './form'
import { ScheduleForm } from './ScheduleForm'
import { SessionPanel } from './SessionPanel'
import { Segmented, SettingsSection, SwitchOption } from './SettingsSection'
import { UpdatesForm } from './UpdatesForm'
import { UsersPanel } from './UsersPanel'
import { ErrorState, SkeletonGrid } from './ui'

interface SettingsViewProps {
  config: ConfigState
  /** Whether to offer the live view of the scraper's browser. */
  vncEnabled?: boolean
}

const TABS = [
  ['schedule', 'Programación'],
  ['alerts', 'Avisos'],
  ['lists', 'Listas'],
  ['platforms', 'Plataformas e IA'],
] as const

type Tab = (typeof TABS)[number][0]

/** Chips shown in the bar before "y N más": past this it is a wall, not a list. */
const SHOWN_CHANGES = 6

export function SettingsView({ config, vncEnabled = false }: SettingsViewProps) {
  const [tab, setTab] = useState<Tab>('schedule')
  const [saving, setSaving] = useState(false)
  // Only the parts the user touched, never a copy of the whole file: a part
  // left alone keeps following the file when it is reloaded (a user saved
  // from its modal, a change made somewhere else), instead of a stale copy
  // turning into a "change" nobody made.
  const [touched, setTouched] = useState<Partial<SettingsDraft>>({})
  // Bumped by "Descartar" and by a save: remounts the fields that keep their
  // own half-typed text (the times, the word count) so they show the file again.
  const [resets, setResets] = useState(0)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (config.status === 'error' && config.error) {
    return <ErrorState error={config.error} onRetry={() => void config.reload()} />
  }
  if (config.status === 'loading') return <SkeletonGrid count={2} />

  const base = settingsFromModel(config)
  const draft: SettingsDraft = { ...base, ...touched }
  const changes = settingsChanges(base, draft)
  const changeIndex = settingsChangeIndex(changes)
  const noteOf = (key: string) => changeIndex.get(key)?.note
  const resetKey = `${config.file?.mtime ?? 'settings'}:${resets}`

  function set<K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) {
    setTouched((current) => ({ ...current, [key]: value }))
    setSaveError(null)
  }
  function setAlerts(patch: Partial<AlertsDraft>) {
    set('alerts', { ...draft.alerts, ...patch })
  }

  function discard() {
    setTouched({})
    setSaveError(null)
    setResets((count) => count + 1)
  }

  /**
   * One write per changed part, in a fixed order, each over the file the one
   * before it left (`saveSteps`). A part that did get written stops counting
   * as a change on its own, because the comparison is against the file — so
   * after a refusal halfway the bar shows exactly what is still missing.
   */
  async function saveAll() {
    const parts = changedParts(changes)
    if (!parts.length) return
    const problem = validateSettings(draft, parts)
    if (problem) {
      setSaveError(problem)
      return
    }
    setSaving(true)
    const result = await config.saveSteps(
      settingsSteps(draft, parts),
      parts.map((part) => PART_LABELS[part]),
    )
    setSaving(false)
    if (result.ok) {
      setTouched({})
      setSaveError(null)
      setResets((count) => count + 1)
      setNotice('Cambios guardados. El monitor recarga la configuración solo.')
    } else {
      setSaveError(result.error ?? 'No se pudo guardar.')
    }
  }

  // Las búsquedas que no hacen caso a la programación global. Sin esta cuenta
  // la pantalla afirmaría que lo de la programación es lo que corre, y para
  // algunas no.
  const ownSchedules = config.items.filter((group) =>
    hasSchedule(config.draftFor(group.name).schedule),
  ).length

  // Solo las plataformas que entran con una cuenta: una tienda no tiene sesión
  // que pegar, y ofrecerle cookies sería preguntar algo que no tiene respuesta.
  const sessionPlatforms = config.marketplaces.filter(
    (marketplace) => specOf(marketplace.kind).needsSession,
  )
  const sessionTitle =
    sessionPlatforms.length === 1
      ? `Sesión de ${specOf(sessionPlatforms[0].kind).label.replace(/ Marketplace$/, '')}`
      : 'Sesiones'

  /** Run one config write, turning its outcome into a message. */
  async function run(
    action: () => Promise<{ ok: boolean; error?: string }>,
    success: string,
  ): Promise<string | null> {
    setSaving(true)
    const result = await action()
    setSaving(false)
    if (result.ok) {
      setNotice(success)
      return null
    }
    return result.error ?? 'No se pudo guardar.'
  }

  return (
    <>
      <header className="page-head">
        <div className="page-head__text">
          <h2 className="page-head__title">Ajustes</h2>
        </div>
      </header>

      {config.legacy.needed && (
        <section className="panel panel--warn set-legacy">
          <h3 className="panel__title">Configuración antigua por plataforma</h3>
          <p className="panel__text">
            El archivo todavía tiene ajustes de búsqueda guardados fuera de las búsquedas
            {config.legacy.marketplaces.length > 0 && (
              <> (en {config.legacy.marketplaces.map((name) => `[marketplace.${name}]`).join(', ')})</>
            )}
            {config.legacy.schedules.length > 0 && (
              <>
                , y una programación en {config.legacy.schedules.length} sección(es) de plataforma
              </>
            )}
            . Mientras estén ahí, el mismo dato existe en dos lugares. Al moverlos, cada búsqueda
            queda escrita con lo que hoy realmente usa —lo que heredaba pasa a ser suyo— y la
            programación de una plataforma pasa a ser la general: no es de ninguna búsqueda en
            particular, así que no hay a cuál dársela. Las programaciones propias de las
            búsquedas no se tocan.
          </p>
          <div className="form-actions form-actions--start">
            <button
              type="button"
              className="btn btn--primary"
              disabled={saving}
              onClick={() => {
                void run(
                  () => config.migrateLegacy(),
                  'Listo: cada búsqueda quedó con su propia configuración y la programación es única.',
                ).then((failure) => failure && setNotice(failure))
              }}
            >
              Mover a las búsquedas
            </button>
          </div>
        </section>
      )}

      <div className="segmented set-tabs" role="tablist" aria-label="Secciones de ajustes">
        {TABS.map(([key, label]) => (
          <button
            type="button"
            key={key}
            role="tab"
            id={`settings-tab-${key}`}
            aria-selected={tab === key}
            aria-controls="settings-panel"
            className={`segmented__item${tab === key ? ' is-on' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
            {changes.some((change) => change.tab === key) && (
              <span className="mark" title="Tiene cambios sin guardar" />
            )}
          </button>
        ))}
      </div>

      {notice && (
        <div className="notice set-notice" role="status">
          <span>{notice}</span>
          <button type="button" className="notice__close" onClick={() => setNotice(null)}>
            Cerrar
          </button>
        </div>
      )}

      <div
        className="set-tab"
        role="tabpanel"
        id="settings-panel"
        aria-labelledby={`settings-tab-${tab}`}
      >
        {tab === 'schedule' && (
          <>
            <SettingsSection
              title="Cuándo buscar"
              description={`Vale para toda búsqueda que no tenga horario propio.${
                ownSchedules > 0 ? ` ${ownSchedulesSentence(ownSchedules)}` : ''
              }`}
            >
              <div className="panel">
                <ScheduleForm
                  key={resetKey}
                  draft={draft.schedule}
                  onChange={(schedule) => set('schedule', schedule)}
                  notes={{
                    interval: noteOf('schedule.interval'),
                    maxInterval: noteOf('schedule.maxInterval'),
                    start_at: noteOf('schedule.start_at'),
                  }}
                />
              </div>
            </SettingsSection>

            <SettingsSection
              title="Revisión de publicaciones guardadas"
              description="Relee las publicaciones ya vistas. De aquí salen las bajadas de precio y el stock bajo: la búsqueda solo mira publicaciones nuevas."
            >
              <div className="panel">
                <UpdatesForm
                  key={resetKey}
                  draft={draft.updates}
                  review={draft.review}
                  onChange={(updates, review) =>
                    setTouched((current) => ({ ...current, updates, review }))
                  }
                  noteOf={noteOf}
                />
              </div>
            </SettingsSection>

            {/* Two settings about one awkward moment: you save while the
                scraper is in the middle of the very search you saved. They are
                kept apart from the schedule because they are not about *when*
                it searches — they are about what a save means to work already
                in progress. Selects and not a checkbox plus radios: both are
                "pick one of two outcomes", and a checkbox left off does not
                say which outcome that is. */}
            <SettingsSection
              title="Cambios con el scraper trabajando"
              description="Qué pasa si editas o eliminas una búsqueda mientras corre."
            >
              <div className="panel">
                <div className="form-grid">
                  <Field
                    label="Al modificar una búsqueda en ejecución"
                    changed={noteOf('liveEdits.applyWhileRunning') !== undefined}
                    changeNote={noteOf('liveEdits.applyWhileRunning')}
                  >
                    <select
                      className={`select${noteOf('liveEdits.applyWhileRunning') ? ' is-changed' : ''}`}
                      value={draft.liveEdits.applyWhileRunning ? 'apply' : 'restart'}
                      disabled={saving}
                      onChange={(event) =>
                        set('liveEdits', {
                          ...draft.liveEdits,
                          applyWhileRunning: event.target.value === 'apply',
                        })
                      }
                    >
                      <option value="apply">Aplicar los cambios y continuar la búsqueda</option>
                      <option value="restart">Cortarla y pasar a la siguiente</option>
                    </select>
                  </Field>

                  <Field
                    label="Al eliminar una búsqueda en ejecución"
                    changed={noteOf('liveEdits.onDeleteRunning') !== undefined}
                    changeNote={noteOf('liveEdits.onDeleteRunning')}
                  >
                    <select
                      className={`select${noteOf('liveEdits.onDeleteRunning') ? ' is-changed' : ''}`}
                      value={draft.liveEdits.onDeleteRunning}
                      disabled={saving}
                      onChange={(event) =>
                        set('liveEdits', {
                          ...draft.liveEdits,
                          onDeleteRunning: event.target.value === 'finish' ? 'finish' : 'stop',
                        })
                      }
                    >
                      <option value="stop">Terminarla inmediatamente</option>
                      <option value="finish">Dejar que termine y avise lo que encontró</option>
                    </select>
                  </Field>
                </div>
              </div>
            </SettingsSection>

            <SettingsSection
              title="Rendimiento"
              description="Más rápido a cambio de más memoria."
            >
              {/* Los dos interruptores de paralelismo juntos: los dos cambian
                  memoria por velocidad, y esa es la decisión que se toma al
                  tocar cualquiera. El de la revisión es parte del borrador de
                  `updates`, aunque se vea acá. */}
              <div className="panel">
                <SwitchOption
                  label="Buscar en varias plataformas a la vez"
                  hint="Cada plataforma abre su propio navegador."
                  checked={draft.parallelMarketplaces}
                  disabled={saving}
                  changeNote={noteOf('parallelMarketplaces')}
                  onChange={(on) => set('parallelMarketplaces', on)}
                />
                <SwitchOption
                  label="Revisar varias fichas a la vez"
                  hint="La revisión abre fichas en paralelo."
                  checked={draft.updates.parallel}
                  disabled={saving}
                  changeNote={noteOf('updates.parallel')}
                  onChange={(on) => set('updates', { ...draft.updates, parallel: on })}
                />
              </div>
            </SettingsSection>
          </>
        )}

        {tab === 'alerts' && (
          <>
            {/* Qué se avisa, antes de cuándo y cuánto. El orden importa: la
                sección de envío describe un mensaje que solo existe si alguno
                de estos tres motivos está encendido. */}
            <SettingsSection
              title="Motivos de aviso"
              description="Qué te llega. El stock bajo de un seguimiento se avisa siempre."
            >
              <div className="panel">
                <SwitchOption
                  label="Publicaciones nuevas"
                  hint="Cuando una búsqueda encuentra algo que nunca había visto."
                  checked={draft.alerts.notifyNew}
                  disabled={saving}
                  changeNote={noteOf('alerts.notifyNew')}
                  onChange={(on) => setAlerts({ notifyNew: on })}
                />
                <SwitchOption
                  label="Bajadas de precio"
                  hint="Contra el último precio que se te avisó, o el anterior si nunca se te avisó."
                  checked={draft.alerts.notifyPriceDrop}
                  disabled={saving}
                  changeNote={noteOf('alerts.notifyPriceDrop')}
                  onChange={(on) => setAlerts({ notifyPriceDrop: on })}
                />
                <SwitchOption
                  label="Nuevo más barato de la búsqueda"
                  hint="Solo cuando el mínimo del grupo baja; otra publicación al mismo precio no avisa."
                  checked={draft.alerts.notifyTopListing}
                  disabled={saving}
                  changeNote={noteOf('alerts.notifyTopListing')}
                  onChange={(on) => setAlerts({ notifyTopListing: on })}
                />
              </div>
            </SettingsSection>

            <SettingsSection
              title="Envío"
              description="Cuándo sale el aviso y cuánto texto lleva."
            >
              <div className="panel set-stack">
                {/* Dos opciones excluyentes y no una casilla: "apenas" y "al
                    terminar" son las dos respuestas, y una casilla apagada no
                    dice cuál de las dos es. */}
                <div className="form-field">
                  <span className="form-field__label">
                    Cuándo sale el aviso
                    {noteOf('alerts.immediate') && <span className="mark" aria-hidden="true" />}
                  </span>
                  <Segmented
                    label="Cuándo sale el aviso"
                    value={draft.alerts.immediate}
                    disabled={saving}
                    choices={[
                      [true, 'Apenas se encuentra'],
                      [false, 'Todo junto al final de la búsqueda'],
                    ]}
                    onChange={(immediate) => setAlerts({ immediate })}
                  />
                  {noteOf('alerts.immediate') && (
                    <p className="form-field__change">{noteOf('alerts.immediate')}</p>
                  )}
                </div>

                <div className="form-grid">
                  <Field
                    label="Descripción en el aviso"
                    hint="0 para no incluirla."
                    changed={noteOf('alerts.descriptionWords') !== undefined}
                    changeNote={noteOf('alerts.descriptionWords')}
                  >
                    <WordsInput
                      key={resetKey}
                      initial={draft.alerts.descriptionWords}
                      changed={noteOf('alerts.descriptionWords') !== undefined}
                      disabled={saving}
                      onChange={(descriptionWords) => setAlerts({ descriptionWords })}
                    />
                  </Field>
                </div>
              </div>
            </SettingsSection>

            <UsersPanel
              users={config.users}
              notifications={config.notifications}
              saving={saving}
              onSave={(draft, original) =>
                run(() => config.saveUser(draft, original), `Usuario “${draft.name}” guardado.`)
              }
              onDelete={(name) =>
                run(() => config.deleteUser(name), `Usuario “${name}” eliminado.`)
              }
            />
          </>
        )}

        {tab === 'lists' && (
          <>
            <RegionsPanel
              regions={config.regions}
              saving={saving}
              usageOf={config.regionUsage}
              onSave={(draft, originalName) =>
                run(
                  () => config.saveRegion(draft, originalName),
                  originalName && originalName !== draft.name.trim()
                    ? `Región renombrada a “${draft.name.trim()}”. Las búsquedas que la usaban quedaron apuntando al nombre nuevo.`
                    : `Región “${draft.name.trim()}” guardada.`,
                )
              }
              onDelete={(name) =>
                run(() => config.deleteRegion(name), `Región “${name}” eliminada.`)
              }
            />

            <PricePatternsPanel
              sets={config.pricePatternSets}
              saving={saving}
              usageOf={config.pricePatternSetUsage}
              onSave={(draft, originalName) =>
                run(
                  () => config.savePricePatternSet(draft, originalName),
                  originalName && originalName !== draft.name.trim()
                    ? `Lista renombrada a “${draft.name.trim()}”. Las búsquedas que la usaban quedaron apuntando al nombre nuevo.`
                    : `Lista “${draft.name.trim()}” guardada.`,
                )
              }
              onDelete={(name) =>
                run(() => config.deletePricePatternSet(name), `Lista “${name}” eliminada.`)
              }
            />
          </>
        )}

        {tab === 'platforms' && (
          <>
            {/* Incorporadas, no administrables: `PLATFORM_SPECS` refleja las
                clases de config del backend, así que acá no hay Editar ni
                Eliminar. Una tabla y no filas: son cuatro respuestas a las
                mismas tres preguntas, y en columnas se comparan de un vistazo. */}
            <SettingsSection
              title="Plataformas"
              description="Incorporadas: no se agregan ni se quitan. Las tiendas corren solo en las búsquedas donde las actives."
            >
              <div className="panel set-table-wrap">
                <table className="set-table">
                  <thead>
                    <tr>
                      <th scope="col">Plataforma</th>
                      <th scope="col">Tipo</th>
                      <th scope="col">Alcance</th>
                      <th scope="col">Cuenta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {config.marketplaces.map((marketplace) => {
                      const spec = specOf(marketplace.kind)
                      return (
                        <tr key={marketplace.name}>
                          <th scope="row">
                            <span className="set-table__name">{spec.label}</span>
                          </th>
                          <td className="set-table__muted">
                            {spec.optIn ? 'Tienda' : 'Marketplace'}
                          </td>
                          <td>
                            {spec.optIn
                              ? 'Solo donde la actives'
                              : 'Corre en todas las búsquedas'}
                          </td>
                          <td className={spec.needsSession ? undefined : 'set-table__muted'}>
                            {spec.needsSession ? 'Requiere sesión' : 'Sin cuenta'}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </SettingsSection>

            {sessionPlatforms.length > 0 && (
              <SettingsSection
                title={sessionTitle}
                description="El navegador del scraper necesita una sesión iniciada para buscar en Marketplace."
              >
                <SessionPanel marketplaces={sessionPlatforms} vncEnabled={vncEnabled} />
              </SettingsSection>
            )}

            <AiServicesPanel
              services={config.aiServices}
              saving={saving}
              usageOf={config.aiServiceUsage}
              onSave={(draft, original) =>
                run(
                  () => config.saveAiService(draft, original),
                  `Servicio “${draft.name}” guardado.`,
                )
              }
              onDelete={(name) =>
                run(() => config.deleteAiService(name), `Servicio “${name}” eliminado.`)
              }
            />
          </>
        )}
      </div>

      {changes.length > 0 && (
        <div className="savebar" role="region" aria-label="Cambios sin guardar">
          <div className="savebar__text">
            {saveError && (
              <div className="form-error savebar__error" role="alert">
                {saveError}
              </div>
            )}
            <strong className="savebar__count">
              {changes.length === 1
                ? '1 cambio sin guardar'
                : `${changes.length} cambios sin guardar`}
            </strong>
            {/* Cada chip lleva a la pestaña donde está su campo: con los
                cambios repartidos en dos pestañas, la barra es lo único que
                los ve todos a la vez. */}
            <ul className="savebar__changes">
              {changes.slice(0, SHOWN_CHANGES).map((change) => (
                <li key={change.key}>
                  <button
                    type="button"
                    className="chip savebar__chip"
                    title={change.summary}
                    onClick={() => setTab(change.tab)}
                  >
                    {change.summary}
                  </button>
                </li>
              ))}
              {changes.length > SHOWN_CHANGES && (
                <li className="chip chip--muted">
                  {changes.length - SHOWN_CHANGES === 1
                    ? 'y 1 más'
                    : `y ${changes.length - SHOWN_CHANGES} más`}
                </li>
              )}
            </ul>
          </div>
          <div className="savebar__actions">
            <button type="button" className="btn" onClick={discard} disabled={saving}>
              Descartar
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => void saveAll()}
              disabled={saving}
            >
              {saving ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </div>
        </div>
      )}

      {/* La versión ya no se muestra aquí: está en Estado → "Versión en
          ejecución", junto a la del backend. Media respuesta ("Interfaz
          v1.0.2", y del monitor nada) en la pantalla donde nadie va a
          comprobar un despliegue era peor que ninguna. */}
    </>
  )
}

interface WordsInputProps {
  initial: number | null
  changed: boolean
  disabled: boolean
  onChange: (words: number | null) => void
}

/**
 * The word count, with its own text so a half-typed value is not fought over.
 *
 * Kept as text and turned into the number on every change: a controlled number
 * field would put "0" back the moment it is emptied to type a new one. Remounted
 * (by `key`) when the draft is discarded or saved, so it shows the file again.
 */
function WordsInput({ initial, changed, disabled, onChange }: WordsInputProps) {
  const [text, setText] = useState(String(initial ?? 0))
  return (
    <span className="set-unit">
      <input
        className={`input input--block${changed ? ' is-changed' : ''}`}
        type="number"
        min={0}
        max={200}
        step={1}
        value={text}
        disabled={disabled}
        onChange={(event) => {
          setText(event.target.value)
          const raw = Number.parseInt(event.target.value, 10)
          // 0 and empty are both "no limit", as the monitor reads them.
          onChange(Number.isFinite(raw) && raw > 0 ? raw : null)
        }}
      />
      <em>palabras</em>
    </span>
  )
}
