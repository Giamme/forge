// Looking for a layer, or for something to put in, by the keys alone.
import { afterEach, expect, it, vi } from 'vitest'
import { Assets } from '../../../internal/extensions/builtin/design/view/assets.js'
import { command, press } from '../../../internal/extensions/builtin/design/view/commands.js'
import { Layers } from '../../../internal/extensions/builtin/design/view/layers.js'
import { studioOf } from './drawn-frame.js'

const CARD = { 'shop/components/tea-card.html': '<!doctype html>\n<html lang="en"><head></head><body><article class="tea-card"><h3>Tea</h3></article></body></html>\n' }
const pages = { home: ['<h1 id="h">Teas of the day</h1><p id="p">Two teas</p>', ''], cart: ['<p id="q">One tea in the bag</p>', ''] }
const room = () => document.body.appendChild(document.createElement('div'))
const type = (el, words) => {
  const field = el.querySelector('fd-search input')
  field.value = words
  field.dispatchEvent(new Event('input', { bubbles: true }))
  return () => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
}
afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('Enter goes from one layer that was found to the next, on every frame, and around', async () => {
  const on = await studioOf(pages)
  const layers = new Layers(on.studio, room())
  on.studio.draw = () => layers.draw()
  layers.draw()
  const enter = type(layers.el, 'tea')
  const went = [1, 2, 3, 4].map(() => (enter(), on.studio.picked.map(({ frame, key }) => [frame, on.board.page(on.board.frame(frame).file).node(key).tag])))
  expect(went.flat()).toEqual([['home', 'h1'], ['home', 'p'], ['cart', 'p'], ['home', 'h1']])
  // Where no layer is called that, it is a frame.
  type(layers.el, 'cart')()
  expect(on.studio.picked).toEqual([{ frame: 'cart', key: null }])
  type(layers.el, 'coffee')()
  expect(on.studio.picked).toEqual([{ frame: 'cart', key: null }])
})

it('Enter puts in the first thing that was found, which is marked, and gives the keys back', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))
  const on = await studioOf(pages, {}, CARD)
  const canvas = Object.assign(room(), { tabIndex: 0 })
  on.studio.canvas.el = canvas
  const assets = new Assets(on.studio, room())
  Object.assign(on.studio, { draw: () => assets.draw(), now: () => assets.draw(), fail: () => {} })
  on.pick(['h'])
  assets.draw()
  expect(assets.el.querySelector('[data-first]')).toBeNull()
  const enter = type(assets.el, 'tea')
  expect([...assets.el.querySelectorAll('[data-first]')].map((tile) => tile.getAttribute('aria-label'))).toEqual(['tea-card, 0 on the board'])
  enter()
  expect(document.activeElement).toBe(canvas)
  expect(await on.text()).toMatch(/<h1 id="h">Teas of the day<\/h1>\s*<article [^>]*data-component="tea-card"/)
  type(assets.el, 'nothing like it')()
  expect(on.studio.board.steps.list).toHaveLength(1)
})

it('both come up by a key', async () => {
  const { studio } = await studioOf(pages)
  studio.canvas.onfind = vi.fn()
  const key = (said, more) => press(studio, new KeyboardEvent('keydown', { key: said, code: `Key${said.toUpperCase()}`, ...more }))
  expect(key('f', { ctrlKey: true })).toBe(true)
  expect(key('I', { shiftKey: true })).toBe(true)
  expect(studio.canvas.onfind.mock.calls).toEqual([['layers'], ['assets']])
  studio.readOnly = true
  expect(command('find').when(studio)).toBe(true)
  expect(command('find-asset').when(studio)).toBe(false)
})
