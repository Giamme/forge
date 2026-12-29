// Things that are turned in Design, or drawn larger than they say: their own box, what a pull of a side and of a corner does to
// them, and what an AI is told.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '../../../internal/extensions/kit/html.js'
import { sizing, turning } from '../../../internal/extensions/kit/cursor.js'
import { boxOf as saysBox } from '../../../internal/extensions/builtin/design/ai/words.js'
import { guestsOf, hold, resize, shift } from '../../../internal/extensions/builtin/design/doc/box.js'
import { leaned, leanOf, ownOf, turned, turnOf, turnTo } from '../../../internal/extensions/builtin/design/doc/lean.js'
import { press } from '../../../internal/extensions/builtin/design/view/commands.js'
import { cutOf } from '../../../internal/extensions/builtin/design/view/pins.js'
import { handsOn, studioOf } from './drawn-frame.js'

const CSS = '      #badge { transform: translate(-50%, -50%) rotate(-10deg); }\n      #twice { transform: rotate(5deg) rotate(5deg); }\n'
const HOME = [
  `<div id="card" style="position: absolute; left: 100px; top: 100px; width: 160px; height: 40px">Card</div>
    <div id="box" style="position: absolute; left: 0; top: 300px; width: 200px; height: 100px"><p id="words">Some <b id="word">words</b></p><i id="in" style="position: absolute; left: 20px; top: 10px; width: 40px; height: 20px"></i></div>
    <div id="badge" style="position: absolute; left: 50%; top: 200px; width: 80px; height: 40px"></div><div id="twice"></div>
    <section id="flow"><u id="out" style="position: absolute; left: 30px; top: 520px"></u><div id="own" style="position: relative"><s id="deep" style="position: absolute"></s></div></section>`,
  CSS,
]
const free = (more) => ({ position: 'absolute', ...more })
const matrix = (degrees, by = 1) => {
  const at = (degrees * Math.PI) / 180
  return `matrix(${[Math.cos(at), Math.sin(at), -Math.sin(at), Math.cos(at)].map((n) => (n * by).toFixed(6)).join(', ')}, 0, 0)`
}
// seen is what a browser says of the box around something of a size that is turned about a middle.
const seen = ([x, y], width, height, degrees) => {
  const [cos, sin] = [Math.cos, Math.sin].map((of) => Math.abs(of((degrees * Math.PI) / 180)))
  const [wide, high] = [width * cos + height * sin, width * sin + height * cos]
  return [x - wide / 2, y - high / 2, wide, high]
}
const said = (more = {}) => ({
  home: {
    styles: {
      card: free({ left: '100px', top: '100px', width: '160px', height: '40px', ...more.card }),
      box: free({ left: '0px', top: '300px', width: '200px', height: '100px', ...more.box }),
      words: { width: '200px', height: '20px' },
      word: { display: 'inline', width: 'auto', height: 'auto' },
      in: free({ left: '20px', top: '10px', width: '40px', height: '20px', ...more.in }),
      badge: free({ left: '200px', top: '200px', width: '80px', height: '40px', transform: matrix(-10), ...more.badge }),
      out: free({ left: '30px', top: '520px' }),
      own: { position: 'relative' },
      deep: free({ left: '0px', top: '0px' }),
    },
    boxes: { body: [0, 0, 400, 800], card: [100, 100, 160, 40], box: [0, 300, 200, 100], in: [20, 310, 40, 20], badge: seen([200, 200], 80, 40, -10), flow: [0, 500, 400, 60], out: [30, 520, 100, 24], ...more.boxes },
  },
})
const rounded = (box) => box && Object.fromEntries(Object.entries(box).map(([name, n]) => [name, Math.round(n * 100) / 100]))

let on
const start = async (more) => (on = handsOn(await studioOf({ home: HOME }, said(more))))
const view = () => on.studio.canvas.viewOf('home')
const own = (name) => rounded(ownOf(view(), on.key(name)))
const held = (name) => hold(view(), on.key(name))
const styleOf = async (id) => new RegExp(` id="${id}"[^>]*? style="([^"]*)"`).exec(await on.text())?.[1] ?? ''
beforeEach(() => start())
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const TURNED = { card: { rotate: '30deg' }, boxes: { card: seen([180, 120], 160, 40, 30) } }

describe('the own box of a thing', () => {
  it('is the one around it while it is upright', () => {
    expect(leanOf(view(), on.key('card'))).toBe(null)
    expect(own('card')).toEqual({ x: 100, y: 100, width: 160, height: 40 })
  })
  it('is none for what is gone from the page', () => {
    expect(leanOf(view(), 'gone')).toBe(null)
  })

  it('is as large as it says once it is turned, about the same middle', async () => {
    await start(TURNED)
    expect(own('card')).toEqual({ x: 100, y: 100, width: 160, height: 40, turn: 30 })
    // With its padding and its border, where that comes on top.
    await start({ card: { rotate: '30deg', boxSizing: 'content-box', width: '130px', height: '20px', paddingLeft: '10px', paddingRight: '10px', borderLeftWidth: '5px', borderRightWidth: '5px', paddingTop: '20px' }, boxes: TURNED.boxes })
    expect(own('card')).toMatchObject({ width: 160, height: 40, turn: 30 })
  })

  it('counts what a transform turns and enlarges', async () => {
    await start({ card: { transform: matrix(-20, 1.5) }, boxes: { card: seen([180, 120], 240, 60, -20) } })
    expect(own('card')).toEqual({ x: 60, y: 90, width: 240, height: 60, turn: -20 })
    expect(held('card').lean.grows.x).toBeCloseTo(1.5, 4)
  })

  it('lies on its side at 90 degrees, and is the same again halfway round and in a mirror', async () => {
    await start({ card: { rotate: '90deg' }, boxes: { card: [160, 40, 40, 160] } })
    expect(own('card')).toEqual({ x: 100, y: 100, width: 160, height: 40, turn: 90 })
    for (const more of [{ rotate: '180deg' }, { rotate: '-180deg' }, { scale: '-1 1' }, { transform: 'matrix(1, 0, 0, -1, 0, 0)' }]) {
      await start({ card: more })
      expect(own('card')).toEqual({ x: 100, y: 100, width: 160, height: 40 })
      expect(held('card').lean.turn).toBe(0)
    }
  })

  it('goes with what it stands in, also for a word in a line', async () => {
    await start({ box: { rotate: '15deg' }, in: { rotate: '10deg' }, boxes: { in: seen([40, 320], 40, 20, 25), word: seen([90, 330], 50, 18, 15) } })
    expect(own('in')).toEqual({ x: 20, y: 310, width: 40, height: 20, turn: 25 })
    // A word is not turned itself, and says no size.
    expect(own('word')).toEqual({ x: 65, y: 321, width: 50, height: 18, turn: 15 })
  })

  it('is no more than the one around it for what is skewed or turned in space', async () => {
    for (const more of [{ transform: 'matrix(1, 0, 0.5, 1, 0, 0)' }, { transform: 'matrix3d(1, 0, 0, 0, 0, 0.8, 0.6, 0, 0, -0.6, 0.8, 0, 0, 0, 0, 1)' }, { rotate: 'x 30deg' }]) {
      await start({ card: more })
      expect(own('card')).toEqual({ x: 100, y: 100, width: 160, height: 40 })
    }
  })
})

describe('how far a thing is turned', () => {
  it('is said by its rotate and its transform together', () => {
    expect(turnOf({ rotate: '20deg' })).toBe(20)
    expect(turnOf({ rotate: '20deg', transform: matrix(-5) })).toBe(15)
    expect(turnOf({ rotate: 'none', scale: 'none', transform: 'none' })).toBe(0)
    // In a mirror what a transform turns shows the other way, and a mirror alone turns nothing.
    expect(turnOf({ scale: '-1 1', transform: matrix(-5) })).toBe(5)
    expect(turnOf({ transform: 'matrix(-1, 0, 0, 1, 0, 0)' })).toBe(0)
  })

  it('goes into its transform where it has one, after what moves it', async () => {
    expect(turnTo(held('card'), 12.5)).toEqual({ rotate: '12.5deg' })
    expect(turnTo(held('badge'), 25)).toEqual({ transform: 'translate(-50%, -50%) rotate(25deg)' })
    expect(turnTo(held('badge'), 0)).toEqual({ transform: 'translate(-50%, -50%)' })
    await start({ badge: { scale: '-1 1' } })
    expect(turnTo(held('badge'), 25)).toEqual({ transform: 'translate(-50%, -50%) rotate(-25deg)' })
    expect(turnTo(held('card'), 0)).toEqual({ rotate: null })
  })

  it('goes beside a transform that turns it twice', async () => {
    await start({ twice: { transform: matrix(10) } })
    on.said.home.styles.twice = { transform: matrix(10) }
    expect(turnTo(held('twice'), 30)).toEqual({ rotate: '20deg' })
  })
})

const show = () => (render(on.canvas.picks(), on.canvas.layer), on.canvas.layer)
const handle = (is) => show().querySelector(`.handles > ${is}`)

describe('a side that is pulled', () => {
  it('goes the way the thing is turned, and what is across stays where it is', async () => {
    await start(TURNED)
    on.pick(['card'])
    const way = turned({ x: 40, y: 0 }, 30)
    await on.pull(handle('[data-side="e"]'), way.x, way.y)
    // Twenty pixels to the right along itself for the middle of it.
    const goes = turned({ x: 20, y: 0 }, 30)
    expect(await styleOf('card')).toBe(`position: absolute; left: ${Math.round((100 + goes.x - 20) * 100) / 100}px; top: ${Math.round((100 + goes.y) * 100) / 100}px; width: 200px; height: 40px`)
  })

  it('keeps the opposite corner, and with Alt the middle', async () => {
    await start(TURNED)
    const { box } = held('card')
    const corner = ({ x, y, width, height, turn }, [a, b]) => {
      const to = turned({ x: (a * width) / 2, y: (b * height) / 2 }, turn)
      return [x + width / 2 + to.x, y + height / 2 + to.y].map((n) => Math.round(n * 1000) / 1000)
    }
    const next = leaned(box, { x: 80, y: 90, width: 180, height: 50 })
    expect(corner(next, [1, 1])).toEqual(corner(box, [1, 1]))
    on.pick(['card'])
    const way = turned({ x: 10, y: 0 }, 30)
    await on.pull(handle('[data-side="e"]'), way.x, way.y, { altKey: true })
    expect(await styleOf('card')).toBe('position: absolute; left: 90px; top: 100px; width: 180px; height: 40px')
  })

  it('counts in the pixels of a thing that is drawn larger', async () => {
    await start({ card: { scale: '1.25' }, boxes: { card: [80, 95, 200, 50] } })
    on.pick(['card'])
    await on.pull(handle('[data-side="e"]'), 50, 0, { ctrlKey: true })
    // 250 on the canvas are 200 of its own, and its left stays at 80.
    expect(await styleOf('card')).toBe('position: absolute; left: 105px; top: 100px; width: 200px; height: 40px')
  })

  it('is told what stands in a turned box in the pixels of that', async () => {
    await start({ box: { rotate: '90deg' }, boxes: { box: [50, 250, 100, 200], in: [110, 270, 20, 40] } })
    const draft = on.board.draft()
    shift(draft, held('in'), { x: 0, y: 30 })
    resize(draft, held('box'), { ...held('box').box, width: 220 })
    await on.studio.commit(draft, 'Move')
    // Down on the canvas is to the right in the box.
    expect(await styleOf('in')).toMatch(/^position: absolute; left: 50px; top: 10px;/)
  })

  it('goes with its transform-origin', async () => {
    await start({ card: { rotate: '90deg', transformOrigin: '0px 0px' }, boxes: { card: [60, 100, 40, 160] } })
    const draft = on.board.draft()
    const { box } = held('card')
    // It hangs down from its corner: 40 more go down, and nothing has to move.
    resize(draft, held('card'), leaned(box, { ...box, width: 200 }))
    await on.studio.commit(draft, 'Size')
    expect(await styleOf('card')).toBe('position: absolute; left: 100px; top: 100px; width: 200px; height: 40px')
  })

  it('makes it larger along itself with the keys, too', async () => {
    await start({ card: { rotate: '90deg' }, boxes: { card: [160, 40, 40, 160] } })
    on.pick(['card'])
    press(on.studio, new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', ctrlKey: true }))
    await on.board.busy
    // One pixel more at its foot: its middle goes down by half of one.
    expect(await styleOf('card')).toBe('position: absolute; left: 99.5px; top: 100.5px; width: 161px; height: 40px')
  })

  it('has several share the box around what is seen of them', async () => {
    await start({ card: { rotate: '90deg' }, boxes: { card: [160, 40, 40, 160], in: [260, 40, 40, 20] } })
    on.pick(['card', 'in'])
    expect(show().querySelector('.size').textContent).toBe('140 × 160')
    await on.pull(handle('[data-side="s"]'), 0, 160, { ctrlKey: true })
    // Twice as high: the one on its side is twice as long.
    expect(await styleOf('card')).toMatch(/width: 320px; height: 40px/)
  })
})

describe('a corner that is pulled round', () => {
  const round = async (from, to, keys) => {
    show()
    const [cx, cy] = [180, 120]
    const at = (degrees) => turned({ x: 100, y: 0 }, degrees)
    const [a, b] = [at(from), at(to)]
    const one = handle('[data-turn="se"]')
    one.dispatchEvent(on.event('pointerdown', cx + a.x, cy + a.y))
    on.canvas.el.dispatchEvent(on.event('pointermove', cx + b.x, cy + b.y, keys))
    const words = show().querySelector('.size').textContent
    on.canvas.el.dispatchEvent(on.event('pointerup', cx + b.x, cy + b.y, keys))
    await on.board.busy
    return words
  }

  it('turns the thing by whole degrees, and says how far', async () => {
    on.pick(['card'])
    vi.stubGlobal('requestAnimationFrame', (work) => (work(), 0))
    expect(await round(10, 42.4)).toBe('32°')
    expect(await styleOf('card')).toMatch(/height: 40px; rotate: 32deg$/)
    expect(on.board.undoes.title).toBe('Turn Card')
  })

  it('goes on from where it is, by fifteens with Shift and by tenths with Ctrl', async () => {
    await start(TURNED)
    vi.stubGlobal('requestAnimationFrame', (work) => (work(), 0))
    on.pick(['card'])
    expect(await round(0, 20, { shiftKey: true })).toBe('45°')
    await start(TURNED)
    vi.stubGlobal('requestAnimationFrame', (work) => (work(), 0))
    on.pick(['card'])
    expect(await round(0, 20.26, { ctrlKey: true })).toBe('50.3°')
    // Past the half it counts back from the other side.
    await start(TURNED)
    vi.stubGlobal('requestAnimationFrame', (work) => (work(), 0))
    on.pick(['card'])
    expect(await round(0, 170)).toBe('-160°')
  })

  it('takes several about the middle of them all', async () => {
    await start({ boxes: { in: [140, 300, 40, 20] } })
    vi.stubGlobal('requestAnimationFrame', (work) => (work(), 0))
    on.pick(['card', 'badge'])
    const middle = on.canvas.around()
    const [cx, cy] = [middle.x + middle.width / 2, middle.y + middle.height / 2]
    const one = handle('[data-turn="se"]')
    one.dispatchEvent(on.event('pointerdown', cx + 100, cy))
    on.canvas.el.dispatchEvent(on.event('pointermove', cx, cy + 100))
    expect(show().querySelector('.size').textContent).toBe('+90°')
    on.canvas.el.dispatchEvent(on.event('pointerup', cx, cy + 100))
    await on.board.busy
    const to = turned({ x: 180 - cx, y: 120 - cy }, 90)
    expect(await styleOf('card')).toBe(`position: absolute; left: ${Math.round((100 + cx + to.x - 180) * 100) / 100}px; top: ${Math.round((100 + cy + to.y - 120) * 100) / 100}px; width: 160px; height: 40px; rotate: 90deg`)
    expect(await on.text()).toMatch(/#badge \{ transform: translate\(-50%, -50%\) rotate\(80deg\); \}/)
  })

  it('is there for what can be turned: no words in a line, no page, nothing locked', () => {
    const corners = () => show().querySelectorAll('.handles > [data-turn]').length
    on.pick(['card'])
    expect(corners()).toBe(4)
    on.pick(['word'])
    expect(corners()).toBe(0)
    on.studio.pick([{ frame: 'home', key: null }])
    expect(corners()).toBe(0)
  })

  it('takes along what stands free in it, which was counted from something around it', async () => {
    expect(guestsOf(view(), on.key('flow')).map((key) => view().el(key).id)).toEqual(['out'])
    on.pick(['flow'])
    vi.stubGlobal('requestAnimationFrame', (work) => (work(), 0))
    // The stand-in lays nothing out: once the box holds its place, that is counted from its corner.
    const { viewOf } = on.studio.canvas
    on.studio.canvas.viewOf = (id) => {
      const view = viewOf(id)
      if (/rotate/.test(view.el(on.key('flow'))?.getAttribute('style') ?? '')) {
        const { box } = view
        view.box = (key) => (key === on.key('out') ? { x: 30, y: 1020, width: 100, height: 24 } : box(key))
      }
      return view
    }
    await round(0, 10)
    expect(await styleOf('flow')).toMatch(/^rotate: \d+deg$/)
    expect(await styleOf('out')).toBe('position: absolute; left: 30px; top: 20px')
  })
})

describe('what is drawn over a turned thing', () => {
  it('leans as it does, and its name reads straight', async () => {
    await start(TURNED)
    on.pick(['card'])
    expect(show().querySelector('.outline').style.transform).toBe('translate(100px, 100px) rotate(30deg)')
    expect(show().querySelector('.handles').style.transform).toBe('translate(100px, 100px) rotate(30deg)')
    expect(show().querySelector('.size').textContent).toBe('160 × 40')
    render(on.canvas.outline({ frame: 'home', key: on.key('card') }, 'hover'), on.canvas.layer)
    expect(on.canvas.layer.querySelector('.name').style.transform).toBe('rotate(-30deg)')
  })

  it('has arrows that lean, too', () => {
    expect(['e', 'se', 's', 'nw'].map((side) => sizing(side))).toEqual(['ew-resize', 'nwse-resize', 'ns-resize', 'nwse-resize'])
    expect(sizing('e', 40)).toBe('nwse-resize')
    expect(sizing('e', -90)).toBe('ns-resize')
    expect(turning('ne')).toMatch(/^url\("data:image\/svg\+xml,.*rotate\(45%2012%2012\).*"\) 12 12, alias$/)
    expect(turning('ne', 90)).toBe(turning('se'))
  })

  it('has its lines to a side end at its edge', () => {
    const cut = cutOf({ x: 100, y: 100, width: 160, height: 40, turn: 90 })
    expect([cut.x, cut.y, cut.width, cut.height].map((n) => Math.round(n))).toEqual([160, 40, 40, 160])
    expect(cutOf({ x: 100, y: 100, width: 160, height: 40 })).toEqual({ x: 100, y: 100, width: 160, height: 40 })
  })
})

it('is told to an AI by its own size, and how far it is turned', async () => {
  await start({ ...TURNED, box: { rotate: '15deg' }, boxes: { ...TURNED.boxes, in: seen([40, 320], 40, 20, 15) } })
  expect(saysBox(view(), on.key('card'))).toBe('160×40 at 100,100, turned 30°')
  expect(saysBox(view(), on.key('in'))).toBe('40×20 at 20,310, turned 15° with what it is in')
  expect(saysBox(view(), on.key('flow'))).toBe('400×60 at 0,500')
})
