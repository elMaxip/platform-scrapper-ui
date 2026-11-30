// Who can be notified.
//
// A recipient is a name plus at least one working channel. The name is what a
// search points at, so it cannot change once it exists: renaming it would
// leave every search notifying someone who is no longer there (and would lose
// the credentials the server keeps masked under that section's name).
//
// The editor opens in a modal. It is the longest form in Settings — four
// channels, each with its own fields — and unfolded inside the right-hand
// column it made the page three screens tall next to nothing.

import { useState } from 'react'
import type { UserDraft } from '../lib/users'
import { configuredChannels, emptyUser, validateUser } from '../lib/users'
import { ChipSelect, DurationInput, Field, TagInput, TextInput } from './form'
import { ConfirmDialog } from './ConfirmDialog'
import { Modal } from './Modal'
import { AddButton, EntityRow, ErrorAlert, SettingsSection } from './SettingsSection'
import { TemplateEditor } from './TemplateEditor'

interface UsersPanelProps {
  users: UserDraft[]
  /** Names of `[notification.*]` sections, shared credentials by name. */
  notifications: string[]
  saving: boolean
  onSave: (draft: UserDraft, originalName: string | null) => Promise<string | null>
  onDelete: (name: string) => Promise<string | null>
}

export function UsersPanel({
  users,
  notifications,
  saving,
  onSave,
  onDelete,
}: UsersPanelProps) {
  const [editing, setEditing] = useState<{ draft: UserDraft; original: string | null } | null>(
    null,
  )
  const [error, setError] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)

  async function submit() {
    if (!editing) return
    const taken = users
      .map((user) => user.name)
      .filter((name) => name !== editing.original)
    const problem = validateUser(editing.draft, taken)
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
    <UserEditor
      editing={editing}
      error={error}
      notifications={notifications}
      saving={saving}
      onChange={(draft) => setEditing({ ...editing, draft })}
      onSubmit={() => void submit()}
      onClose={close}
    />
  )

  return (
    <SettingsSection
      title="Usuarios"
      description="Quién recibe los avisos y por dónde. Se guardan al confirmar su formulario, no con la barra."
      action={
        <AddButton
          label="Nuevo usuario"
          disabled={saving}
          onClick={() => {
            setError(null)
            setEditing({ draft: emptyUser(), original: null })
          }}
        />
      }
    >
      <ErrorAlert error={error} />

      {users.length === 0 ? (
        <div className="panel">
          <p className="panel__text panel__text--dim set-empty">
            No hay ningún usuario todavía, así que las publicaciones encontradas se guardan sin
            avisar a nadie.
          </p>
        </div>
      ) : (
        <ul className="panel set-list">
          {users.map((user) => {
            const channels = configuredChannels(user)
            const shared = user.notify_with.length ? user.notify_with.join(', ') : ''
            return (
              <EntityRow
                key={user.name}
                name={user.name}
                summary={
                  channels.map((channel) => channel.label).join(' · ') ||
                  shared ||
                  'Sin método configurado'
                }
                disabled={saving}
                onOpen={() => setEditing({ draft: user, original: user.name })}
                onDelete={() => setPendingDelete(user.name)}
              />
            )
          })}
        </ul>
      )}

      {editor}

      {pendingDelete && (
        <ConfirmDialog
          title="Eliminar usuario"
          message={`Se quitará “${pendingDelete}” de la configuración y dejará de recibir avisos.`}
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
 * Crear un usuario desde otra pantalla —el formulario de una búsqueda— sin
 * pasar por Ajustes: el mismo modal, con su propio borrador. `onCreated` recibe
 * el nombre para que quien lo abrió lo marque al instante.
 */
export function NewUserModal({
  taken,
  notifications,
  onSave,
  onCreated,
  onClose,
}: {
  taken: string[]
  notifications: string[]
  onSave: (draft: UserDraft) => Promise<string | null>
  onCreated: (name: string) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<UserDraft>(emptyUser)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit() {
    const problem = validateUser(draft, taken)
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
    <UserEditor
      editing={{ draft, original: null }}
      error={error}
      notifications={notifications}
      saving={saving}
      onChange={setDraft}
      onSubmit={() => void submit()}
      onClose={onClose}
    />
  )
}

/** The form itself, in a modal. The footer buttons live outside the scroll. */
function UserEditor({
  editing,
  error,
  notifications,
  saving,
  onChange,
  onSubmit,
  onClose,
}: {
  editing: { draft: UserDraft; original: string | null }
  error: string | null
  notifications: string[]
  saving: boolean
  onChange: (draft: UserDraft) => void
  onSubmit: () => void
  onClose: () => void
}) {
  const draft = editing.draft
  const configured = configuredChannels(draft).map((channel) => channel.id)
  const set = <K extends keyof UserDraft>(key: K, value: UserDraft[K]) =>
    onChange({ ...draft, [key]: value })

  return (
    <Modal
      title={editing.original ? `Editar usuario “${editing.original}”` : 'Nuevo usuario'}
      subtitle="A quién avisar y por dónde. El nombre no se puede cambiar después: las búsquedas se refieren a él."
      size="wide"
      busy={saving}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form="user-form" className="btn btn--primary" disabled={saving}>
            {saving ? 'Guardando…' : editing.original ? 'Guardar usuario' : 'Crear usuario'}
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
        id="user-form"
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
                : 'Las búsquedas lo eligen en «Notificar a».'
            }
          >
            <TextInput
              value={draft.name}
              onChange={(value) => set('name', value)}
              placeholder="maxi"
              disabled={editing.original !== null}
            />
          </Field>
          <Field
            label="Recordar si no reviso (opcional)"
            hint="Vuelve a avisar de una publicación pasado este tiempo. Vacío, no insiste."
          >
            <DurationInput
              value={draft.remind}
              onChange={(value) => set('remind', value)}
              placeholder="1d"
              defaultUnit="d"
            />
          </Field>
        </div>

        {notifications.length > 0 && (
          <div className="form-grid">
            <Field
              label="Usar métodos ya definidos"
              wide
              hint="Secciones [notification.*] del archivo: sus credenciales se aplican a este usuario sin repetirlas aquí."
            >
              <ChipSelect
                values={draft.notify_with}
                onChange={(values) => set('notify_with', values)}
                choices={notifications.map((name) => ({ value: name, label: name }))}
              />
            </Field>
          </div>
        )}

        {/* Cada canal en su caja, con su estado en la cabecera: así se ve de un
            vistazo por dónde le llega a este usuario sin abrir ninguno. Se
            abre solo el que está configurado (o el correo, en uno nuevo). */}
        <span className="form-field__label">Por dónde le llegan</span>
        <details className="set-channel" open={!editing.original || configured.includes('email')}>
          <summary>
            <span className="set-channel__name">Correo</span>
            <ChannelState on={configured.includes('email')} />
          </summary>
          <div className="form-grid">
            <Field label="Direcciones" wide>
              <TagInput
                values={draft.email}
                onChange={(values) => set('email', values)}
                placeholder="alguien@gmail.com"
              />
            </Field>
            <Field label="Servidor SMTP">
              <TextInput
                value={draft.smtp_server}
                onChange={(value) => set('smtp_server', value)}
                placeholder="smtp.gmail.com"
              />
            </Field>
            <Field label="Puerto">
              <TextInput
                value={draft.smtp_port}
                onChange={(value) => set('smtp_port', value)}
                placeholder="587"
              />
            </Field>
            <Field label="Usuario SMTP">
              <TextInput
                value={draft.smtp_username}
                onChange={(value) => set('smtp_username', value)}
              />
            </Field>
            <Field
              label="Contraseña SMTP"
              hint="Para Gmail, una contraseña de aplicación. Se guarda enmascarada."
            >
              <TextInput
                value={draft.smtp_password}
                onChange={(value) => set('smtp_password', value)}
              />
            </Field>
            <Field label="Remitente">
              <TextInput
                value={draft.smtp_from}
                onChange={(value) => set('smtp_from', value)}
              />
            </Field>
          </div>
        </details>

        <details className="set-channel" open={configured.includes('telegram')}>
          <summary>
            <span className="set-channel__name">Telegram</span>
            <ChannelState on={configured.includes('telegram')} />
          </summary>
          <div className="form-grid">
            <Field label="Token del bot" hint="Te lo da @BotFather. Se guarda enmascarado.">
              <TextInput
                value={draft.telegram_token}
                onChange={(value) => set('telegram_token', value)}
              />
            </Field>
            <Field label="Chat id" hint="El de tu chat con el bot.">
              <TextInput
                value={draft.telegram_chat_id}
                onChange={(value) => set('telegram_chat_id', value)}
              />
            </Field>
          </div>
        </details>

        <details
          className="set-channel"
          open={configured.some((id) => id !== 'email' && id !== 'telegram')}
        >
          <summary>
            <span className="set-channel__name">Pushover, Pushbullet y ntfy</span>
            <ChannelState on={configured.some((id) => id !== 'email' && id !== 'telegram')} />
          </summary>
          <div className="form-grid">
            <Field label="Pushover · clave de usuario">
              <TextInput
                value={draft.pushover_user_key}
                onChange={(value) => set('pushover_user_key', value)}
              />
            </Field>
            <Field label="Pushover · token de la app">
              <TextInput
                value={draft.pushover_api_token}
                onChange={(value) => set('pushover_api_token', value)}
              />
            </Field>
            <Field label="Pushbullet · token">
              <TextInput
                value={draft.pushbullet_token}
                onChange={(value) => set('pushbullet_token', value)}
              />
            </Field>
            <Field label="ntfy · servidor">
              <TextInput
                value={draft.ntfy_server}
                onChange={(value) => set('ntfy_server', value)}
                placeholder="https://ntfy.sh"
              />
            </Field>
            <Field label="ntfy · tema">
              <TextInput
                value={draft.ntfy_topic}
                onChange={(value) => set('ntfy_topic', value)}
              />
            </Field>
          </div>
        </details>

        {/* Cerrado siempre, incluso al crear un usuario: escribir el texto
            del aviso es lo último que alguien quiere hacer cuando todavía no
            ha pegado el token del bot. */}
        <details className="form-advanced">
          <summary>Texto del aviso</summary>
          <TemplateEditor
            templates={draft.templates}
            onChange={(templates) => set('templates', templates)}
          />
        </details>
      </form>
    </Modal>
  )
}

/** "Configurado" o "Sin configurar", en la cabecera de un canal. */
function ChannelState({ on }: { on: boolean }) {
  return (
    <span className={`pill ${on ? 'pill--ok' : 'pill--idle'} set-channel__state`}>
      {on ? 'Configurado' : 'Sin configurar'}
    </span>
  )
}
