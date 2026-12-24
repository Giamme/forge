// The colours of what is picked in Design, and of all that is in it: which there are, another one in the place of one, and the
// rows of the right pane that do that.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { colorsIn, recolor } from '../../../internal/extensions/builtin/design/doc/colors.js'
import { tokensOf } from '../../../internal/extensions/builtin/design/doc/tokens.js'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { nothing } from '../../../internal/extensions/kit/html.js'
import { studioOf } from './drawn-frame.js'

const TOKENS = ':root { --ink: #222; --accent: #1f7a5c; --paper: #FFF; --space-2: 8px; --sky: linear-gradient(#abc, #fff); }\nbody { color: var(--ink); background: var(--paper); }\n'
const CSS = `      .card { background: #fff; border: 1px solid #DDD; }
      .card h2 { color: var(--accent); }
      .wide { background: linear-gradient(to right, var(--accent, #000) 10%, rgba(0, 0, 0, 0.5)), url("red.png") #abc; }
      .none { border: 0 solid #f00; background: var(--sky); box-shadow: 0 1px 2px #DDD; }
`
const BODY = `<main id="main">
      <article id="one" class="card"><h2 id="t1">Tea</h2><p id="p1">Green</p></article>
      <article id="two" class="card"><h2 id="t2">Pot</h2><p id="p2" style="color: #ddd">Iron</p></article>
      <div id="wide" class="wide"></div><div id="none" class="none">A</div>
      <svg id="leaf" viewBox="0 0 24 24"><path id="path" fill="#1F7A5C" stroke="currentColor" d="M0 0"/></svg>
    </main>`
const line = { borderTopWidth: '1px', borderRightWidth: '1px', borderBottomWidth: '1px', borderLeftWidth: '1px', borderTopStyle: 'solid', borderRightStyle: 'solid', borderBottomStyle: 'solid', borderLeftStyle: 'solid' }

let on
const view = (frame = 'home') => on.studio.canvas.viewOf(frame)
const of = (...ids) => colorsIn(view(), ids.map((id) => on.key(id)), tokensOf(on.board))
const names = (list) => Object.fromEntries(list.map(({ value, uses }) => [value, uses.map(({ key, name }) => `${view().el(key).id || view().el(key).localName} ${name}`)]))
const change = async (list, value, to) => {
  const one = list.find((it) => it.value === value)
  await on.board.change('Another colour', 'person', (draft) => recolor(draft, one, to))
  return on.text()
}

beforeEach(async () => {
  on = await studioOf({ home: [BODY, CSS] }, { home: { styles: { one: line, two: line, none: { borderTopStyle: 'solid' } } } }, { 'shop/tokens.css': TOKENS })
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe('the colours of what is picked', () => {
  it('are those that show, as tokens and written out, the most used first', () => {
    const list = of('main')
    expect(list.map(({ value, keys }) => [value, keys.length])).toEqual([['#dddddd', 4], ['var(--accent)', 3], ['#ffffff', 2], ['#aabbcc', 1], ['rgba(0, 0, 0, 0.5)', 1], ['#1f7a5c', 1], ['var(--ink)', 1]])
    const uses = names(list)
    expect(uses['var(--accent)']).toEqual(['t1 color', 't2 color', 'wide background-image'])
    expect(uses['#1f7a5c']).toEqual(['path fill'])
    // A line of no width, a token that is a picture and an address are no colours; the words have theirs from the page.
    expect(uses['#ff0000']).toBeUndefined()
    expect(uses['var(--ink)']).toEqual(['main color'])
  })
  it('are of the things picked alone', () => {
    expect(names(of('one'))).toEqual({
      '#ffffff': ['one background-color'],
      '#dddddd': ['top', 'right', 'bottom', 'left'].map((side) => `one border-${side}-color`),
      'var(--accent)': ['t1 color'],
      'var(--ink)': ['one color'],
    })
    expect(of('p2').map(({ value }) => value)).toEqual(['#dddddd'])
  })
})

describe('another colour in the place of one', () => {
  it('goes into the rule where all that the rule finds is picked, in the words it had', async () => {
    const text = await change(of('main'), '#dddddd', 'var(--ink)')
    expect(text).toContain('.card { background: #fff; border: 1px solid var(--ink); }')
    expect(text).toContain('box-shadow: 0 1px 2px var(--ink)')
    expect(text).toContain('<p id="p2" style="color: var(--ink)">')
    expect(text).toContain('<article id="one" class="card"><h2 id="t1">')
  })
  it('stands on the thing itself where others share the rule', async () => {
    const text = await change(of('one'), 'var(--accent)', '#c00')
    expect(text).toContain('.card h2 { color: var(--accent); }')
    expect(text).toContain('<h2 id="t1" style="color: #c00">')
    expect(text).toContain('<h2 id="t2">')
    const lined = await change(of('one'), '#dddddd', '#c00')
    expect(lined).toContain('<article id="one" class="card" style="border-color: #c00">')
    // The words that take their colour from the page say it where they are picked.
    expect(await change(of('one'), 'var(--ink)', '#c00')).toMatch(/<article id="one" class="card" style="border-color: #c00; color: #c00">/)
  })
  it('changes one colour of a gradient, and the tag of a drawing', async () => {
    const text = await change(of('wide'), 'var(--accent)', '#c00')
    expect(text).toContain('.wide { background: linear-gradient(to right, #c00 10%, rgba(0, 0, 0, 0.5)), url("red.png") #abc; }')
    expect(await change(of('leaf'), '#1f7a5c', 'var(--accent)')).toContain('<path id="path" fill="var(--accent)" stroke="currentColor"')
  })
})

describe('the rows in the right pane', () => {
  let el
  let inspector
  const rows = () => [...el.querySelectorAll('.recolor fd-color')].map((one) => [one.getAttribute('label'), one.value])
  const say = (i, type, value) => el.querySelectorAll('.recolor fd-color')[i].dispatchEvent(new CustomEvent(type, { detail: { value } }))
  beforeEach(() => {
    el = document.body.appendChild(document.createElement('div'))
    inspector = new Inspector(on.studio, el, { components: () => nothing, board: () => '' })
    inspector.open.add('colors')
    on.studio.paint = () => inspector.draw()
  })
  afterEach(() => on.studio.close())
  const pick = (...ids) => (on.pick(ids), on.studio.now())

  it('are there for what has something in it, and for several things', () => {
    pick('t1')
    expect(el.textContent).not.toContain('Colours in it')
    pick('one')
    expect(rows()).toEqual([['#ffffff, in 1 place', '#ffffff'], ['#dddddd, in 1 place', '#dddddd'], ['accent, in 1 place', 'var(--accent)'], ['ink, in 1 place', 'var(--ink)']])
    pick('t1', 't2')
    expect(rows()).toEqual([['accent, in 2 places', 'var(--accent)']])
  })
  it('come with a press on their heading, also where the page draws before the browser tells of it', () => {
    inspector.open.delete('colors')
    pick('t1', 't2')
    const summary = () => [...el.querySelectorAll('summary')].find((one) => one.textContent.startsWith('Colours in it'))
    for (const open of [true, false, true]) {
      summary().click()
      on.studio.draw()
      on.studio.now()
      expect([summary().parentElement.open, rows().length]).toEqual([open, open ? 1 : 0])
    }
  })
  it('show what is pulled, and write it once as one step', async () => {
    pick('t1', 't2')
    say(0, 'input', '#00f')
    on.studio.now()
    expect(rows()).toEqual([['accent, in 2 places', '#00f']])
    expect(on.board.steps.list).toHaveLength(0)
    say(0, 'change', '#00f')
    await on.board.busy
    on.studio.now()
    expect(await on.text()).toContain('.card h2 { color: #00f; }')
    expect(rows()).toEqual([['#0000ff, in 2 places', '#0000ff']])
    say(0, 'change', '#0f0')
    await on.board.busy
    expect(on.board.steps.list.map(({ title }) => title)).toEqual(['Another colour for accent in 2 places'])
    on.studio.undo()
    expect(await on.text()).toContain('.card h2 { color: var(--accent); }')
  })
  it('pick what has a colour: a drawing for its lines, a frame for its page', async () => {
    pick(null)
    const press = (words) => el.querySelector(`.recolor button[aria-label$="with ${words}"]`).click()
    press('accent')
    expect(on.studio.picked.map(({ key }) => view().el(key).id)).toEqual(['t1', 't2', 'wide'])
    pick('main')
    press('#1f7a5c')
    expect(on.studio.picked.map(({ key }) => view().el(key).id)).toEqual(['leaf'])
    pick(null)
    press('paper')
    expect(on.studio.picked).toEqual([{ frame: 'home', key: null }])
  })
})
