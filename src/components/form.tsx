// Form controls for the search editor.
//
// Two of them exist because the config's own shapes need them: a tag input for
// the many "string or list of string" options, and a phase select for the
// options that take one or two values, where the second applies to every search
// after the first (date_listed, delivery_method, availability, rating).

import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { CONVERTIBLE_CURRENCIES } from '../lib/currencies'
import type { Choice, CityRow } from '../lib/searchConfig'

interface FieldProps {
  label: string
  hint?: ReactNode
  children: ReactNode
  wide?: boolean
}

export function Field({ label, hint, children, wide }: FieldProps) {
  return (
    <div className={`form-field${wide ? ' form-field--wide' : ''}`}>
      <label className="form-field__label">{label}</label>
      {children}
      {hint && <p className="form-field__hint">{hint}</p>}
    </div>
  )
}

interface TextInputProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  type?: 'text' | 'number'
  /** For a value that identifies the section and so cannot be edited. */
  disabled?: boolean
}

export function TextInput({
  value,
  onChange,
  placeholder,
  type = 'text',
  disabled,
}: TextInputProps) {
  return (
    <input
      className="input input--block"
      type={type}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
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
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  rows?: number
}) {
  return (
    <textarea
      className="input input--block textarea"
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
}: {
  value: string
  onChange: (value: string) => void
  choices: Choice[]
}) {
  return (
    <select
      className="select select--block"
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

/**
 * A list of free-text values, edited as chips.
 *
 * Enter or comma commits the entry; Backspace on an empty box removes the last
 * one. This is the shape most of the config's options take.
 */
export function TagInput({
  values,
  onChange,
  placeholder,
}: {
  values: string[]
  onChange: (values: string[]) => void
  placeholder?: string
}) {
  const [draft, setDraft] = useState('')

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
    <div className="tag-input">
      {values.map((value) => (
        <span className="tag" key={value}>
          {value}
          <button
            type="button"
            className="tag__remove"
            aria-label={`Quitar ${value}`}
            onClick={() => onChange(values.filter((entry) => entry !== value))}
          >
            ×
          </button>
        </span>
      ))}
      <input
        className="tag-input__entry"
        value={draft}
        placeholder={values.length ? '' : placeholder}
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
    </div>
  )
}

/** Pick any number of fixed choices. */
export function ChipSelect({
  values,
  onChange,
  choices,
}: {
  values: string[]
  onChange: (values: string[]) => void
  choices: Choice[]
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
            {choice.label}
          </button>
        )
      })}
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
            ×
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
        Agregar ciudad
      </button>
    </div>
  )
}
