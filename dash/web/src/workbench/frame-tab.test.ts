// Tab through an extension's frame where it shows (X28): the frame comes right after its group's tab and
// buttons, though dockview draws it from the end of the page.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FOCUS_ENTER, leaveFrame, leaveInline, listenForTab, tabbables, tabInto, type DockLike } from './frame-tab'

// jsdom lays nothing out: every element counts as shown unless it is display: none.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    const rects = this.style.display === 'none' ? [] : [new DOMRect(0, 0, 10, 10)]
    return rects as unknown as DOMRectList
  })
  // jsdom has no window focus; a frame's window is focused in the browser.
  vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockReturnValue({ focus: () => {} } as unknown as Window)
})
afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

// page lays out two groups, the first showing an extension's frame from a layer at the end of the page,
// as dockview's 'always' renderer does, and the second one of the app's own panels.
function page() {
  document.body.innerHTML = `
    <div id="g1"><div class="dv-tab" tabindex="0">Gallery</div><button>More</button><button>Maximise</button></div>
    <div id="g2"><div class="dv-tab" tabindex="0">Extensions</div><button>Turn on</button></div>
    <footer><button>Status</button></footer>
    <div class="dv-render-overlay"><div id="c1"><iframe data-slot="extension-frame" title="Kit gallery, Starter"></iframe></div></div>`
  const q = (s: string) => document.querySelector<HTMLElement>(s)!
  const frame = q('iframe') as HTMLIFrameElement
  const dock: DockLike = {
    groups: [
      { element: q('#g1'), activePanel: { api: { renderer: 'always' }, view: { content: { element: q('#c1') } } } },
      { element: q('#g2'), activePanel: { api: { renderer: 'onlyWhenVisible' }, view: { content: { element: q('#g2') } } } },
    ],
  }
  return { q, frame, dock }
}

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

describe('tabInto', () => {
  it('goes into the frame after its group\'s last button, and into its end from what follows the group', () => {
    const { q, frame, dock } = page()
    const [maximise] = [...q('#g1').querySelectorAll('button')].slice(-1)
    expect(tabInto(dock, document, maximise, false)).toEqual({ frame, from: 'start' })
    expect(tabInto(dock, document, q('#g2 .dv-tab'), true)).toEqual({ frame, from: 'end' })
  })

  it('seats the frame of a group whose tabs are hidden after the page header\'s tab row', () => {
    document.body.innerHTML = `
      <div data-slot="page-tabs-row" data-front="gallery"><div role="tab" tabindex="0">Gallery</div><button>More actions</button></div>
      <div id="g1"><div class="dv-tab" tabindex="0" style="display: none">Gallery</div></div>
      <div id="g2"><div class="dv-tab" tabindex="0">Extensions</div></div>
      <div class="dv-render-overlay"><div id="c1"><iframe data-slot="extension-frame" title="Kit gallery, Starter"></iframe></div></div>`
    const q = (s: string) => document.querySelector<HTMLElement>(s)!
    const frame = q('iframe') as HTMLIFrameElement
    const dock: DockLike = {
      groups: [
        { element: q('#g1'), activePanel: { id: 'gallery', api: { renderer: 'always' }, view: { content: { element: q('#c1') } } } },
        { element: q('#g2'), activePanel: { id: 'extensions', api: { renderer: 'onlyWhenVisible' }, view: { content: { element: q('#g2') } } } },
      ],
    }
    const more = q('[data-slot="page-tabs-row"] button')
    expect(tabInto(dock, document, more, false)).toEqual({ frame, from: 'start' })
    expect(leaveFrame(dock, frame, true)).toBe(true)
    expect(document.activeElement).toBe(more)
    // Another panel in front: the row is not this frame's.
    q('[data-slot="page-tabs-row"]').dataset.front = 'other'
    expect(tabInto(dock, document, more, false)).toBeNull()
  })

  it.each([
    ['an extension\'s page, which shows no tabs', ''],
    ['a page with a row of its own', '<div data-slot="page-tabs-row"><button>Undo</button></div>'],
  ])('seats the frame after the page header on %s', (_, row) => {
    document.body.innerHTML = `
      <nav><button>Home</button></nav>
      <div data-slot="page-header"><button>Back</button><button>Search</button>${row}</div>
      <div id="g1"><div class="dv-tab" tabindex="0" style="display: none">Design</div></div>
      <footer><button>Status</button></footer>
      <div class="dv-render-overlay"><div id="c1"><iframe data-slot="extension-frame" title="Design"></iframe></div></div>`
    const q = (s: string) => document.querySelector<HTMLElement>(s)!
    const frame = q('iframe') as HTMLIFrameElement
    const dock: DockLike = {
      groups: [{ element: q('#g1'), activePanel: { id: 'design', api: { renderer: 'always' }, view: { content: { element: q('#c1') } } } }],
    }
    const last = [...q('[data-slot="page-header"]').querySelectorAll('button')].at(-1)!
    const status = q('footer button')
    expect(tabInto(dock, document, last, false)).toEqual({ frame, from: 'start' })
    expect(tabInto(dock, document, status, true)).toEqual({ frame, from: 'end' })
    expect(leaveFrame(dock, frame, true)).toBe(true)
    expect(document.activeElement).toBe(last)
    expect(leaveFrame(dock, frame, false)).toBe(true)
    expect(document.activeElement).toBe(status)
    // Nothing follows: on from the start of the page, never held in the frame.
    status.remove()
    expect(leaveFrame(dock, frame, false)).toBe(true)
    expect(document.activeElement?.textContent).toBe('Home')
  })

  it('leaves every other Tab alone', () => {
    const { q, dock } = page()
    expect(tabInto(dock, document, q('#g1 .dv-tab'), false)).toBeNull()
    expect(tabInto(dock, document, q('#g2 .dv-tab'), false)).toBeNull()
    expect(tabInto(dock, document, q('footer button'), true)).toBeNull()
    expect(tabInto(dock, document, null, false)).toBeNull()
  })

  it('skips a frame that is not shown', () => {
    const { q, frame, dock } = page()
    frame.style.display = 'none'
    const [maximise] = [...q('#g1').querySelectorAll('button')].slice(-1)
    expect(tabInto(dock, document, maximise, false)).toBeNull()
  })
})

describe('leaveFrame', () => {
  it('goes on to what follows the group, or back to its last button', () => {
    const { q, frame, dock } = page()
    expect(leaveFrame(dock, frame, false)).toBe(true)
    expect(document.activeElement).toBe(q('#g2 .dv-tab'))
    expect(leaveFrame(dock, frame, true)).toBe(true)
    expect(document.activeElement?.textContent).toBe('Maximise')
  })

  it('answers false for a frame with no place in the dock', () => {
    const { dock } = page()
    const other = document.createElement('iframe')
    document.body.append(other)
    expect(leaveFrame(dock, other, false)).toBe(false)
  })

  it('enters the next frame at its start when one follows', () => {
    const { q, frame, dock } = page()
    const second = document.createElement('iframe')
    second.dataset.slot = 'extension-frame'
    q('#g2').replaceChildren(Object.assign(document.createElement('div'), { className: 'dv-tab', tabIndex: 0 }))
    q('#g1').after(Object.assign(document.createElement('div'), { id: 'mid' }))
    q('#mid').append(second)
    const told: string[] = []
    second.addEventListener(FOCUS_ENTER, (e) => told.push((e as CustomEvent<{ from: string }>).detail.from))
    expect(leaveFrame(dock, frame, false)).toBe(true)
    expect(told).toEqual(['start'])
  })
})

describe('listenForTab', () => {
  it('takes a Tab into the frame and tells the frame where it came in', () => {
    const { q, frame, dock } = page()
    const told: string[] = []
    frame.addEventListener(FOCUS_ENTER, (e) => told.push((e as CustomEvent<{ from: string }>).detail.from))
    const stop = listenForTab(document, () => dock)
    const maximise = [...q('#g1').querySelectorAll('button')].slice(-1)[0]
    maximise.focus()
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    maximise.dispatchEvent(tab)
    expect(tab.defaultPrevented).toBe(true)
    q('#g2 .dv-tab').focus()
    const back = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })
    q('#g2 .dv-tab').dispatchEvent(back)
    expect(back.defaultPrevented).toBe(true)
    const chord = new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true, cancelable: true })
    maximise.focus()
    maximise.dispatchEvent(chord)
    expect(chord.defaultPrevented).toBe(false)
    expect(told).toEqual(['start', 'end'])
    stop()
    const after = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    maximise.dispatchEvent(after)
    expect(after.defaultPrevented).toBe(false)
  })
})

describe('leaveInline', () => {
  it('goes on from a frame that is in the page where it shows: to the stop after it, or back to the one before', () => {
    document.body.innerHTML = `
      <button id="fold">Deploys</button>
      <iframe id="section" data-slot="piece-frame" title="Deploys, Harbor"></iframe>
      <button disabled>Off</button><button id="next">Open</button>`
    const q = (s: string) => document.querySelector<HTMLElement>(s)!
    const frame = q('#section') as HTMLIFrameElement
    expect(leaveInline(frame, false)).toBe(true)
    expect(document.activeElement).toBe(q('#next'))
    expect(leaveInline(frame, true)).toBe(true)
    expect(document.activeElement).toBe(q('#fold'))
    // Nothing follows it: the browser's own Tab goes on.
    q('#next').remove()
    expect(leaveInline(frame, false)).toBe(false)
    frame.hidden = true
    expect(leaveInline(frame, true)).toBe(false)
  })
})
