// The handles inside what is picked on the canvas of Design: its padding, its gaps and its corners, pulled by hand.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '../../../internal/extensions/kit/html.js'
import { gapsOf, insides, isOver, partsOf, valueAt } from '../../../internal/extensions/builtin/design/view/insides.js'
import { handsOn, studioOf } from './drawn-frame.js'

const box = (x, y, width = 100, height = 50) => ({ x, y, width, height })

describe('the gaps between things', () => {
  it('lie between those that follow each other in a row', () => {
    expect(gapsOf([box(0, 0), box(112, 10, 100, 60), box(224, 0)], { x: 12, y: null })).toEqual([
      { axis: 'x', x: 100, width: 12, y: 10, height: 40 },
      { axis: 'x', x: 212, width: 12, y: 10, height: 40 },
    ])
  })

  it('are one for a whole line of a grid, and one for each two in it', () => {
    const boxes = [box(0, 0), box(112, 0), box(0, 70), box(112, 70)]
    expect(gapsOf(boxes, { x: 12, y: 20 })).toEqual([
      { axis: 'x', x: 100, width: 12, y: 0, height: 50 },
      { axis: 'x', x: 100, width: 12, y: 70, height: 50 },
      { axis: 'y', y: 50, height: 20, x: 0, width: 212 },
    ])
  })

  it('are there when they are nothing yet, and not where something else keeps two apart', () => {
    expect(gapsOf([box(0, 0), box(100, 0)], { x: 0, y: null })).toEqual([{ axis: 'x', x: 100, width: 0, y: 0, height: 50 }])
    expect(gapsOf([box(0, 0), box(300, 0)], { x: 12, y: null })).toEqual([])
  })
})

describe('what a pull comes to', () => {
  const steps = [{ name: '--s', n: 8 }, { name: '--m', n: 16 }, { name: '--round', n: 999 }]
  it('is a token where one is near, and whole pixels elsewhere', () => {
    expect(valueAt(steps, 14.2, { reach: 3 })).toEqual({ n: 16, token: '--m' })
    expect(valueAt(steps, 12.4, { reach: 3 })).toEqual({ n: 12, token: null })
    expect(valueAt(steps, -9, { reach: 3 })).toEqual({ n: 0, token: null })
  })
  it('is a token when it is exactly that, however near one looks', () => {
    expect(valueAt(steps, 16.3, { reach: 0.1 })).toEqual({ n: 16, token: '--m' })
  })
  it('is what it was called before when two are the same', () => {
    const twins = [{ name: '--a', n: 8 }, { name: '--b', n: 8 }]
    expect(valueAt(twins, 8.4, { reach: 3, now: '--b' }).token).toBe('--b')
  })
  it('is free with Ctrl', () => {
    expect(valueAt(steps, 15, { reach: 3, free: true })).toEqual({ n: 15, token: null })
  })
  it('ends where a corner is as round as it goes, in the token that says so', () => {
    expect(valueAt(steps, 60, { reach: 3, most: 40 })).toEqual({ n: 999, token: '--round', full: true })
    expect(valueAt(steps.slice(0, 2), 60, { reach: 3, most: 40 })).toEqual({ n: 40, token: null })
  })
})

describe('the handles', () => {
  const pages = {
    home: [
      '<div id="card"><p id="one">One</p><p id="two">Two</p></div><p id="words">Only <b id="bold">words</b></p><img id="photo" src="a.png">',
      '      #card { padding: 8px 12px; border-radius: 6px; gap: 10px; }\n',
    ],
  }
  const files = { 'shop/tokens.css': ':root { --ink: #222; --space-2: 8px; --space-4: 1rem; --radius: 10px; }\n' }
  const card = {
    display: 'flex', flexDirection: 'column', paddingTop: '8px', paddingRight: '12px', paddingBottom: '8px', paddingLeft: '12px', rowGap: '10px', columnGap: '10px',
    backgroundColor: 'rgb(255, 255, 255)', backgroundImage: 'none', boxShadow: 'none', borderTopLeftRadius: '6px', borderTopRightRadius: '6px', borderBottomRightRadius: '6px', borderBottomLeftRadius: '6px',
  }
  const plain = { backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'none', boxShadow: 'none' }
  const said = () => ({
    home: {
      styles: { card: { ...card }, words: { ...plain }, bold: { display: 'inline' }, photo: { ...plain, borderTopLeftRadius: '50%' } },
      boxes: { body: [0, 0, 400, 800], card: [20, 20, 200, 120], one: [32, 28, 176, 40], two: [32, 78, 176, 40], words: [20, 160, 200, 24], photo: [20, 200, 100, 80] },
    },
  })

  let it_
  beforeEach(async () => {
    it_ = handsOn(await studioOf(pages, said(), files))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.replaceChildren()
  })

  const show = () => (render(insides(it_.canvas), it_.canvas.layer), it_.canvas.layer)
  // pulled is a pull from a handle, by so many pixels.
  async function pulled(selector, x, y, keys = {}) {
    await it_.pull(show().querySelector(selector), x, y, keys)
    return /#card \{(.*)\}/.exec(await it_.text())[1].trim()
  }
  const words = () => [...show().querySelectorAll('[data-tip]')].map((one) => one.dataset.tip)

  it('are one for each side, each gap and each corner', () => {
    it_.pick(['card'])
    expect(words()).toEqual([
      'Padding, top: 8', 'Padding, right: 12', 'Padding, bottom: 8', 'Padding, left: 12',
      'Between them: 10',
      'Corner: 6', 'Corner: 6', 'Corner: 6', 'Corner: 6',
    ])
    const { pads, gaps } = partsOf(it_.canvas)
    expect(pads[1].box).toEqual({ x: 208, y: 28, width: 12, height: 104 })
    expect(gaps.list).toEqual([{ axis: 'y', y: 68, height: 10, x: 32, width: 176 }])
  })

  it('are only those that change something', () => {
    // Words in a paragraph have no padding to see, and no corners.
    it_.pick(['words'])
    expect(words()).toEqual([])
    it_.pick(['bold'])
    expect(partsOf(it_.canvas)).toBe(null)
    it_.pick(['photo'])
    expect(words()).toEqual(['Corner: 40', 'Corner: 0', 'Corner: 0', 'Corner: 0'])
    it_.pick(['card', 'words'])
    expect(partsOf(it_.canvas)).toBe(null)
    it_.pick(['card'])
    it_.studio.tool = 'text'
    expect(partsOf(it_.canvas)).toBe(null)
  })

  it('are not on what is turned, whose box is not where it is', () => {
    it_.said.home.styles.card.rotate = '10deg'
    it_.pick(['card'])
    expect(partsOf(it_.canvas)).toBe(null)
  })

  it('show while the pointer is over the thing, unless something is being moved', () => {
    it_.pick(['card'])
    it_.canvas.pointed = { x: 30, y: 30 }
    expect(isOver(it_.canvas)).toBe(true)
    it_.canvas.pointed = { x: 300, y: 30 }
    expect(isOver(it_.canvas)).toBe(false)
    it_.canvas.within = false
    expect(words()).toEqual([])
    it_.canvas.within = true
    it_.studio.gesture = { kind: 'move' }
    expect(words()).toEqual([])
  })

  it('leave room: a small thing has none at its sides, nor at its corners, and gaps close to one another have none', () => {
    it_.said.home.boxes.card = [20, 20, 60, 60]
    it_.said.home.boxes.one = [32, 28, 36, 40]
    it_.pick(['card'])
    expect(words()).toEqual(['Padding, top: 8', 'Padding, bottom: 8', 'Between them: 10'])
    it_.canvas.stage.at.zoom = 0.3
    expect(words()).toEqual([])
  })

  it('set a side', async () => {
    it_.pick(['card'])
    expect(await pulled('.inlay[data-axis=x] > i', -8, 0)).toBe('padding: 8px 20px 8px 12px; border-radius: 6px; gap: 10px;')
  })
  it('set a side in the board’s token when one is near', async () => {
    it_.pick(['card'])
    expect(await pulled('.inlay[data-axis=x] > i', -6, 0)).toBe('padding: 8px var(--space-4) 8px 12px; border-radius: 6px; gap: 10px;')
  })
  it('set the side across with Alt, and all four with Alt and Shift, in one word', async () => {
    it_.pick(['card'])
    expect(await pulled('.inlay[data-axis=x] > i', -13, 0, { altKey: true })).toBe('padding: 8px 25px; border-radius: 6px; gap: 10px;')
    expect(await pulled('.inlay[data-axis=x] > i', -12, 0, { altKey: true, shiftKey: true })).toBe('padding: 24px; border-radius: 6px; gap: 10px;')
  })
  it('set the gap of a column', async () => {
    it_.pick(['card'])
    expect(await pulled('.gaps .inlay > i', 0, -4)).toBe('padding: 8px 12px; border-radius: 6px; gap: var(--space-2);')
  })
  it('set all corners, or one with Alt, no rounder than they go', async () => {
    it_.pick(['card'])
    expect(await pulled('.dot', 5, 3)).toBe('padding: 8px 12px; border-radius: var(--radius); gap: 10px;')
    expect(await pulled('.dot', 400, 400)).toBe('padding: 8px 12px; border-radius: 60px; gap: 10px;')
    expect(await pulled('.dot:nth-last-of-type(1)', 10, -10, { altKey: true, ctrlKey: true })).toBe('padding: 8px 12px; border-radius: 60px 60px 60px 16px; gap: 10px;')
  })

  it('ask for the value when they are only pressed, and show what it is of', async () => {
    const popover = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'bind' }))
    popover.open = vi.fn()
    popover.close = () => popover.dispatchEvent(new Event('close'))
    it_.pick(['card'])
    await pulled('.inlay[data-axis=x] > i', 1, 0)
    await vi.waitFor(() => expect(popover.open).toHaveBeenCalledOnce())
    expect(popover.open.mock.calls[0][0]).toEqual({ x: 101, y: 100 })
    expect(popover.querySelector('fd-number').value).toBe(12)
    expect([...popover.querySelectorAll('.choice span')].map((one) => one.textContent)).toEqual(['space-2', 'space-4'])
    expect(show().querySelectorAll('.inlay[data-on]')).toHaveLength(1)
    popover.querySelector('.choice:last-child').click()
    await it_.board.busy
    expect(await it_.text()).toContain('padding: 8px var(--space-4) 8px 12px')
    expect(it_.canvas.asked).toBe(null)
  })

  it('say while they are pulled what it comes to, and show what goes along', () => {
    it_.pick(['card'])
    vi.stubGlobal('requestAnimationFrame', (work) => (work(), 0))
    const { canvas, event } = it_
    show().querySelector('.inlay[data-axis=x] > i').dispatchEvent(event('pointerdown', 100, 100))
    canvas.el.dispatchEvent(event('pointermove', 96, 100, { altKey: true }))
    expect(it_.studio.gesture.tag.words).toBe('16 · space-4')
    expect([...show().querySelectorAll('.inlay')].map((one) => one.dataset.axis)).toEqual(['x', 'x'])
    expect(show().querySelector('.inlay > i')).toBe(null)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(it_.studio.gesture).toBe(null)
    expect(it_.board.text('frames/home.html')).toContain('padding: 8px 12px')
  })
})
