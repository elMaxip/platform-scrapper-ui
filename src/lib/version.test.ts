import { describe, expect, it } from 'vitest'
import { describeBackend, describeUi } from './version'

describe('describeUi', () => {
  it('treats a tag as a release', () => {
    expect(describeUi('1.0.3')).toMatchObject({ label: '1.0.3', released: true })
  })

  it('does not dress the build-arg default up as a version', () => {
    expect(describeUi('dev').released).toBe(false)
    expect(describeUi('').released).toBe(false)
    expect(describeUi(undefined).label).toBe('dev')
  })
})

describe('describeBackend', () => {
  it('shows the image tag as the released version', () => {
    expect(describeBackend({ value: '1.0.3', source: 'tag' })).toMatchObject({
      label: '1.0.3',
      released: true,
    })
  })

  // The bug this whole module exists for: the monitor's package version is
  // upstream's (0.10.x) while its images are tagged v1.x, so a container that
  // had updated correctly still read "0.10.2". The number is still shown —
  // it is what is running — but never as if it were the tag.
  it('shows the package number without calling it a release', () => {
    const seen = describeBackend({ value: '0.10.2', source: 'package' })
    expect(seen.label).toBe('0.10.2')
    expect(seen.released).toBe(false)
    expect(seen.hint).toContain('paquete')
  })

  it('says nothing rather than guessing when the monitor is older than the field', () => {
    expect(describeBackend(null).label).toBe('—')
    expect(describeBackend(undefined).released).toBe(false)
  })
})
