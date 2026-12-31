// What a frame of Design draws as a window of its size would: the styles within a drawing, a part of a drawing beside the page,
// the picture for its width; what it does without for a look; and what the check says of files from the root of a site.
import { afterEach, expect, it, vi } from 'vitest'
import { rulesOf } from '../../../internal/extensions/builtin/design/doc/style.js'
import { checkFrame } from '../../../internal/extensions/builtin/design/view/check.js'
import { FrameView } from '../../../internal/extensions/builtin/design/view/frame.js'
import { boardOf, drawnFrame } from './drawn-frame.js'

const SPRITE = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
  <linearGradient id="glow"><stop offset="0"/></linearGradient>
  <symbol id="cart" viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><path d="M0 0h9" fill="url(#glow)" filter="url(https://far.example/f.svg#x)"/><image href="https://far.example/a.png"/><use xlink:href="#tick"/></symbol>
  <path id="tick" d="M1 1"/><path id="spare" d="M2 2"/>
</svg>`

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const views = []
async function draw(body, { css = '', width = 400, files = {} } = {}) {
  const { board } = await boardOf({ home: [body, css] }, files)
  const view = new FrameView(document.body.appendChild(document.createElement('div')))
  views.push(view)
  view.draw(board, 'frames/home.html', { width, height: 800, scheme: 'light' })
  return { board, view }
}
afterEach(() => views.splice(0).forEach((view) => view.stop()))

it('has the styles within a drawing count for the page, as a browser does', async () => {
  const { view } = await draw('<svg viewBox="0 0 9 9"><style><![CDATA[ .dot { fill: red } ]]></style><circle class="dot" r="2" /></svg>')
  const key = view.keyOf(view.root.querySelector('circle'))
  expect(rulesOf(view, key).map(({ selector }) => selector)).toEqual(['.dot'])
})

it('takes the part of a drawing beside it that is meant, with what that points at and nothing that runs or loads', async () => {
  const fetched = vi.fn(async () => new Response(SPRITE))
  vi.stubGlobal('fetch', fetched)
  const { view } = await draw('<svg id="a"><use href="../assets/sprite.svg#cart" /></svg><svg id="b"><use href="../assets/sprite.svg#cart" /></svg><svg id="c"><use href="../assets/sprite.svg#50%" /></svg>')
  const use = () => view.root.querySelector('#a use').getAttribute('href')
  await vi.waitFor(() => expect(use()).toMatch(/^#.*cart$/))
  expect(fetched).toHaveBeenCalledTimes(1)
  const cart = view.root.querySelector(use())
  expect([cart.localName, [...cart.children].map(({ localName }) => localName)]).toEqual(['symbol', ['path', 'use']])
  const [path, tick] = cart.children
  expect(view.root.querySelector(path.getAttribute('fill').slice(4, -1)).localName).toBe('linearGradient')
  expect(view.root.querySelector(tick.getAttribute('href')).getAttribute('d')).toBe('M1 1')
  expect(cart.parentElement.outerHTML).not.toMatch(/script|onload|far\.example|M2 2/)
  expect(view.root.querySelector('#c use').getAttribute('href')).toBe('')
})

it('draws the picture for its own width', async () => {
  const PICTURE = '<picture><source media="(max-width: 600px)" srcset="../assets/slim.png"><source media="(min-width: 601px)" srcset="../assets/wide.png"><img src="../assets/first.png" alt=""></picture>'
  const offered = async (width) => {
    const { view } = await draw(PICTURE, { width })
    return [...view.root.querySelectorAll('source')].filter((el) => !el.media || el.media === 'all').map((el) => /(\w+)\.png/.exec(el.srcset)[1])
  }
  expect(await offered(400)).toEqual(['slim'])
  expect(await offered(1280)).toEqual(['wide'])
})

it('shows an element without some of its classes, until it is to have them again', async () => {
  const { view } = await draw('<p class="a b c">Tea</p>')
  const el = view.root.querySelector('p')
  view.without(view.keyOf(el), ['b'])
  expect(el.className).toBe('a c')
  view.without(view.keyOf(el))
  expect(el.className).toBe('a b c')
})

it('has the check name the files that a page takes from the root of a site, the pictures at once', async () => {
  const files = { 'shop/frames/home.html': '<!doctype html>\n<html lang="en"><head><link rel="stylesheet" href="/_next/app.css" /><link rel="stylesheet" href="/_next/more.css" /><link rel="stylesheet" href="../tokens.css" /></head><body><h1 id="h">Tea</h1><img id="a" src="/tea.png" alt="Tea"><img id="b" src="../assets/tea.png" alt="Tea"><a href="/bag">Bag</a><picture><source id="s" srcset="../assets/a.png 1x, /a@2x.png 2x"></picture></body></html>\n' }
  const { board } = await boardOf({ home: [''] }, files)
  const { view, key } = drawnFrame(board, 'home')
  const said = checkFrame(board, board.frame('home'), view, ['files']).filter(({ title }) => /root of a site/.test(title))
  expect(said.map((one) => [one.keys, /^\S+/.exec(one.text)[0], one.grave])).toEqual([[[], '/_next/app.css', true], [[], '/_next/more.css', true], [[key('a'), key('s')], '/tea.png', true]])
  view.stop()
})
