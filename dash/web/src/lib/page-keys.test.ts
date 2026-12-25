// The keys that read on, in the app: which part of the page they are for, and that the ring stays away meanwhile.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readOn } from './page-keys'
import { heedPresses } from './pressed'

const stops: (() => void)[] = []
const at = (what: string) => document.querySelector<HTMLElement>(what)!
const went: string[] = []

function lay(html: string) {
  document.body.innerHTML = html
  for (const el of document.querySelectorAll<HTMLElement>('.dv-groupview, [data-base-ui-portal], main')) {
    el.getBoundingClientRect = () => new DOMRect(0, 0, 500, 500)
    el.getClientRects = () => [new DOMRect(0, 0, 500, 500)] as unknown as DOMRectList
  }
  for (const el of document.querySelectorAll<HTMLElement>('[id]')) {
    Object.defineProperties(el, { clientHeight: { value: 400 }, scrollHeight: { value: el.dataset.whole === undefined ? 1000 : 400 } })
    el.style.overflowY = 'auto'
    el.getBoundingClientRect = () => new DOMRect(0, 0, 500, 400)
    el.scrollTo = (() => went.push(el.id)) as typeof el.scrollTo
  }
}
const press = (key: string) => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  went.length = 0
  stops.push(heedPresses(window), readOn(window))
})
afterEach(() => {
  while (stops.length) stops.pop()!()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

const DESK = `
  <header><a role="tab" aria-selected="true" tabindex="0">Tasks</a></header>
  <main>
    <div class="dv-groupview"><div role="tab" aria-selected="true" tabindex="0" class="dv-tab">Session</div><div id="beside"></div></div>
    <div class="dv-groupview dv-active-group"><div id="front"></div></div>
  </main>`

describe('the keys that read on', () => {
  it('are for the panel in front from the page’s tab above it, and for its own from a panel’s tab', () => {
    lay(DESK)
    at('header a').focus()
    press('PageDown')
    at('.dv-tab').focus()
    press(' ')
    expect(went).toEqual(['front', 'beside'])
  })

  it('are for what is open over the page, and for all of a page that has no panel', () => {
    lay(`${DESK}<div data-base-ui-portal><button>Close</button><div id="over"></div></div>`)
    at('button').focus()
    press('PageDown')
    lay('<main><div id="all"></div></main>')
    press('PageDown')
    expect(went).toEqual(['over', 'all'])
  })

  const table = (rows: string, more = '') =>
    `<header><a role="tab" aria-selected="true" tabindex="0">Tasks</a></header>
     <main><div id="part" ${more}><table role="grid" tabindex="0"><tbody>${rows}</tbody></table></div></main>`
  const goesTo = (key: string) => {
    const heard: string[] = []
    at('table').addEventListener('keydown', (event) => heard.push(event.key))
    at('header a').focus()
    press(key)
    return [document.activeElement?.tagName, ...heard]
  }

  it('go into a page’s table, which one goes through row by row, and take the key along', () => {
    lay(table('<tr data-row="1"></tr>'))
    expect(goesTo('ArrowDown')).toEqual(['TABLE', 'ArrowDown'])
    expect(goesTo('End')).toEqual(['TABLE', 'End'])
    lay(table('<tr data-row="1"></tr>', 'data-whole')) // all of it shows
    expect(goesTo('ArrowDown')).toEqual(['TABLE', 'ArrowDown'])
    expect(went).toEqual([])
  })

  it('scroll a table by the space bar, which ticks a row in it, and one that has no rows', () => {
    lay(table('<tr data-row="1"></tr>'))
    expect(goesTo(' ')).toEqual(['A'])
    lay(table(''))
    expect(goesTo('ArrowDown')).toEqual(['A'])
    expect(went).toEqual(['part', 'part'])
  })

  it('bring no ring after a press with the pointer, as any other key does', () => {
    lay(DESK)
    const marked = () => 'pressed' in document.documentElement.dataset
    at('#front').dispatchEvent(new Event('pointerdown', { bubbles: true }))
    press('PageDown')
    expect(marked()).toBe(true)
    press('Tab')
    expect(marked()).toBe(false)
    press('PageDown')
    expect(marked()).toBe(false)
  })
})
