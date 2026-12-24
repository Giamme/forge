// The form of a new drawing with nothing on it: what it begins with, what follows the folder, and the file it makes.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { add } from '../../../internal/extensions/builtin/svg/view/files.js'
import { askFresh, likeIn, pageOf } from '../../../internal/extensions/builtin/svg/view/fresh.js'
import { fakeBridge } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

const LINES = 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="butt" stroke-linejoin="round"'
const icon = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" ${LINES}>${body}</svg>\n`
const scene = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320">${body}</svg>\n`
const files = {
  ...Object.fromEntries(['a', 'b', 'c', 'd'].map((name, i) => [`src/icons/${name}.svg`, icon(`<path d="M${i + 2} 10h9"/>`)])),
  'art/harbour.svg': scene('<path d="M0 200h480v120H0z" fill="#1f5c7a"/>'),
}

let [studio, text] = []
beforeEach(async () => {
  document.body.innerHTML = ''
  // jsdom opens no dialog.
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
  const lab = fakeBridge(files)
  text = lab.text
  studio = studioOn(lab.bridge)
  await studio.start({ id: 'p', name: 'Shop', root: '/' })
  await Promise.all(studio.library.entries.map((entry) => studio.library.facts(entry)))
  studio.canvas = { el: Object.assign(document.createElement('div'), { tabIndex: 0 }), fit: vi.fn(), stage: { at: {} } }
  document.body.append(studio.canvas.el)
})

const dialog = () => document.querySelector('dialog.ask')
const field = (name) => dialog().querySelector(`fd-number[label="${name}"]`)
const sizes = () => [...dialog().querySelectorAll('.sizes label')].map((el) => `${el.querySelector('input').checked ? '* ' : ''}${el.textContent.trim().replace(/(\D)(\d)/, '$1 $2')}`)
const type = (el, value) => {
  el.value = value
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
}
const send = () => dialog().querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))

describe('a new drawing', () => {
  it('begins as the others of its folder are', () => {
    expect(likeIn(studio.library, 'src/icons')).toEqual({ width: 20, height: 20, own: true, lines: { lines: '1.5', ends: 'butt', corners: 'round' } })
    expect(likeIn(studio.library, 'art')).toEqual({ width: 480, height: 320, own: true, lines: null })
    expect(likeIn(studio.library, 'nowhere')).toEqual({ width: 24, height: 24, own: false, lines: { lines: '2', ends: 'round', corners: 'round' } })
    expect(pageOf({ width: 64, height: 32, lines: null })).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 32">\n</svg>')
  })

  it('is made with a name alone, where the shelf is', async () => {
    studio.shelf = { kind: 'folder', path: 'src/icons' }
    askFresh(studio)
    expect(document.activeElement).toBe(dialog().querySelector('input'))
    expect(sizes()).toEqual(['* As the others 20 × 20', 'Icon 24 × 24', 'Logo 128 × 128', 'Illustration 480 × 320'])
    const make = dialog().querySelector('button[type="submit"]')
    expect(make.disabled).toBe(true)
    send()
    type(dialog().querySelector('input'), 'arrow left')
    expect(make.disabled).toBe(false)
    send()
    await vi.waitFor(() => expect(dialog()).toBeNull())
    expect(studio.doc.path).toBe('src/icons/arrow-left.svg')
    expect(text('src/icons/arrow-left.svg')).toBe(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" ${LINES}>\n</svg>\n`)
    expect(document.activeElement).toBe(studio.canvas.el)
  })

  it('is opened, although one that was made before it is brought into view only then', async () => {
    // The list of a project is read again after each, which takes a while on a slow disk.
    const reads = []
    const reload = studio.reload.bind(studio)
    studio.say = vi.fn()
    studio.reload = () => new Promise((go) => reads.push(go)).then(reload)
    studio.place = 'make'
    const before = add(studio, [{ name: 'badge', text: icon('<path d="M2 2h4"/>') }], { folder: 'src/icons' })
    await vi.waitFor(() => expect(reads).toHaveLength(1))
    askFresh(studio)
    type(dialog().querySelector('input'), 'evening')
    send()
    await vi.waitFor(() => expect(reads).toHaveLength(2))
    reads[0]()
    await before
    reads[1]()
    await vi.waitFor(() => expect(dialog()).toBeNull())
    expect(studio.doc?.path).toBe('src/icons/evening.svg')
    expect(document.activeElement).toBe(studio.canvas.el)
    // Of the one before it the person hears all the same.
    expect(studio.say.mock.calls).toEqual([['badge added', 'In src/icons.']])
  })

  it('goes along with its folder until a size was chosen', () => {
    studio.shelf = { kind: 'folder', path: 'src/icons' }
    askFresh(studio)
    type(dialog().querySelector('select'), 'art')
    expect(sizes()).toEqual(['Icon 24 × 24', 'Logo 128 × 128', '* Illustration 480 × 320'])
    expect([field('W').value, field('H').value, dialog().querySelector('.tick input').checked]).toEqual([480, 320, false])
    dialog().querySelector('.sizes input[value="logo"]').click()
    type(dialog().querySelector('select'), 'src/icons')
    expect(sizes()).toEqual(['As the others 20 × 20', 'Icon 24 × 24', '* Logo 128 × 128', 'Illustration 480 × 320'])
    // An icon of another size is drawn with the same lines as those there.
    dialog().querySelector('.sizes input[value="icon"]').click()
    expect(dialog().querySelector('.tick').textContent.trim()).toMatch(/1\.5 wide, with flat ends$/)
  })

  it('may have a size and a folder of its own', async () => {
    askFresh(studio)
    type(dialog().querySelector('input'), 'badge')
    field('W').dispatchEvent(new CustomEvent('change', { detail: { value: 96 } }))
    field('H').dispatchEvent(new CustomEvent('change', { detail: { value: 32 } }))
    expect(sizes().some((one) => one.startsWith('*'))).toBe(false)
    dialog().querySelector('.tick input').click()
    type(dialog().querySelector('select'), '\n')
    type([...dialog().querySelectorAll('input[required]')].at(-1), '/brand/marks/')
    send()
    await vi.waitFor(() => expect(dialog()).toBeNull())
    expect(text('brand/marks/badge.svg')).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 32">\n</svg>\n')
  })

  it('stays open where it could not be made', async () => {
    askFresh(studio)
    type(dialog().querySelector('input'), 'badge')
    studio.bridge.ui.toast = vi.fn(async () => {})
    studio.bridge.files.write = async () => Promise.reject(new Error('The disk is full'))
    send()
    await vi.waitFor(() => expect(studio.bridge.ui.toast).toHaveBeenCalledWith({ title: 'The disk is full', lamp: 'red' }))
    expect(dialog()).not.toBeNull()
    expect(dialog().busy).toBe(false)
  })
})
