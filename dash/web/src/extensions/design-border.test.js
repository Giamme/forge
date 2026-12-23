// The border of a box in Design's right pane: one line all around, or each side by itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { rulesOf, said } from '../../../internal/extensions/builtin/design/doc/style.js'
import { nothing } from '../../../internal/extensions/kit/html.js'
import { studioOf } from './drawn-frame.js'

let made
let el
const all = (label) => [...el.querySelectorAll('[label], [aria-label], [tip]')].filter((one) => [one.getAttribute('label'), one.getAttribute('aria-label'), one.getAttribute('tip')].includes(label))
const [labelled, has] = [(label) => all(label)[0], (label) => all(label).length > 0]
const settle = async () => {
  await made.board.busy
  made.studio.now()
}
const set = async (label, value, type = 'change') => {
  labelled(label).dispatchEvent(new CustomEvent(type, { bubbles: true, detail: { value } }))
  await settle()
}
const press = async (label) => {
  labelled(label).click()
  await settle()
}
const css = async (selector = '.box') => new RegExp(`${selector.replace('.', '\\.')} \\{([^}]*)\\}`).exec(await made.text())[1].trim().split(/;\s*/).filter(Boolean)
const SIDES = ['top', 'right', 'bottom', 'left'].map((side) => `Border width: ${side}`)
const widths = () => SIDES.map((side) => labelled(side).value)

// What a browser makes of a border: a side without a line has no width, whatever is said of it.
const drawn = (view) => {
  const { shows } = view
  view.shows = (key, name) => {
    const [, side, part] = /^border-(\w+)-(width|style|color)$/.exec(name) ?? []
    if (!part) return shows(key, name)
    const now = (one) => said(rulesOf(view, key), `border-${side}-${one}`)?.value
    const style = now('style') ?? 'none'
    return { style, width: style === 'none' ? '0px' : now('width'), color: now('color') ?? 'rgb(0, 0, 0)' }[part]
  }
  return view
}
const begin = async (box, { more = '', body = '<div class="box" id="box"></div>' } = {}) => {
  made = await studioOf({ home: [body, `      .box { ${box} }\n${more}`] }, {}, { 'shop/tokens.css': ':root {\n  --ink: #222222;\n  --line: #dddddd;\n}\n' })
  const { viewOf } = made.studio.canvas
  made.studio.canvas.viewOf = (id) => drawn(viewOf(id))
  el = document.body.appendChild(document.createElement('div'))
  const inspector = new Inspector(made.studio, el, { components: () => nothing, board: () => {} })
  made.studio.paint = () => inspector.draw()
  made.pick(['box'])
  made.studio.now()
}
beforeEach(() => vi.stubGlobal('CSS', { supports: () => true }))
afterEach(() => {
  made.studio.close()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('a border', () => {
  it('has one colour, one width and one line all around, written where it is said', async () => {
    await begin('border: 1px solid var(--line)')
    expect(has(SIDES[0])).toBe(false)
    await set('Border colour', 'var(--ink)')
    expect(await css()).toEqual(['border: 1px solid var(--ink)'])
    await set('Border width', 3)
    expect(await css()).toEqual(['border: 3px solid var(--ink)'])
    await set('Line', 'dashed')
    expect(await css()).toEqual(['border: 3px dashed var(--ink)'])
  })

  it('that others have too gets another colour on every side of this one', async () => {
    await begin('color: red', { more: '      .card { border: 1px solid var(--line) }\n', body: '<div class="card box" id="box"></div><div class="card"></div>' })
    await set('Border colour', 'var(--ink)')
    expect(await made.text()).toContain('<div class="card box" id="box" style="border-color: var(--ink)">')
    expect(await css('.card')).toEqual(['border: 1px solid var(--line)'])
  })

  it('is taken away and put back', async () => {
    await begin('border: 1px solid var(--line); border-bottom: 2px solid red; color: red')
    await press('Take the border away')
    expect(await css()).toEqual(['color: red'])
    await press('Add a border')
    expect(await css()).toEqual(['color: red', 'border: 1px solid var(--line)'])
  })
})

describe('a line on one side', () => {
  it('shows as what it is, and is changed where it is said', async () => {
    await begin('border-bottom: 2px solid var(--line)')
    expect(widths()).toEqual([0, 0, 2, 0])
    expect(labelled('Border colour').value).toBe('var(--line)')
    await set('Border colour', 'var(--ink)')
    expect(await css()).toEqual(['border-bottom: 2px solid var(--ink)'])
    await set('Line', 'dotted')
    await set(SIDES[2], 1)
    expect(await css()).toEqual(['border-bottom: 1px dotted var(--ink)'])
  })

  it('is taken away whole', async () => {
    await begin('border-bottom: 2px solid var(--line); color: red')
    await press('Take the border away')
    expect(await css()).toEqual(['color: red'])
  })

  it('is what is left of a border when the others go', async () => {
    await begin('border: 1px solid var(--line)')
    await press('A line for each side')
    for (const side of [SIDES[0], SIDES[1], SIDES[3]]) await set(side, 0)
    expect(await css()).toEqual(['border: 1px solid var(--line)', 'border-top: 0', 'border-right: 0', 'border-left: 0'])
    expect(widths()).toEqual([0, 0, 1, 0])
  })

  it('gets one like it on another side', async () => {
    await begin('border-bottom: 2px dashed var(--line)')
    await set(SIDES[0], 1)
    expect(await css()).toEqual(['border-bottom: 2px dashed var(--line)', 'border-top: 1px dashed var(--line)'])
    await set(SIDES[2], 0)
    expect(await css()).toEqual(['border-bottom: 0', 'border-top: 1px dashed var(--line)'])
  })
})
