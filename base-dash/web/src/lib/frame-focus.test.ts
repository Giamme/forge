// The keys into an extension's frame: through its window in Chrome, through the element elsewhere.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { intoFrame, returnFocus } from './frame-focus'

const said = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'userActivation')! // as in Chrome (test/setup.ts)
let frame: HTMLIFrameElement
let byWindow: ReturnType<typeof vi.spyOn>
let byElement: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  frame = document.createElement('iframe')
  document.body.append(frame)
  byWindow = vi.spyOn(frame.contentWindow!, 'focus').mockImplementation(() => {})
  byElement = vi.spyOn(frame, 'focus')
})
afterEach(() => {
  frame.remove()
  Object.defineProperty(MessageEvent.prototype, 'userActivation', said)
})

describe('intoFrame', () => {
  it('goes the way that the browser takes', () => {
    intoFrame(frame)
    expect(byWindow).toHaveBeenCalledOnce()
    expect(byElement).not.toHaveBeenCalled()
    delete (MessageEvent.prototype as unknown as Record<string, unknown>).userActivation
    intoFrame(frame)
    expect(byWindow).toHaveBeenCalledOnce()
    expect(byElement).toHaveBeenCalledOnce()
    expect(frame).toHaveFocus()
  })

  it('says whether the frame has them: other browsers give none to one that is not drawn yet', () => {
    expect(intoFrame(frame)).toBe(true)
    delete (MessageEvent.prototype as unknown as Record<string, unknown>).userActivation
    byElement.mockImplementationOnce(() => {})
    expect([intoFrame(frame), intoFrame(frame), intoFrame(null)]).toEqual([false, true, false])
  })

  it('leaves a frame alone that has them', () => {
    frame.focus()
    byElement.mockClear()
    intoFrame(frame)
    intoFrame(null)
    expect(byWindow).not.toHaveBeenCalled()
    expect(byElement).not.toHaveBeenCalled()
  })
})

describe('returnFocus', () => {
  it('puts the focus back into a frame itself, and tells Base UI to leave it', () => {
    expect(returnFocus(frame)).toBe(false)
    expect(byWindow).toHaveBeenCalledOnce()
    expect(byElement).not.toHaveBeenCalled()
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
