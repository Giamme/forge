// The right pane on a frame that shows its page at another width than the first one of it: whether a change holds at every
// size or only there, what is said only there, and the way back.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hide } from '../../../internal/extensions/builtin/design/view/commands.js'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { nothing } from '../../../internal/extensions/kit/html.js'
import { studioOf } from './drawn-frame.js'

const CSS = '      #title { font-size: 60px; }\n      #note { color: red; }\n'
const BOARD = {
  'shop/board.json': JSON.stringify({
    forge_design_board: 1,
    name: 'Shop',
    tokens: 'tokens.css',
    frames: [['home', 1280], ['home-phone', 390]].map(([id, width], i) => ({ id, title: id, file: 'frames/home.html', x: i * 2000, y: 0, width, height: 800 })),
  }),
}

let on
let el
const $ = (selector) => el.querySelector(selector)
const SIZES = '[label="At which sizes a change holds"]'
const css = async () => (await on.text()).match(/<style>\n([\s\S]*?) *<\/style>/)[1].replace(/^ {6}/gm, '')
const pick = (id, frame) => {
  on.pick([id], frame)
  on.studio.now()
}
const chips = () => [...el.querySelectorAll('.where .chip')].map((chip) => chip.getAttribute('aria-label'))
const captions = () => [...el.querySelectorAll('.where > .fd-caption')].map((one) => one.textContent)
const press = async (label) => {
  $(`.where .chip[aria-label^="${label}"]`).click()
  await on.board.busy
  on.studio.now()
}
const set = async (title, values) => {
  await on.studio.style(title, values)
  await on.board.busy
  on.studio.now()
}

beforeEach(async () => {
  on = await studioOf({ home: ['<h1 id="title">Tea</h1>\n    <p id="note">Green</p>', CSS] }, {}, BOARD)
  el = document.body.appendChild(document.createElement('div'))
  const inspector = new Inspector(on.studio, el, { components: () => nothing, board: () => '' })
  on.studio.paint = () => inspector.draw()
})
afterEach(() => {
  on.studio.close()
  document.body.replaceChildren()
})

describe('a change on the phone’s frame', () => {
  it('holds up to there alone, unless a person says otherwise', async () => {
    pick('title', 'home-phone')
    expect($(SIZES).options).toEqual([{ value: 'every', title: 'Every size' }, { value: 'here', title: 'Up to 768 px' }])
    expect($(SIZES).value).toBe('here')
    await set('Type size', { 'font-size': '32px', margin: '0' })
    expect(await css()).toBe('#title { font-size: 60px; }\n#note { color: red; }\n@media (max-width: 768px) {\n  #title {\n    font-size: 32px;\n    margin: 0;\n  }\n}\n')
    expect(on.board.steps.list.map(({ title }) => title)).toEqual(['Type size, up to 768 px'])
    expect(chips()).toEqual(['Text size: Take it back: as at every size', 'Space around it: Take it back: as at every size', 'All: Take all of it back'])
  })

  it('is taken back with a press, one part or all of it', async () => {
    pick('title', 'home-phone')
    await set('Type', { 'font-size': '32px', margin: '0', 'line-height': '1' })
    await press('Text size')
    expect(await css()).toContain('@media (max-width: 768px) {\n  #title {\n    margin: 0;\n    line-height: 1;\n  }\n}\n')
    await press('All')
    expect(await css()).toBe('#title { font-size: 60px; }\n#note { color: red; }\n')
    expect(chips()).toEqual([])
    expect(on.board.steps.list.slice(1).map(({ title }) => title)).toEqual(['Text size as at every size', 'As at every size'])
  })

  it('holds at every size where a person says so, for what is picked next, too', async () => {
    pick('title', 'home-phone')
    await set('Type size', { 'font-size': '32px' })
    $(SIZES).dispatchEvent(new CustomEvent('change', { detail: { value: 'every' } }))
    on.studio.now()
    expect($(SIZES).value).toBe('every')
    await set('Type size', { 'font-size': '48px' })
    expect(await css()).toBe('#title { font-size: 48px; }\n#note { color: red; }\n')
    pick('note', 'home-phone')
    expect($(SIZES).value).toBe('every')
    $(SIZES).dispatchEvent(new CustomEvent('change', { detail: { value: 'here' } }))
    on.studio.now()
    expect($(SIZES).value).toBe('here')
  })

  it('is told of on the wide frame, which has no such choice', async () => {
    pick('title', 'home-phone')
    await set('Type size', { 'font-size': '32px' })
    pick('title', 'home')
    expect($(SIZES)).toBeNull()
    expect(captions()).toEqual(['Up to 768 px it has its own text size.'])
    await set('Type size', { 'font-size': '72px' })
    expect(await css()).toContain('#title { font-size: 72px; }')
    expect(await css()).toContain('font-size: 32px')
  })
})

describe('on the phone’s frame', () => {
  it('a thing is hidden there alone, and shown again', async () => {
    pick('note', 'home-phone')
    hide(on.studio)
    expect(await css()).toContain('@media (max-width: 768px) {\n  #note {\n    display: none;\n  }\n}\n')
    pick('note', 'home')
    expect(captions()).toEqual(['Up to 768 px it is hidden.'])
  })

  it('words and what is new are for every size', async () => {
    pick('note', 'home-phone')
    on.studio.throughout(() => expect(on.studio.reachOf('home-phone').wide).toBe(true))
    expect(on.studio.reachOf('home-phone')).toMatchObject({ most: 768, wide: false })
    expect(on.studio.reachOf('home')).toBeNull()
  })

  it('several things that a selector finds get one rule', async () => {
    on.pick(['title', 'note'], 'home-phone')
    on.studio.now()
    await set('Margin', { margin: '0' })
    expect((await css()).match(/margin: 0/g)).toHaveLength(2) // nothing finds just a heading and a text
    expect(chips()).toEqual(['Space around it: Take it back: as at every size'])
    await press('Space around it')
    expect(await css()).toBe('#title { font-size: 60px; }\n#note { color: red; }\n')
  })
})

describe('a page that is to fill its window', () => {
  // The page itself, laid out as a column.
  const column = async () => {
    const drawn = { styles: { body: { display: 'flex', flexDirection: 'column', justifyContent: 'normal' } } }
    on.studio.close()
    on = await studioOf({ home: ['<h1 id="title">Tea</h1>', '      body { display: flex; flex-direction: column; }\n'] }, { home: drawn }, BOARD)
    const inspector = new Inspector(on.studio, el, { components: () => nothing, board: () => '' })
    on.studio.paint = () => inspector.draw()
    pick(null, 'home')
  }
  it('does so once something is to stand in its middle or at its foot', async () => {
    await column()
    $('.spot[aria-label="Middle, centre"]').click()
    expect(await css()).toMatch(/body \{ display: flex; flex-direction: column; justify-content: center; align-items: center; min-height: 100vh;? \}/)
  })
  it('does not for what stands at its top', async () => {
    await column()
    $('.spot[aria-label="Top, centre"]').click()
    expect(await css()).toMatch(/align-items: center/)
    expect(await css()).not.toContain('min-height')
  })
})
