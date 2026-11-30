// El editor del texto de un aviso.
//
// Tres cosas juntas, porque las tres se necesitan al mismo tiempo y separarlas
// sería obligar a mirar en dos partes para escribir una línea:
//
//   1. el campo grande, uno por tipo de aviso;
//   2. la lista de variables que existen — es el único lugar donde alguien se
//      entera de que `{discount_percent}` está disponible, y hacer clic en una
//      la inserta, porque tipear `{discount_percent}` de memoria es tipear
//      `{discount_pecent}`;
//   3. la vista previa contra una publicación verosímil.
//
// La vista previa no es adorno. La regla de la línea vacía — una línea cuyas
// variables salieron todas vacías desaparece entera — es imposible de deducir
// leyendo la plantilla, y es justamente la que hace que el mensaje se vea bien
// con una publicación a la que le falta la mitad de los datos. Verla aplicada
// es la diferencia entre entenderla y descubrirla en Telegram.
//
// Vacío significa “usa el mensaje de siempre”, no “manda un mensaje vacío”.

import { useState } from 'react'
import {
  STARTER_TEMPLATE,
  TEMPLATE_KINDS,
  TEMPLATE_VARIABLES,
  renderTemplate,
  validateTemplate,
} from '../lib/templates'
import { Field, TextArea } from './form'

interface TemplateEditorProps {
  /** Por clave TOML: `template`, `template_new`… */
  templates: Record<string, string>
  onChange: (templates: Record<string, string>) => void
}

export function TemplateEditor({ templates, onChange }: TemplateEditorProps) {
  // Cuál de los seis campos recibe la variable al hacer clic. El comodín por
  // defecto: es el que casi todo el mundo va a escribir y el único que hace
  // falta para que el resto herede.
  const [focused, setFocused] = useState(TEMPLATE_KINDS[0].key)
  // Los nombres van como chips y las descripciones solo al pedirlas: veinte
  // renglones de "qué guarda cada una" sobre el primer campo empujaban lo que
  // se viene a escribir fuera de la pantalla.
  const [allVariables, setAllVariables] = useState(false)

  function set(key: string, value: string) {
    onChange({ ...templates, [key]: value })
  }

  function insert(name: string) {
    set(focused, `${templates[focused] ?? ''}{${name}}`)
  }


  return (
    <div className="template-editor">
      <p className="form-note">
        Texto plano: se escapa entero para que Telegram nunca lo rechace. Vacío usa el texto de
        siempre.
      </p>

      <Field
        label="Insertar variable"
        wide
      >
        <ul className={`variable-list${allVariables ? ' is-open' : ''}`}>
          {TEMPLATE_VARIABLES.map((variable) => (
            <li key={variable.name}>
              <button
                type="button"
                className="variable-list__insert"
                onClick={() => insert(variable.name)}
                title={`${variable.description} — agregar a “${
                  TEMPLATE_KINDS.find((kind) => kind.key === focused)?.label ?? ''
                }”`}
              >
                {'{'}
                {variable.name}
                {'}'}
              </button>
              {allVariables && <span className="variable-list__what">{variable.description}</span>}
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="link-btn variable-list__toggle"
          onClick={() => setAllVariables(!allVariables)}
        >
          {allVariables ? 'Ocultar' : `Ver las ${TEMPLATE_VARIABLES.length}`}
        </button>
      </Field>

      {TEMPLATE_KINDS.map((kind) => {
        const value = templates[kind.key] ?? ''
        const problem = validateTemplate(value)
        return (
          <Field key={kind.key} label={kind.label} wide hint={kind.hint}>
            {/* El envoltorio es lo que sabe dónde aterriza la variable al
                hacer clic. Va acá y no en el textarea porque `TextArea` no
                reenvía eventos, y `onFocusCapture` en el contenedor ve el
                focusin del campo igual. El botón de variable vive fuera de
                este div, así que hacerle clic no cambia el destino. */}
            <div onFocusCapture={() => setFocused(kind.key)}>
              <TextArea
                value={value}
                onChange={(next) => set(kind.key, next)}
                rows={value ? 8 : 3}
                placeholder={
                  kind.key === TEMPLATE_KINDS[0].key
                    ? STARTER_TEMPLATE
                    : 'En blanco: usa el de arriba.'
                }
              />
            </div>
            {problem && (
              <p className="template-editor__problem" role="alert">
                {problem}
              </p>
            )}
            {/* A la vista y no plegada: la regla de la línea vacía solo se
                entiende viéndola aplicada mientras se escribe. */}
            {value.trim() && !problem && (
              <div className="template-editor__preview">
                <span className="template-editor__preview-label">Así se vería</span>
                <pre>{renderTemplate(value)}</pre>
              </div>
            )}
          </Field>
        )
      })}
    </div>
  )
}
