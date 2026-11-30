import { describe, expect, it } from 'vitest'
import { normalizePhone } from './CustomerAutocomplete'

describe('normalizePhone', () => {
  it('strips spaces, dashes and parentheses', () => {
    expect(normalizePhone('+91 9876-543210')).toBe('+919876543210')
    expect(normalizePhone('(987) 654-3210')).toBe('9876543210')
    expect(normalizePhone('+91-98765-43210')).toBe('+919876543210')
  })

  it('keeps digits and leading plus', () => {
    expect(normalizePhone('9876543210')).toBe('9876543210')
    expect(normalizePhone('')).toBe('')
  })

  it('collapses multiple leading pluses', () => {
    expect(normalizePhone('++91 9876543210')).toBe('+919876543210')
  })
})
