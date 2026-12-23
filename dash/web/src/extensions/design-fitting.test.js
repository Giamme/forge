// What stands side by side on a wide page and has no room for that on a phone: the check says so, and one press puts it one
// under another there, while the wide page stays as it is.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkFrame } from '../../../internal/extensions/builtin/design/view/check.js'
import { studioOf } from './drawn-frame.js'

const HERO = '<section id="hero"><div id="text"><h1 id="title">Tea</h1></div><div id="photo"></div></section>'
const CSS = `      #hero { display: flex; gap: 80px; align-items: center; }
      #text { width: 480px; }
      #photo { width: 560px; height: 300px; }
`
const ROW = { display: 'flex', columnGap: '80px', alignItems: 'center' }
const FRAMES = [['home', 1280], ['home-phone', 390]].map(([id, width], i) => ({ id, title: id, file: 'frames/home.html', x: i * 2000, y: 0, width, height: 800 }))
const BOARD = { 'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: FRAMES }) }

// phone is the page as a phone shows it: said is what a browser says of its things there, as in drawn-frame.js.
async function phone(said, { body = HERO, css = CSS, on = 'home-phone' } = {}) {
  const it = await studioOf({ home: [body, css] }, { [on]: said }, BOARD)
  const { board, studio } = it
  const find = () => checkFrame(board, board.frame(on), studio.canvas.viewOf(on))
  const mend = async (one) => {
    await board.change(one.mend.title, 'You', (draft) => one.mend.work(draft, one.keys))
    return (await it.text()).match(/<style>\n([\s\S]*?) *<\/style>/)[1].replace(/^ {6}/gm, '')
  }
  return { ...it, find, mend }
}

beforeEach(() => {
  // A browser gives the width that a rule says here, however much of it there is; jsdom draws no colours either.
  const wide = { text: 480, photo: 560 }
  HTMLElement.prototype.computedStyleMap = function () {
    return new Map([
      ['width', wide[this.id] ? { value: wide[this.id], unit: 'px' } : { value: 'auto' }],
      ['margin-left', { value: this.className === 'far' ? 'auto' : 0 }],
    ])
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 0] }) })
})
afterEach(() => {
  delete HTMLElement.prototype.computedStyleMap
  document.body.replaceChildren()
})

describe('a row that is wider than a phone', () => {
  const squeezed = { styles: { hero: ROW }, boxes: { hero: [40, 100, 310, 300], text: [40, 100, 222, 300], title: [40, 100, 100, 48], photo: [342, 100, 8, 300] } }

  it('is told of once, by what it squeezes, and goes one under another up to the phone’s width alone', async () => {
    const { board, find, mend } = await phone(squeezed)
    const [one, ...others] = find()
    expect(others).toEqual([])
    expect(one).toMatchObject({ title: 'Squeezed', text: 'It says that it is 480 px wide, and its row has 222 left for it. One under another there is room.', grave: false, frame: 'home-phone', mend: { title: 'Put them one under another' } })
    expect(one.keys).toHaveLength(2)
    expect(await mend(one)).toBe(`${CSS.replace(/^ {6}/gm, '')}@media (max-width: 768px) {
  #hero {
    flex-direction: column;
    align-items: stretch;
    gap: 32px;
  }
  #text {
    width: auto;
    align-self: stretch;
  }
  #photo {
    width: auto;
    align-self: stretch;
  }
}
`)
    expect(board.steps.list.map(({ title }) => title)).toEqual(['Put them one under another'])
  })

  it('is one that something goes past the page in, too', async () => {
    const out = { styles: { hero: ROW }, boxes: { hero: [40, 100, 310, 300], text: [40, 100, 480, 300], title: [40, 100, 100, 48], photo: [600, 100, 560, 300] } }
    const [one, ...others] = (await phone(out)).find()
    expect(others).toEqual([])
    expect(one).toMatchObject({ title: 'Sticks out', grave: true, mend: { title: 'Put them one under another' } })
  })

  it('takes away what kept them apart, or pushed them to the far end', async () => {
    const pushed = { ...squeezed, styles: { hero: ROW, photo: { marginLeft: '40px' } } }
    const it = await phone(pushed, { css: CSS.replace('#photo {', '#photo { margin-left: 40px;') })
    expect(await it.mend(it.find()[0])).toMatch(/#photo \{\n    margin-left: 0;\n    margin-right: 0;\n    width: auto;\n    align-self: stretch;\n  \}/)
  })

  it('keeps them apart where only the room that a wide page has to spare did so', async () => {
    const between = { ...squeezed, styles: { hero: { ...ROW, columnGap: '0px', justifyContent: 'space-between' } } }
    const one = await phone(between, { css: CSS.replace('gap: 80px', 'justify-content: space-between') })
    expect(await one.mend(one.find()[0])).toMatch(/@media[^{]*\{\n  #hero \{\n    flex-direction: column;\n    align-items: stretch;\n    gap: 24px;\n  \}/)
    // A margin that takes all of that room takes none on a phone.
    const far = { ...squeezed, styles: { hero: { ...ROW, columnGap: '16px' } } }
    const other = await phone(far, { body: HERO.replace('id="photo"', 'id="photo" class="far"'), css: CSS.replace('80px', '16px').replace('#photo {', '#photo { margin-left: auto;') })
    const text = await other.mend(other.find()[0])
    expect(text).toMatch(/#hero \{\n    flex-direction: column;\n    align-items: stretch;\n    gap: 24px;\n  \}/)
    expect(text).toMatch(/@media[\s\S]*#photo \{\n    margin-left: 0;/)
  })

  it('is fine where it leaves nearly all the width, goes on in the next line, or stands free', async () => {
    const nearly = { ...squeezed, boxes: { ...squeezed.boxes, text: [40, 100, 400, 300], photo: [40, 100, 540, 300] } }
    const titles = async (said) => (await phone(said, { on: 'home' })).find().map(({ title }) => title)
    expect(await titles(squeezed)).toEqual(['Squeezed'])
    expect(await titles(nearly)).toEqual([])
    expect(await titles({ ...squeezed, styles: { hero: { ...ROW, flexDirection: 'column' } } })).toEqual([])
    expect(await titles({ ...squeezed, styles: { hero: ROW, text: { position: 'absolute' }, photo: { position: 'absolute' } } })).toEqual([])
  })
})

it('a grid that goes past a phone gets one column', async () => {
  const body = '<section id="cards"><div id="one"><p id="a">A</p></div><div id="two"><p id="b">B</p></div></section>'
  const said = { styles: { cards: { display: 'grid', gridTemplateColumns: '300px 300px', columnGap: '16px' } }, boxes: { cards: [16, 0, 358, 100], one: [16, 0, 300, 100], a: [16, 0, 300, 24], two: [332, 0, 300, 100], b: [332, 0, 300, 24] } }
  const it = await phone(said, { body, css: '      #cards { display: grid; grid-template-columns: 300px 300px; gap: 16px; }\n' })
  const [one] = it.find()
  expect(one).toMatchObject({ title: 'Sticks out', mend: { title: 'Put them one under another' } })
  expect(await it.mend(one)).toContain('@media (max-width: 768px) {\n  #cards {\n    grid-template-columns: 1fr;\n  }\n}\n')
})
