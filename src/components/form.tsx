// Form controls for the search editor.
//
// Two of them exist because the config's own shapes need them: a tag input for
// the many "string or list of string" options, and a phase select for the
// options that take one or two values, where the second applies to every search
// after the first (date_listed, delivery_method, availability, rating).

import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { CONVERTIBLE_CURRENCIES } from '../lib/currencies'
import type { DurationUnit } from '../lib/duration'
import { DURATION_UNITS, joinDuration, splitDuration } from '../lib/duration'
import type { Choice, CityRow } from '../lib/searchConfig'
import { Icon } from './icons'

interface FieldProps {
  label: string
  hint?: ReactNode
  children: ReactNode
  wide?: boolean
  /**
   * The value differs from the one the form opened with: a dot after the label.
   * Only an editor of something that already exists passes it — in a new form
   * everything differs from nothing, and a dot on every field says nothing.
   */
  changed?: boolean
  /** What it was before ("Antes: 500000"), under the field, when changed. */
  changeNote?: ReactNode
  /** How many entries a list holds, after the label: "(12)". */
  count?: number
}

export function Field({ label, hint, children, wide, changed, changeNote, count }: FieldProps) {
  return (
    <div className={`form-field${wide ? ' form-field--wide' : ''}${changed ? ' is-changed' : ''}`}>
      <label className="form-field__label">
        {label}
        {count ? <span className="form-field__count"> ({count})</span> : null}
        {changed && <span className="mark" aria-hidden="true" />}
      </label>
      {children}
      {hint && <p className="form-field__hint">{hint}</p>}
      {changed && changeNote && <p className="form-field__change">{changeNote}</p>}
    </div>
  )
}

/**
 * One subject of a long form: its title and why it exists on the left, its
 * fields on the right. Wraps to one column when the two do not fit.
 *
 * The explanation sits beside the fields and not above them so a form of six
 * subjects can be scanned by its left edge, and so the sentence that says what
 * a block is for is still on screen while its fields are being filled in.
 */
export function FormSection({
  title,
  text,
  children,
}: {
  title: string
  text?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="form-section">
      <div className="form-section__intro">
        <h2 className="form-section__title">{title}</h2>
        {text && <p className="form-section__text">{text}</p>}
      </div>
      <div className="form-section__body">{children}</div>
    </section>
  )
}

/**
 * An on/off switch: the design's 40×24 pill, over a real checkbox.
 *
 * A checkbox and not a `<button role="switch">`: the keyboard, the form reset
 * and a disabled `<fieldset>` around it all work without code.
 */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  /** Its accessible name, since the visible one is usually beside it. */
  label: string
  disabled?: boolean
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      className="switch"
      checked={checked}
      disabled={disabled}
      aria-label={label}
      onChange={(event) => onChange(event.target.checked)}
    />
  )
}

/**
 * Options most people never touch, folded under a link.
 *
 * Opens on its own when something inside is already set: folding away a
 * filter that is in force is how a search ends up finding nothing with nobody
 * able to say why.
 */
export function More({
  summary,
  defaultOpen = false,
  children,
}: {
  summary: ReactNode
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <details
      className="more"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <Icon name="chevron" size={14} />
        {summary}
      </summary>
      <div className="more__body">{children}</div>
    </details>
  )
}

interface TextInputProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  type?: 'text' | 'number'
  /** For a value that identifies the section and so cannot be edited. */
  disabled?: boolean
  /** Differs from the value the form opened with. */
  changed?: boolean
}

export function TextInput({
  value,
  onChange,
  placeholder,
  type = 'text',
  disabled,
  changed,
}: TextInputProps) {
  return (
    <input
      className={`input input--block${changed ? ' is-changed' : ''}`}
      type={type}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

interface DurationInputProps {
  /** The value as the file holds it: "30m", "2h", or a number of seconds. */
  value: string
  onChange: (value: string) => void
  /** An example in the same form ("30m"): its number and unit fill the empty field. */
  placeholder?: string
  /** The unit an empty field starts on when the placeholder does not say one. */
  defaultUnit?: DurationUnit
  /**
   * How the value is written back. `seconds` for the fields the backend only
   * takes as an integer (an AI service's timeout); everything else keeps the
   * unit attached, because the monitor reads a bare "60" in quotes as zero.
   */
  format?: 'suffix' | 'seconds'
  disabled?: boolean
  changed?: boolean
}

/**
 * A length of time: the number in the field, the unit in a selector inside it.
 *
 * The file's own text ("30m") was what the field used to show, which asked the
 * reader to know that "m" is minutes and not months. A value the selector
 * cannot express — something written by hand like "1 hour 30 minutes" — is
 * shown as the plain text it is rather than rounded into something it is not.
 */
export function DurationInput({
  value,
  onChange,
  placeholder,
  defaultUnit = 'm',
  format = 'suffix',
  disabled,
  changed,
}: DurationInputProps) {
  const example = splitDuration(placeholder ?? '', defaultUnit)
  // The unit picked while the field is empty has nowhere to live in the value
  // (an empty value is "use the default"), so it is held here until a number
  // arrives to go with it.
  const [picked, setPicked] = useState<DurationUnit | null>(null)
  const fallback = picked ?? example?.unit ?? defaultUnit
  const parts = splitDuration(value, fallback)

  if (!parts) {
    return (
      <TextInput
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        disabled={disabled}
        changed={changed}
      />
    )
  }

  const unit = parts.amount ? parts.unit : fallback
  return (
    <div className="duration">
      <input
        className={`input input--block duration__amount${changed ? ' is-changed' : ''}`}
        inputMode="numeric"
        value={parts.amount}
        placeholder={example?.amount || undefined}
        disabled={disabled}
        onChange={(event) =>
          onChange(joinDuration({ amount: event.target.value.replace(/\D/g, ''), unit }, format))
        }
      />
      <select
        className="duration__unit"
        aria-label="Unidad de tiempo"
        value={unit}
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.value as DurationUnit
          setPicked(next)
          if (parts.amount) onChange(joinDuration({ amount: parts.amount, unit: next }, format))
        }}
      >
        {DURATION_UNITS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  )
}

interface ComboboxProps {
  value: string
  onChange: (value: string) => void
  /** What to suggest. Suggestions, not choices: anything typed is accepted. */
  options: string[]
  placeholder?: string
}

/**
 * A text field that suggests what already exists but takes anything.
 *
 * A `<select>` would be wrong -- it cannot express "a name nobody has used
 * yet", which is exactly how the first group gets created -- and a real
 * combobox is a dependency plus a keyboard-navigation surface to get right.
 * `<datalist>` is the browser's own answer to this and costs nothing: it
 * filters as you type, it is reachable by keyboard, and the field underneath is
 * a plain input, so typing a new name is not a special case.
 */
export function Combobox({ value, onChange, options, placeholder }: ComboboxProps) {
  const listId = useId()
  return (
    <>
      <input
        className="input input--block"
        type="text"
        value={value}
        placeholder={placeholder}
        list={options.length ? listId : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {options.length > 0 && (
        <datalist id={listId}>
          {options.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
      )}
    </>
  )
}

export function TextArea({
  value,
  onChange,
  placeholder,
  rows = 3,
  changed,
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  rows?: number
  changed?: boolean
}) {
  return (
    <textarea
      className={`input input--block textarea${changed ? ' is-changed' : ''}`}
      rows={rows}
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

export function Select({
  value,
  onChange,
  choices,
  changed,
}: {
  value: string
  onChange: (value: string) => void
  choices: Choice[]
  changed?: boolean
}) {
  return (
    <select
      className={`select select--block${changed ? ' is-changed' : ''}`}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {choices.map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.label}
        </option>
      ))}
    </select>
  )
}

/** Past this many entries the list folds to a few rows, and says how many it hides. */
const MANY_TAGS = 8

/**
 * A list of free-text values, edited as chips.
 *
 * Enter or comma commits the entry; Backspace on an empty box removes the last
 * one. This is the shape most of the config's options take.
 *
 * The box to type in goes first and the chips below it, as in the design: with
 * a dozen search phrases a box that wraps after the chips moves every time one
 * is added, and the place to type ends up below the fold. Past `MANY_TAGS` the
 * list folds to a few rows and a "Mostrar las N" opens it.
 */
export function TagInput({
  values,
  onChange,
  placeholder,
  changed,
  baseline,
}: {
  values: string[]
  onChange: (values: string[]) => void
  placeholder?: string
  /** Differs from the value the form opened with. */
  changed?: boolean
  /** The values the form opened with: the ones not in it are marked as new. */
  baseline?: string[]
}) {
  const [draft, setDraft] = useState('')
  const [expanded, setExpanded] = useState(false)
  const many = values.length > MANY_TAGS

  function commit(raw: string) {
    const entry = raw.trim().replace(/,$/, '').trim()
    if (!entry || values.includes(entry)) {
      setDraft('')
      return
    }
    onChange([...values, entry])
    setDraft('')
  }

  return (
    <div className="tag-field">
      <div className={`tag-input${changed ? ' is-changed' : ''}`}>
        <input
          className="tag-input__entry"
          value={draft}
          placeholder={placeholder}
          onChange={(event) => {
            const text = event.target.value
            if (text.endsWith(',')) commit(text)
            else setDraft(text)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commit(draft)
            } else if (event.key === 'Backspace' && !draft && values.length) {
              onChange(values.slice(0, -1))
            }
          }}
          onBlur={() => commit(draft)}
        />
        {values.length > 0 && (
          <div
            className={`tag-input__list${many && !expanded ? ' is-folded' : ''}`}
            role="list"
            // Folded, the list scrolls: it has to be reachable by keyboard.
            tabIndex={many && !expanded ? 0 : undefined}
          >
            {values.map((value) => (
              <span
                role="listitem"
                className={`tag${baseline && !baseline.includes(value) ? ' tag--new' : ''}`}
                key={value}
              >
                {value}
                <button
                  type="button"
                  className="tag__remove"
                  aria-label={`Quitar ${value}`}
                  onClick={() => onChange(values.filter((entry) => entry !== value))}
                >
                  <Icon name="close" size={13} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
      {many && (
        <button type="button" className="link-btn tag-field__more" onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Mostrar menos' : `Mostrar las ${values.length}`}
        </button>
      )}
    </div>
  )
}

/** Pick any number of fixed choices. */
export function ChipSelect({
  values,
  onChange,
  choices,
  onAdd,
  addLabel,
}: {
  values: string[]
  onChange: (values: string[]) => void
  choices: Choice[]
  /** Crear una opción nueva ahí mismo (abre su modal), en vez de ir a Ajustes. */
  onAdd?: () => void
  addLabel?: string
}) {
  return (
    <div className="chip-select">
      {choices.map((choice) => {
        const active = values.includes(choice.value)
        return (
          <button
            type="button"
            key={choice.value}
            className={`chip-select__option${active ? ' is-active' : ''}`}
            aria-pressed={active}
            onClick={() =>
              onChange(
                active
                  ? values.filter((value) => value !== choice.value)
                  : [...values, choice.value],
              )
            }
          >
            {active && <Icon name="check" size={13} />}
            {choice.label}
          </button>
        )
      })}
      {onAdd && (
        <button type="button" className="chip-select__option chip-select__add" onClick={onAdd}>
          <Icon name="plus" size={13} />
          {addLabel}
        </button>
      )}
    </div>
  )
}

/**
 * An option the monitor reads as one or two values.
 *
 * With two, the first applies to an item's very first search and the second to
 * every search after it — the pattern the scraper uses to cast a wide net once
 * and then only look at what is new.
 */
export function PhaseSelect({
  values,
  onChange,
  choices,
  laterLabel = 'Usar otro valor en las búsquedas siguientes',
}: {
  values: string[]
  onChange: (values: string[]) => void
  choices: Choice[]
  laterLabel?: string
}) {
  const withBlank: Choice[] = choices[0]?.value === '' ? choices : [{ value: '', label: 'Sin definir' }, ...choices]
  const first = values[0] ?? ''
  const hasLater = values.length > 1
  const later = values[1] ?? ''

  return (
    <div className="phase-select">
      <Select
        value={first}
        choices={withBlank}
        onChange={(value) => {
          if (!value) onChange([])
          else onChange(hasLater ? [value, later || value] : [value])
        }}
      />
      {first && (
        <label className="checkbox">
          <input
            type="checkbox"
            checked={hasLater}
            onChange={(event) => onChange(event.target.checked ? [first, first] : [first])}
          />
          <span>{laterLabel}</span>
        </label>
      )}
      {first && hasLater && (
        <Select
          value={later}
          choices={choices.filter((choice) => choice.value !== '')}
          onChange={(value) => onChange([first, value])}
        />
      )}
    </div>
  )
}

/**
 * The cities to search.
 *
 * `search_city`, `city_name`, `radius` and `currency` are parallel arrays in the
 * config and the loader rejects them when the lengths disagree, so they are
 * edited as rows and split back into columns on save.
 */
export function CityRowsEditor({
  rows,
  onChange,
  currencies,
}: {
  rows: CityRow[]
  onChange: (rows: CityRow[]) => void
  currencies: string[]
}) {
  function update(index: number, patch: Partial<CityRow>) {
    onChange(rows.map((row, position) => (position === index ? { ...row, ...patch } : row)))
  }

  return (
    <div className="city-rows">
      {rows.map((row, index) => (
        <div className="city-row" key={index}>
          <input
            className="input"
            value={row.search_city}
            placeholder="id o nombre de ciudad"
            onChange={(event) => update(index, { search_city: event.target.value })}
          />
          <input
            className="input"
            value={row.city_name}
            placeholder="etiqueta (opcional)"
            onChange={(event) => update(index, { city_name: event.target.value })}
          />
          <input
            className="input city-row__radius"
            value={row.radius}
            placeholder="radio"
            inputMode="numeric"
            onChange={(event) => update(index, { radius: event.target.value })}
          />
          <select
            className="select city-row__currency"
            value={row.currency}
            // "Sin especificar" is the default and the safe answer: the price
            // bounds are then sent to the marketplace exactly as written. It is
            // only worth naming one to convert a bound written in another
            // currency — and a currency the converter has no rate for (every
            // Latin American one) is marked, because that conversion silently
            // does not happen.
            onChange={(event) => update(index, { currency: event.target.value })}
          >
            <option value="">sin especificar</option>
            {currencies.map((code) => (
              <option key={code} value={code}>
                {CONVERTIBLE_CURRENCIES.has(code) ? code : `${code} (sin conversión)`}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="icon-btn"
            aria-label="Quitar ciudad"
            onClick={() => onChange(rows.filter((_, position) => position !== index))}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn btn--small"
        onClick={() =>
          onChange([...rows, { search_city: '', city_name: '', radius: '', currency: '' }])
        }
      >
        <Icon name="plus" size={14} />
        Agregar ciudad
      </button>
    </div>
  )
}
