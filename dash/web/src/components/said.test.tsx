// A line a model wrote, set as a sentence.
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Said } from './said'

// What stands in its <bdi>, which lets words of Arabic or Hebrew run from the right.
const drawn = (text: string) => render(<Said text={text} />).container.querySelector('bdi')!.innerHTML.replace(/ class="[^"]*"/g, '')

describe('Said', () => {
  it('begins with a capital, but for a name of code and for a program', () => {
    expect(drawn('a total can fall below zero')).toBe('A total can fall below zero')
    expect(drawn('don’t repeat it')).toBe('Don’t repeat it')
    expect(drawn('parse_total() drops the sign')).toBe('parse_total() drops the sign')
    expect(drawn('src/cart.py is not read')).toBe('src/cart.py is not read')
    expect(drawn('npm ci needs a lock file')).toBe('npm ci needs a lock file')
  })

  it('sets what stands between backticks as code, and leaves a lone one', () => {
    expect(drawn('call `total()` before `paint`')).toBe('Call <code>total()</code> before <code>paint</code>')
    expect(drawn('`total` is wrong')).toBe('<code>total</code> is wrong')
    expect(drawn('the ` key')).toBe('The ` key')
  })
})
