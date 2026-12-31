// The components of a board and their variants, as an AI works with them through Design's tools.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { deskOf, drawsInJsdom } from './design-desk.js'

const page = (body, css = '') => `<!doctype html>
<html lang="en">
  <head>
    <link rel="stylesheet" href="../components.css" />${css && `\n    <style>${css}</style>`}
  </head>
  <body>
    ${body}
  </body>
</html>
`
const SHEET = `.button { padding: 8px; background: navy; }
.button[data-kind="quiet"] { background: transparent; }
.button[data-size="small"] { padding: 4px; }
.button.wide { width: 100%; }
`
const frame = (id, x) => ({ id, title: id, file: `frames/${id}.html`, x, y: 0, width: 390, height: 844 })

let use
let text
let project
beforeAll(drawsInJsdom)
beforeEach(() => {
  ;({ use, text, project } = deskOf({
    'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: [frame('home', 0), frame('cart', 500)] }),
    'shop/components.css': SHEET,
    'shop/components/button.html': page('<a class="button">Go</a>'),
    'shop/frames/home.html': page('<main>\n      <a class="button" data-component="button">One</a>\n      <a class="button wide" data-component="button" data-kind="quiet">Two</a>\n    </main>'),
    'shop/frames/cart.html': page('<main><p>Empty</p></main>'),
  }))
})
const sheet = () => text('components.css')
const put = (variant, more = {}) => use('write', { frame: 'cart', element: 'main', component: 'button', variant, ...more })

describe('an AI reads', () => {
  it('which variants a component has, and which one a copy is', async () => {
    expect(await use('read')).toContain('Components: button (2 copies; variants: kind quiet, size small, wide)')
    const said = await use('read', { frame: 'home' })
    expect(said).toMatch(/a "One" · .*a copy of the component button[,\n]/)
    expect(said).toContain('a copy of the component button (kind quiet, wide)')
    expect(await use('read', { frame: 'component:button' })).toContain('Its variants: kind quiet, size small, wide. read as styles gives their rules, and look shows them side by side.\n')
    expect(await use('read', { frame: 'component:button', element: '.button', as: 'styles' })).toContain('The rules of its variants:\n  kind quiet: components.css: .button[data-kind="quiet"] { background: transparent }\n')
  })
  it('as which of them the person looks at a component', async () => {
    const picked = (item) => project.bridge.store.set({ key: 'picked', scope: 'project', value: { board: 'shop', items: [item] } })
    await picked({ frame: 'home', element: 'main', variant: { attributes: { 'data-kind': 'quiet' }, words: [] } })
    expect(await use('read', { of: 'picked' })).toContain('in home: ')
    await use('write', { frame: 'home', html: '<i>x</i>' })
    const board = JSON.parse(text('board.json'))
    await project.put('shop/board.json', JSON.stringify({ ...board, frames: [...board.frames, { id: 'own', title: 'Component: button', file: 'components/button.html', x: 0, y: 1000, width: 93, height: 48 }] }))
    await picked({ frame: 'own', element: '.button', variant: { attributes: { 'data-kind': 'quiet' }, words: ['wide'] } })
    expect(await use('read', { of: 'picked' })).toContain('in own, seen as its variant kind quiet, wide, .button[data-kind="quiet"].wide: .button a "Go"')
    // The frame is a look at the component: without it the copies follow as before.
    expect(await use('remove', { frame: 'own' })).toBe('The frame own is gone. history with do "undo" brings it back. It only showed the component button, which stays: remove with frame "component:button" takes that away.')
    expect([JSON.parse(text('board.json')).frames.some(({ id }) => id === 'own'), !!text('components/button.html')]).toEqual([false, true])
  })
})

describe('an AI puts a copy', () => {
  it('as one or several of them, by property or by words', async () => {
    expect(await put({ kind: 'quiet', wide: true })).toContain('a copy of the component button (kind quiet, wide)')
    expect(text('frames/cart.html')).toContain('<a class="button wide" data-component="button" data-kind="quiet">Go</a>')
    for (const [variant, said] of [['quiet', 'data-kind="quiet"'], ['Quiet, small', 'data-kind="quiet" data-size="small"'], ['size small', 'data-size="small"'], ['size=small; kind: quiet', 'data-size="small" data-kind="quiet"'], ['quiet small', 'data-kind="quiet" data-size="small"'], [{ 'data-size': 'small' }, 'data-size="small"'], [{ variant: 'quiet' }, 'data-kind="quiet"'], [{ quiet: true, wide: false }, 'data-kind="quiet"'], ['default', '']]) {
      await use('write', { frame: 'cart', element: 'main', where: 'replace', html: '<main></main>' })
      await put(variant)
      expect(text('frames/cart.html'), JSON.stringify(variant)).toContain(`<a class="button" data-component="button"${said && ` ${said}`}>Go</a>`)
    }
  })
  it('and hears which there are, and how a rule makes one, when it names another', async () => {
    await expect(put('loud')).rejects.toThrow('button has no variant loud. Its variants are kind quiet, size small, wide. A rule of component:button makes one, such as .button[data-kind="loud"] { … }.')
    await expect(put({ size: 'huge' })).rejects.toThrow('button has no variant size huge.')
    await expect(put({ tone: 'warm' })).rejects.toThrow('such as .button[data-tone="warm"] { … }')
    await expect(use('write', { frame: 'cart', html: '<p>x</p>', variant: 'quiet' })).rejects.toThrow('variant is of a component')
    expect(text('frames/cart.html')).toContain('<main><p>Empty</p></main>')
  })
  it('and says which of two it means, when a word is a value of both', async () => {
    await use('change', { frame: 'component:button', css: '.button[data-tone="small"] { color: gray }' })
    await expect(put('small')).rejects.toThrow('small may be size small or tone small of button: say which.')
    expect(await put('tone small')).toContain('(tone small)')
  })
})

describe('an AI changes', () => {
  it('a component, and hears which copies follow and which variants are new', async () => {
    const said = await use('change', { frame: 'component:button', css: '.button { color: white }\n.button[data-kind="danger"] { background: red }\n.button[data-kind="danger"]:hover { opacity: 0.9 }\n.button[data-kind="danger"] .icon { color: white }' })
    expect(sheet()).toMatch(/\.button \{ padding: 8px; background: navy; color: white;? \}/)
    expect(sheet()).toContain('.button[data-kind="danger"] { background: red }')
    expect(text('components/button.html')).not.toContain('<style>')
    expect(said).toContain('Its 2 copies follow: 2 in home.')
    expect(said).toContain('New variant: kind danger.')
    expect(said).toContain('Nothing on the page fits .button[data-kind="danger"] .icon:')
  })
  it('a component by its tag alone, which is a variant as well', async () => {
    const said = await use('change', { frame: 'component:button', css: 'a[data-kind="ghost"] { background: none }' })
    expect(said).toContain('New variant: kind ghost.')
    expect(said).not.toContain('Nothing on the page fits')
    expect(await put('ghost')).toContain('(kind ghost)')
  })
  it('which variant a copy is, and leaves the others', async () => {
    const at = (element, variant) => use('change', { frame: 'home', changes: [{ element, variant }] })
    expect(await at('.wide', { size: 'small' })).toContain('(kind quiet, size small, wide)')
    expect(text('frames/home.html')).toContain('<a class="button wide" data-component="button" data-kind="quiet" data-size="small">Two</a>')
    await at('.wide', { kind: null, wide: false })
    expect(text('frames/home.html')).toContain('<a class="button" data-component="button" data-size="small">Two</a>')
    await at('[data-size]', 'default')
    expect(text('frames/home.html')).toContain('<a class="button" data-component="button">Two</a>')
    await expect(at('main', 'quiet')).rejects.toThrow('main is no copy of a component, so it has no variants.')
  })
  it('the name of a variant, or takes it away, with its copies', async () => {
    expect(await use('set_frame', { frame: 'component:button', variant: 'quiet', title: 'Ghost' })).toBe('The variant kind quiet of button is kind ghost now, in its 1 copy too.')
    expect(sheet()).toContain('.button[data-kind="ghost"]')
    expect(text('frames/home.html')).toContain('data-kind="ghost"')
    expect(await use('remove', { frame: 'component:button', variant: 'ghost' })).toBe('button has no variant kind ghost any more. Its 1 copy that was it is as the component is. history with do "undo" brings it back.')
    expect(sheet()).not.toContain('ghost')
    expect(text('frames/home.html')).toContain('<a class="button wide" data-component="button">Two</a>')
    await expect(use('set_frame', { frame: 'home', variant: 'quiet', title: 'x' })).rejects.toThrow('A variant is of a component')
    await expect(use('remove', { frame: 'component:button', variant: 'default' })).rejects.toThrow('Say which variant of button: size small, wide.')
  })
})

describe('an AI that styles a frame', () => {
  it('hears that a rule about a component holds there alone', async () => {
    const said = await use('change', { frame: 'home', css: '.button[data-kind="danger"] { background: red }\nmain .button { margin: 0 }' })
    expect(said).toContain('.button[data-kind="danger"] speaks of the component button, on home alone. Say it to component:button, and every copy follows.')
    expect(said).not.toContain('main .button')
    expect(said).not.toContain('Nothing on the page fits')
  })
  it('and that a rule of components.css, which it changed, holds for every copy', async () => {
    const said = await use('change', { frame: 'home', changes: [{ element: '.button', style: { padding: '10px' } }] })
    expect(sheet()).toContain('.button { padding: 10px;')
    expect(said).toContain('This is said in components.css, so it holds for every copy on the board.')
  })
  it('and that a copy asks for a variant which nothing answers to', async () => {
    const said = await use('change', { frame: 'home', changes: [{ element: '.wide', attributes: { 'data-kind': 'quite' } }] })
    expect(said).toContain('No such variant. Nothing answers to data-kind="quite", so this copy of button looks as it does without. Kind may be quiet.')
  })
})
