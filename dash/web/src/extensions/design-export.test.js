// What goes out of a board to stand alone, and what comes in from other programs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { alone, cssOf } from '../../../internal/extensions/builtin/design/doc/alone.js'
import { cssIn, isPiece, svgIn, webHtml } from '../../../internal/extensions/builtin/design/doc/foreign.js'
import { filesOf, openExport, thingsOf } from '../../../internal/extensions/builtin/design/view/export.js'
import { paste } from '../../../internal/extensions/builtin/design/view/clipboard.js'
import { drawsInJsdom } from './design-desk.js'
import { studioOf } from './drawn-frame.js'

let on
beforeEach(async () => {
  drawsInJsdom()
  on = await studioOf(
    { home: ['<div class="card" id="card"><img src="../assets/cup.png" alt="Cup"><a href="cart.html">Bag</a></div><p>Other</p>', '.card { color: var(--ink); padding: 8px }\n.card:hover { color: red }\n.other { color: blue }'], cart: ['<p>Bag</p>', ''] },
    {},
    { 'shop/assets/cup.png': 'x' },
  )
})
afterEach(() => vi.unstubAllGlobals())
const data = async (path) => `data:image/png;base64,${btoa(path)}`

describe('what stands alone', () => {
  it('is an element with all that dresses it, its tokens and its pictures, and nothing of the rest', async () => {
    const view = on.studio.canvas.viewOf('home')
    const text = await alone(view, view.find('#card'), { title: 'Card & co', data })
    expect(text).toContain('<title>Card &amp; co</title>')
    expect(text).toMatch(/--ink: #222/)
    expect(text).toContain(`src="${await data('assets/cup.png')}"`)
    expect(text).toMatch(/:hover/)
    expect(text).not.toMatch(/<link|Other|\.other|cart\.html/)
  })
  it('or a whole frame, whose links lead nowhere', async () => {
    const text = await alone(on.studio.canvas.viewOf('home'), null, { title: 'Home', data })
    expect(text).toMatch(/--ink: #222/)
    expect(text).toContain('Other')
    expect(text).toContain('href="#"')
    expect(text).not.toMatch(/<link|\.\.\//)
  })
  it('is the CSS of an element, with what a token comes to', () => {
    const view = on.studio.canvas.viewOf('home')
    expect(cssOf(view, view.find('#card')[0])).toBe('color: var(--ink); /* #222 */\npadding: 8px;')
  })
})

describe('what is saved', () => {
  it('is what is picked, or every frame of the page', () => {
    const { studio, board } = on
    expect(thingsOf(studio).map(({ name }) => name)).toEqual(['home', 'cart'])
    studio.pick([{ frame: 'cart' }])
    expect(thingsOf(studio)).toMatchObject([{ name: 'cart', width: board.frame('cart').width }])
  })
  it('is one PDF of all its frames, each in its look', async () => {
    const { studio, board } = on
    studio.bridge.act = vi.fn(async () => ({ code: 0, data: btoa('%PDF') }))
    await board.change('Dark', 'You', (draft) => draft.set('cart', { modes: { scheme: 'dark' } }))
    const [file] = await filesOf(studio, thingsOf(studio), { kind: 'pdf' })
    expect([file.name, new TextDecoder().decode(file.data)]).toEqual(['shop.pdf', '%PDF'])
    const [action, fields] = studio.bridge.act.mock.calls[0]
    expect([action, fields.board, fields.frames, JSON.parse(fields.looks).cart.dark, JSON.parse(fields.looks).home.dark]).toEqual(['print', 'design/boards/shop', 'home,cart', true, false])
  })
  it('says why there is no PDF', async () => {
    const { studio } = on
    studio.bridge.act = async () => ({ code: 4, stderr: 'forge dash board: no Chrome was found\n' })
    await expect(filesOf(studio, thingsOf(studio), { kind: 'pdf' })).rejects.toThrow('no Chrome was found')
  })
  it('waits for another press when it took longer than one lasts', async () => {
    const { studio } = on
    Object.assign(HTMLDialogElement.prototype, { showModal() {}, close() { this.dispatchEvent(new Event('close')) } })
    vi.stubGlobal('navigator', { userActivation: { isActive: false } })
    studio.bridge.act = async () => ({ code: 0, data: btoa('%PDF') })
    studio.bridge.ui.save = vi.fn(async () => ({}))
    studio.pick([{ frame: 'cart' }])
    const sheet = openExport(studio)
    const press = async () => {
      sheet.dialog.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }))
      await vi.waitFor(() => expect(sheet.dialog.querySelector('footer button').disabled).toBe(false))
    }
    sheet.dialog.querySelector('fd-segmented').dispatchEvent(new CustomEvent('change', { detail: { value: 'pdf' } }))
    await press()
    expect(studio.bridge.ui.save).not.toHaveBeenCalled()
    expect(sheet.dialog.querySelector('footer').textContent).toContain('cart.pdf')
    await press()
    expect(studio.bridge.ui.save).toHaveBeenCalledWith(expect.objectContaining({ name: 'cart.pdf' }))
  })
})

describe('the kinds of file', () => {
  it('are those that the browser writes: Safari makes a PNG of what should be a WebP', () => {
    Object.assign(HTMLDialogElement.prototype, { showModal() {}, close() { this.dispatchEvent(new Event('close')) } })
    const kinds = (writes) => {
      vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation((type) => `data:${writes.includes(type) ? type : 'image/png'};base64,`)
      const sheet = openExport(on.studio)
      const all = sheet.dialog.querySelector('fd-segmented').options.map(({ value }) => value)
      sheet.close()
      return all
    }
    expect(kinds(['image/webp'])).toEqual(['png', 'jpg', 'webp', 'svg', 'pdf'])
    expect(kinds([])).toEqual(['png', 'jpg', 'svg', 'pdf'])
    vi.restoreAllMocks()
  })
})

describe('what comes from elsewhere', () => {
  const copied = (said) => ({ files: [], getData: (type) => said[type] ?? '' })
  it('a piece of a web page keeps its look, without what the browser says of everything', () => {
    const said = '<html><body><!--StartFragment--><h2 class="x" style="font-size: 24px; font-weight: 600; font-style: normal; orphans: 2; -webkit-text-stroke-width: 0px; background-color: rgba(0, 0, 0, 0)" onclick="steal()">Tea</h2><p><span style="white-space: normal">Fresh</span> <a href="https://x.test/a">leaves</a></p><img src="https://x.test/cup.png" width="80" height="40" alt="Cup"><script>steal()</script><!--EndFragment--></body></html>'
    const { html, left } = webHtml(said)
    expect(html).toContain('<h2 style="font-size: 24px; font-weight: 600">Tea</h2><p>Fresh <a href="#">leaves</a></p>')
    expect(html).toMatch(/<div style="width: 80px; max-width: 100%; height: 40px;[^"]*" role="img" aria-label="Cup">/)
    expect(html).not.toMatch(/steal|x\.test|script/)
    expect(left).toBe(1)
    expect(webHtml(said, { bare: true }).html).toContain('<h2>Tea</h2>')
  })
  it('code out of an editor is code, though it comes with colours', () => {
    expect(isPiece('<div style="font-family: Menlo, monospace"><span>&lt;b&gt;</span></div>', 'x')).toBe(false)
    expect(isPiece('<p>Tea</p>', '<p>Tea</p>')).toBe(false)
    expect(isPiece('<p>Tea</p>', 'Tea')).toBe(true)
  })
  it('CSS is read where the text is nothing else', () => {
    expect(cssIn('/* Button */\n\nposition: absolute;\nleft: 20px;\nwidth: 120px;\nbackground: #1D6A45;\nborder-radius: 6px;\n')).toEqual({ width: '120px', background: '#1D6A45', 'border-radius': '6px' })
    for (const text of ['Note: call Ada', 'https://x.test', '.a { color: red; }', 'Tea', 'Buy: milk, eggs']) expect(cssIn(text)).toBeNull()
  })
  it('a drawing is read without what stands before it in a file', () => {
    expect(svgIn('<?xml version="1.0"?>\n<!-- x -->\n<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>\n')).toBe('<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>')
    expect(svgIn('<div><svg></svg></div>')).toBeNull()
  })
  it('CSS dresses what is picked', async () => {
    on.pick(['card'])
    await paste(on.studio, copied({ 'text/plain': 'border-radius: 6px;\n' }))
    expect(await on.text()).toMatch(/border-radius: 6px/)
  })
  it('and what only Figma reads is said to be so', async () => {
    await expect(paste(on.studio, copied({ 'text/html': '<span data-metadata="<!--(figmeta)eyJ(/figmeta)-->"></span>', 'text/plain': '' }))).rejects.toThrow('Copy as SVG, CSS or PNG')
  })
})
