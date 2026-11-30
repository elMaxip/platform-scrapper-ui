// Patrones de precios guardados: la misma lista, escrita una vez.
//
// Los precios basura no son de una búsqueda, son del mercado: la fila de nueves
// que alguien tecleó para pasar un campo obligatorio, el 123456 de quien caminó
// por el teclado, el 0 que significa que la publicación es en realidad un aviso.
// Las mismas tres o cuatro reglas se quieren en todas las búsquedas, y
// reescribirlas en cada una es cómo terminan desviándose: una excluye `9*` y la
// de al lado excluye `99999`.
//
// Es el mismo trato que reciben las regiones guardadas, y por las mismas
// razones: renombrar es seguro —el nombre nuevo se arrastra a las búsquedas que
// la usaban— y eliminar se rechaza mientras alguna la nombre, porque el monitor
// no carga una configuración que apunte a una lista que no está.

import { useState } from 'react'
import type { PricePatternSetDraft } from '../lib/pricePatternSets'
import {
  emptyPricePatternSet,
  pricePatternSetSummary,
  validatePricePatternSet,
} from '../lib/pricePatternSets'
import { PATTERN_EXAMPLES, compilePattern, describePattern } from '../lib/pricePatterns'
import { ConfirmDialog } from './ConfirmDialog'
import { Modal } from './Modal'
import { Field, TextInput } from './form'
import { Icon } from './icons'
import { AddButton, EntityRow, ErrorAlert, SettingsSection } from './SettingsSection'
import { usageLabel } from '../lib/settingsLabels'

interface PricePatternsPanelProps {
  sets: PricePatternSetDraft[]
  saving: boolean
  /** Qué búsquedas usan una lista, para poder decirlo antes de eliminarla. */
  usageOf: (name: string) => string[]
  onSave: (draft: PricePatternSetDraft, originalName: string | null) => Promise<string | null>
  onDelete: (name: string) => Promise<string | null>
}

/**
 * La lista, un patrón por fila con lo que excluye al lado.
 *
 * Filas y no etiquetas sueltas: lo que importa de un patrón no es cómo se
 * escribe sino qué precios tira, y eso necesita su propia columna para leerse.
 * Un patrón malo se queda en la lista marcado, con el motivo, en vez de
 * rechazarse al teclearlo: borrar lo que alguien escribió no le enseña qué
 * estaba mal.
 */
function PatternRows({
  patterns,
  onChange,
}: {
  patterns: string[]
  onChange: (patterns: string[]) => void
}) {
  const [entry, setEntry] = useState('')

  function add() {
    const pattern = entry.trim()
    setEntry('')
    if (pattern && !patterns.includes(pattern)) onChange([...patterns, pattern])
  }

  return (
    <div className="set-patterns">
      {patterns.map((pattern) => {
        const bad = typeof compilePattern(pattern) === 'string'
        return (
          <div className={`set-patterns__row${bad ? ' is-bad' : ''}`} key={pattern}>
            <code className="set-patterns__source">{pattern}</code>
            <span className="set-patterns__meaning">
              {bad ? describePattern(pattern) : `Excluye ${describePattern(pattern)}`}
            </span>
            <button
              type="button"
              className="icon-btn set-patterns__remove"
              aria-label={`Quitar ${pattern}`}
              title="Quitar"
              onClick={() => onChange(patterns.filter((other) => other !== pattern))}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        )
      })}
      <div className="set-patterns__add">
        <input
          className="input input--block"
          value={entry}
          placeholder="Agregar patrón, por ejemplo 9* o gratis — Enter para sumarlo"
          aria-label="Agregar patrón"
          onChange={(event) => setEntry(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              // Enter suma el patrón; no envía el formulario a medio escribir.
              event.preventDefault()
              add()
            }
          }}
          // Lo tecleado y no confirmado también cuenta: perderlo al hacer
          // clic en Guardar sería guardar una lista distinta de la que se ve.
          onBlur={add}
        />
      </div>
    </div>
  )
}

/** The editor, in a modal — the same one the regions use, for the same reason. */
function PricePatternSetForm({
  initial,
  saving,
  failure = null,
  onSubmit,
  onCancel,
}: {
  initial: PricePatternSetDraft
  saving: boolean
  /** El rechazo del guardado, cuando el modal lo muestra él mismo. */
  failure?: string | null
  onSubmit: (draft: PricePatternSetDraft) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<PricePatternSetDraft>(initial)
  const [error, setError] = useState<string | null>(null)
  const isNew = initial.name === ''

  function submit() {
    const problem = validatePricePatternSet(draft)
    setError(problem)
    if (!problem) onSubmit(draft)
  }

  return (
    <Modal
      title={isNew ? 'Nueva lista de patrones' : `Editar lista “${initial.name}”`}
      subtitle="Precios que no son precios, con nombre. Se aplican antes que el mínimo, el máximo y el objetivo."
      busy={saving}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn" disabled={saving} onClick={onCancel}>
            Cancelar
          </button>
          <button
            type="submit"
            form="price-pattern-set-form"
            className="btn btn--primary"
            disabled={saving}
          >
            {saving ? 'Guardando…' : isNew ? 'Crear lista' : 'Guardar lista'}
          </button>
        </>
      }
    >
      {(error ?? failure) && (
        <div className="form-error" role="alert">
          {error ?? failure}
        </div>
      )}
      <form
        id="price-pattern-set-form"
        className="form form--flush"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <div className="form-grid">
          <Field
            label="Nombre"
            hint="Las búsquedas la eligen por nombre."
          >
            <TextInput
              value={draft.name}
              onChange={(value) => setDraft({ ...draft, name: value })}
              placeholder="basura"
            />
          </Field>
          <Field label="Descripción (opcional)" hint="Solo para que la reconozcas.">
            <TextInput
              value={draft.description}
              onChange={(value) => setDraft({ ...draft, description: value })}
              placeholder="Rellenos típicos de formulario"
            />
          </Field>
          <Field
            label={`Patrones (${draft.patterns.length})`}
            wide
          >
            <PatternRows
              patterns={draft.patterns}
              onChange={(values) => setDraft({ ...draft, patterns: values })}
            />
          </Field>
        </div>

        <details className="form-advanced set-syntax">
          <summary>Cómo se escribe un patrón</summary>
          <dl className="set-syntax__grid">
            {PATTERN_EXAMPLES.map((example) => (
              <div className="set-syntax__row" key={example.pattern}>
                <dt>
                  <code>{example.pattern}</code>
                </dt>
                <dd>{example.meaning}</dd>
              </div>
            ))}
          </dl>
        </details>
      </form>
    </Modal>
  )
}

/**
 * Crear una lista desde el formulario de una búsqueda, sin pasar por Ajustes.
 * El rechazo se muestra dentro del modal: no hay panel detrás que lo diga.
 */
export function NewPricePatternSetModal({
  onSave,
  onCreated,
  onClose,
}: {
  onSave: (draft: PricePatternSetDraft) => Promise<string | null>
  onCreated: (name: string) => void
  onClose: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [initial] = useState(emptyPricePatternSet)
  return (
    <PricePatternSetForm
      initial={initial}
      saving={saving}
      failure={failure}
      onCancel={onClose}
      onSubmit={(next) => {
        setSaving(true)
        void onSave(next).then((problem) => {
          setSaving(false)
          setFailure(problem)
          if (!problem) {
            onCreated(next.name.trim())
            onClose()
          }
        })
      }}
    />
  )
}

export function PricePatternsPanel({
  sets,
  saving,
  usageOf,
  onSave,
  onDelete,
}: PricePatternsPanelProps) {
  // El nombre que se está editando, '' para una nueva, null para ninguna.
  const [editing, setEditing] = useState<string | null>(null)
  const [pendingRemove, setPendingRemove] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const draft =
    editing === null
      ? null
      : editing === ''
        ? emptyPricePatternSet()
        : (sets.find((set) => set.name === editing) ?? emptyPricePatternSet())

  return (
    <SettingsSection
      title="Patrones de precios excluidos"
      description="Precios que no son precios. Se aplican antes que el mínimo, el máximo y el objetivo; editar una lista cambia todas las búsquedas que la usan."
      action={
        <AddButton
          label="Nueva lista"
          disabled={saving}
          onClick={() => {
            setError(null)
            setEditing('')
          }}
        />
      }
    >
      <ErrorAlert error={error} />

      {sets.length === 0 ? (
        <div className="panel">
          <p className="panel__text panel__text--dim set-empty">
            Todavía no guardaste ninguna lista. No es obligatorio: una búsqueda puede llevar sus
            patrones escritos directamente. Guardar una lista sirve cuando vas a usar los mismos
            patrones en varias búsquedas — que es casi siempre, porque los precios de relleno son
            los mismos en todo el mercado.
          </p>
        </div>
      ) : (
        <ul className="panel set-list">
          {sets.map((set) => (
            <EntityRow
              key={set.name}
              name={set.name}
              summary={pricePatternSetSummary(set)}
              usage={usageLabel(usageOf(set.name).length)}
              usageMuted={usageOf(set.name).length === 0}
              disabled={saving}
              onOpen={() => {
                setError(null)
                setEditing(set.name)
              }}
              onDelete={() => setPendingRemove(set.name)}
            />
          ))}
        </ul>
      )}

      {draft && (
        <PricePatternSetForm
          key={editing}
          initial={draft}
          saving={saving}
          onCancel={() => setEditing(null)}
          onSubmit={(next) => {
            void onSave(next, editing === '' ? null : editing).then((failure) => {
              setError(failure)
              if (!failure) setEditing(null)
            })
          }}
        />
      )}

      {pendingRemove && (
        <ConfirmDialog
          title="Eliminar lista de patrones"
          message={
            usageOf(pendingRemove).length > 0
              ? `“${pendingRemove}” la usan ${usageOf(pendingRemove)
                  .map((item) => `“${item}”`)
                  .join(
                    ', ',
                  )}. No se puede eliminar mientras alguna búsqueda la nombre: el monitor no carga una configuración que apunte a una lista que no existe.`
              : `Se eliminará la lista “${pendingRemove}”. Las búsquedas que ya guardaste no cambian.`
          }
          confirmLabel="Eliminar"
          busy={saving}
          onConfirm={() => {
            void onDelete(pendingRemove).then((failure) => {
              setError(failure)
              setPendingRemove(null)
            })
          }}
          onCancel={() => !saving && setPendingRemove(null)}
        />
      )}
    </SettingsSection>
  )
}
