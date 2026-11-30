import { describe, expect, it } from 'vitest'
import { ownSchedulesSentence, usageLabel } from './settingsLabels'

describe('usageLabel', () => {
  it('dice "Ninguna" cuando ninguna búsqueda la nombra', () => {
    expect(usageLabel(0)).toBe('Ninguna')
  })
  it('concuerda en número', () => {
    expect(usageLabel(1)).toBe('1 búsqueda')
    expect(usageLabel(4)).toBe('4 búsquedas')
  })
})

describe('ownSchedulesSentence', () => {
  it('no dice nada cuando todas siguen la global', () => {
    expect(ownSchedulesSentence(0)).toBe('')
  })
  it('concuerda en singular', () => {
    expect(ownSchedulesSentence(1)).toBe('Una búsqueda tiene el suyo.')
  })
  it('escribe en palabras hasta diez', () => {
    expect(ownSchedulesSentence(2)).toBe('Dos búsquedas tienen el suyo.')
    expect(ownSchedulesSentence(10)).toBe('Diez búsquedas tienen el suyo.')
  })
  it('pasado diez usa el número', () => {
    expect(ownSchedulesSentence(11)).toBe('11 búsquedas tienen el suyo.')
  })
})
