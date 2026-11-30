// The AI services available to the searches.
//
// One entry is one `[ai.*]` section: a provider, a model and the credentials.
// A search then ticks the ones it wants, so adding a provider never touches
// how searches are written.
//
// The editor opens in a modal, the same one the users panel uses, so that the
// right-hand column of Settings keeps its height while a service is written.

import { useState } from 'react'
import type { AiServiceDraft } from '../lib/aiServices'
import {
  PROVIDER_CHOICES,
  aiServiceSummary,
  emptyAiService,
  providerSpec,
  validateAiService,
} from '../lib/aiServices'
import { DurationInput, Field, TextInput } from './form'
import { AddButton, EntityRow, ErrorAlert, Segmented, SettingsSection, SwitchOption } from './SettingsSection'
import { ConfirmDialog } from './ConfirmDialog'
import { Modal } from './Modal'
import { usageLabel } from '../lib/settingsLabels'

interface AiServicesPanelProps {
  services: AiServiceDraft[]
  saving: boolean
  /** Which searches pick a service, so its row can say how many. */
  usageOf: (name: string) => string[]
  onSave: (draft: AiServiceDraft, originalName: string | null) => Promise<string | null>
  onDelete: (name: string) => Promise<string | null>
}

export function AiServicesPanel({
  services,
  saving,
  usageOf,
  onSave,
  onDelete,
}: AiServicesPanelProps) {
  const [editing, setEditing] = useState<{
    draft: AiServiceDraft
    original: string | null
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)

  async function submit() {
    if (!editing) return
    const taken = services
      .map((service) => service.name)
      .filter((name) => name !== editing.original)
    const problem = validateAiService(editing.draft, taken)
    if (problem) {
      setError(problem)
      return
    }
    const failure = await onSave(editing.draft, editing.original)
    setError(failure)
    if (!failure) setEditing(null)
  }

  function close() {
    setEditing(null)
    setError(null)
  }

  const editor = editing && (
    <AiServiceEditor
      editing={editing}
      error={error}
      saving={saving}
      onChange={(draft) => setEditing({ ...editing, draft })}
      onSubmit={() => void submit()}
      onClose={close}
    />
  )

  return (
    <SettingsSection
      title="Servicios de IA"
      description="Proveedor, modelo y credenciales. Cada búsqueda elige cuáles usar. Las API keys se guardan enmascaradas."
      action={
        <AddButton
          label="Nuevo servicio"
          disabled={saving}
          onClick={() => {
            setError(null)
            setEditing({ draft: emptyAiService(), original: null })
          }}
        />
      }
    >
      <ErrorAlert error={error} />

      {services.length === 0 ? (
        <div className="panel">
          <p className="panel__text panel__text--dim set-empty">
            Sin servicios de IA el monitor guarda y notifica todo lo que pase los filtros, sin
            evaluarlo ni ponerle nota.
          </p>
        </div>
      ) : (
        <ul className="panel set-list">
          {services.map((service) => (
            <EntityRow
              key={service.name}
              name={service.name}
              summary={aiServiceSummary(service)}
              usage={service.enabled ? usageLabel(usageOf(service.name).length) : 'Desactivado'}
              usageMuted={!service.enabled || usageOf(service.name).length === 0}
              disabled={saving}
              onOpen={() => setEditing({ draft: service, original: service.name })}
              onDelete={() => setPendingDelete(service.name)}
            />
          ))}
        </ul>
      )}

      {editor}

      {pendingDelete && (
        <ConfirmDialog
          title="Eliminar servicio de IA"
          message={`Se quitará “${pendingDelete}”. Las búsquedas que lo usaban dejarán de evaluar sus resultados — quítalo de ellas si el monitor rechaza el cambio.`}
          confirmLabel="Eliminar"
          busy={saving}
          onConfirm={() => {
            void onDelete(pendingDelete).then((failure) => {
              setError(failure)
              setPendingDelete(null)
            })
          }}
          onCancel={() => !saving && setPendingDelete(null)}
        />
      )}
    </SettingsSection>
  )
}

/**
 * Crear un servicio desde el formulario de una búsqueda, sin pasar por
 * Ajustes. Igual que `NewUserModal`: el mismo modal y el nombre de vuelta.
 */
export function NewAiServiceModal({
  taken,
  onSave,
  onCreated,
  onClose,
}: {
  taken: string[]
  onSave: (draft: AiServiceDraft) => Promise<string | null>
  onCreated: (name: string) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<AiServiceDraft>(emptyAiService)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit() {
    const problem = validateAiService(draft, taken)
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    const failure = await onSave(draft)
    setSaving(false)
    setError(failure)
    if (!failure) {
      onCreated(draft.name.trim())
      onClose()
    }
  }

  return (
    <AiServiceEditor
      editing={{ draft, original: null }}
      error={error}
      saving={saving}
      onChange={setDraft}
      onSubmit={() => void submit()}
      onClose={onClose}
    />
  )
}

/** The form itself, in a modal. The footer buttons live outside the scroll. */
function AiServiceEditor({
  editing,
  error,
  saving,
  onChange,
  onSubmit,
  onClose,
}: {
  editing: { draft: AiServiceDraft; original: string | null }
  error: string | null
  saving: boolean
  onChange: (draft: AiServiceDraft) => void
  onSubmit: () => void
  onClose: () => void
}) {
  const draft = editing.draft
  const spec = providerSpec(draft.provider)
  const set = <K extends keyof AiServiceDraft>(key: K, value: AiServiceDraft[K]) =>
    onChange({ ...draft, [key]: value })

  return (
    <Modal
      title={editing.original ? `Editar servicio “${editing.original}”` : 'Nuevo servicio de IA'}
      subtitle="Un proveedor, un modelo y sus credenciales. Cada búsqueda elige después cuáles usar."
      busy={saving}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            form="ai-service-form"
            className="btn btn--primary"
            disabled={saving}
          >
            {saving ? 'Guardando…' : editing.original ? 'Guardar servicio' : 'Crear servicio'}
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
        id="ai-service-form"
        className="form form--flush"
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit()
        }}
      >
        <div className="form-grid">
          <Field
            label="Nombre"
            hint={
              editing.original
                ? 'No se puede cambiar: las búsquedas se refieren a este nombre.'
                : 'Las búsquedas lo eligen por este nombre.'
            }
          >
            <TextInput
              value={draft.name}
              onChange={(value) => set('name', value)}
              placeholder="openai"
              disabled={editing.original !== null}
            />
          </Field>
        </div>

        {/* Pocas opciones y excluyentes: a la vista todas, como en el diseño,
            en vez de escondidas en un desplegable. */}
        <div className="form-field">
          <span className="form-field__label">Proveedor</span>
          <Segmented
            label="Proveedor"
            value={spec.id}
            choices={PROVIDER_CHOICES.map((choice) => [choice.value, choice.label] as const)}
            onChange={(value) => set('provider', value)}
          />
        </div>

        <div className="form-grid">
          <Field label="Modelo">
            <TextInput
              value={draft.model}
              onChange={(value) => set('model', value)}
              placeholder={spec.defaultModel}
            />
          </Field>
          {spec.needsApiKey && (
            <Field label="API key" hint="Se guarda enmascarada: el navegador no la vuelve a ver.">
              <TextInput
                value={draft.api_key}
                onChange={(value) => set('api_key', value)}
                placeholder="sk-…"
              />
            </Field>
          )}
          {/* Obligatoria para un modelo local, así que ahí no se esconde. */}
          {spec.needsBaseUrl && (
            <Field label="Dirección del servicio" hint="Obligatoria: dónde está corriendo el modelo.">
              <TextInput
                value={draft.base_url}
                onChange={(value) => set('base_url', value)}
                placeholder="http://localhost:11434/v1"
              />
            </Field>
          )}
        </div>

        <details
          className="form-advanced"
          open={Boolean(
            (!spec.needsBaseUrl && draft.base_url.trim()) ||
              draft.timeout.trim() ||
              draft.max_retries.trim(),
          )}
        >
          <summary>Conexión avanzada</summary>
          <div className="form-grid form-grid--three">
            {!spec.needsBaseUrl && (
              <Field
                label="Dirección del servicio"
                hint="Solo si no usas la del proveedor."
              >
                <TextInput value={draft.base_url} onChange={(value) => set('base_url', value)} />
              </Field>
            )}
            <Field label="Tiempo de espera" hint="Antes de darse por vencido.">
              <DurationInput
                value={draft.timeout}
                onChange={(value) => set('timeout', value)}
                placeholder="60"
                defaultUnit="s"
                format="seconds"
              />
            </Field>
            <Field label="Reintentos" hint="Si el servicio falla.">
              <TextInput
                value={draft.max_retries}
                onChange={(value) => set('max_retries', value)}
                placeholder="10"
              />
            </Field>
          </div>
        </details>

        <SwitchOption
          label="Activo"
          checked={draft.enabled}
          onChange={(on) => set('enabled', on)}
        />
      </form>
    </Modal>
  )
}
