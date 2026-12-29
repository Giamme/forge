// The tile under the choice that is on: where it stands, when it glides there and when it is simply there.
import { render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Glide } from './glide'

// jsdom lays nothing out: each choice says where it stands and how wide it is.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
    return Number(this.dataset.left ?? 0)
  })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return Number(this.dataset.wide ?? 0)
  })
})
afterEach(() => vi.restoreAllMocks())

function Row({ picked, wide = 60 }: { picked?: string; wide?: number }) {
  return (
    <div className="relative">
      <Glide on="[data-active]" className="tile-raised" />
      {['Map', 'List', 'Timeline'].map((name, i) => (
        <button key={name} data-active={name === picked || undefined} data-left={i * wide} data-wide={wide}>
          {name}
        </button>
      ))}
    </div>
  )
}

describe('the tile that glides', () => {
  it('stands under the choice that is on, and glides to the next one', async () => {
    const { container, rerender } = render(<Row picked="Map" />)
    const { style } = container.querySelector<HTMLElement>('[data-slot=glide]')!
    expect([style.translate, style.width, style.transitionProperty]).toEqual(['0px', '60px', 'none'])
    rerender(<Row picked="Timeline" />)
    await vi.waitFor(() => expect(style.translate).toBe('120px'))
    expect(style.transitionProperty).toBe('')
  })

  it('is where it belongs at once in a row laid out anew', async () => {
    const { container, rerender } = render(<Row picked="List" />)
    const { style } = container.querySelector<HTMLElement>('[data-slot=glide]')!
    rerender(<Row picked="List" wide={80} />)
    container.querySelector('button')!.textContent = 'The map' // other words: the row is measured again
    await vi.waitFor(() => expect(style.translate).toBe('80px'))
    expect(style.transitionProperty).toBe('none')
  })

  it('is not there while nothing is on', async () => {
    const { container, rerender } = render(<Row picked="Map" />)
    rerender(<Row />)
    await vi.waitFor(() => expect(container.querySelector('[data-slot=glide]')).not.toBeVisible())
  })
})
