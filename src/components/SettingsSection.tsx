// The pieces every Settings section is built from.
//
// Each section reads left to right: on the left what the setting is and why it
// exists (and the button that adds one, for the lists), on the right the panel
// that does it. They live in one file so that the regions, the pattern lists,
// the users and the AI services — four panels written by four components — end
// up looking like one screen instead of four similar ones.

import type { ReactNode } from 'react'
import { Icon } from './icons'

interface SettingsSectionProps {
  title: string
  description?: ReactNode
  /** Goes under the description: the "Nuevo …" button of a list. */
  action?: ReactNode
  children: ReactNode
}

export function SettingsSection({ title, description, action, children }: SettingsSectionProps) {
  return (
    <section className="set-sec">
      <div className="set-sec__lede">
        <h2 className="set-sec__title">{title}</h2>
        {description && <p className="set-sec__text">{description}</p>}
        {action}
      </div>
      <div className="set-sec__body">{children}</div>
    </section>
  )
}

/** A save that came back refused, in the server's own words. */
export function ErrorAlert({ error }: { error: string | null }) {
  if (!error) return null
  return (
    <div className="form-error" role="alert">
      {error}
    </div>
  )
}

/** The "Nuevo …" button that sits under a list's description. */
export function AddButton({
  label,
  disabled,
  onClick,
}: {
  label: string
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="btn btn--small set-sec__add"
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name="plus" size={16} />
      {label}
    </button>
  )
}

interface EntityRowProps {
  name: string
  summary?: ReactNode
  /** How many searches use it, when that can be known. */
  usage?: string
  /** Dims the usage: "Ninguna" and "Desactivado" are absences, not counts. */
  usageMuted?: boolean
  disabled?: boolean
  onOpen: () => void
  onDelete: () => void
}

/**
 * One saved thing in a list: the whole row opens its editor, and the bin
 * beside it deletes. Two buttons and not one: a row that is a button cannot
 * hold another button, and a delete hidden inside the editor is a delete
 * nobody finds.
 */
export function EntityRow({
  name,
  summary,
  usage,
  usageMuted,
  disabled,
  onOpen,
  onDelete,
}: EntityRowProps) {
  return (
    <li className="set-row">
      <button
        type="button"
        className="set-row__open"
        disabled={disabled}
        onClick={onOpen}
        aria-label={`Editar ${name}`}
      >
        <span className="set-row__text">
          <span className="set-row__name">{name}</span>
          {summary && <span className="set-row__summary">{summary}</span>}
        </span>
        {usage && (
          <span className={`set-row__usage${usageMuted ? ' is-muted' : ''}`}>{usage}</span>
        )}
        <Icon name="chevron" size={16} className="set-row__chevron" />
      </button>
      <button
        type="button"
        className="icon-btn icon-btn--danger set-row__delete"
        aria-label={`Eliminar ${name}`}
        title="Eliminar"
        disabled={disabled}
        onClick={onDelete}
      >
        <Icon name="trash" size={16} />
      </button>
    </li>
  )
}


interface SwitchOptionProps {
  label: string
  hint?: ReactNode
  checked: boolean
  disabled?: boolean
  /** What it was before ("Antes: apagado"), when it differs from the file. */
  changeNote?: string
  onChange: (on: boolean) => void
}

/** An on/off setting with what it does underneath. A real checkbox, drawn as a switch. */
export function SwitchOption({
  label,
  hint,
  checked,
  disabled,
  changeNote,
  onChange,
}: SwitchOptionProps) {
  return (
    <label className="set-opt">
      <input
        type="checkbox"
        role="switch"
        className="set-switch"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="set-opt__text">
        <span className="set-opt__label">
          {label}
          {changeNote && <span className="mark" aria-hidden="true" />}
        </span>
        {hint && <span className="set-opt__hint">{hint}</span>}
        {changeNote && <span className="form-field__change">{changeNote}</span>}
      </span>
    </label>
  )
}

interface SegmentedProps<T> {
  label: string
  value: T
  choices: readonly (readonly [T, string])[]
  disabled?: boolean
  onChange: (value: T) => void
}

/** Excluding answers to one question, as a pill row (radiogroup semantics). */
export function Segmented<T>({ label, value, choices, disabled, onChange }: SegmentedProps<T>) {
  return (
    <div className="segmented set-seg" role="radiogroup" aria-label={label}>
      {choices.map(([choice, text]) => (
        <button
          type="button"
          key={String(choice)}
          role="radio"
          aria-checked={choice === value}
          className={`segmented__item${choice === value ? ' is-on' : ''}`}
          disabled={disabled}
          onClick={() => choice !== value && onChange(choice)}
        >
          {text}
        </button>
      ))}
    </div>
  )
}
