// What an element is, whichever window made it. A window of the app's own makes what opens in it, and none of that is an
// instance of this window's HTMLElement.
export const isElement = (at: unknown): at is HTMLElement => (at as Node | null)?.nodeType === 1
export const isFrame = (at: unknown): at is HTMLIFrameElement => isElement(at) && at.tagName === 'IFRAME'
