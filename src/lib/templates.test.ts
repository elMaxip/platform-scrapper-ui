// La vista previa tiene que decir la verdad.
//
// Es una reimplementación de `templates.render` del monitor, así que lo que se
// prueba acá es que las dos coincidan en las reglas que se notan: la línea que
// desaparece cuando el dato falta, el separador que queda colgando, y la
// variable que no existe.

import { describe, expect, it } from 'vitest'
import {
  SAMPLE,
  STARTER_TEMPLATE,
  TEMPLATE_KINDS,
  TEMPLATE_VARIABLES,
  placeholders,
  renderTemplate,
  unknownPlaceholders,
  validateTemplate,
  validateTemplates,
} from './templates'

describe('rellenar', () => {
  it('reemplaza una variable', () => {
    expect(renderTemplate('Título: {title}', { title: 'PS5' })).toBe('Título: PS5')
  })

  it('deja pasar varias en una línea', () => {
    expect(renderTemplate('{price} en {location}', { price: '$100', location: 'Ñuñoa' })).toBe(
      '$100 en Ñuñoa',
    )
  })

  it('conserva una línea sin variables', () => {
    // Un separador o un encabezado: quien lo escribió lo escribió a propósito.
    expect(renderTemplate('——————\n{title}', { title: 'PS5' })).toBe('——————\nPS5')
  })

  it('elimina la línea cuyo único dato falta', () => {
    // Lo importante: “Ubicación: ” sin nada después es peor que no tener línea.
    expect(renderTemplate('Título: {title}\nUbicación: {location}', { title: 'PS5' })).toBe(
      'Título: PS5',
    )
  })

  it('mantiene la línea cuando solo falta parte', () => {
    expect(renderTemplate('{price} · {location}', { price: '$100' })).toBe('$100')
  })

  it('cierra el separador que dejó el dato ausente, de cualquier lado', () => {
    expect(renderTemplate('{location} · {price}', { price: '$100' })).toBe('$100')
    expect(renderTemplate('{price} · {location}', { price: '$100' })).toBe('$100')
    expect(renderTemplate('{seller} {price} {location}', { price: '$100' })).toBe('$100')
  })

  it('no toca una palabra entre dos datos', () => {
    // Una regla que adivinara palabras terminaría comiéndose una a propósito.
    expect(renderTemplate('{price} en {location}', { price: '$100' })).toBe('$100 en')
  })

  it('no recorta la barra final de una dirección', () => {
    expect(renderTemplate('{url}', { url: 'https://x.com/item/1/' })).toBe(
      'https://x.com/item/1/',
    )
  })

  it('junta las líneas en blanco que dejó atrás lo eliminado', () => {
    expect(
      renderTemplate('{title}\n\n{location}\n\n{seller}\n\n{price}', {
        title: 'PS5',
        price: '$100',
      }),
    ).toBe('PS5\n\n$100')
  })

  it('respeta una línea en blanco escrita a propósito', () => {
    expect(renderTemplate('{title}\n\n{price}', { title: 'PS5', price: '$100' })).toBe(
      'PS5\n\n$100',
    )
  })

  it('una plantilla vacía no rinde nada', () => {
    expect(renderTemplate('')).toBe('')
  })
})

describe('validar', () => {
  it('una plantilla buena no tiene problemas', () => {
    expect(validateTemplate('{title} — {price}\n{url}')).toBeNull()
  })

  it('vacía no es un error', () => {
    // Es como se dice “usa el mensaje de siempre”, y tiene que poder deshacerse.
    expect(validateTemplate('')).toBeNull()
  })

  it('nombra la variable que no existe', () => {
    expect(validateTemplate('{titel}')).toContain('{titel}')
  })

  it('un error usado tres veces es un error', () => {
    expect(unknownPlaceholders('{titel} {titel}\n{titel}')).toEqual(['titel'])
  })

  it('nombra todas las que no existen', () => {
    expect(unknownPlaceholders('{titel} {pryce}')).toEqual(['titel', 'pryce'])
  })

  it('dice a qué tipo de aviso pertenece el problema', () => {
    const problem = validateTemplates({ template_price_drop: '{pryce}' })
    expect(problem).toContain('Bajó de precio')
    expect(problem).toContain('{pryce}')
  })

  it('un conjunto sano no reporta nada', () => {
    expect(validateTemplates({ template: '{title}', template_new: '{price}' })).toBeNull()
  })
})

describe('lo que promete el editor', () => {
  it('cada variable listada se acepta', () => {
    // Una variable en la lista que el validador rechaza es documentación
    // prometiendo algo que no funciona.
    for (const variable of TEMPLATE_VARIABLES) {
      expect(validateTemplate(`{${variable.name}}`)).toBeNull()
    }
  })

  it('cada variable tiene algo que decir sobre sí misma', () => {
    for (const variable of TEMPLATE_VARIABLES) {
      expect(variable.description.trim()).not.toBe('')
    }
  })

  it('la vista previa puede rellenar todas', () => {
    for (const variable of TEMPLATE_VARIABLES) {
      expect(SAMPLE[variable.name]).toBeTruthy()
    }
  })

  it('la plantilla de ejemplo es válida y rinde algo legible', () => {
    expect(validateTemplate(STARTER_TEMPLATE)).toBeNull()
    const out = renderTemplate(STARTER_TEMPLATE)
    expect(out).toContain('PlayStation 5 Slim')
    expect(out).toContain('359.990')
  })

  it('cada tipo de aviso tiene clave, nombre y explicación', () => {
    for (const kind of TEMPLATE_KINDS) {
      expect(kind.key.startsWith('template')).toBe(true)
      expect(kind.label.trim()).not.toBe('')
      expect(kind.hint.trim()).not.toBe('')
    }
    // El comodín va primero: es el que cubre a los demás.
    expect(TEMPLATE_KINDS[0].key).toBe('template')
  })

  it('las claves no se repiten', () => {
    const keys = TEMPLATE_KINDS.map((kind) => kind.key)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('placeholders', () => {
  it('los devuelve en orden, con repeticiones', () => {
    expect(placeholders('{a} {b} {a}')).toEqual(['a', 'b', 'a'])
  })

  it('una llave suelta no se cuenta', () => {
    expect(placeholders('cuesta {price} (sic)')).toEqual(['price'])
  })
})
