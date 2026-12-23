import { describe, expect, it, vi } from 'vitest'
import { returnFocus } from './frame-focus'

describe('returnFocus', () => {
  it('puts the focus back into a frame through its window, and tells Base UI to leave it', () => {
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const focus = vi.spyOn(frame.contentWindow!, 'focus')
    const elementFocus = vi.spyOn(frame, 'focus')
    expect(returnFocus(frame)).toBe(false)
    expect(focus).toHaveBeenCalledOnce()
    expect(elementFocus).not.toHaveBeenCalled()
    frame.remove()
  })

  it('leaves any other element, or a frame no longer there, to Base UI', () => {
    const button = document.createElement('button')
    document.body.append(button)
    expect(returnFocus(button)).toBe(true)
    expect(returnFocus(null)).toBe(true)
    expect(returnFocus(document.createElement('iframe'))).toBe(true)
    button.remove()
  })
})
