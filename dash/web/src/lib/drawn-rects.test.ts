// An older WebKit says where a thing is in the thing's own pixels, and is taught to say where it is drawn (drawn-rects.ts). A
// test lays nothing out, so what the browser measures is played here.
import { afterEach, expect, it, vi } from 'vitest'
import { sayWhereDrawn } from './drawn-rects'

const kinds = [Element, Range] as const
const own = kinds.map((kind) => [kind, kind.prototype.getBoundingClientRect, kind.prototype.getClientRects] as const)
afterEach(() => {
  for (const [kind, one, all] of own) Object.assign(kind.prototype, { getBoundingClientRect: one, getClientRects: all })
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

// drawnBy plays a browser: everything is drawn at 90, 45 and is 180 by 36 large; one that is old says it divided by the zoom.
const zoomOf = (el: Element | null): number => (el ? (Number(getComputedStyle(el).zoom) || 1) * zoomOf(el.parentElement ?? ((el.getRootNode() as ShadowRoot).host as Element | undefined) ?? null) : 1)
function drawnBy(old: boolean) {
  const rectOf = (el: Element) => {
    const by = old ? zoomOf(el) : 1
    return el.matches('[style*="width: 100px"]') ? new DOMRect(0, 0, 50 / by, 1) : new DOMRect(90 / by, 45 / by, 180 / by, 36 / by)
  }
  const elementOf = (of: Element | Range) => (of instanceof Range ? of.startContainer.parentElement! : of)
  for (const kind of kinds) {
    kind.prototype.getBoundingClientRect = function (this: Element | Range) {
      return rectOf(elementOf(this))
    }
    kind.prototype.getClientRects = function (this: Element | Range) {
      return [rectOf(elementOf(this))] as unknown as DOMRectList
    }
  }
  return kinds.map((kind) => kind.prototype.getBoundingClientRect)
}

const at = ({ x, y, width, height }: DOMRect) => [x, y, width, height].map((n) => Math.round(n * 1000) / 1000)
const DRAWN = [90, 45, 180, 36]

function page(zoom: string) {
  document.body.innerHTML = `<div id="root" style="zoom: ${zoom}"><button>Send</button></div><p>Beside it</p>`
  return document.querySelector('button')!
}

it('leaves a browser alone that says where a thing is drawn, and one that lays nothing out', () => {
  const before = drawnBy(false)
  sayWhereDrawn()
  expect(kinds.map((kind) => kind.prototype.getBoundingClientRect)).toEqual(before)
  for (const kind of kinds) kind.prototype.getBoundingClientRect = () => new DOMRect()
  const none = kinds.map((kind) => kind.prototype.getBoundingClientRect)
  sayWhereDrawn()
  expect(kinds.map((kind) => kind.prototype.getBoundingClientRect)).toEqual(none)
  expect(document.body.innerHTML).toBe('')
})

it('has an older WebKit say where a thing is drawn, at every size of the interface', () => {
  drawnBy(true)
  const key = page('0.9')
  expect(at(key.getBoundingClientRect())).toEqual([100, 50, 200, 40])
  sayWhereDrawn()
  expect(at(key.getBoundingClientRect())).toEqual(DRAWN)
  expect(at(document.querySelector('p')!.getBoundingClientRect())).toEqual(DRAWN)
  for (const zoom of ['0.75', '1', '1.25']) expect(at(page(zoom).getBoundingClientRect())).toEqual(DRAWN)
})

it('has it say so of the lines of a text, and of words in it', () => {
  drawnBy(true)
  const key = page('0.9')
  sayWhereDrawn()
  const words = document.createRange()
  words.selectNodeContents(key.firstChild!)
  expect(at(words.getBoundingClientRect())).toEqual(DRAWN)
  for (const lines of [key.getClientRects(), words.getClientRects()]) {
    expect([...lines].map(at)).toEqual([DRAWN])
    expect([lines.length, at(lines.item(0)!), lines.item(1)]).toEqual([1, DRAWN, null])
  }
})

it('counts each zoom that a thing is in, through a shadow root too', () => {
  drawnBy(true)
  page('0.9')
  const host = document.querySelector('button')!.parentElement!.appendChild(document.createElement('div'))
  host.style.zoom = '0.5'
  host.attachShadow({ mode: 'open' }).innerHTML = '<b style="zoom: 2">in it</b>'
  const inside = host.shadowRoot!.querySelector('b')!
  expect(at(inside.getBoundingClientRect())).toEqual([100, 50, 200, 40])
  sayWhereDrawn()
  expect(at(inside.getBoundingClientRect())).toEqual(DRAWN)
})
