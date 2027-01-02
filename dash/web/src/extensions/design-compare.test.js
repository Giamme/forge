// An earlier version on the canvas, two states held against each other, and what is brought back.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { compareFrames } from '../../../internal/extensions/builtin/design/view/compare.js'
import { command } from '../../../internal/extensions/builtin/design/view/commands.js'
import { against, back, look, versionsOf } from '../../../internal/extensions/builtin/design/view/versions.js'
import { saveVersion } from '../../../internal/extensions/builtin/design/doc/versions.js'
import { drawsInJsdom } from './design-desk.js'
import { studioOf } from './drawn-frame.js'

let on
let path
const { showModal, close } = HTMLDialogElement.prototype
const home = () => on.studio.board.text('frames/home.html')
const edit = (from, to) => on.studio.act('Edit', (draft) => draft.write('frames/home.html', draft.text('frames/home.html').replace(from, to)))
const settle = () => new Promise((done) => setTimeout(done))

beforeEach(async () => {
  drawsInJsdom()
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  on = await studioOf({ home: ['<p>Tea</p>', ''], cart: ['<p>Bag</p>', ''] })
  path = await saveVersion(on.board, { title: 'First round' })
  edit('Tea', 'Green tea')
  await on.board.busy
})
afterEach(() => {
  Object.assign(HTMLDialogElement.prototype, { showModal, close })
  document.body.replaceChildren()
})

describe('an earlier version', () => {
  it('shows on the canvas and can only be looked at, until one goes back to now', async () => {
    const { studio, board } = on
    await look(studio, { path })
    expect([home().includes('Green'), studio.readOnly, command('undo').when(studio), command('play').when(studio)]).toEqual([false, true, false, false])
    expect(() => edit('Tea', 'Coffee')).toThrow('nothing can be changed')
    studio.lookAt(null)
    expect([studio.board === board, home().includes('Green'), studio.readOnly]).toEqual([true, true, false])
  })
  it('does not keep the board from following what somebody else writes', async () => {
    const { studio, project, board } = on
    await look(studio, { path })
    project.put('shop/frames/cart.html', '<p>Basket</p>')
    await studio.follow()
    expect([studio.board.text('frames/cart.html').includes('Bag'), board.text('frames/cart.html')]).toEqual([true, '<p>Basket</p>'])
  })
  it('is among what was done, by its name', async () => {
    versionsOf(on.studio)
    await settle()
    expect(versionsOf(on.studio)).toMatchObject([{ title: 'First round', path }])
  })
  it('comes back as one step, from the canvas that shows it', async () => {
    const { studio, board } = on
    await look(studio, { path })
    await back(studio, studio.past.version)
    expect([studio.past, home().includes('Green'), board.steps.list.length]).toEqual([null, false, 1])
    await board.busy
    await studio.undo()
    expect(home()).toContain('Green tea')
  })
})

describe('two states of a frame', () => {
  const words = () => [...document.querySelectorAll('.compare nav li')].map((one) => one.textContent)
  it('are the version and now, with a way to bring one frame back', async () => {
    await against(on.studio, { path })
    expect(words()).toEqual(['“Tea” says “Green tea”'])
    document.querySelector('.compare nav .fd-key').click()
    await settle()
    expect(document.querySelector('.compare')).toBeNull()
    expect(home()).not.toContain('Green')
    expect(on.studio.picked).toEqual([{ frame: 'home', key: null }])
  })
  it('or two frames that are picked, the left one first', () => {
    on.studio.pick([{ frame: 'cart' }, { frame: 'home' }])
    expect(command('compare').when(on.studio)).toBe(true)
    compareFrames(on.studio)
    expect(words()).toEqual(['“Green tea” says “Bag”'])
    expect([...document.querySelectorAll('.side figcaption b')].map((one) => one.textContent)).toEqual(['home', 'cart'])
  })
  it('have the ground of their pages from the first moment', () => {
    on.studio.act('Paint it', (draft) => draft.write('frames/home.html', draft.text('frames/home.html').replace(/<body/, '<body style="background: rgb(1, 2, 3)"')))
    on.studio.pick([{ frame: 'home' }, { frame: 'cart' }])
    compareFrames(on.studio)
    const grounds = [...document.querySelectorAll('.side-view > div')].map((one) => one.shadowRoot.querySelector('.design-ground > div').style.cssText)
    expect(grounds.filter((ground) => ground.includes('rgb(1, 2, 3)'))).toHaveLength(1)
  })
})
