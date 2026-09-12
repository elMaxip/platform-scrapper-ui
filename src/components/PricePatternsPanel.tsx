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
import { Field, TagInput, TextInput } from './form'

interface PricePatternsPanelProps {
  sets: PricePatternSetDraft[]
  saving: boolean
  /** Qué búsquedas usan una lista, para poder decirlo antes de eliminarla. */
  usageOf: (name: string) => string[]
  onSave: (draft: PricePatternSetDraft, originalName: string | null) => Promise<string | null>
  onDelete: (name: string) => Promise<string | null>
}

/** Qué excluye cada patrón, en palabras, bajo el campo. */
function PatternReadback({ patterns }: { patterns: string[] }) {
  if (!patterns.length) return null
  return (
    <ul className="pattern-readback">
      {patterns.map((pattern) => {
        const bad = typeof compilePattern(pattern) === 'string'
        return (
          <li key={pattern} className={bad ? 'pattern-readback__bad' : undefined}>
            <code>{pattern}</code> {bad ? '✗' : '→'} {describePattern(pattern)}
          </li>
        )
      })}
    </ul>
  )
}

/** The editor, in a modal — the same one the regions use, for the same reason. */
function PricePatternSetForm({
  initial,
  saving,
  onSubmit,
  onCancel,
}: {
  initial: PricePatternSetDraft
  saving: boolean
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
            {saving ? 'Guardando…' : 'Guardar lista'}
          </button>
        </>
      }
    >
      {error && (
        <div className="form-error" role="alert">
          {error}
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
            hint="Con esto la eliges al crear una búsqueda. Por ejemplo “basura” o “regalos”."
          >
            <TextInput
              value={draft.name}
              onChange={(value) => setDraft({ ...draft, name: value })}
              placeholder="basura"
            />
          </Field>
          <Field label="Descripción" hint="Opcional, solo para que la reconozcas.">
            <TextInput
              value={draft.description}
              onChange={(value) => setDraft({ ...draft, description: value })}
              placeholder="Rellenos típicos de formulario"
            />
          </Field>
          <Field
            label="Patrones"
            wide
            hint={
              <>
                Se aplican <em>antes</em> que el mínimo, el máximo y el objetivo: un precio basura
                no es una publicación barata ni una cara, es una publicación cuyo precio no se sabe.
                Las formas que se aceptan:{' '}
                {PATTERN_EXAMPLES.map((example, index) => (
                  <span key={example.pattern}>
                    {index > 0 ? ', ' : ''}
                    <code>{example.pattern}</code> ({example.meaning})
                  </span>
                ))}
                .
              </>
            }
          >
            <TagInput
              values={draft.patterns}
              onChange={(values) => setDraft({ ...draft, patterns: values })}
              placeholder="9*"
            />
            <PatternReadback patterns={draft.patterns} />
          </Field>
        </div>
      </form>
    </Modal>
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
    <>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {sets.length === 0 && (
        <p className="panel__text panel__text--dim">
          Todavía no guardaste ninguna lista. No es obligatorio: una búsqueda puede llevar sus
          patrones escritos directamente. Guardar una lista sirve cuando vas a usar los mismos
          patrones en varias búsquedas — que es casi siempre, porque los precios de relleno son
          los mismos en todo el mercado.
        </p>
      )}

      {sets.length > 0 && (
        <ul className="entity-list">
          {sets.map((set) => {
            const used = usageOf(set.name)
            return (
              <li className="entity-row" key={set.name}>
                <span className="entity-row__name">{set.name}</span>
                <span className="entity-row__fact">
                  {set.description ? `${set.description} · ` : ''}
                  {pricePatternSetSummary(set)}
                </span>
                <span className="entity-row__fact">
                  {used.length === 0
                    ? 'sin usar'
                    : `la usan ${used.length} ${used.length === 1 ? 'búsqueda' : 'búsquedas'}`}
                </span>
                <div className="entity-row__tools">
                  <button
                    type="button"
                    className="btn btn--small"
                    disabled={saving}
                    onClick={() => {
                      setError(null)
                      setEditing(set.name)
                    }}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    className="btn btn--small btn--danger-ghost"
                    disabled={saving}
                    onClick={() => setPendingRemove(set.name)}
                  >
                    Eliminar
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <div className="form-actions form-actions--start">
        <button
          type="button"
          className="btn"
          disabled={saving}
          onClick={() => {
            setError(null)
            setEditing('')
          }}
        >
          Nueva lista
        </button>
      </div>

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
    </>
  )
}
