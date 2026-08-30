// The editor for one search.
//
// Four blocks, in the order the questions actually get asked:
//
//   1. the product — what to look for, and what disqualifies a listing
//   2. notifications and AI — who hears about it, and who judges it
//   3. the platforms — which ones to search, and what each one is asked
//   4. the schedule — only if this search runs on a rhythm of its own
//
// The first two are the same wherever the search runs, so they are asked once.
// The third is a row per platform: a switch and a "Configurar" that opens only
// the options that platform actually has. Nothing appears in two places.
//
// The fourth is last because it is the one question that usually has no answer:
// the schedule is a setting for the whole system, in Ajustes, and this block is
// an override. Every checkbox off — how it starts and how it stays — is not an
// empty schedule but the absence of one, and the block says so by naming the
// global schedule it is inheriting instead.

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
  platformSummary,
  specOf,
  validatePlatformDraft,
} from '../lib/platforms'
import { PATTERN_EXAMPLES, compilePattern, describePattern } from '../lib/pricePatterns'
import { hasSchedule } from '../lib/schedule'
import type { PricePatternSetDraft } from '../lib/pricePatternSets'
import { duplicatedPatterns, resolvePatterns } from '../lib/pricePatternSets'
import type { RegionDraft } from '../lib/regions'
import type { Choice, SearchDraft } from '../lib/searchConfig'
import { CURRENCIES, RATINGS, validateDraft } from '../lib/searchConfig'
import { SchedulePicker } from './ScheduleForm'
import {
  ChipSelect,
  CityRowsEditor,
  Field,
  PhaseSelect,
  Select,
  TagInput,
  TextArea,
  TextInput,
} from './form'

const FREE_SHIPPING: Choice[] = [
  { value: '', label: 'Sin definir' },
  { value: 'true', label: 'Solo con envío gratis' },
  { value: 'false', label: 'No filtrar por envío' },
]

interface PlatformFieldsProps {
  kind: PlatformKind
  draft: PlatformDraft
  onChange: (draft: PlatformDraft) => void
  /** The regions the user has saved, which is all of them: none are built in. */
  regions: RegionDraft[]
  /** Las listas de patrones de precios guardadas, para poder elegirlas. */
  pricePatternSets: PricePatternSetDraft[]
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
}: PlatformFieldsProps) {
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

  return (
    <div className="platform-config">
      <div className="form-grid">
        <Field
          label="Precio mínimo"
          hint="Número entero sin puntos ni símbolos. Se envía como filtro de la búsqueda."
        >
          <TextInput
            value={draft.min_price}
            onChange={(value) => set('min_price', value)}
            placeholder="200000"
          />
        </Field>
        <Field
          label="Precio máximo"
          hint={
            <>
              También acepta “monto MONEDA” (por ejemplo <code>500 USD</code>) y el monitor lo
              convierte a la moneda de la ciudad. La conversión sale de las tasas del BCE, que no
              publica ninguna para CLP, ARS, COP, PEN ni UYU: en Chile, el número a secas.
            </>
          }
        >
          <TextInput
            value={draft.max_price}
            onChange={(value) => set('max_price', value)}
            placeholder="600000"
          />
        </Field>
        <Field
          label="Precio objetivo"
          wide
          hint={
            <>
              Lo que esperas pagar <em>en esta plataforma</em>. No filtra nada ni se le envía al
              marketplace: en los resultados, el grupo muestra cuánto se aleja de él la publicación
              válida más barata de aquí. Va por plataforma porque el mismo producto no vale lo
              mismo en cada una. Déjalo en blanco y no se muestra.
            </>
          }
        >
          <TextInput
            value={draft.target_price}
            onChange={(value) => set('target_price', value)}
            placeholder="350000"
          />
        </Field>
        <Field
          label="Listas de patrones guardadas"
          wide
          hint={
            <>
              Las que definiste en <strong>Ajustes → Patrones de precios guardados</strong>. Se
              eligen por nombre y se pueden usar varias: el monitor las resuelve a sus patrones
              antes de buscar. Editar una lista cambia todas las búsquedas que la usan — que es
              para lo que están. {savedChoices.length === 0 && 'Todavía no hay ninguna guardada.'}
            </>
          }
        >
          <ChipSelect
            values={draft.excluded_price_pattern_sets}
            onChange={(values) => set('excluded_price_pattern_sets', values)}
            choices={savedChoices}
          />
          {fromSets.length > 0 && (
            <>
              <p className="field__note">Aportan estos patrones:</p>
              <PatternReadback patterns={fromSets} />
            </>
          )}
        </Field>
        <Field
          label="Patrones de precios excluidos"
          wide
          hint={
            <>
              Números que nadie escribió como precio: el <code>999999</code> de quien tenía que
              poner algo para publicar, el <code>0</code> de un aviso, el <code>1</code> que
              significa “escríbeme”. Se descartan <em>antes</em> del mínimo, el máximo y el
              objetivo, porque un precio basura no es una publicación barata ni una cara — es una
              cuyo precio no se sabe. Va por plataforma porque el ruido lo es. Se suman a los de
              las listas de arriba; esto es para lo que solo le pasa a esta búsqueda.
              <PatternHelp />
            </>
          }
        >
          <TagInput
            values={draft.excluded_price_patterns}
            onChange={(values) => set('excluded_price_patterns', values)}
            placeholder="9*, 0, gratis…"
          />
          <PatternReadback patterns={draft.excluded_price_patterns} />
          {duplicated.length > 0 && (
            // Guardar no falla —el monitor deduplica al resolver— y por eso hay
            // que decirlo acá: la copia se queda escrita en el archivo, y el día
            // que alguien saque el patrón de la lista compartida esta búsqueda
            // va a seguir excluyéndolo sin que nada lo explique.
            <p className="field__note field__note--warn">
              {duplicated.map((pattern) => `“${pattern}”`).join(', ')}{' '}
              {duplicated.length === 1 ? 'ya viene' : 'ya vienen'} de una lista guardada. Puedes
              quitarlo de acá: el filtro no cambia.
            </p>
          )}
        </Field>
      </div>

      {kind === 'facebook' && (
        <>
          <h4 className="platform-config__title">Ubicación</h4>
          <div className="form-grid">
            <Field
              label="Ciudades"
              wide
              hint={
                <>
                  El id o nombre de ciudad sale de la URL de Marketplace:{' '}
                  <code>facebook.com/marketplace/<b>106647439372422</b>/search?…</code>. El radio se
                  envía tal cual y Facebook lo interpreta en km o millas según el país de la cuenta.
                </>
              }
            >
              <CityRowsEditor
                rows={draft.cities}
                onChange={(rows) => set('cities', rows)}
                currencies={CURRENCIES}
              />
            </Field>
            <Field
              label="Regiones guardadas"
              wide
              hint={
                regionChoices.length === 0 ? (
                  <>
                    Todavía no hay ninguna. Una región es un conjunto de ciudades con nombre:
                    la defines una vez en <strong>Ajustes → Regiones guardadas</strong> y después
                    la eliges aquí, en vez de repetir el id de la ciudad en cada búsqueda.
                  </>
                ) : (
                  <>
                    Reemplazan a las ciudades de arriba: si eliges una región, el monitor busca en
                    sus ciudades. Se definen en <strong>Ajustes → Regiones guardadas</strong>.
                  </>
                )
              }
            >
              <ChipSelect
                values={draft.search_region}
                onChange={(values) => set('search_region', values)}
                choices={regionChoices}
              />
            </Field>
            <Field
              label="Ubicación del vendedor"
              wide
              hint="Filtro posterior sobre el texto de ubicación de la publicación: se descarta si no contiene ninguno de estos textos."
            >
              <TagInput
                values={draft.seller_locations}
                onChange={(values) => set('seller_locations', values)}
                placeholder="viña del mar, quilpué…"
              />
            </Field>
          </div>

          <h4 className="platform-config__title">Filtros de Facebook</h4>
          <div className="form-grid">
            <Field label="Estado del producto" wide>
              <ChipSelect
                values={draft.condition}
                onChange={(values) => set('condition', values)}
                choices={FB_CONDITIONS}
              />
            </Field>
            <Field label="Categoría">
              <Select
                value={draft.category}
                onChange={(value) => set('category', value)}
                choices={CATEGORIES}
              />
            </Field>
            <Field label="Orden de los resultados">
              <Select
                value={draft.sort_by}
                onChange={(value) => set('sort_by', value)}
                choices={SORT_BY}
              />
            </Field>
            <Field
              label="Publicadas hace"
              hint="Con dos valores, el primero se usa en la primera búsqueda (barrido amplio) y el segundo en las siguientes."
            >
              <PhaseSelect
                values={draft.date_listed}
                onChange={(values) => set('date_listed', values)}
                choices={DATE_LISTED}
              />
            </Field>
            <Field label="Forma de entrega">
              <PhaseSelect
                values={draft.delivery_method}
                onChange={(values) => set('delivery_method', values)}
                choices={DELIVERY_METHODS}
              />
            </Field>
            <Field label="Disponibilidad">
              <PhaseSelect
                values={draft.availability}
                onChange={(values) => set('availability', values)}
                choices={AVAILABILITY}
              />
            </Field>
            <Field
              label="Idioma de Facebook"
              wide
              hint={
                <>
                  Facebook sirve Marketplace en el idioma de la cuenta, y el monitor lee la página
                  por sus etiquetas: si no coinciden, la publicación se lee a medias (sin vendedor,
                  sin estado) y la búsqueda no encuentra nada útil. Tiene que ser el idioma en que
                  ves tú Facebook al buscar en esta ciudad. Es de esta búsqueda, no del sistema:
                  otra búsqueda puede usar otro. Por defecto{' '}
                  <code>{DEFAULT_FACEBOOK_LANGUAGE}</code>.
                </>
              }
            >
              <TextInput
                value={draft.language}
                onChange={(value) => set('language', value)}
                placeholder={DEFAULT_FACEBOOK_LANGUAGE}
              />
            </Field>
          </div>
        </>
      )}

      {kind === 'mercadolibre' && (
        <>
          <h4 className="platform-config__title">Filtros de Mercado Libre</h4>
          <div className="form-grid">
            <Field
              label="Sitio"
              hint="El país cuyo Mercado Libre se busca. Define también la moneda del filtro de precio."
            >
              <Select
                value={draft.site}
                onChange={(value) => set('site', value)}
                choices={[{ value: '', label: 'MLC — Chile (por defecto)' }, ...ML_SITES]}
              />
            </Field>
            <Field
              label="Estado del producto"
              wide
              hint="Con uno solo, se pide a Mercado Libre en la búsqueda; con varios, el filtro se aplica sobre los resultados, porque su URL admite una condición a la vez."
            >
              <ChipSelect
                values={draft.condition}
                onChange={(values) => set('condition', values)}
                choices={ML_CONDITIONS}
              />
            </Field>
            <Field label="Envío gratis">
              <Select
                value={draft.free_shipping}
                onChange={(value) => set('free_shipping', value)}
                choices={FREE_SHIPPING}
              />
            </Field>
            <Field
              label="Origen del envío"
              hint="Mercado Libre no filtra por ciudad ni radio: sus resultados son de todo el país y esto es lo más parecido a una ubicación."
            >
              <Select
                value={draft.shipping_origin}
                onChange={(value) => set('shipping_origin', value)}
                choices={ML_SHIPPING_ORIGINS}
              />
            </Field>
            <Field
              label="Páginas de resultados"
              hint="50 publicaciones por página. Por defecto se lee una."
            >
              <TextInput
                value={draft.max_pages}
                onChange={(value) => set('max_pages', value)}
                placeholder="1"
              />
            </Field>
          </div>
        </>
      )}

      {(kind === 'lider' || kind === 'sodimac') && (
        <>
          <h4 className="platform-config__title">Filtros de {specOf(kind).label}</h4>
          <p className="form-note">
            Es una <strong>tienda</strong>, no un marketplace: el catálogo entero, productos
            nuevos, sin ubicación ni vendedor que filtrar. A cambio publica{' '}
            <strong>stock</strong> y disponibilidad, que ninguna otra plataforma tiene — el
            número que muestra {specOf(kind).label} es {specOf(kind).stock}.
          </p>
          <div className="form-grid">
            <Field
              label="Solo lo que se puede comprar ahora"
              wide
              hint={
                <>
                  Descarta lo que la tienda declara sin stock. Apagado por defecto y a
                  propósito: una publicación que la tienda <em>no etiquetó</em> no es lo mismo
                  que una etiquetada sin stock, así que solo se descarta con un “no” explícito
                  — de lo contrario esto vaciaría los resultados de una tienda que publica la
                  disponibilidad únicamente en la ficha del producto.
                </>
              }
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
            {specOf(kind).keys.includes('max_pages_retail') && (
              <Field
                label="Páginas de resultados"
                hint="Vacío recorre el catálogo hasta que la tienda no dé más. Un número lo corta ahí. Unos 45 productos por página."
              >
                <TextInput
                  value={draft.max_pages_retail}
                  onChange={(value) => set('max_pages_retail', value)}
                  placeholder="todas"
                />
              </Field>
            )}
          </div>
          {kind === 'sodimac' && (
            <p className="form-note">
              Sodimac pagina en el navegador, no en el servidor: la página trae unos 56
              productos y pedir la siguiente devuelve la misma. Por eso no hay campo de
              páginas — una frase más específica ve más que un segundo pedido.
            </p>
          )}
        </>
      )}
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
  /** Take the user to where recipients and AI services are managed. */
  onOpenSettings: () => void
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
  onOpenSettings,
}: SearchFormProps) {
  const [draft, setDraft] = useState<SearchDraft>(initial)
  const [localError, setLocalError] = useState<string | null>(null)
  const [openPlatform, setOpenPlatform] = useState<string | null>(null)
  // Open when the search already has times, held here so unchecking the box
  // and checking it again does not lose what was typed in between.
  const [showTimes, setShowTimes] = useState(initial.schedule.start_at.length > 0)

  function set<K extends keyof SearchDraft>(key: K, value: SearchDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  function setPlatform(marketplaceName: string, value: PlatformDraft) {
    setDraft((current) => ({
      ...current,
      platforms: { ...current.platforms, [marketplaceName]: value },
    }))
  }

  /** Unchecking the times box drops them: an unread list is not a schedule. */
  function scheduled(): SearchDraft {
    return {
      ...draft,
      schedule: { ...draft.schedule, start_at: showTimes ? draft.schedule.start_at : [] },
    }
  }

  function submit() {
    const platformProblem = marketplaces
      .map((marketplace) => {
        const platform = draft.platforms[marketplace.name]
        return platform ? validatePlatformDraft(platform, marketplace.kind, CURRENCIES) : null
      })
      .find(Boolean)
    const next = scheduled()
    const problem = validateDraft(next) || platformProblem || null
    setLocalError(problem)
    if (!problem) onSubmit(next)
  }

  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      {(localError || error) && (
        <div className="form-error" role="alert">
          {localError ?? error}
        </div>
      )}

      <fieldset className="form-group">
        <legend className="form-group__title">Información del producto</legend>
        <div className="form-grid">
          <Field
            label="Nombre"
            hint="Identifica la búsqueda y es el nombre del grupo en los resultados. Cambiarlo separa los resultados nuevos de los ya guardados."
          >
            <TextInput
              value={draft.name}
              onChange={(value) => set('name', value)}
              placeholder="playstation 5"
            />
          </Field>
          <Field
            label="Frases de búsqueda"
            hint="Lo que se escribe en el buscador de cada plataforma. Cada frase se busca por separado."
          >
            <TagInput
              values={draft.search_phrases}
              onChange={(values) => set('search_phrases', values)}
              placeholder="playstation 5, ps5…"
            />
          </Field>
          <Field
            label="Palabras obligatorias"
            hint={
              <>
                Se descarta la publicación si <strong>ni el título ni la descripción</strong>{' '}
                contienen alguna de estas. Acepta expresiones con AND, OR y NOT.
              </>
            }
          >
            <TagInput
              values={draft.keywords}
              onChange={(values) => set('keywords', values)}
              placeholder="consola, sellada…"
            />
          </Field>
          <Field
            label="Palabras excluidas"
            hint={
              <>
                Descarta la publicación si alguna aparece{' '}
                <strong>en el título o en la descripción</strong>. Ojo con las palabras comunes:
                “mando” también descarta una consola cuya descripción diga “incluye 2 mandos”. Las
                descartadas no se borran —quedan en el grupo, marcadas y fuera de los precios— así
                que puedes revisar si el filtro se pasó de amplio.
              </>
            }
          >
            <TagInput
              values={draft.antikeywords}
              onChange={(values) => set('antikeywords', values)}
              placeholder="repuesto, no funciona…"
            />
          </Field>
          <Field
            label="Palabras obligatorias en el título"
            hint={
              <>
                Igual que la de arriba, pero mirando <strong>solo el título</strong>. Sirve cuando
                la palabra tiene que ser parte de lo que se vende y no una mención de paso: “PS5”
                en el título es la consola, en la descripción puede ser un juego que dice “para
                PS5”. En las tiendas además <strong>ahorra abrir la publicación</strong>: el
                título viene en la grilla de resultados, así que una búsqueda cuyas reglas son
                todas de título recorre el catálogo entero sin abrir una sola ficha.
              </>
            }
          >
            <TagInput
              values={draft.keywords_title}
              onChange={(values) => set('keywords_title', values)}
              placeholder="ps5, consola…"
            />
          </Field>
          <Field
            label="Palabras excluidas en el título"
            hint={
              <>
                Descarta la publicación si alguna aparece <strong>en el título</strong>. Es la que
                resuelve el caso de “no busco fundas”: toda publicación de una consola menciona
                una funda en algún rincón de la descripción, y la palabra excluida general las
                descartaría todas. También se resuelve desde la grilla, sin abrir nada.
              </>
            }
          >
            <TagInput
              values={draft.antikeywords_title}
              onChange={(values) => set('antikeywords_title', values)}
              placeholder="funda, carcasa…"
            />
          </Field>
          <Field
            label="Palabras obligatorias en la descripción"
            hint={
              <>
                Mirando <strong>solo la descripción</strong>. Para lo que no cabe en un título:
                “tiene que decir sellado”, “tiene que mencionar la boleta”. Obliga a abrir la
                publicación, porque la descripción no está en los resultados — y hasta que se
                abre, la regla queda <em>sin responder</em> en vez de darse por cumplida o por
                incumplida.
              </>
            }
          >
            <TagInput
              values={draft.keywords_description}
              onChange={(values) => set('keywords_description', values)}
              placeholder="sellado, con boleta…"
            />
          </Field>
          <Field
            label="Palabras excluidas en la descripción"
            hint={
              <>
                Descarta la publicación si alguna aparece <strong>en la descripción</strong>.
                También obliga a abrirla.
              </>
            }
          >
            <TagInput
              values={draft.antikeywords_description}
              onChange={(values) => set('antikeywords_description', values)}
              placeholder="para repuesto, no enciende…"
            />
          </Field>
          <Field
            label="Vendedores excluidos"
            wide
            hint="Se descarta cualquier publicación cuyo vendedor contenga uno de estos nombres. Es un filtro de los resultados, igual que las palabras excluidas, y se aplica en todas las plataformas: no tiene relación con la IA."
          >
            <TagInput
              values={draft.exclude_sellers}
              onChange={(values) => set('exclude_sellers', values)}
              placeholder="nombre del vendedor…"
            />
          </Field>
          <Field
            label="Descripción para la IA"
            hint="Qué estás buscando exactamente, en tus palabras. Solo se usa si la búsqueda tiene un servicio de IA."
            wide
          >
            <TextArea
              value={draft.description}
              onChange={(value) => set('description', value)}
              placeholder="Una PS5 con lector de discos, en buen estado, con al menos un control."
            />
          </Field>
        </div>
      </fieldset>

      <fieldset className="form-group">
        <legend className="form-group__title">Notificaciones e IA</legend>
        <div className="form-grid">
          <Field
            label="Notificar a"
            wide
            hint={
              users.length ? (
                'Puedes elegir varios. Se administran en Ajustes → Usuarios.'
              ) : (
                <>
                  Todavía no hay a quién avisar.{' '}
                  <button type="button" className="link-btn" onClick={onOpenSettings}>
                    Crear un usuario
                  </button>
                </>
              )
            }
          >
            <ChipSelect
              values={draft.notify}
              onChange={(values) => set('notify', values)}
              choices={users.map((user) => ({ value: user, label: user }))}
            />
          </Field>
          <Field
            label="Servicios de IA"
            wide
            hint={
              ais.length ? (
                'La IA lee cada publicación y le pone nota de 1 a 5. Se administran en Ajustes → Servicios de IA.'
              ) : (
                <>
                  Sin servicios de IA las publicaciones se guardan y notifican sin evaluar.{' '}
                  <button type="button" className="link-btn" onClick={onOpenSettings}>
                    Configurar uno
                  </button>
                </>
              )
            }
          >
            <ChipSelect
              values={draft.ai}
              onChange={(values) => set('ai', values)}
              choices={ais.map((ai) => ({ value: ai, label: ai }))}
            />
          </Field>
          <Field
            label="Puntaje mínimo de la IA"
            hint="Solo se notifica si la IA le pone al menos este puntaje. Sin servicios de IA no tiene efecto."
          >
            <PhaseSelect
              values={draft.rating}
              onChange={(values) => set('rating', values)}
              choices={RATINGS}
            />
          </Field>
        </div>

        <details className="form-advanced">
          <summary>Instrucciones para la IA</summary>
          <p className="form-note">
            El monitor arma el prompt solo: describe el producto, el precio y la publicación
            encontrada, agrega el criterio de evaluación y termina pidiendo una nota de 1 a 5. Cada
            campo de abajo interviene en una parte distinta de ese texto; en blanco, se usa el del
            monitor.
          </p>
          <div className="form-grid">
            <Field
              label="Criterio de evaluación"
              wide
              hint="Reemplaza la frase que le dice a la IA qué mirar. Por defecto: evaluar qué tan bien calza con lo buscado, revisando descripción, precio de referencia, año, estado y credibilidad del vendedor."
            >
              <TextArea
                value={draft.prompt}
                onChange={(value) => set('prompt', value)}
                placeholder="Prioriza consolas con lector de discos y control incluido."
              />
            </Field>
            <Field
              label="Instrucciones adicionales"
              wide
              hint="Se agrega después del criterio, sin reemplazar nada. Es el lugar para una advertencia o un detalle puntual."
            >
              <TextArea
                value={draft.extra_prompt}
                onChange={(value) => set('extra_prompt', value)}
                placeholder="Desconfía de publicaciones sin fotos propias."
              />
            </Field>
            <Field
              label="Escala de puntuación"
              wide
              hint="Reemplaza la explicación de qué significa cada nota del 1 al 5. Si la cambias, mantén el formato final “Rating <1-5>: <resumen>”, que es lo que el monitor lee para saber la nota."
            >
              <TextArea
                value={draft.rating_prompt}
                onChange={(value) => set('rating_prompt', value)}
              />
            </Field>
          </div>
        </details>
      </fieldset>

      <fieldset className="form-group">
        <legend className="form-group__title">Plataformas</legend>
        <p className="form-note">
          Dónde buscar este producto. Están todas las que el monitor sabe buscar: elige en cuáles
          corre esta búsqueda. Cada una solo pregunta lo que ella misma entiende.
        </p>

        <div className="platform-list">
          {marketplaces.map((marketplace) => {
            const spec = specOf(marketplace.kind)
            const platform = draft.platforms[marketplace.name] ?? emptyPlatformDraft(false)
            const open = openPlatform === marketplace.name
            const summary = platformSummary(platform, marketplace.kind)
            return (
              <div
                className={`platform-item${platform.enabled ? ' is-on' : ''}`}
                key={marketplace.name}
              >
                <div className="platform-item__head">
                  <label className="checkbox platform-item__switch">
                    <input
                      type="checkbox"
                      checked={platform.enabled}
                      onChange={(event) =>
                        setPlatform(marketplace.name, {
                          ...platform,
                          enabled: event.target.checked,
                        })
                      }
                    />
                    <span className="platform-item__name">{spec.label}</span>
                  </label>
                  <span className="platform-item__fact">
                    {platform.enabled ? summary || spec.scope : 'No se busca aquí'}
                  </span>
                  <button
                    type="button"
                    className="btn btn--small"
                    disabled={!platform.enabled}
                    aria-expanded={open}
                    onClick={() => setOpenPlatform(open ? null : marketplace.name)}
                  >
                    {open ? 'Listo' : 'Configurar'}
                  </button>
                </div>
                {open && platform.enabled && (
                  <PlatformFields
                    kind={marketplace.kind}
                    draft={platform}
                    onChange={(value) => setPlatform(marketplace.name, value)}
                    regions={regions}
                    pricePatternSets={pricePatternSets}
                  />
                )}
              </div>
            )
          })}
        </div>
      </fieldset>


      <fieldset className="form-group">
        <legend className="form-group__title">Programación de esta búsqueda</legend>
        <p className="form-note">
          Normalmente no hace falta tocar nada: esta búsqueda corre con la programación general
          (<strong>{globalSchedule}</strong>), la misma que todas. Enciende algo aquí solo si
          quieres que esta corra a otro ritmo — entonces se usa <em>únicamente</em> lo de abajo y
          la general deja de aplicarle. Apagarlo todo la devuelve a la general, sin copiarle
          ningún valor.
        </p>

        <SchedulePicker
          draft={draft.schedule}
          onChange={(schedule) => set('schedule', schedule)}
          showTimes={showTimes}
          onShowTimes={setShowTimes}
          fixedHint="Busca este producto cada tanto tiempo, siempre el mismo."
          randomHint="Antes de cada búsqueda se sortea un tiempo entre el mínimo y el máximo, así el ritmo no es siempre el mismo."
          timesHint="Busca además a horas exactas del día. Se puede combinar con cualquiera de los dos intervalos, o usarse solo."
        />

        <p className="form-note">
          {hasSchedule({ ...draft.schedule, start_at: showTimes ? draft.schedule.start_at : [] })
            ? 'Esta búsqueda tiene programación propia: ignora la general.'
            : `Sin programación propia: usa la general (${globalSchedule}).`}
        </p>
      </fieldset>

      <div className="form-actions">
        <button type="button" className="btn" onClick={onCancel} disabled={saving}>
          Cancelar
        </button>
        <button type="submit" className="btn btn--primary" disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </form>
  )
}
