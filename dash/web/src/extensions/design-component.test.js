// What Design's right pane says of a component: a copy chooses which variant it is, and the component's own page shows them
// all, the one that is pressed being the one that a change is for.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ofComponent } from '../../../internal/extensions/builtin/design/view/component.js'
import { edit } from '../../../internal/extensions/builtin/design/view/copies.js'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { find, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { drawnFrame, studioOf } from './drawn-frame.js'

const SHEET = `.button { padding: 8px; }

.button[data-kind="quiet"] { background: none; }

.button[data-kind="danger"] { background: red; }

.button[data-size="small"] { padding: 2px; }

.button[aria-pressed="true"] { outline: 2px solid; }

.button.wide { width: 100%; }
`
const HEAD = '<link rel="stylesheet" href="../tokens.css" /><link rel="stylesheet" href="../components.css" />'
const COPIES = `<a class="button" id="one" data-component="button">One</a>
    <a class="button wide" id="two" data-component="button" data-kind="quiet">Two</a>
    <a class="button" id="three" data-component="button" data-kind="quite" style="color: teal">Three</a>
    <p>Words</p>`

let on
let el
let menus
const $ = (selector, from = el) => from.querySelector(selector)
const $$ = (selector, from = el) => [...from.querySelectorAll(selector)]
const settle = async () => {
  await on.board.busy
  on.studio.now()
}
const press = async (target, keys = {}) => {
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, ...keys }))
  await settle()
}
const says = async (target, to, type = 'change') => {
  target.dispatchEvent(new CustomEvent(type, { bubbles: true, detail: { value: to } }))
  await settle()
}
const words = (node) => node.textContent.replace(/\s+/g, ' ').trim()
const made = () => `${words($('.made > span'))} ${words($('.made > [data-swap]'))}`
const tag = (id) => on.board.text('frames/home.html').match(/<a [^>]*>/g).find((one) => one.includes(` id="${id}"`))
const sheet = () => on.board.text('components.css')
const steps = () => on.board.steps.list.slice(0, on.board.steps.at).map((step) => step.title)

beforeEach(async () => {
  HTMLElement.prototype.showPopover = function () { this.dataset.opened = true }
  HTMLElement.prototype.hidePopover = function () { this.dataset.opened = false }
  Object.defineProperty(customElements.get('fd-popover').prototype, 'opened', { configurable: true, get() { return this.dataset.opened === 'true' } })
  on = await studioOf({ home: [COPIES, ''] }, {}, {
    'shop/components.css': SHEET,
    'shop/components/button.html': `<!doctype html>\n<html>\n  <head>${HEAD}</head>\n  <body>\n    <a class="button"><b>Go</b></a>\n  </body>\n</html>\n`,
  })
  const { studio } = on
  // The frame of a component is drawn as the variant that it is seen as.
  const { viewOf } = studio.canvas
  studio.canvas.viewOf = (id) => {
    const frame = on.board.frame(id)
    if (!frame.file.startsWith('components/')) return viewOf(id)
    const { view } = drawnFrame(on.board, id)
    view.draw(on.board, frame.file, { width: frame.width, height: frame.height, scheme: 'light', guise: studio.guiseOf(frame.file) })
    return view
  }
  menus = []
  studio.bridge.menu = (_, entries) => menus.push(entries)
  el = document.body.appendChild(document.createElement('div'))
  const inspector = new Inspector(studio, el, { components: ofComponent(studio), board: () => '' })
  studio.paint = () => inspector.draw()
  // Another page links the sheet, too, as every page with a copy does.
  const draft = on.board.draft()
  draft.write('frames/home.html', on.board.text('frames/home.html').replace('<link rel="stylesheet" href="../tokens.css" />', HEAD))
  await on.board.commit(draft, { title: 'Link it', by: 'You' }).saved
})
afterEach(() => {
  on.studio.close()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('a copy', () => {
  const choose = (label) => $(`.made [label="${label}"]`)

  it('chooses which of the variants it is', async () => {
    on.pick(['one'])
    await settle()
    expect(made()).toBe('A copy of button')
    expect(choose('Kind').options).toEqual([{ value: 'none', title: 'Default' }, { value: 'is quiet', title: 'Quiet' }, { value: 'is danger', title: 'Danger' }])
    expect([choose('Kind').value, choose('Size').value, choose('Pressed').hasAttribute('checked'), choose('Wide').hasAttribute('checked')]).toEqual(['none', 'none', false, false])
    await says(choose('Kind'), 'is danger')
    await says(choose('Pressed'), true)
    await says(choose('Wide'), true)
    expect(tag('one')).toBe('<a class="button wide" id="one" data-component="button" data-kind="danger" aria-pressed="true">')
    expect([choose('Kind').value, choose('Pressed').hasAttribute('checked'), choose('Wide').hasAttribute('checked')]).toEqual(['is danger', true, true])
    await says(choose('Kind'), 'none')
    await says(choose('Pressed'), false)
    await says(choose('Wide'), false)
    expect(tag('one')).toBe('<a class="button" id="one" data-component="button">')
    expect(steps().slice(1)).toEqual(['Kind: danger', 'Pressed on', 'Wide on', 'Kind: default', 'Pressed off', 'Wide off'])
  })

  it('says what it is that its component does not know', async () => {
    on.pick(['three'])
    await settle()
    expect(choose('Kind').options.at(-1)).toEqual({ value: 'is quite', title: 'Quite, which there is not' })
    expect(choose('Kind').value).toBe('is quite')
  })

  it('chooses together with others', async () => {
    on.pick(['one', 'two'])
    await settle()
    expect(made()).toBe('2 copies of button')
    expect(choose('Kind').value).toBe('')
    expect(choose('Size').value).toBe('none')
    expect($('[aria-label="Make a variant of how it looks"]')).toBe(null)
    await says(choose('Size'), 'is small')
    expect([tag('one'), tag('two')].every((one) => one.includes('data-size="small"'))).toBe(true)
    on.pick(['one', 'p'])
    await settle()
    expect($('.made')).toBe(null)
  })

  it('becomes a variant that is made of how it looks', async () => {
    on.pick(['three'])
    await settle()
    await press($('[aria-label="Make a variant of how it looks"]'))
    const form = document.querySelector('.new-variant')
    const name = $('input', form)
    const property = () => $('fd-select', form)
    const make = $('button', form)
    expect(make.disabled).toBe(true)
    const type = (text) => {
      name.value = text
      name.dispatchEvent(new Event('input'))
      return property().value
    }
    // What it is a value of is guessed from the name.
    expect([type('Small'), type('Extra large'), type('Disabled'), type('Loud')]).toEqual(['data-size', 'data-kind', 'none', 'data-kind'])
    type('quiet')
    expect(words($('.fd-caption', form))).toBe('There is one of that name already.')
    expect(make.disabled).toBe(true)
    type('Loud')
    $('form', form).dispatchEvent(new Event('submit', { cancelable: true }))
    await settle()
    expect(sheet()).toContain('.button[data-kind="loud"] {\n  color: teal;\n}')
    expect(tag('three')).toBe('<a class="button" id="three" data-component="button" data-kind="loud">')
    expect(on.studio.picked).toHaveLength(1)
    expect(on.studio.picked[0].frame).toBe('home')
    expect(form.opened).toBe(false)
  })

  it('that looks as its component does leads to the component, to change the new variant there', async () => {
    on.pick(['one'])
    await settle()
    await press($('[aria-label="Make a variant of how it looks"]'))
    const form = document.querySelector('.new-variant')
    const name = $('input', form)
    name.value = 'With icon'
    name.dispatchEvent(new Event('input'))
    expect($('fd-select', form).value).toBe('none')
    $('form', form).dispatchEvent(new Event('submit', { cancelable: true }))
    await settle()
    expect(sheet()).toMatch(/\.button\[data-with-icon\] \{\s*\}/)
    expect(tag('one')).toContain('data-with-icon=""')
    expect(on.studio.guise).toEqual({ name: 'button', attributes: { 'data-with-icon': '' }, words: [] })
    expect(on.board.frame(on.studio.picked[0].frame).file).toBe('components/button.html')
  })

  it('goes back to its component, and stays the variant it is', async () => {
    on.pick(['three'])
    await settle()
    await says(choose('Kind'), 'is quiet')
    await press($$('.made .fd-key').find((one) => one.textContent === 'Reset'))
    expect(tag('three')).toBe('<a class="button" data-component="button" data-kind="quiet" id="three">')
  })
})

describe('the component itself', () => {
  const tiles = () => $$('.variants > .fd-card')
  const names = () => tiles().map((tile) => [...$$('.fd-caption > *', tile).map(words), ...(tile.getAttribute('aria-pressed') === 'true' ? ['*'] : [])].join(' '))
  // open is Edit on a copy.
  const open = async (id) => {
    on.pick([id])
    await settle()
    await press($$('.made .fd-key').find((one) => one.textContent === 'Edit'))
  }

  it('shows as each of its variants, with how many copies are one', async () => {
    await open('one')
    expect(words($('.made > .says'))).toBe('3 copies follow its changes')
    expect(names()).toEqual(['Default *', 'Quiet 1', 'Danger', 'Small', 'Pressed', 'Wide 1'])
    expect($('design-view', tiles()[1]).of.guise).toEqual({ name: 'button', attributes: { 'data-kind': 'quiet' }, words: [] })
    await press(tiles()[1])
    expect(names()[1]).toBe('Quiet 1 *')
    expect(words($('.made > .says'))).toBe('You change Quiet: 1 of 3 copies')
    // Two at once, and another of the same property in place of one.
    await press(tiles()[3], { shiftKey: true })
    expect(names().at(-1)).toBe('Quiet, small *')
    await press(tiles()[2], { shiftKey: true })
    expect(on.studio.guise.attributes).toEqual({ 'data-kind': 'danger', 'data-size': 'small' })
    // An AI that is asked to change "this" hears of it.
    expect(on.studio.words()).toMatchObject([{ element: '.button', variant: { attributes: { 'data-kind': 'danger', 'data-size': 'small' }, words: [] } }])
    await press(tiles()[0])
    expect(on.studio.guise).toBe(null)
  })

  it('opens as the variant that the copy is, and lets go of it when something else is picked', async () => {
    await open('two')
    expect(on.studio.guise).toBe(null) // quiet and wide at once has no rule of its own
    on.pick(['one'])
    await settle()
    await says($('.made [label="Kind"]'), 'is danger')
    await open('one')
    expect(names()[2]).toBe('Danger 1 *')
    on.pick(['p'])
    expect(on.studio.guise).toBe(null)
  })

  it('leads back to the copy that somebody came from, and to where they were', async () => {
    const back = () => $$('.made button').find((key) => key.textContent.trim() === 'Back to the copy')
    const { studio } = on
    const place = { x: 40, y: 60, zoom: 0.3 }
    studio.canvas.stage = { place }
    studio.canvas.back = vi.fn()
    edit(studio, 'button')
    await settle()
    expect(back()).toBeUndefined() // from the assets there is no copy to go back to
    await open('three')
    await press(back())
    expect(studio.picked).toEqual([{ frame: 'home', key: on.key('three') }])
    expect(studio.canvas.back).toHaveBeenCalledWith(place)
    // It is told once, and not of a copy that is one no more.
    edit(studio, 'button')
    await settle()
    expect(back()).toBeUndefined()
    await open('two')
    const draft = on.board.draft()
    draft.write('frames/home.html', on.board.text('frames/home.html').replace('id="two" data-component="button"', 'id="two"'))
    await on.board.commit(draft, { title: 'Detach it', by: 'You' }).saved
    await settle()
    expect(back()).toBeUndefined()
  })

  it('gives what is typed to the variant that is pressed', async () => {
    await open('one')
    await press(tiles()[1])
    on.studio.style('Set the text colour', { color: 'navy' })
    await settle()
    expect(sheet()).toContain('.button[data-kind="quiet"] { background: none; color: navy; }')
    // What stands in it has a list, where there is no room for the tiles.
    const [{ frame }] = on.studio.picked
    on.studio.pick([{ frame, key: find(on.board.page('components/button.html').root, (node) => node.tag === 'b').key }])
    await settle()
    expect(tiles()).toEqual([])
    const list = $('.made [label="The variant to change"]')
    expect(list.options.map(({ title }) => title)).toEqual(['Default', 'Quiet', 'Danger', 'Small', 'Pressed', 'Wide'])
    expect(list.value).toBe('0')
    on.studio.style('Set the weight', { 'font-weight': '700' })
    await settle()
    expect(sheet()).toContain('.button[data-kind="quiet"] b {\n  font-weight: 700;\n}')
    await says(list, '')
    expect(on.studio.guise).toBe(null)
  })

  it('is called as its component is, and a name typed for it is one for the component', async () => {
    await open('one')
    const title = $('input.title')
    expect(title.value).toBe('button')
    title.value = 'Big button'
    title.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect([on.board.text('components/button.html'), on.board.text('components/big-button.html').includes('<b>Go</b>')]).toEqual([null, true])
    expect(tag('one')).toContain('data-component="big-button"')
    expect($('input.title').value).toBe('big-button')
    expect(on.studio.words()[0].name).toBe('big-button')
  })

  it('has one renamed, but not what an element says of its state', async () => {
    await open('one')
    await press(tiles()[4])
    expect([!!$('[aria-label="Rename the variant"]'), !!$('[aria-label="Delete the variant"]')]).toEqual([false, true])
    await press(tiles()[1])
    on.studio.bridge.ui.prompt = vi.fn(async () => ({ value: 'Calm' }))
    await press($('[aria-label="Rename the variant"]'))
    await settle()
    expect(sheet()).toContain('.button[data-kind="calm"] {')
    expect(tag('two')).toContain('data-kind="calm"')
    expect(on.studio.guise.attributes).toEqual({ 'data-kind': 'calm' })
    expect(names()[1]).toBe('Calm 1 *')
    const failed = vi.spyOn(on.studio, 'fail').mockImplementation(() => {})
    on.studio.bridge.ui.prompt = async () => ({ value: 'Danger' })
    await press($('[aria-label="Rename the variant"]'))
    await settle()
    expect(failed.mock.calls[0][0].message).toBe('A variant is called that already')
  })

  it('has one deleted, from its menu too, and shows itself then', async () => {
    await open('one')
    await press(tiles()[1])
    await press($('[aria-label="Delete the variant"]'))
    expect(names()).toEqual(['Default *', 'Danger', 'Small', 'Pressed', 'Wide 1'])
    expect(tag('two')).toBe('<a class="button wide" id="two" data-component="button">')
    tiles()[4].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    const [rename, pick, , drop] = menus.at(-1)
    expect([rename.disabled, pick.disabled, drop.title]).toEqual([false, false, 'Delete the variant'])
    pick.run()
    await settle()
    expect(on.studio.items.map(({ node }) => value(node, 'id'))).toEqual(['two'])
    // Taken back, the one that was looked at is no trouble.
    await on.studio.undo()
    expect(sheet()).toContain('data-kind="quiet"')
  })

  it('gets another, seen at once', async () => {
    await open('one')
    await press($('[aria-label="Make a variant"]'))
    const form = document.querySelector('.new-variant')
    const name = $('input', form)
    name.value = 'Ghost'
    name.dispatchEvent(new Event('input'))
    $('form', form).dispatchEvent(new Event('submit', { cancelable: true }))
    await settle()
    expect(names().at(-1)).toBe('Ghost *')
    expect(sheet()).toMatch(/\.button\[data-kind="ghost"\] \{\s*\}/)
    await on.studio.undo()
    await settle()
    expect(on.studio.guise).toBe(null)
    expect(names()[0]).toBe('Default *')
  })

  it('says what variants are when it has none', async () => {
    const draft = on.board.draft()
    draft.write('components.css', '.button { padding: 8px; }\n')
    await on.board.commit(draft, { title: 'Bare', by: 'You' }).saved
    await open('one')
    expect(tiles()).toEqual([])
    expect(words($('.fd-section .fd-caption'))).toMatch(/^The same component in another look/)
  })
})
