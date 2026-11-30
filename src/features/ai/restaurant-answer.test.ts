import { describe, expect, it } from 'vitest'
import { questionKind } from './restaurant-answer'

describe('questionKind', () => {
  it('routes the absent-staff question', () => {
    expect(questionKind('Aaj kaunse employees absent hain?')).toBe('absent')
  })

  it('routes today sales ahead of a bare order word', () => {
    expect(questionKind('Aaj ki total sale kitni hai?')).toBe('today')
  })

  it('leaves unrelated chat alone', () => {
    expect(questionKind('hello')).toBeNull()
  })
})
