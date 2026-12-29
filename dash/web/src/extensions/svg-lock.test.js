// What is locked in a drawing: the file says it, the pointer and the keys go past it, an AI leaves it as it is, and
// nothing that is copied out of the drawing carries it along.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Desk } from '../../../internal/extensions/builtin/svg/ai/desk.js'
import { toolsOf } from '../../../internal/extensions/builtin/svg/ai/tools.js'
import { Aside } from '../../../internal/extensions/builtin/svg/doc/aside.js'
import { Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { CODES } from '../../../internal/extensions/builtin/svg/doc/export.js'
import { free, isLocked, loose } from '../../../internal/extensions/builtin/svg/doc/lock.js'
import { tidy } from '../../../internal/extensions/builtin/svg/doc/tidy.js'
import { command, paste, press } from '../../../internal/extensions/builtin/svg/view/commands.js'
import { Layers } from '../../../internal/extensions/builtin/svg/view/layers.js'
import { canvasMenu } from '../../../internal/extensions/builtin/svg/view/menu.js'
import { fakeBridge } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

// This page draws no pictures to compare: a tidy-up counts as looking the same.
vi.mock('../../../internal/extensions/builtin/svg/view/picture.js', async (whole) => ({ ...(await whole()), alike: async () => true }))

const page = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">${body}</svg>`
const SKY = '<rect id="sky" width="100" height="60" fill="#1b2a4a" data-locked=""/>'
const MOON = '<circle id="moon" cx="20" cy="20" r="8" fill="#f4c95d"/>'
const HILLS = '<g id="hills" data-locked=""><path id="near" d="M0 50h100v10H0z" fill="#0a1020"/></g>'
const SCENE = page(`${SKY}${MOON}${HILLS}`)

describe('a lock', () => {
  const art = new Drawing(SCENE)

  it('holds for an element and for all that is in it', () => {
    expect(['sky', 'moon', 'hills', 'near'].map((id) => isLocked(art.byId(id)))).toEqual([true, false, true, true])
    expect(free([art.byId('sky'), art.byId('moon')])).toEqual([art.byId('moon')])
  })

  it('stays in the file when that is tidied, and in nothing that is made of it', () => {
    expect(tidy(art).drawing.text).toContain('data-locked=""')
    for (const code of CODES) expect(code.write(art, 'art/scene.svg'), code.id).not.toMatch(/locked/i)
    expect(loose(`<g data-locked='1'\n  data-locked="">data-locked</g>`)).toBe('<g>data-locked</g>')
  })
})

describe('a hand on a drawing with something locked', () => {
  let [studio, bridge] = []
  const pick = (...ids) => studio.pick(ids.map((id) => studio.doc.drawing.byId(id).key))
  const picked = () => studio.nodes.map((node) => studio.called([node.key]))
  const source = (id) => studio.doc.drawing.source(studio.doc.drawing.byId(id))
  const key = (key, { ctrl = false, shift = false } = {}) => press(studio, new KeyboardEvent('keydown', { key, code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : '', ctrlKey: ctrl, shiftKey: shift }))
  beforeEach(async () => {
    ;({ bridge } = fakeBridge({ 'art.svg': SCENE }))
    bridge.ui.copy = vi.fn(async () => {})
    studio = studioOn(bridge)
    await studio.start({ id: 'p', name: 'Shop', root: '/' })
    studio.canvas = { pen: { works: false }, ramp: { press: () => false }, points: { pick: vi.fn(), on: new Set(), picked: [], shape: () => null }, stage: { at: { x: 0, y: 0, zoom: 10 }, set: vi.fn() }, scene: { el: () => null }, fit: vi.fn() }
    await studio.open('art.svg')
  })

  it('locks and unlocks by a key, as one step each', async () => {
    pick('moon')
    key('L', { ctrl: true, shift: true })
    expect(source('moon')).toBe(MOON.replace('/>', ' data-locked=""/>'))
    key('L', { ctrl: true, shift: true })
    expect(studio.doc.text).toBe(SCENE)
    // What stands in something locked is unlocked where the lock is.
    pick('near')
    key('L', { ctrl: true, shift: true })
    expect(source('hills')).toBe(HILLS.replace(' data-locked=""', ''))
    await studio.back(true)
    expect(studio.doc.text).toBe(SCENE)
    expect(studio.steps.list.map((step) => step.title)).toEqual(['Lock moon', 'Unlock moon', 'Unlock near'])
  })

  it('goes past it with Ctrl A, with Tab and with the arrows', () => {
    key('a', { ctrl: true })
    expect(picked()).toEqual(['moon'])
    key('Tab')
    expect(picked()).toEqual(['moon'])
    pick('sky')
    key('ArrowRight')
    expect(studio.doc.text).toBe(SCENE)
  })

  it('copies it unlocked, over what it is a copy of', async () => {
    pick('sky')
    key('d', { ctrl: true })
    expect(source('sky-2')).toBe(SKY.replace('sky', 'sky-2').replace(' data-locked=""', ''))
    pick('sky')
    await command('copy').run(studio)
    const [[{ text }]] = bridge.ui.copy.mock.calls
    expect(text).not.toContain('data-locked')
    paste(studio, SCENE)
    expect(studio.nodes.some(isLocked)).toBe(false)
  })

  it('finds it in the layers and under the right button', () => {
    const el = document.createElement('div')
    const layers = new Layers(studio, el)
    layers.draw()
    const row = layers.tree.rows.find((one) => one.title === 'sky')
    expect(row.actions.map(({ id, title, on }) => [id, title, !!on])).toEqual([['lock', 'Unlock it', true], ['hide', 'Hide it', false]])
    const { key: sky } = studio.doc.drawing.byId('sky')
    const [, moon] = studio.doc.drawing.root.kids
    studio.canvas.hits = () => [moon.key, sky]
    const menu = canvasMenu(studio, { ask: () => {}, rename: () => {}, at: new MouseEvent('contextmenu') })
    const lies = menu.find((one) => one?.title === 'What lies here')
    expect(lies.items.map(({ title, icon }) => [title, icon])).toEqual([['moon', 'circle'], ['sky', 'lock']])
    lies.items[1].run()
    expect(picked()).toEqual(['sky'])
  })
})

describe('an AI', () => {
  const studioFor = () => {
    const lab = fakeBridge({ 'art/scene.svg': SCENE })
    const tools = toolsOf(new Desk(new Aside(null)), { picture: vi.fn(), tracing: null })
    return { ...lab, call: (name, input = {}) => tools[name]({ look: false, drawing: 'scene', ...input }, { ...lab.bridge, by: 'Claude Code' }) }
  }
  const NO = /^#(sky|hills) is locked: the user wants it left as it is\. Nothing was changed\./

  it('is told what is locked, and that it stays as it is', async () => {
    const { call, text } = studioFor()
    expect(JSON.stringify(await call('read'))).toMatch(/sky[^\n]*locked by the user/)
    for (const change of [
      { element: '#sky', set: { fill: '#000' } },
      { element: '#near', set: { fill: '#000' } },
      { element: '#hills', remove: true },
      { element: 'svg', svg: '<rect width="9" height="9"/>' },
    ]) {
      await expect(call('change', { changes: [change] }), JSON.stringify(change)).rejects.toThrow(NO)
    }
    await expect(call('change', { changes: [{ element: '#moon', set: { 'data-locked': '' } }] })).rejects.toThrow('Only the user locks and unlocks an element.')
    await expect(call('arrange', { elements: ['#sky'], move: [4, 0] })).rejects.toThrow(NO)
    expect(text('art/scene.svg')).toBe(SCENE)
  })

  it('works beside it, over it and with a copy of it', async () => {
    const { call, text } = studioFor()
    await call('change', { changes: [{ element: '#sky', where: 'after', add: '<circle id="star" cx="70" cy="9" r="1" fill="#fff" data-locked=""/>' }] })
    expect(text('art/scene.svg')).toMatch(/<circle id="star" cx="70" cy="9" r="1" fill="#fff"\/>/)
    await call('change', { changes: [{ element: '#moon', set: { fill: '#fff' } }] })
    expect(text('art/scene.svg')).toContain('r="8" fill="#fff"')
  })

  it('draws the whole anew only with what is locked in it as it was, and colours all but that', async () => {
    const { call, text } = studioFor()
    const drawing = (svg) => call('draw', { drawings: [{ name: 'art/scene', svg }], replace: true })
    await expect(drawing(page('<path d="M0 0h9v9z"/>'))).rejects.toThrow('#sky is locked')
    expect(text('art/scene.svg')).toBe(SCENE)
    await call('recolor', { drawings: ['scene'], colors: [{ from: 'all', to: '#ffffff' }] })
    expect(text('art/scene.svg')).toBe(page(`${SKY}${MOON.replace('#f4c95d', '#ffffff')}${HILLS}`))
    await drawing(page(`${SKY}${HILLS}<path id="wave" d="M0 40h9v9z" fill="#fff"/>`))
    expect(text('art/scene.svg')).toContain('id="wave"')
  })
})
