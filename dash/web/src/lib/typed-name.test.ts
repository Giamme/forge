import { describe, expect, it } from 'vitest'
import { typedName } from './typed-name'

// typed is a field that holds the words, with the caret where the bar stands.
function typed(words: string, small = false) {
  const field = document.createElement('input')
  field.value = words.replace('|', '')
  field.setSelectionRange(words.indexOf('|'), words.indexOf('|'))
  const name = typedName(field, small)
  expect(field.value).toBe(name)
  const at = field.selectionStart ?? -1
  return `${name.slice(0, at)}|${name.slice(at)}`
}

describe('the name of a profile or an agent as it is typed', () => {
  it('has a dash where a space was typed, and the caret where it was', () => {
    expect(typed('fast |')).toBe('fast-|')
    expect(typed('fast |ones')).toBe('fast-|ones')
    expect(typed('fast-ones|')).toBe('fast-ones|')
  })

  it('begins with its first letter', () => {
    expect(typed(' |')).toBe('|')
    expect(typed(' |fast ones')).toBe('|fast-ones')
    expect(typed('  fast ones|')).toBe('fast-ones|')
  })

  it('is in small letters where forge takes no others', () => {
    expect(typed('Careful R|')).toBe('Careful-R|')
    expect(typed('Careful R|', true)).toBe('careful-r|')
  })
})
