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
import { analyzeTrackedPage } from '../api/config'
import type { Analysis, TrackerDraft } from '../lib/trackers'
import {
  FIELD_LABELS,
  SOURCE_LABELS,
  URL_HINT,
  emptyTracker,
  looksLikeUrl,
  savedPagePath,
  sourcesOf,
  suggestName,
  validateTracker,
} from '../lib/trackers'
import { ChipSelect, Combobox, Field, TextInput } from './form'

interface TrackerFormProps {
  /** Editing an existing one, or null to create. */
  initial: TrackerDraft | null
  /** Names already taken by a search or another tracker. */
  taken: string[]
  /** Group names other trackers already use, offered as suggestions. */
  groups: string[]
  /** Names from `[user.*]`, the only valid targets for `notify`. */
  users: string[]
  saving: boolean
  error: string | null
  onSubmit: (draft: TrackerDraft) => void
  onCancel: () => void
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
          No se detectó: {missing.map((row) => FIELD_LABELS[row.field] ?? row.field).join(', ')}.{' '}
          {missing.some((row) => row.field === 'stock') && (
            <>
              La mayoría de las páginas no publica stock, así que eso es lo normal — y significa
              que el aviso por stock mínimo no se va a disparar nunca en esta página.
            </>
          )}
        </p>
      )}
    </div>
  )
}

export function TrackerForm({
  initial,
  taken,
  groups,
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

  return (
    <>
      {(error || localError) && (
        <div className="form-error" role="alert">
          {error ?? localError}
        </div>
      )}

      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        {/* Paso 1: la dirección. Tres paneles numerados, como en el diseño:
            la dirección, lo que se detectó y el seguimiento — los dos últimos
            aparecen recién cuando hay con qué llenarlos. */}
        <fieldset className="form-group">
          <legend className="form-group__title">1. La dirección</legend>
          <p className="panel__text">
            La página del producto. Se relee en la misma revisión periódica que todo lo demás,
            así que un cambio de precio llega por el mismo canal que el de una publicación de
            Facebook. También sirve una página guardada en tu pc (
            <code>file:///C:/…/pagina.html</code>): es la forma de probar el seguimiento sin
            esperar a que una tienda cambie algo.
          </p>
        <div className="form-grid">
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
            {savedPagePath(draft.url) && (
              <p className="form-note">
                Página guardada en el disco. La lee el proceso del monitor, así que el archivo
                tiene que estar en <strong>esa</strong> máquina — si el monitor corre en un
                contenedor, una ruta de Windows no existe ahí dentro.
              </p>
            )}
          </Field>
        </div>

        {/* Paso 2: analizar. */}
        <div className="form-actions form-actions--start">
          <button
            type="button"
            className="btn"
            disabled={analyzing || saving || !draft.url.trim()}
            onClick={() => void analyze()}
          >
            {analyzing ? 'Analizando…' : 'Analizar página'}
          </button>
          {analysis?.strategies.length ? (
            <span className="form-note">
              Leída con: {analysis.strategies.map((name) => SOURCE_LABELS[name]?.label ?? name).join(', ')}.
            </span>
          ) : null}
        </div>

        {analysisError && (
          <div className="form-error" role="alert">
            {analysisError}
          </div>
        )}

        </fieldset>

        {analysis && !analysis.ok && (
          <p className="form-note">
            {analysis.reason === 'blocked' ? (
              <>
                La tienda respondió con una verificación de robot en vez de con la página. Le
                pasa a Lider y a Mercado Libre con una petición simple como esta.
              </>
            ) : (
              <>
                No se pudo traer la página. Puede que necesite un navegador para armarse.
              </>
            )}{' '}
            <strong>Eso no impide crear el seguimiento</strong>: al crearlo, el monitor la lee
            con el navegador de verdad —el mismo que usa para scrapear, con su sesión y su
            JavaScript—, que es justamente lo que esta vista previa no tiene. Lo único que se
            pierde es poder mostrarte antes lo que va a encontrar.
          </p>
        )}

        {analysis?.ok && (
          <fieldset className="form-group">
            {/* Paso 2: revisar y, si algo está mal, reintentar. */}
            <legend className="form-group__title">2. Lo que se detectó</legend>
            <p className="panel__text">
              Revisa que sea el producto correcto. Si algo está mal, márcalo y vuelve a intentar:
              se descarta esa forma de leer la página y habla la siguiente. Un seguimiento sin
              precio legible se queda ahí pareciendo que funciona y no nota nunca una baja.
            </p>
            <Findings analysis={analysis} wrong={wrong} onToggle={(field) =>
              setWrong((current) =>
                current.includes(field)
                  ? current.filter((name) => name !== field)
                  : [...current, field],
              )
            } />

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
              {retrySources.length > 0 && (
                <span className="form-note">
                  Se descartará{' '}
                  {retrySources.map((name) => SOURCE_LABELS[name]?.label ?? name).join(', ')} y
                  hablará la siguiente estrategia.
                </span>
              )}
            </div>
          </fieldset>
        )}

        {/* Paso 3: los ajustes y el botón de crear. */}
        {confirmed && (
          <fieldset className="form-group">
            <legend className="form-group__title">3. El seguimiento</legend>
            <p className="panel__text">
              Cómo se llama, con quién se agrupa y cuándo avisa. El nombre no se puede cambiar
              después: es como aparece en los resultados y en el log.
            </p>
            <div className="form-grid">
              <Field
                label="Nombre"
                hint={
                  initial
                    ? 'No se puede cambiar: es como aparece en los resultados y en el log.'
                    : 'Como lo verás en los resultados. Sin espacios, y distinto de cualquier búsqueda o grupo.'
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
                label="Grupo"
                hint="Seguimientos con el mismo grupo se muestran juntos en Resultados, y los avisos dicen este nombre. Vacío es una tarjeta sola."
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
                hint="Avisa cuando quede menos que esto. Solo si la tienda publica stock; si no, calla en vez de dispararse en cero."
              >
                <TextInput
                  value={draft.min_stock}
                  onChange={(value) => set('min_stock', value)}
                  placeholder="3"
                />
              </Field>
              <Field
                label="Notificar a"
                hint={
                  users.length
                    ? 'A quién le llega la baja de precio o el stock bajo. Sin nadie marcado se avisa a todos.'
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
          </fieldset>
        )}

        <div className="form-actions">
          <button type="button" className="btn" disabled={saving} onClick={onCancel}>
            Cancelar
          </button>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={saving || !confirmed}
            title={confirmed ? undefined : 'Analiza la página primero'}
          >
            {saving ? 'Guardando…' : initial ? 'Guardar seguimiento' : 'Crear seguimiento'}
          </button>
        </div>
      </form>
    </>
  )
}
