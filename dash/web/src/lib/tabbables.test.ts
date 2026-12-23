import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tabbables } from './tabbables'

// jsdom lays nothing out: every element counts as shown unless it is display: none.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    const rects = this.style.display === 'none' ? [] : [new DOMRect(0, 0, 10, 10)]
    return rects as unknown as DOMRectList
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('tabbables', () => {
  it('lists the stops in the page order, leaving out what is disabled, hidden or taken out', () => {
    document.body.innerHTML = `
      <button id="a">a</button><button disabled>b</button><div tabindex="-1">c</div>
      <div aria-hidden="true"><button>d</button></div><button style="display: none">e</button>
      <div style="visibility: hidden"><button>in a closed dock</button></div>
      <a href="#x" id="f">f</a><span>g</span><input type="hidden"><input id="h">`
    expect(tabbables(document).map((el) => el.id)).toEqual(['a', 'f', 'h'])
  })
})
