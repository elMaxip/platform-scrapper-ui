import { describe, expect, it } from 'vitest'
import { joinDuration, splitDuration } from './duration'

describe('splitDuration', () => {
  it('lee el formato corto que escribe la app', () => {
    expect(splitDuration('30m', 'm')).toEqual({ amount: '30', unit: 'm' })
    expect(splitDuration('2h', 'm')).toEqual({ amount: '2', unit: 'h' })
    expect(splitDuration('1d', 'm')).toEqual({ amount: '1', unit: 'd' })
    expect(splitDuration('45s', 'm')).toEqual({ amount: '45', unit: 's' })
  })

  it('lee lo que alguien escribió a mano', () => {
    expect(splitDuration('1 min', 's')).toEqual({ amount: '1', unit: 'm' })
    expect(splitDuration('2 hours', 's')).toEqual({ amount: '2', unit: 'h' })
    expect(splitDuration('3 días', 's')).toEqual({ amount: '3', unit: 'd' })
  })

  it('un número solo son segundos, dichos en la unidad más grande exacta', () => {
    expect(splitDuration('60', 'h')).toEqual({ amount: '1', unit: 'm' })
    expect(splitDuration('7200', 'm')).toEqual({ amount: '2', unit: 'h' })
    expect(splitDuration('90', 'm')).toEqual({ amount: '90', unit: 's' })
    expect(splitDuration('86400', 'm')).toEqual({ amount: '1', unit: 'd' })
  })

  it('vacío toma la unidad por defecto', () => {
    expect(splitDuration('  ', 'h')).toEqual({ amount: '', unit: 'h' })
  })

  it('lo que no tiene forma de tiempo no se adivina', () => {
    expect(splitDuration('true', 'm')).toBeNull()
    expect(splitDuration('1 hour 30 minutes', 'm')).toBeNull()
    expect(splitDuration('5 semanas', 'm')).toBeNull()
  })
})

describe('joinDuration', () => {
  it('escribe la unidad pegada, nunca la cifra sola', () => {
    expect(joinDuration({ amount: '20', unit: 'm' })).toBe('20m')
    expect(joinDuration({ amount: '60', unit: 's' })).toBe('60s')
    expect(joinDuration({ amount: '007', unit: 'h' })).toBe('7h')
  })

  it('sin cifra no hay tiempo', () => {
    expect(joinDuration({ amount: '', unit: 'm' })).toBe('')
  })

  it('en segundos para los campos que solo aceptan un entero', () => {
    expect(joinDuration({ amount: '2', unit: 'm' }, 'seconds')).toBe('120')
    expect(joinDuration({ amount: '30', unit: 's' }, 'seconds')).toBe('30')
  })

  it('ida y vuelta conserva el tiempo', () => {
    for (const text of ['30m', '2h', '1d', '45s']) {
      expect(joinDuration(splitDuration(text, 'm')!)).toBe(text)
    }
  })
})
