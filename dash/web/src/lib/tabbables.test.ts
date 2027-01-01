import { readFileSync } from 'node:fs'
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

  // dockview draws an extension's frame over its group, and lays one of a closed pane out with no width, or no height: what
  // is typed after a Tab into it went nowhere that anybody could see.
  it('passes by the frame of a closed pane', () => {
    const [rule] = readFileSync('src/workbench/dock.css', 'utf8').match(/^\.dv-render-overlay:is\([^{]*\{[^}]*\}/m) ?? []
    document.body.innerHTML = `
      <style>${rule}</style>
      <div class="dv-render-overlay" style="width: 900px; height: 700px; left: 0px"><iframe id="page"></iframe></div>
      <div class="dv-render-overlay" style="width: 0px; height: 700px; left: 900px"><iframe id="pane"></iframe></div>
      <div class="dv-render-overlay" style="width: 900px; height: 0px"><iframe id="drawer"></iframe></div>`
    expect(tabbables(document).map((el) => el.id)).toEqual(['page'])
  })
})
