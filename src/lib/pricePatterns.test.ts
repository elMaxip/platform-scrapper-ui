import { describe, expect, it } from 'vitest'
import { compilePattern, describePattern, fold, validatePatterns } from './pricePatterns'

/** Los dígitos que excluye un patrón válido; falla el test si no compila. */
function digitsOf(pattern: string): string[] {
  const compiled = compilePattern(pattern)
  if (typeof compiled === 'string') throw new Error(`no compiló: ${compiled}`)
  return compiled.digits
}

describe('las seis formas', () => {
  it('repite un dígito', () => {
    expect(digitsOf('9*')).toContain('9')
    expect(digitsOf('9*')).toContain('999999')
    // Nueve repeticiones y no más: ahí deja de significar algo.
    expect(digitsOf('9*')).toHaveLength(9)
  })

  it('no confunde repetición con "contiene el dígito"', () => {
    // El modo de fallar de una expresión regular escrita a la rápida.
    expect(digitsOf('9*')).not.toContain('459990')
  })

  it('sube hasta el 9 y baja hasta el 1', () => {
    expect(digitsOf('4>')).toEqual(['456789'])
    expect(digitsOf('4<')).toEqual(['4321'])
  })

  it('las subidas parciales son los prefijos de la completa', () => {
    expect(digitsOf('4*>')).toEqual(['4', '45', '456', '4567', '45678', '456789'])
  })

  it('las bajadas parciales, igual', () => {
    expect(digitsOf('4*<')).toEqual(['4', '43', '432', '4321'])
  })

  it('un número suelto es ese monto', () => {
    expect(digitsOf('123456')).toEqual(['123456'])
  })

  it('normaliza los ceros a la izquierda', () => {
    expect(digitsOf('0012')).toEqual(['12'])
  })

  it('el cero se puede expresar', () => {
    expect(digitsOf('0')).toEqual(['0'])
  })

  it('lo que no es número es texto, plegado', () => {
    const compiled = compilePattern('Gratis')
    expect(typeof compiled).not.toBe('string')
    if (typeof compiled === 'string') return
    expect(compiled.text).toBe('gratis')
    expect(compiled.digits).toEqual([])
  })
})

describe('lo que rechaza', () => {
  it.each(['', '   ', '99*', '*', '*>', 'ab*'])('rechaza %j', (pattern) => {
    expect(typeof compilePattern(pattern)).toBe('string')
  })

  it('manda a escribir 0 en vez de 0* o 0>', () => {
    for (const pattern of ['0*', '0>', '0<']) {
      const problem = compilePattern(pattern)
      expect(typeof problem).toBe('string')
      expect(String(problem)).toContain('0 a secas')
    }
  })

  it('nombra el patrón que está mal, no dice sólo "inválido"', () => {
    expect(String(compilePattern('99*'))).toContain('99*')
  })
})

describe('validar una lista', () => {
  it('reporta todos los errores, no sólo el primero', () => {
    expect(validatePatterns(['9*', '99*', '0>'])).toHaveLength(2)
  })

  it('una lista buena no reporta nada', () => {
    expect(validatePatterns(['9*', '4*>', '123456', 'gratis', '0'])).toEqual([])
  })

  it('ignora las líneas en blanco', () => {
    // El campo es un textarea: una línea vacía es cómo se ve escribir, no un error.
    expect(validatePatterns(['9*', '', '   '])).toEqual([])
  })
})

describe('la ayuda bajo el campo', () => {
  it('describe con ejemplos, no con teoría', () => {
    expect(describePattern('4*>')).toBe('4, 45, 456, 4567…')
  })

  it('un monto exacto se nombra como monto', () => {
    expect(describePattern('123456')).toBe('el monto 123456')
  })

  it('un texto se nombra como texto', () => {
    expect(describePattern('gratis')).toBe('el texto exacto “gratis”')
  })

  it('un patrón malo se describe con su propio error', () => {
    expect(describePattern('99*')).toContain('99*')
  })
})

describe('fold', () => {
  it('quita tildes y mayúsculas', () => {
    expect(fold('  GRÁTIS ')).toBe('gratis')
  })
})
