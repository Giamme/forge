import { describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { returnFocus, useFinalFocus } from './frame-focus'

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

describe('useFinalFocus', () => {
  const put = (html: string) => {
    const box = document.createElement('div')
    box.innerHTML = html
    document.body.append(box)
    return box
  }

  it('gives the keys back, but not away from what has them since: a field of the page, or of a dialog that opened', () => {
    const box = put(`<button id="opener"></button><input id="page">
      <div data-base-ui-portal><div data-closed><input id="closing"></div></div>
      <div data-base-ui-portal><div data-open><input id="opened"></div></div>`)
    const at = (id: string) => box.querySelector<HTMLElement>(`#${id}`)!.focus()
    at('opener')
    const { result } = renderHook(() => useFinalFocus<string>(undefined))
    const back = result.current as (type: string) => boolean
    expect(back('escape')).toBe(true)
    at('closing')
    expect(back('escape')).toBe(true)
    at('page')
    expect(back('escape')).toBe(false)
    at('opened')
    expect(back('escape')).toBe(false)
    box.remove()
  })
})
