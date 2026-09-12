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
import { Field, Select, TextInput } from './form'
import { ConfirmDialog } from './ConfirmDialog'
import { Modal } from './Modal'

interface AiServicesPanelProps {
  services: AiServiceDraft[]
  saving: boolean
  onSave: (draft: AiServiceDraft, originalName: string | null) => Promise<string | null>
  onDelete: (name: string) => Promise<string | null>
}

export function AiServicesPanel({ services, saving, onSave, onDelete }: AiServicesPanelProps) {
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
    <>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {services.length === 0 ? (
        <p className="form-note">
          Sin servicios de IA el monitor guarda y notifica todo lo que pase los filtros, sin
          evaluarlo ni ponerle nota.
        </p>
      ) : (
        <ul className="entity-list">
          {services.map((service) => (
            <li className="entity-row" key={service.name}>
              <span className="entity-row__name">{service.name}</span>
              <span className="entity-row__fact">
                {aiServiceSummary(service)}
                {service.enabled ? '' : ' · desactivado'}
              </span>
              <div className="entity-row__tools">
                <button
                  type="button"
                  className="btn btn--small"
                  onClick={() => setEditing({ draft: service, original: service.name })}
                >
                  Editar
                </button>
                <button
                  type="button"
                  className="btn btn--small btn--danger-ghost"
                  onClick={() => setPendingDelete(service.name)}
                >
                  Eliminar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="form-actions form-actions--start">
        <button
          type="button"
          className="btn"
          onClick={() => {
            setError(null)
            setEditing({ draft: emptyAiService(), original: null })
          }}
        >
          Nuevo servicio
        </button>
      </div>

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
    </>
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
            {saving ? 'Guardando…' : 'Guardar servicio'}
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
                : 'Como lo verás al elegir el servicio en una búsqueda.'
            }
          >
            <TextInput
              value={draft.name}
              onChange={(value) => set('name', value)}
              placeholder="openai"
              disabled={editing.original !== null}
            />
          </Field>
          <Field label="Proveedor" hint={spec.hint}>
            <Select
              value={draft.provider}
              onChange={(value) => set('provider', value)}
              choices={PROVIDER_CHOICES}
            />
          </Field>
          <Field
            label="Modelo"
            hint={`En blanco usa ${spec.defaultModel}.`}
          >
            <TextInput
              value={draft.model}
              onChange={(value) => set('model', value)}
              placeholder={spec.defaultModel}
            />
          </Field>
          {spec.needsApiKey && (
            <Field label="API key" hint="Se guarda enmascarada: el navegador nunca la vuelve a ver.">
              <TextInput
                value={draft.api_key}
                onChange={(value) => set('api_key', value)}
                placeholder="sk-…"
              />
            </Field>
          )}
          <Field
            label="Dirección del servicio"
            hint={
              spec.needsBaseUrl
                ? 'Obligatoria: dónde está corriendo el modelo.'
                : 'Solo si usas un proxy o una API compatible en otra dirección.'
            }
          >
            <TextInput
              value={draft.base_url}
              onChange={(value) => set('base_url', value)}
              placeholder={spec.needsBaseUrl ? 'http://localhost:11434/v1' : ''}
            />
          </Field>
          <Field label="Tiempo de espera" hint="Segundos antes de darse por vencido.">
            <TextInput
              value={draft.timeout}
              onChange={(value) => set('timeout', value)}
              placeholder="60"
            />
          </Field>
          <Field label="Reintentos" hint="Cuántas veces reintentar si el servicio falla.">
            <TextInput
              value={draft.max_retries}
              onChange={(value) => set('max_retries', value)}
              placeholder="10"
            />
          </Field>
        </div>

        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(event) => set('enabled', event.target.checked)}
          />
          <span>Activo</span>
        </label>
      </form>
    </Modal>
  )
}
