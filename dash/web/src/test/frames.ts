// Where the person is, for the tests of an extension's frames: jsdom sends no press from inside a frame.
import { act } from '@testing-library/react'

// pressIn is a press in an extension's page as the app's page sees it: the focus goes to its frame, and the kit there
// tells of it, for which the browser vouches.
export function pressIn(frame: HTMLElement) {
  const told = new MessageEvent('message', { data: { forge: 'pressed', key: false }, source: (frame as HTMLIFrameElement).contentWindow })
  Object.defineProperty(told, 'userActivation', { value: { isActive: true, hasBeenActive: true } })
  act(() => {
    frame.focus()
    window.dispatchEvent(told)
  })
}

// pressOnPage is a press on a key of the app's own page.
export function pressOnPage() {
  const key = document.createElement('button')
  document.body.append(key)
  act(() => {
    key.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    key.focus()
  })
  key.remove()
}
