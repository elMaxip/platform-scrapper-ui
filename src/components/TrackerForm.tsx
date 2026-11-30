// Crear un seguimiento: pegar, analizar, corregir, crear.
//
// Cuatro pasos, y el tercero es el que justifica los otros tres. Un extractor
// genérico acierta casi siempre y se equivoca en silencio: saca un título del
// `<h1>` que resulta ser el nombre de la categoría, o toma como precio el
// "desde $9.990" de un banner. Guardar eso sin mirarlo es crear un seguimiento
// que parece funcionar durante semanas.
//
// Por eso la pantalla muestra, campo por campo, **de dónde salió cada dato**.
// JSON-LD es la tienda diciéndolo; una heurística es una adivinanza que suele
// acertar. Y por eso "reintentar" no vuelve a preguntar lo mismo: descarta las
// estrategias que produjeron lo que se marcó como incorrecto, y deja hablar a
// la siguiente.

import { useState } from 'react'
import type { ReactNode } from 'react'
import { analyzeTrackedPage } from '../api/config'
import type { Analysis, TrackerDraft } from '../lib/trackers'
import { availabilityText, trackerSite } from '../lib/trackerList'
import {
  FIELD_LABELS,
  SOURCE_LABELS,
  URL_HINT,
  emptyTracker,
  looksLikeUrl,
  sourcesOf,
  suggestName,
  validateTracker,
} from '../lib/trackers'
import { formatPrice } from '../lib/format'
import { ChipSelect, Combobox, Field, TextInput } from './form'
import { Icon } from './icons'
import { SafeImage } from './SafeImage'

interface TrackerFormProps {
  /** Editing an existing one, or null to create. */
  initial: TrackerDraft | null
  /** Names already taken by a search or another tracker. */
  taken: string[]
  /** Group names other trackers already use, offered as suggestions. */
  groups: string[]
  /** Every tracker, to say how many already share the chosen group. */
  trackers: TrackerDraft[]
  /** Names from `[user.*]`, the only valid targets for `notify`. */
  users: string[]
  saving: boolean
  error: string | null
  onSubmit: (draft: TrackerDraft) => void
  onCancel: () => void
}

/**
 * Lo que se detectó, como se va a ver: foto, título, precio, stock.
 *
 * Va encima de la tabla de procedencias y no en su lugar: esto contesta "¿es
 * el producto correcto?" de un vistazo, la tabla contesta "¿de dónde salió
 * cada dato?" y es donde se marca lo que está mal.
 */
function Detected({ analysis }: { analysis: Analysis }) {
  const value = (field: string) =>
    analysis.fields.find((row) => row.field === field)?.value?.trim() ?? ''
  const title = value('title')
  const price = value('price')
  const stock = value('stock')
  const availability = value('availability')
  const image = value('image')
  return (
    <div className="panel panel--lit tracker-detected">
      <span className="tracker-detected__photo">
        <SafeImage src={image || undefined} alt="" />
      </span>
      <div className="tracker-detected__text">
        <div>
          <span className="panel__over">
            {trackerSite(analysis.url)}, leída {analysis.rendered ? 'con el navegador ' : ''}hace un
            momento
          </span>
          <h3 className="tracker-detected__title">{title || 'Sin título detectado'}</h3>
        </div>
        <div className="tracker-detected__stats">
          <div className="tracker-detected__stat">
            <span className="tracker-detected__label">Precio</span>
            <b className="num tracker-detected__price">{price ? readablePrice(price) : 'No se detectó'}</b>
          </div>
          {stock && (
            <div className="tracker-detected__stat">
              <span className="tracker-detected__label">Stock</span>
              <b>{stock}</b>
            </div>
          )}
          {availability && (
            <div className="tracker-detected__stat">
              <span className="tracker-detected__label">Disponibilidad</span>
              <b>{availabilityText(availability)}</b>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * El precio tal como lo publicó la página, con separador de miles si llegó como
 * dígitos pelados ("7990" → "7.990"). Sin símbolo: si la página no lo imprimió,
 * no se inventa uno.
 */
function readablePrice(raw: string): string {
  return /^\d+$/.test(raw) ? formatPrice(Number(raw)) : raw
}

/** Una sección del formulario: a la izquierda qué es, a la derecha el panel. */
function Section({ title, text, children }: { title: string; text: ReactNode; children: ReactNode }) {
  return (
    <section className="tracker-sec">
      <div className="tracker-sec__l">
        <h3 className="tracker-sec__title">{title}</h3>
        <div className="tracker-sec__text">{text}</div>
      </div>
      <div className="tracker-sec__r">{children}</div>
    </section>
  )
}

/** Lo que se encontró, campo por campo, con su procedencia. */
function Findings({
  analysis,
  wrong,
  onToggle,
}: {
  analysis: Analysis
  wrong: string[]
  onToggle: (field: string) => void
}) {
  const found = analysis.fields.filter((row) => row.value)
  const missing = analysis.fields.filter((row) => !row.value)

  return (
    <div className="findings">
      <table className="findings__table">
        <tbody>
          {found.map((row) => {
            const source = SOURCE_LABELS[row.source] ?? { label: row.source, trust: 'baja' }
            return (
              <tr key={row.field}>
                <th>{FIELD_LABELS[row.field] ?? row.field}</th>
                <td className="findings__value">{row.value}</td>
                <td>
                  <span className={`findings__source findings__source--${source.trust}`}>
                    {source.label}
                  </span>
                </td>
                <td>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={wrong.includes(row.field)}
                      onChange={() => onToggle(row.field)}
                    />
                    <span>Está mal</span>
                  </label>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>

      {missing.length > 0 && (
        <p className="form-note">
          No se detectó: {missing.map((row) => FIELD_LABELS[row.field] ?? row.field).join(', ')}.
        </p>
      )}
    </div>
  )
}

export function TrackerForm({
  initial,
  taken,
  groups,
  trackers,
  users,
  saving,
  error,
  onSubmit,
  onCancel,
}: TrackerFormProps) {
  const [draft, setDraft] = useState<TrackerDraft>(initial ?? emptyTracker())
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  // Los campos que quien mira marcó como incorrectos. Es lo que "reintentar"
  // convierte en estrategias a descartar.
  const [wrong, setWrong] = useState<string[]>([])
  const [localError, setLocalError] = useState<string | null>(null)
  // Editar un seguimiento que ya existe no obliga a re-analizar la página: la
  // dirección ya se comprobó una vez, y lo que se viene a cambiar es el umbral
  // o a quién avisar.
  const [confirmed, setConfirmed] = useState(initial !== null)

  const set = <K extends keyof TrackerDraft>(key: K, value: TrackerDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))

  async function analyze(skip: string[] = []) {
    if (!looksLikeUrl(draft.url)) {
      setAnalysisError(URL_HINT)
      return
    }
    setAnalyzing(true)
    setAnalysisError(null)
    try {
      const result = await analyzeTrackedPage(draft.url.trim(), skip)
      setAnalysis(result)
      setWrong([])
      if (result.usable) {
        setConfirmed(true)
        // Un nombre propuesto, no impuesto: sale del slug de la dirección, que
        // en casi todas las tiendas es el del producto.
        if (!draft.name.trim()) set('name', suggestName(result.url, taken))
      }
    } catch (failure) {
      setAnalysisError(
        failure instanceof Error ? failure.message : 'No se pudo leer la página.',
      )
    } finally {
      setAnalyzing(false)
    }
  }

  function submit() {
    const problem = validateTracker(
      draft,
      taken.filter((name) => name !== initial?.name),
    )
    if (problem) {
      setLocalError(problem)
      return
    }
    setLocalError(null)
    onSubmit(draft)
  }

  const retrySources = analysis ? sourcesOf(analysis.fields, wrong) : []
  // Una página que se leyó bien y no publica stock no va a disparar nunca el
  // aviso de stock mínimo: el campo se apaga para decirlo, salvo que ya traiga
  // un valor (editar uno viejo), que tiene que poder borrarse.
  const noStock =
    analysis?.ok === true &&
    !analysis.fields.some((row) => row.field === 'stock' && row.value) &&
    !draft.min_stock.trim()
  const group = draft.group.trim()
  const groupMates = group
    ? trackers.filter((entry) => entry.group.trim() === group && entry.name !== initial?.name).length
    : 0

  return (
    <>
      {(error || localError) && (
        <div className="form-error" role="alert">
          {error ?? localError}
        </div>
      )}

      <form
        className="tracker-form"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        {/* Tres secciones, como en el diseño: la dirección, lo que se detectó
            y el seguimiento — las dos últimas aparecen recién cuando hay con
            qué llenarlas. */}
        <Section
          title="La dirección"
          text={
            <>
              La página de un producto que quieres vigilar, aunque ninguna búsqueda la encuentre.
              Puede ser una tienda o un archivo .html guardado donde corre el monitor.
            </>
          }
        >
          <div className="panel tracker-sec__panel">
            <div className="tracker-url">
              <Field label="Dirección de la página" wide>
                <TextInput
                  value={draft.url}
                  onChange={(value) => {
                    set('url', value)
                    // La dirección cambió: lo que se había analizado ya no es de
                    // esta página, y dejarlo en pantalla sería mostrar los datos de
                    // otro producto junto al nuevo enlace.
                    setAnalysis(null)
                    setConfirmed(initial !== null && value.trim() === initial.url)
                  }}
                  placeholder="https://www.lider.cl/catalogo/producto/…"
                />
              </Field>
              <button
                type="button"
                className="btn"
                disabled={analyzing || saving || !draft.url.trim()}
                onClick={() => void analyze()}
              >
                <Icon name="refresh" size={16} />
                {analyzing ? 'Analizando…' : analysis ? 'Analizar de nuevo' : 'Analizar página'}
              </button>
            </div>
            <p className="tracker-hint">
              La lee el monitor, no este navegador: se abre una vez ahora y después la relee la
              revisión de publicaciones guardadas.
            </p>
            {analysisError && (
              <div className="form-error" role="alert">
                {analysisError}
              </div>
            )}
            {analysis && !analysis.ok && (
              <p className="form-note">
                {/* Con browser_tried el monitor ya probó con un navegador: decir
                    "puede que necesite uno" sería sugerir lo que ya falló. */}
                {analysis.reason === 'blocked'
                  ? analysis.browser_tried
                    ? 'La tienda respondió con una verificación de robot, también al navegador del monitor.'
                    : 'La tienda respondió con una verificación de robot en vez de con la página.'
                  : analysis.browser_tried
                    ? 'No se pudo traer la página, ni con una petición simple ni con el navegador del monitor.'
                    : 'No se pudo traer la página. Puede que necesite un navegador para armarse.'}{' '}
                <strong>Eso no impide crear el seguimiento</strong>: al crearlo, el monitor la lee
                con el navegador con el que scrapea, con su sesión. Lo único que se pierde es poder
                mostrarte antes lo que va a encontrar.
              </p>
            )}
          </div>
        </Section>

        {analysis?.ok && (
          <Section
            title="Lo que se detectó"
            text={
              <>
                Revisa que sea el producto correcto antes de crearlo. Si algo no aparece es porque
                la página no lo publica.
              </>
            }
          >
            <Detected analysis={analysis} />
            <div className="panel tracker-sec__panel">
              <Findings
                analysis={analysis}
                wrong={wrong}
                onToggle={(field) =>
                  setWrong((current) =>
                    current.includes(field)
                      ? current.filter((name) => name !== field)
                      : [...current, field],
                  )
                }
              />

              {!analysis.usable && (
                <p className="form-note">
                  Falta el título o el precio, o el precio no se puede leer como número. Un
                  seguimiento sin precio legible se queda ahí pareciendo que funciona y no nota
                  nunca una baja, así que conviene reintentar antes de crearlo.
                </p>
              )}

              <div className="form-actions form-actions--start">
                <button
                  type="button"
                  className="btn"
                  disabled={analyzing || saving || retrySources.length === 0}
                  onClick={() => void analyze(retrySources)}
                  title={
                    retrySources.length === 0
                      ? 'Marca primero qué campo está mal'
                      : `Se descartará: ${retrySources.join(', ')}`
                  }
                >
                  Reintentar extracción
                </button>
              </div>
            </div>
          </Section>
        )}

        {confirmed && (
          <Section
            title="El seguimiento"
            text="Cómo se llama, con qué otros se muestra y cuándo avisa."
          >
            <div className="panel tracker-sec__panel">
              <div className="tracker-fields">
                <Field
                  label="Nombre"
                  hint={
                    initial
                      ? 'No se puede cambiar.'
                      : 'Salió de la dirección. No se puede cambiar después.'
                  }
                >
                  <TextInput
                    value={draft.name}
                    onChange={(value) => set('name', value)}
                    placeholder="ps5-slim-lider"
                    disabled={initial !== null}
                  />
                </Field>
                <Field
                  label="Grupo (opcional)"
                  hint={
                    groupMates > 0
                      ? `Elige uno existente o escribe uno nuevo. Se muestra junto a ${groupMates === 1 ? 'el otro' : `los otros ${groupMates}`} de este grupo, y los avisos dicen este nombre.`
                      : 'Elige uno existente o escribe uno nuevo.'
                  }
                >
                  <Combobox
                    value={draft.group}
                    onChange={(value) => set('group', value)}
                    options={groups}
                    placeholder="ps5"
                  />
                </Field>
                <Field
                  label="Stock mínimo"
                  hint={
                    noStock
                      ? 'Esta página no publica unidades, así que no avisaría nunca.'
                      : 'Avisa cuando quede menos que esto.'
                  }
                >
                  <TextInput
                    value={draft.min_stock}
                    onChange={(value) => set('min_stock', value)}
                    placeholder="3"
                    disabled={noStock}
                  />
                </Field>
              </div>
              <Field
                label="Notificar a"
                hint={
                  users.length
                    ? 'Avisa las bajadas de precio y el stock bajo.'
                    : 'Todavía no hay usuarios: se seguirá la página igual, sin avisarle a nadie.'
                }
              >
                <ChipSelect
                  values={draft.notify}
                  onChange={(values) => set('notify', values)}
                  choices={users.map((name) => ({ value: name, label: name }))}
                />
              </Field>
            </div>
          </Section>
        )}

        <div className="tracker-savebar" role="region" aria-label="Guardar seguimiento">
          <span className="tracker-savebar__text">
            Se guarda en config.toml como{' '}
            <span className="tracker-savebar__mono">[track.{draft.name.trim() || '…'}]</span>.
          </span>
          <div className="tracker-savebar__actions">
            <button type="button" className="btn" disabled={saving} onClick={onCancel}>
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={saving || !confirmed}
              title={confirmed ? undefined : 'Analiza la página primero'}
            >
              <Icon name="check" size={16} />
              {saving ? 'Guardando…' : initial ? 'Guardar seguimiento' : 'Crear seguimiento'}
            </button>
          </div>
        </div>
      </form>
    </>
  )
}
