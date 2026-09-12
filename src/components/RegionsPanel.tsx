// Regiones guardadas: las ciudades de Facebook, definidas una vez.
//
// Facebook anchors a search to a city, and a city on Facebook is an opaque id
// out of the Marketplace URL — `106647439372422`, not "Viña del Mar". Retyping
// that id into every new search is how a search ends up running perfectly and
// looking in the wrong place, without anything on screen saying so.
//
// So the ids are entered once here, under a name the user chooses, and every
// search picks the name. It is the `[region.*]` section the monitor already
// resolved before searching, which is why nothing had to be taught to the
// scraper for this to work.
//
// Renaming is safe: it is carried through to the searches that use the region.
// Deleting is refused while a search still names it, because the monitor
// refuses to load a configuration that points at a region that is not there —
// the delete would look like it worked and stop the scraper.

import { useState } from 'react'
import type { RegionDraft } from '../lib/regions'
import { emptyRegion, regionSummary, validateRegion } from '../lib/regions'
import { CURRENCIES } from '../lib/searchConfig'
import { ConfirmDialog } from './ConfirmDialog'
import { Modal } from './Modal'
import { CityRowsEditor, Field, TextInput } from './form'

interface RegionsPanelProps {
  regions: RegionDraft[]
  saving: boolean
  /** Which searches use a region, so the rows can say so before it is deleted. */
  usageOf: (name: string) => string[]
  onSave: (draft: RegionDraft, originalName: string | null) => Promise<string | null>
  onDelete: (name: string) => Promise<string | null>
}

/**
 * The editor, for a new region or an existing one. It opens in a modal: the
 * city rows grow with every city added, and inside the Settings column that
 * growth pushed the panels below it off the screen.
 */
function RegionForm({
  initial,
  saving,
  onSubmit,
  onCancel,
}: {
  initial: RegionDraft
  saving: boolean
  onSubmit: (draft: RegionDraft) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<RegionDraft>(initial)
  const [error, setError] = useState<string | null>(null)
  const isNew = initial.name === ''

  function submit() {
    const problem = validateRegion(draft)
    setError(problem)
    if (!problem) onSubmit(draft)
  }

  return (
    <Modal
      title={isNew ? 'Nueva región' : `Editar región “${initial.name}”`}
      subtitle="Un conjunto de ciudades de Facebook con un nombre tuyo. Las búsquedas la eligen por nombre."
      busy={saving}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn" disabled={saving} onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" form="region-form" className="btn btn--primary" disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar región'}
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
        id="region-form"
        className="form form--flush"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <div className="form-grid">
          <Field
            label="Nombre"
            hint="Con esto la eliges al crear una búsqueda. Por ejemplo “valparaiso” o “zona centro”."
          >
            <TextInput
              value={draft.name}
              onChange={(value) => setDraft({ ...draft, name: value })}
              placeholder="zona centro"
            />
          </Field>
          <Field label="Descripción" hint="Opcional, solo para que la reconozcas.">
            <TextInput
              value={draft.full_name}
              onChange={(value) => setDraft({ ...draft, full_name: value })}
              placeholder="Viña, Valparaíso y Quilpué"
            />
          </Field>
          <Field
            label="Ciudades"
            wide
            hint={
              <>
                El id sale de la URL de Marketplace:{' '}
                <code>facebook.com/marketplace/<b>106647439372422</b>/search?…</code>. El radio se
                envía tal cual y Facebook lo interpreta en km o millas según el país de la cuenta. Si
                pones radio, etiqueta o moneda en una ciudad, tiene que estar en todas: el monitor
                exige listas del mismo largo.
              </>
            }
          >
            <CityRowsEditor
              rows={draft.cities}
              onChange={(rows) => setDraft({ ...draft, cities: rows })}
              currencies={CURRENCIES}
            />
          </Field>
        </div>
      </form>
    </Modal>
  )
}

export function RegionsPanel({ regions, saving, usageOf, onSave, onDelete }: RegionsPanelProps) {
  // The name being edited, '' for a new one, null for none.
  const [editing, setEditing] = useState<string | null>(null)
  const [pendingRemove, setPendingRemove] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const draft =
    editing === null
      ? null
      : editing === ''
        ? emptyRegion()
        : (regions.find((region) => region.name === editing) ?? emptyRegion())

  return (
    <>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {regions.length === 0 && (
        <p className="panel__text panel__text--dim">
          Todavía no guardaste ninguna región. No es obligatorio: una búsqueda puede llevar sus
          ciudades escritas directamente. Guardar una región sirve cuando vas a usar las mismas
          ciudades en varias búsquedas.
        </p>
      )}

      {regions.length > 0 && (
        <ul className="entity-list">
          {regions.map((region) => {
            const used = usageOf(region.name)
            return (
              <li className="entity-row" key={region.name}>
                <span className="entity-row__name">{region.name}</span>
                <span className="entity-row__fact">
                  {region.full_name ? `${region.full_name} · ` : ''}
                  {regionSummary(region)}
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
                      setEditing(region.name)
                    }}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    className="btn btn--small btn--danger-ghost"
                    disabled={saving}
                    onClick={() => setPendingRemove(region.name)}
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
          Nueva región
        </button>
      </div>

      {draft && (
        <RegionForm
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
          title="Eliminar región"
          message={
            usageOf(pendingRemove).length > 0
              ? `“${pendingRemove}” la usan ${usageOf(pendingRemove)
                  .map((item) => `“${item}”`)
                  .join(', ')}. No se puede eliminar mientras alguna búsqueda la nombre: el monitor no carga una configuración que apunte a una región que no existe.`
              : `Se eliminará la región “${pendingRemove}”. Las búsquedas que ya guardaste no cambian.`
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
