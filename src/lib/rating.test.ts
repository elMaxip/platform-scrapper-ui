import { describe, expect, it } from 'vitest'
import type { Rating } from '../api/types'
import { evaluatedByAi } from './rating'

const base = { score: 5, conclusion: 'Great deal', name: '', ts: '2026-09-12T17:00:48+00:00' }

describe('evaluatedByAi', () => {
  it('no cuenta la evaluación de relleno que el monitor guarda sin IA', () => {
    expect(evaluatedByAi({ ...base, comment: 'Not evaluated by AI' } as Rating)).toBe(false)
  })

  it('cuenta una evaluación real', () => {
    expect(evaluatedByAi({ ...base, score: 3, comment: 'Buen estado', name: 'Claude' } as Rating)).toBe(true)
  })

  it('sin evaluación no hay nada', () => {
    expect(evaluatedByAi(null)).toBe(false)
    expect(evaluatedByAi(undefined)).toBe(false)
  })
})
