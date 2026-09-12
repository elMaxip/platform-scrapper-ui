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
import { CHANNELS, configuredChannels, emptyUser, validateUser } from '../lib/users'
import { ChipSelect, Field, TagInput, TextInput } from './form'
import { ConfirmDialog } from './ConfirmDialog'
import { Modal } from './Modal'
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
    <>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {users.length === 0 ? (
        <p className="form-note">
          No hay ningún usuario todavía, así que las publicaciones encontradas se guardan sin avisar
          a nadie.
        </p>
      ) : (
        <ul className="entity-list">
          {users.map((user) => {
            const channels = configuredChannels(user)
            const shared = user.notify_with.length ? `${user.notify_with.join(', ')}` : ''
            return (
              <li className="entity-row" key={user.name}>
                <span className="entity-row__name">{user.name}</span>
                <span className="entity-row__fact">
                  {channels.map((channel) => channel.label).join(' · ') ||
                    shared ||
                    'sin método configurado'}
                </span>
                <div className="entity-row__tools">
                  <button
                    type="button"
                    className="btn btn--small"
                    onClick={() => setEditing({ draft: user, original: user.name })}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    className="btn btn--small btn--danger-ghost"
                    onClick={() => setPendingDelete(user.name)}
                  >
                    Eliminar
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <p className="form-field__hint">
        Métodos disponibles: {CHANNELS.map((channel) => channel.label).join(', ')}.
      </p>

      <div className="form-actions form-actions--start">
        <button
          type="button"
          className="btn"
          onClick={() => {
            setError(null)
            setEditing({ draft: emptyUser(), original: null })
          }}
        >
          Nuevo usuario
        </button>
      </div>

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
    </>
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
            {saving ? 'Guardando…' : 'Guardar usuario'}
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
                : 'Como lo verás al elegir a quién notificar. Sin espacios.'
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
            label="Recordar si no reviso"
            hint="Vuelve a avisar de una publicación pasado este tiempo (“1 day”). En blanco, no insiste."
          >
            <TextInput
              value={draft.remind}
              onChange={(value) => set('remind', value)}
              placeholder="1 day"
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

        <details className="form-advanced" open={!editing.original}>
          <summary>Correo</summary>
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

        <details className="form-advanced">
          <summary>Telegram</summary>
          <div className="form-grid">
            <Field label="Token del bot" hint="Te lo da @BotFather.">
              <TextInput
                value={draft.telegram_token}
                onChange={(value) => set('telegram_token', value)}
              />
            </Field>
            <Field label="Chat id">
              <TextInput
                value={draft.telegram_chat_id}
                onChange={(value) => set('telegram_chat_id', value)}
              />
            </Field>
          </div>
        </details>

        <details className="form-advanced">
          <summary>Pushover, Pushbullet y ntfy</summary>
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
          <summary>Texto de los avisos</summary>
          <TemplateEditor
            templates={draft.templates}
            onChange={(templates) => set('templates', templates)}
          />
        </details>
      </form>
    </Modal>
  )
}
