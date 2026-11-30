// The editor for one search.
//
// Six subjects, in the order the questions actually get asked, each with its
// title and its reason on the left and its fields on the right:
//
//   1. Producto — what it is called and what to type into each search box
//   2. Plataformas — where to search, and what each one is asked
//   3. Palabras — what disqualifies a listing once it is found
//   4. Avisos — who hears about it
//   5. Filtro con IA — who judges it
//   6. Programación — only if this search runs on a rhythm of its own
//
// A platform that is on shows its fields right there, under its switch; the
// options few people touch fold under "Más opciones", which opens on its own
// when one of them is already set. Nothing appears in two places.
//
// The schedule is last because it is the one question that usually has no
// answer: the schedule is a setting for the whole system, in Ajustes, and this
// block is an override. The switch off is not an empty schedule but the absence
// of one — turning it off deletes the three keys rather than copying the global
// values, so the search keeps following [monitor] when that changes.
//
// Editing an existing search marks what changed against the draft the form
// opened with (`lib/searchChanges.ts`): a dot on the label, the field's border,
// "Antes: …" under it, and one chip per change in the bar at the bottom. That
// bar sticks to the bottom of the window because the form is long and the
// question "what am I about to write?" is asked at the end of it.

import { useState } from 'react'
import type { MarketplaceInfo, PlatformDraft, PlatformKind } from '../lib/platforms'
import {
  AVAILABILITY,
  CATEGORIES,
  DATE_LISTED,
  DELIVERY_METHODS,
  FB_CONDITIONS,
  ML_CONDITIONS,
  ML_SHIPPING_ORIGINS,
  ML_SITES,
  DEFAULT_FACEBOOK_LANGUAGE,
  SORT_BY,
  emptyPlatformDraft,
  specOf,
  validatePlatformDraft,
} from '../lib/platforms'
import { PATTERN_EXAMPLES, compilePattern, describePattern } from '../lib/pricePatterns'
import { emptySchedule, hasSchedule } from '../lib/schedule'
import type { PricePatternSetDraft } from '../lib/pricePatternSets'
import { duplicatedPatterns, resolvePatterns } from '../lib/pricePatternSets'
import type { RegionDraft } from '../lib/regions'
import type { FieldChange } from '../lib/searchChanges'
import { changeIndex, searchChanges } from '../lib/searchChanges'
import type { Choice, SearchDraft } from '../lib/searchConfig'
import { CURRENCIES, RATINGS, validateDraft } from '../lib/searchConfig'
import type { AiServiceDraft } from '../lib/aiServices'
import type { UserDraft } from '../lib/users'
import { NewAiServiceModal } from './AiServicesPanel'
import { Icon } from './icons'
import { NewPricePatternSetModal } from './PricePatternsPanel'
import { SchedulePicker } from './ScheduleForm'
import { NewUserModal } from './UsersPanel'
import {
  ChipSelect,
  CityRowsEditor,
  Field,
  FormSection,
  More,
  PhaseSelect,
  Select,
  Switch,
  TagInput,
  TextArea,
  TextInput,
} from './form'

const FREE_SHIPPING: Choice[] = [
  { value: '', label: 'Da igual' },
  { value: 'true', label: 'Solo con envío gratis' },
  { value: 'false', label: 'No filtrar por envío' },
]

/** How many change chips the save bar lists before it says "y N más". */
const SHOWN_CHANGES = 6

/** The marks of one field: what `Field` needs and what the input needs. */
interface Mark {
  changed: boolean
  changeNote?: string
}
type MarkOf = (key: string) => Mark

const NO_MARK: MarkOf = () => ({ changed: false })

function markFrom(index: Map<string, FieldChange>): MarkOf {
  return (key) => {
    const change = index.get(key)
    return change ? { changed: true, changeNote: change.note } : { changed: false }
  }
}

/**
 * Las formas que acepta el campo, bajo él.
 *
 * Los ejemplos son la mitad de la ayuda: “un dígito repetido” es abstracto,
 * “9, 99, 999…” se entiende de una.
 *
 * Dos columnas hechas con `span` y una grilla, no con `<table>`: esto se
 * renderiza dentro del `<p>` del hint, donde una tabla es HTML inválido — el
 * navegador cierra el párrafo antes de ella y React avisa que va a romper la
 * hidratación. Un `span` es contenido de frase y puede ir ahí.
 */
function PatternHelp() {
  return (
    <span className="pattern-help">
      {PATTERN_EXAMPLES.map((row) => (
        <span className="pattern-help__row" key={row.pattern}>
          <code>{row.pattern}</code>
          <span>{row.meaning}</span>
        </span>
      ))}
    </span>
  )
}

/**
 * Lo que excluye de verdad lo que hay escrito ahora mismo.
 *
 * No es adorno: `4>` y `4*>` se escriben casi igual y excluyen cosas muy
 * distintas — uno solo 456789, el otro también el 4 pelado, que es un precio
 * que alguien podría haber escrito en serio. Sin este renglón el error se
 * descubre semanas después, cuando falte una publicación que nadie buscó.
 */
function PatternReadback({ patterns }: { patterns: string[] }) {
  if (!patterns.length) return null
  return (
    <ul className="pattern-readback">
      {patterns.map((pattern) => {
        const compiled = compilePattern(pattern)
        const bad = typeof compiled === 'string'
        return (
          <li key={pattern} className={bad ? 'pattern-readback__bad' : undefined}>
            <code>{pattern}</code> {bad ? '✗' : '→'} {describePattern(pattern)}
          </li>
        )
      })}
    </ul>
  )
}

interface PlatformFieldsProps {
  kind: PlatformKind
  draft: PlatformDraft
  onChange: (draft: PlatformDraft) => void
  /** The regions the user has saved, which is all of them: none are built in. */
  regions: RegionDraft[]
  /** Las listas de patrones de precios guardadas, para poder elegirlas. */
  pricePatternSets: PricePatternSetDraft[]
  /** Marks keyed by the platform's own field name (`max_price`). */
  mark: MarkOf
  /** What the form opened with, to mark new chips; null in a new search. */
  baseline: PlatformDraft | null
  /** Abre el modal de una lista nueva, que al crearse queda marcada aquí. */
  onNewPatternSet: () => void
}

/**
 * The options of one platform — only the ones it really has.
 *
 * The price is here rather than above because it is not the same question on
 * both: Facebook takes it as a filter on its own search, and Mercado Libre
 * writes it into the URL in the currency of the country being searched.
 */
function PlatformFields({
  kind,
  draft,
  onChange,
  regions,
  pricePatternSets,
  mark,
  baseline,
  onNewPatternSet,
}: PlatformFieldsProps) {
  const spec = specOf(kind)

  function set<K extends keyof PlatformDraft>(key: K, value: PlatformDraft[K]) {
    onChange({ ...draft, [key]: value })
  }

  // Las listas guardadas, más cualquier nombre que esta búsqueda ya lleve y que
  // no corresponda a ninguna — una lista renombrada o borrada fuera de este
  // formulario. Mostrarlo es el punto: el monitor no carga una búsqueda que
  // nombra una lista que no está, así que tiene que verse en vez de
  // desaparecer sin ruido al guardar. Igual que con las regiones.
  const savedNames = new Set(pricePatternSets.map((set) => set.name))
  const savedChoices: Choice[] = [
    ...pricePatternSets.map((set) => ({
      value: set.name,
      label: set.description ? `${set.name} — ${set.description}` : set.name,
    })),
    ...draft.excluded_price_pattern_sets
      .filter((name) => !savedNames.has(name))
      .map((name) => ({ value: name, label: `${name} — ya no existe` })),
  ]
  const fromSets = resolvePatterns(pricePatternSets, draft.excluded_price_pattern_sets)
  const duplicated = duplicatedPatterns(
    pricePatternSets,
    draft.excluded_price_pattern_sets,
    draft.excluded_price_patterns,
  )

  // Saved regions, plus any name this search already carries that no longer
  // matches one — a region renamed or deleted outside this form. Showing it is
  // the point: the monitor will not load a search that names a region that is
  // not there, so it has to be visible rather than silently dropped on save.
  const saved = new Set(regions.map((region) => region.name))
  const regionChoices: Choice[] = [
    ...regions.map((region) => ({
      value: region.name,
      label: region.full_name ? `${region.name} — ${region.full_name}` : region.name,
    })),
    ...draft.search_region
      .filter((name) => !saved.has(name))
      .map((name) => ({ value: name, label: `${name} — ya no existe` })),
  ]

  const text = (key: keyof PlatformDraft & string) => mark(key).changed

  // Los patrones sueltos van plegados con las demás opciones raras: lo que se
  // reutiliza (las listas guardadas) es lo que casi todos eligen, y una
  // expresión escrita a mano por plataforma es la excepción.
  const loosePatterns = (
    <Field
      label="Patrones sueltos"
      wide
      count={draft.excluded_price_patterns.length}
      hint={<PatternHelp />}
      {...mark('excluded_price_patterns')}
    >
      <TagInput
        values={draft.excluded_price_patterns}
        onChange={(values) => set('excluded_price_patterns', values)}
        placeholder="Escribe y presiona Enter"
        changed={text('excluded_price_patterns')}
        baseline={baseline?.excluded_price_patterns}
      />
      <PatternReadback patterns={draft.excluded_price_patterns} />
    </Field>
  )

  return (
    <div className="platform-config">
      <div className="form-grid form-grid--short">
        <Field label="Precio mínimo" hint="Lo que está debajo se descarta." {...mark('min_price')}>
          <TextInput
            value={draft.min_price}
            onChange={(value) => set('min_price', value)}
            placeholder="200000"
            changed={text('min_price')}
          />
        </Field>
        <Field label="Precio máximo" {...mark('max_price')}>
          <TextInput
            value={draft.max_price}
            onChange={(value) => set('max_price', value)}
            placeholder="600000"
            changed={text('max_price')}
          />
        </Field>
        <Field
          label="Precio objetivo"
          hint="Te dice cuánto falta para llegar."
          {...mark('target_price')}
        >
          <TextInput
            value={draft.target_price}
            onChange={(value) => set('target_price', value)}
            placeholder="350000"
            changed={text('target_price')}
          />
        </Field>
      </div>

      {kind === 'facebook' && (
        <>
          {/* Las dos listas de chips van a lo ancho: en media columna sus
              opciones se partían en varias filas con espacio vacío al lado. */}
          <div className="form-grid">
            <Field label="Ubicación" wide {...mark('search_region')}>
              <ChipSelect
                values={draft.search_region}
                onChange={(values) => set('search_region', values)}
                choices={regionChoices}
              />
            </Field>
            <Field
              label="Ciudades"
              wide
              hint="O ciudades sueltas."
              {...mark('cities')}
            >
              <CityRowsEditor
                rows={draft.cities}
                onChange={(rows) => set('cities', rows)}
                currencies={CURRENCIES}
              />
            </Field>
            <Field label="Estado del producto" wide hint="Vacío es cualquiera." {...mark('condition')}>
              <ChipSelect
                values={draft.condition}
                onChange={(values) => set('condition', values)}
                choices={FB_CONDITIONS}
              />
            </Field>
            <Field
              label="Publicadas hace"
              {...mark('date_listed')}
            >
              <PhaseSelect
                values={draft.date_listed}
                onChange={(values) => set('date_listed', values)}
                choices={DATE_LISTED}
              />
            </Field>
          </div>
        </>
      )}

      {kind === 'mercadolibre' && (
        <div className="form-grid">
          {/* A lo ancho y primero, por lo mismo que en Facebook; los tres
              campos cortos quedan juntos en la fila de abajo. */}
          <Field
            label="Estado del producto"
            wide
            {...mark('condition')}
          >
            <ChipSelect
              values={draft.condition}
              onChange={(values) => set('condition', values)}
              choices={ML_CONDITIONS}
            />
          </Field>
          <Field
            label="Sitio"
            {...mark('site')}
          >
            <Select
              value={draft.site}
              onChange={(value) => set('site', value)}
              choices={[{ value: '', label: 'Chile' }, ...ML_SITES]}
              changed={text('site')}
            />
          </Field>
          <Field label="Envío gratis" {...mark('free_shipping')}>
            <Select
              value={draft.free_shipping}
              onChange={(value) => set('free_shipping', value)}
              choices={FREE_SHIPPING}
              changed={text('free_shipping')}
            />
          </Field>
          <Field
            label="Páginas de resultados"
            {...mark('max_pages')}
          >
            <TextInput
              value={draft.max_pages}
              onChange={(value) => set('max_pages', value)}
              placeholder="1"
              changed={text('max_pages')}
            />
          </Field>
        </div>
      )}

      {(kind === 'lider' || kind === 'sodimac') && (
        <>
          <div className="form-grid">
            <Field
              label="Solo lo que se puede comprar ahora"
              {...mark('in_stock_only')}
            >
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={draft.in_stock_only}
                  onChange={(event) => set('in_stock_only', event.target.checked)}
                />
                <span>Saltar lo que está sin stock</span>
              </label>
            </Field>
            {spec.keys.includes('max_pages_retail') && (
              <Field
                label="Páginas de resultados"
                {...mark('max_pages_retail')}
              >
                <TextInput
                  value={draft.max_pages_retail}
                  onChange={(value) => set('max_pages_retail', value)}
                  placeholder="todas"
                  changed={text('max_pages_retail')}
                />
              </Field>
            )}
          </div>
        </>
      )}

      <Field
        label="Patrones de precios excluidos"
        wide
        hint="Listas guardadas en Ajustes. Se aplican antes que los precios de arriba."
        {...mark('excluded_price_pattern_sets')}
      >
        <ChipSelect
          values={draft.excluded_price_pattern_sets}
          onChange={(values) => set('excluded_price_pattern_sets', values)}
          choices={savedChoices}
          onAdd={onNewPatternSet}
          addLabel="Nueva lista"
        />
        {fromSets.length > 0 && (
          <>
            <p className="field__note">Aportan estos patrones:</p>
            <PatternReadback patterns={fromSets} />
          </>
        )}
        {duplicated.length > 0 && (
          // Guardar no falla —el monitor deduplica al resolver— y por eso hay
          // que decirlo acá: la copia se queda escrita en el archivo, y el día
          // que alguien saque el patrón de la lista compartida esta búsqueda
          // va a seguir excluyéndolo sin que nada lo explique. Va bajo las
          // listas y no bajo los patrones sueltos porque esos pueden estar
          // plegados, y un aviso plegado no avisa.
          <p className="field__note field__note--warn">
            {duplicated.map((pattern) => `“${pattern}”`).join(', ')}{' '}
            {duplicated.length === 1 ? 'ya viene' : 'ya vienen'} de una lista guardada. Puedes
            quitarlo de los patrones sueltos: el filtro no cambia.
          </p>
        )}
      </Field>

      {kind === 'facebook' && (
        <More
          summary="Más opciones de Facebook"
          defaultOpen={
            draft.seller_locations.length > 0 ||
            Boolean(draft.category || draft.sort_by || draft.language) ||
            draft.delivery_method.length > 0 ||
            draft.availability.length > 0 ||
            draft.excluded_price_patterns.length > 0
          }
        >
          <div className="form-grid">
            <Field
              label="Ubicación del vendedor"
              {...mark('seller_locations')}
            >
              <TagInput
                values={draft.seller_locations}
                onChange={(values) => set('seller_locations', values)}
                placeholder="Escribe y presiona Enter"
                changed={text('seller_locations')}
                baseline={baseline?.seller_locations}
              />
            </Field>
            <Field label="Categoría" hint="Id de categoría. Vacío es todas." {...mark('category')}>
              <Select
                value={draft.category}
                onChange={(value) => set('category', value)}
                choices={CATEGORIES}
                changed={text('category')}
              />
            </Field>
            <Field label="Orden de los resultados" {...mark('sort_by')}>
              <Select
                value={draft.sort_by}
                onChange={(value) => set('sort_by', value)}
                choices={SORT_BY}
                changed={text('sort_by')}
              />
            </Field>
            <Field label="Forma de entrega" {...mark('delivery_method')}>
              <PhaseSelect
                values={draft.delivery_method}
                onChange={(values) => set('delivery_method', values)}
                choices={DELIVERY_METHODS}
              />
            </Field>
            <Field label="Disponibilidad" {...mark('availability')}>
              <PhaseSelect
                values={draft.availability}
                onChange={(values) => set('availability', values)}
                choices={AVAILABILITY}
              />
            </Field>
            <Field
              label="Idioma de Facebook"
              {...mark('language')}
            >
              <TextInput
                value={draft.language}
                onChange={(value) => set('language', value)}
                placeholder={DEFAULT_FACEBOOK_LANGUAGE}
                changed={text('language')}
              />
            </Field>
            {loosePatterns}
          </div>
        </More>
      )}

      {kind === 'mercadolibre' && (
        <More
          summary="Más opciones de Mercado Libre"
          defaultOpen={Boolean(draft.shipping_origin) || draft.excluded_price_patterns.length > 0}
        >
          <div className="form-grid">
            <Field
              label="Origen del envío"
              {...mark('shipping_origin')}
            >
              <Select
                value={draft.shipping_origin}
                onChange={(value) => set('shipping_origin', value)}
                choices={ML_SHIPPING_ORIGINS}
                changed={text('shipping_origin')}
              />
            </Field>
            {loosePatterns}
          </div>
        </More>
      )}

      {(kind === 'lider' || kind === 'sodimac') && (
        <More
          summary={`Más opciones de ${spec.label}`}
          defaultOpen={draft.excluded_price_patterns.length > 0}
        >
          <div className="form-grid">{loosePatterns}</div>
        </More>
      )}
    </div>
  )
}

/**
 * A score from 1 to 5 as the design's segmented control, keeping what
 * `PhaseSelect` can say: no minimum at all, or a second value for every
 * search after the first.
 */
function ScorePicker({
  values,
  onChange,
}: {
  values: string[]
  onChange: (values: string[]) => void
}) {
  const first = values[0] ?? ''
  const hasLater = values.length > 1
  const later = values[1] ?? ''

  function row(current: string, pick: (value: string) => void, label: string, blank: boolean) {
    return (
      <div className="segmented" role="radiogroup" aria-label={label}>
        {blank && (
          <button
            type="button"
            role="radio"
            aria-checked={current === ''}
            className={`segmented__item${current === '' ? ' is-on' : ''}`}
            onClick={() => pick('')}
          >
            Sin mínimo
          </button>
        )}
        {RATINGS.map((choice) => (
          <button
            type="button"
            role="radio"
            key={choice.value}
            aria-checked={current === choice.value}
            aria-label={choice.label}
            className={`segmented__item${current === choice.value ? ' is-on' : ''}`}
            onClick={() => pick(choice.value)}
          >
            {choice.value}
          </button>
        ))}
      </div>
    )
  }

  return (
    <div className="phase-select">
      {row(
        first,
        (value) => {
          if (!value) onChange([])
          else onChange(hasLater ? [value, later || value] : [value])
        },
        'Puntaje mínimo',
        true,
      )}
      {first && (
        <label className="checkbox">
          <input
            type="checkbox"
            checked={hasLater}
            onChange={(event) => onChange(event.target.checked ? [first, first] : [first])}
          />
          <span>Usar otro valor en las búsquedas siguientes</span>
        </label>
      )}
      {first &&
        hasLater &&
        row(later, (value) => onChange([first, value]), 'Puntaje mínimo en las siguientes', false)}
    </div>
  )
}

interface SearchFormProps {
  initial: SearchDraft
  /** Every configured marketplace: one row each. */
  marketplaces: MarketplaceInfo[]
  /** Names from `[user.*]`, the only valid targets for `notify`. */
  users: string[]
  /** Names from `[ai.*]`. */
  ais: string[]
  /** The regions the user has saved, which is all of them: none are built in. */
  regions: RegionDraft[]
  /** Las listas de patrones de precios guardadas, para poder elegirlas. */
  pricePatternSets: PricePatternSetDraft[]
  /** The global schedule in words, to name what this search inherits. */
  globalSchedule: string
  saving: boolean
  /** The server's rejection message, when the last save was refused. */
  error: string | null
  onSubmit: (draft: SearchDraft) => void
  onCancel: () => void
  /** Names of `[notification.*]` sections, for the new-user modal. */
  notifications: string[]
  /**
   * Crear un usuario, un servicio de IA o una lista de patrones sin salir del
   * formulario: cada uno abre el mismo modal de Ajustes y guarda en el acto, y
   * lo creado queda marcado en esta búsqueda. Devuelven el rechazo, o null.
   */
  onCreateUser: (draft: UserDraft) => Promise<string | null>
  onCreateAiService: (draft: AiServiceDraft) => Promise<string | null>
  onCreatePricePatternSet: (draft: PricePatternSetDraft) => Promise<string | null>
}

export function SearchForm({
  initial,
  marketplaces,
  users,
  ais,
  regions,
  pricePatternSets,
  globalSchedule,
  saving,
  error,
  onSubmit,
  onCancel,
  notifications,
  onCreateUser,
  onCreateAiService,
  onCreatePricePatternSet,
}: SearchFormProps) {
  const [draft, setDraft] = useState<SearchDraft>(initial)
  // Qué modal de creación está abierto; el de patrones recuerda para qué
  // plataforma se abrió, que es donde la lista nueva queda marcada.
  const [creating, setCreating] = useState<
    null | { kind: 'user' } | { kind: 'ai' } | { kind: 'patterns'; marketplace: string }
  >(null)
  const [localError, setLocalError] = useState<string | null>(null)
  // Whether the schedule switch is on. Kept apart from the draft because "on,
  // nothing written yet" is a real state of the form — the moment between
  // flipping the switch and typing the interval — and the draft cannot hold
  // it: an empty schedule *is* the inherited one.
  const [ownSchedule, setOwnSchedule] = useState(hasSchedule(initial.schedule))
  // Bumped to remount the fields whose half-typed text lives in their own
  // state (a tag being typed, "18:0" in the times), so "Descartar" and turning
  // the schedule off really leave nothing behind.
  const [resetKey, setResetKey] = useState(0)
  const [scheduleKey, setScheduleKey] = useState(0)

  // In a new search everything differs from nothing: marks only make sense
  // against something that was already in the file.
  const editing = Boolean(initial.name)
  const labels = Object.fromEntries(
    marketplaces.map((marketplace) => [marketplace.name, specOf(marketplace.kind).label]),
  )
  const changes = editing ? searchChanges(initial, draft, labels) : []
  const mark = editing ? markFrom(changeIndex(changes)) : NO_MARK

  function set<K extends keyof SearchDraft>(key: K, value: SearchDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  function setPlatform(marketplaceName: string, value: PlatformDraft) {
    setDraft((current) => ({
      ...current,
      platforms: { ...current.platforms, [marketplaceName]: value },
    }))
  }

  function toggleSchedule(on: boolean) {
    setOwnSchedule(on)
    if (!on) {
      // Off deletes the keys, never copies the global values: a copy would
      // stop following [monitor] while looking exactly like a search that does.
      set('schedule', emptySchedule())
      setScheduleKey((key) => key + 1)
    }
  }

  function discard() {
    setDraft(initial)
    setOwnSchedule(hasSchedule(initial.schedule))
    setLocalError(null)
    setResetKey((key) => key + 1)
  }

  function submit() {
    const platformProblem = marketplaces
      .map((marketplace) => {
        const platform = draft.platforms[marketplace.name]
        return platform ? validatePlatformDraft(platform, marketplace.kind, CURRENCIES) : null
      })
      .find(Boolean)
    // The switch on with nothing written would save no schedule at all — the
    // search would quietly keep following the global one while the form said
    // it had its own.
    const scheduleProblem =
      ownSchedule && !hasSchedule(draft.schedule)
        ? 'Falta completar 1 campo en Programación.'
        : null
    const problem = validateDraft(draft) || platformProblem || scheduleProblem || null
    setLocalError(problem)
    if (!problem) onSubmit(draft)
  }

  const words = (
    key:
      | 'keywords'
      | 'antikeywords'
      | 'keywords_title'
      | 'antikeywords_title'
      | 'keywords_description'
      | 'antikeywords_description'
      | 'exclude_sellers',
    label: string,
    hint?: string,
    placeholder = 'Agregar palabra',
  ) => (
    <Field label={label} hint={hint} count={draft[key].length} {...mark(key)}>
      <TagInput
        values={draft[key]}
        onChange={(values) => set(key, values)}
        placeholder={placeholder}
        changed={mark(key).changed}
        baseline={editing ? initial[key] : undefined}
      />
    </Field>
  )

  const problem = localError ?? error
  const hiddenChanges = changes.length - SHOWN_CHANGES

  // Lo recién creado queda marcado en la búsqueda, sin duplicarlo si ya estaba.
  const withName = (list: string[], name: string) => (list.includes(name) ? list : [...list, name])

  const creator =
    creating?.kind === 'user' ? (
      <NewUserModal
        taken={users}
        notifications={notifications}
        onSave={onCreateUser}
        onCreated={(name) => setDraft((current) => ({ ...current, notify: withName(current.notify, name) }))}
        onClose={() => setCreating(null)}
      />
    ) : creating?.kind === 'ai' ? (
      <NewAiServiceModal
        taken={ais}
        onSave={onCreateAiService}
        onCreated={(name) => setDraft((current) => ({ ...current, ai: withName(current.ai, name) }))}
        onClose={() => setCreating(null)}
      />
    ) : creating?.kind === 'patterns' ? (
      <NewPricePatternSetModal
        onSave={onCreatePricePatternSet}
        onCreated={(name) => {
          const target = creating.marketplace
          setDraft((current) => {
            const platform = current.platforms[target]
            if (!platform) return current
            return {
              ...current,
              platforms: {
                ...current.platforms,
                [target]: {
                  ...platform,
                  excluded_price_pattern_sets: withName(platform.excluded_price_pattern_sets, name),
                },
              },
            }
          })
        }}
        onClose={() => setCreating(null)}
      />
    ) : null

  return (
    <>
    <form
      className="form search-form"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <div className="form-sections" key={resetKey}>
        <FormSection
          title="Producto"
          text="Qué se busca. El nombre agrupa los resultados."
        >
          <div className="panel form-section__panel">
            <div className="form-grid">
              <Field
                label="Nombre"
                {...mark('name')}
              >
                <TextInput
                  value={draft.name}
                  onChange={(value) => set('name', value)}
                  placeholder="PlayStation 5 Slim"
                  changed={mark('name').changed}
                />
              </Field>
              <Field
                label="Frases de búsqueda"
                wide
                count={draft.search_phrases.length}
                hint="Cada frase es una búsqueda aparte en cada plataforma."
                {...mark('search_phrases')}
              >
                <TagInput
                  values={draft.search_phrases}
                  onChange={(values) => set('search_phrases', values)}
                  placeholder="Escribe y presiona Enter"
                  changed={mark('search_phrases').changed}
                  baseline={editing ? initial.search_phrases : undefined}
                />
              </Field>
            </div>
          </div>
        </FormSection>

        <FormSection
          title="Plataformas"
          text="Dónde busca y con qué filtros. Los marketplaces vienen encendidos; las tiendas, solo si las activas."
        >
          <div className="platform-list">
            {marketplaces.map((marketplace) => {
              const spec = specOf(marketplace.kind)
              const platform = draft.platforms[marketplace.name] ?? emptyPlatformDraft(false)
              const prefix = `platforms.${marketplace.name}.`
              const enabledMark = mark(`${prefix}enabled`)
              return (
                <div
                  className={`panel platform-box${platform.enabled ? ' is-on' : ''}`}
                  key={marketplace.name}
                >
                  <div className="platform-box__head">
                    <label className="platform-box__switch">
                      <Switch
                        checked={platform.enabled}
                        label={`Buscar en ${spec.label}`}
                        onChange={(enabled) =>
                          setPlatform(marketplace.name, { ...platform, enabled })
                        }
                      />
                      <span className="platform-box__name">
                        {spec.label}
                        {enabledMark.changed && <span className="mark" aria-hidden="true" />}
                      </span>
                    </label>
                    <span className="platform-box__fact">
                      {platform.enabled ? null : 'Apagada: no busca aquí'}
                      {enabledMark.changed && (
                        <span className="form-field__change"> · {enabledMark.changeNote}</span>
                      )}
                    </span>
                  </div>
                  {platform.enabled && (
                    <div className="platform-box__body">
                      <PlatformFields
                        kind={marketplace.kind}
                        draft={platform}
                        onChange={(value) => setPlatform(marketplace.name, value)}
                        regions={regions}
                        pricePatternSets={pricePatternSets}
                        mark={(key) => mark(`${prefix}${key}`)}
                        baseline={editing ? (initial.platforms[marketplace.name] ?? null) : null}
                        onNewPatternSet={() =>
                          setCreating({ kind: 'patterns', marketplace: marketplace.name })
                        }
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </FormSection>

        <FormSection
          title="Palabras"
          text="Filtran los resultados después de buscar. Las de solo título se resuelven sin abrir la ficha, así que son las más rápidas."
        >
          <div className="panel form-section__panel">
            <div className="form-grid">
              {words(
                'keywords',
                'Tiene que mencionar',
                'En título o descripción. Acepta AND, OR y NOT.',
              )}
              {words(
                'antikeywords',
                'Descartar si menciona',
                'En título o descripción.',
              )}
              {words(
                'keywords_title',
                'Tiene que mencionar en el título',
              )}
              {words(
                'antikeywords_title',
                'Descartar si el título menciona',
              )}
            </div>
            <More
              summary="Reglas solo para la descripción y vendedores excluidos"
              defaultOpen={
                draft.keywords_description.length > 0 ||
                draft.antikeywords_description.length > 0 ||
                draft.exclude_sellers.length > 0
              }
            >
              <div className="form-grid">
                {words(
                  'keywords_description',
                  'Tiene que mencionar en la descripción',
                )}
                {words(
                  'antikeywords_description',
                  'Descartar si la descripción menciona',
                )}
                {words(
                  'exclude_sellers',
                  'Vendedores excluidos',
                  undefined,
                  'Nombre del vendedor',
                )}
              </div>
            </More>
          </div>
        </FormSection>

        <FormSection
          title="Avisos"
          text="A quién le llegan los avisos de esta búsqueda. Qué se avisa se decide en Ajustes, para todas."
        >
          <div className="panel form-section__panel">
            <Field
              label="Notificar a"
              hint={users.length ? 'Usuarios definidos en Ajustes.' : 'Todavía no hay a quién avisar.'}
              {...mark('notify')}
            >
              <ChipSelect
                values={draft.notify}
                onChange={(values) => set('notify', values)}
                choices={users.map((user) => ({ value: user, label: user }))}
                onAdd={() => setCreating({ kind: 'user' })}
                addLabel="Nuevo usuario"
              />
            </Field>
          </div>
        </FormSection>

        <FormSection
          title="Filtro con IA"
          text="Opcional. La IA lee cada publicación nueva, le da una nota y descarta las que no llegan al mínimo."
        >
          <div className="panel form-section__panel">
            <Field
              label="Servicios de IA"
              hint={
                ais.length
                  ? undefined
                  : 'Sin servicios de IA las publicaciones se guardan y notifican sin evaluar.'
              }
              {...mark('ai')}
            >
              <ChipSelect
                values={draft.ai}
                onChange={(values) => set('ai', values)}
                choices={ais.map((ai) => ({ value: ai, label: ai }))}
                onAdd={() => setCreating({ kind: 'ai' })}
                addLabel="Nuevo servicio"
              />
            </Field>
            <Field
              label="Nota mínima para quedarse"
              hint="De 1 a 5. Con 3, se quedan las aceptables o mejores."
              {...mark('rating')}
            >
              <ScorePicker values={draft.rating} onChange={(values) => set('rating', values)} />
            </Field>
            <Field
              label="Qué buscas, en tus palabras"
              hint="La IA compara cada publicación con esto."
              {...mark('description')}
            >
              <TextArea
                value={draft.description}
                onChange={(value) => set('description', value)}
                placeholder="Una PS5 con lector de discos, en buen estado, con al menos un control."
                changed={mark('description').changed}
              />
            </Field>
            <More
              summary="Criterio, instrucciones y escala"
              defaultOpen={Boolean(
                draft.prompt.trim() || draft.extra_prompt.trim() || draft.rating_prompt.trim(),
              )}
            >
              <div className="form-grid">
                <Field
                  label="Criterio de evaluación"
                  {...mark('prompt')}
                >
                  <TextArea
                    value={draft.prompt}
                    onChange={(value) => set('prompt', value)}
                    placeholder="Prioriza consolas con lector de discos y control incluido."
                    changed={mark('prompt').changed}
                  />
                </Field>
                <Field
                  label="Instrucciones adicionales"
                  {...mark('extra_prompt')}
                >
                  <TextArea
                    value={draft.extra_prompt}
                    onChange={(value) => set('extra_prompt', value)}
                    placeholder="Desconfía de publicaciones sin fotos propias."
                    changed={mark('extra_prompt').changed}
                  />
                </Field>
                <Field
                  label="Escala de puntuación"
                  wide
                  hint="Mantén el formato final “Rating <1-5>: <resumen>”."
                  {...mark('rating_prompt')}
                >
                  <TextArea
                    value={draft.rating_prompt}
                    onChange={(value) => set('rating_prompt', value)}
                    changed={mark('rating_prompt').changed}
                  />
                </Field>
              </div>
            </More>
          </div>
        </FormSection>

        <FormSection
          title="Programación"
          text="Cuándo corre esta búsqueda. Si no le das una propia, sigue la general de Ajustes."
        >
          <div className="panel form-section__panel">
            <div className="opt">
              <Switch
                checked={ownSchedule}
                onChange={toggleSchedule}
                label="Usar una programación propia"
              />
              <div className="opt__text">
                <span className="opt__title">
                  Usar una programación propia
                  {mark('schedule').changed && <span className="mark" aria-hidden="true" />}
                </span>
                <span className="form-field__hint">
                  {ownSchedule
                    ? 'Deja de seguir la general por completo, aunque después la cambies.'
                    : `Apagado: sigue la general de Ajustes, ahora ${globalSchedule}.`}
                </span>
                {mark('schedule').changed && (
                  <span className="form-field__change">{mark('schedule').changeNote}</span>
                )}
              </div>
            </div>
            <fieldset className="schedule-fields" disabled={!ownSchedule}>
              <SchedulePicker
                key={scheduleKey}
                draft={draft.schedule}
                onChange={(schedule) => set('schedule', schedule)}
                intervalLabel="Cada"
                maxIntervalLabel="Como máximo cada"
                timesHint="Horas fijas, separadas por coma. Vacío es todo el día."
                placeholders={['20m', '60m', '08:00, 20:00']}
              />
            </fieldset>
          </div>
        </FormSection>
      </div>

      <div
        className="savebar"
        role="region"
        aria-label={editing ? 'Cambios sin guardar' : 'Crear búsqueda'}
      >
        <div className="savebar__text">
          {problem && (
            <div className="form-error savebar__error" role="alert">
              {problem}
            </div>
          )}
          {!editing ? (
            <span className="savebar__lead">
              Se guarda en config.toml y corre en la próxima ronda.
            </span>
          ) : changes.length === 0 ? (
            <span className="savebar__lead">Sin cambios sin guardar.</span>
          ) : (
            <>
              <strong className="savebar__count">
                {changes.length === 1
                  ? '1 cambio sin guardar'
                  : `${changes.length} cambios sin guardar`}
              </strong>
              <ul className="savebar__changes">
                {changes.slice(0, SHOWN_CHANGES).map((change) => (
                  <li key={change.key} className="chip">
                    {change.summary}
                  </li>
                ))}
                {hiddenChanges > 0 && (
                  <li className="chip chip--muted">
                    {hiddenChanges === 1 ? 'y 1 más' : `y ${hiddenChanges} más`}
                  </li>
                )}
              </ul>
            </>
          )}
        </div>
        <div className="savebar__actions">
          <button type="button" className="btn" onClick={onCancel} disabled={saving}>
            Cancelar
          </button>
          {editing && changes.length > 0 && (
            <button type="button" className="btn" onClick={discard} disabled={saving}>
              Descartar
            </button>
          )}
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? (
              'Guardando…'
            ) : editing ? (
              'Guardar cambios'
            ) : (
              <>
                <Icon name="plus" size={16} />
                Crear búsqueda
              </>
            )}
          </button>
        </div>
      </div>
    </form>
    {/* Fuera del <form>: el modal trae el suyo, y un formulario dentro de otro
        es HTML inválido — su botón enviaría la búsqueda. */}
    {creator}
    </>
  )
}
