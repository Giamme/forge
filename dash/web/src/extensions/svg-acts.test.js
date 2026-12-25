// What the SVG studio does to a project's files, a new shape in the words of its drawing, and what elements are called.
import { describe, expect, it } from 'vitest'
import * as acts from '../../../internal/extensions/builtin/svg/doc/acts.js'
import { Draft, Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { Library } from '../../../internal/extensions/builtin/svg/doc/library.js'
import { called, nameOf, rename, selectorOf } from '../../../internal/extensions/builtin/svg/doc/names.js'
import { draw, words } from '../../../internal/extensions/builtin/svg/doc/shape.js'
import { Steps } from '../../../internal/extensions/kit/steps.js'
import { fakeBridge } from './fake-bridge.js'

const page = (body, more = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"${more}>${body}</svg>`
const lines = ' fill="none" stroke="currentColor" stroke-width="2"'
const of = (body, more) => new Drawing(page(body, more))

async function desk(files) {
  const made = fakeBridge(files)
  const at = { steps: new Steps(made.bridge), library: new Library(made.bridge) }
  await Promise.all([at.steps.load(), at.library.load()])
  const text = async (path) => (await made.bridge.files.read({ path })).text
  return { ...made, at, text }
}

describe('what is done to the project’s drawings', () => {
  it('is one step over many files, and leaves out what does not read or stays as it was', async () => {
    const { at, text } = await desk({ 'a.svg': page('<path fill="#f00" d="M0 0h4v4z"/>'), 'b.svg': page('<path fill="red" d="M1 1h4v4z"/>'), 'c.svg': page('<path fill="#00f" d="M0 0h4v4z"/>'), 'bad.svg': '<svg><g></svg>' })
    const { changed } = await acts.recolorAll(at, ['a.svg', 'b.svg', 'c.svg', 'bad.svg'], '#ff0000', 'currentColor', 'You')
    expect(changed).toEqual(['a.svg', 'b.svg'])
    expect(await text('b.svg')).toBe(page('<path fill="currentColor" d="M1 1h4v4z"/>'))
    expect(await text('bad.svg')).toBe('<svg><g></svg>')
    await at.steps.undo()
    expect([await text('a.svg'), await text('b.svg')]).toEqual([page('<path fill="#f00" d="M0 0h4v4z"/>'), page('<path fill="red" d="M1 1h4v4z"/>')])
  })

  it('mends all that is wrong, or one thing of it', async () => {
    const bad = '<svg viewBox="0 0 24 24"><path d="M2 2h20v20z"/><g id="a"/><rect id="a" width="4" height="4"/></svg>'
    const { at, text } = await desk({ 'one.svg': bad, 'all.svg': bad })
    await acts.mend(at, ['one.svg'], 'names', 'You')
    expect(await text('one.svg')).toBe(bad.replace('24">', '24" xmlns="http://www.w3.org/2000/svg">'))
    await acts.mend(at, ['all.svg'], null, 'You')
    const mended = await text('all.svg')
    expect(mended).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(mended.match(/id="a"/g)).toHaveLength(1)
  })

  it('mends several things in the order in which none undoes another, whatever order they are named in', async () => {
    const icon = (size, body, wide = 2) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" fill="none" stroke="currentColor" stroke-width="${wide}">${body}</svg>`
    const set = { many: 5, shared: { size: { value: '24 × 24', n: 4 }, lines: { value: '2', n: 4 } } }
    const mended = (text, ids) => {
      const draft = new Draft(new Drawing(text))
      acts.mended(draft, ids, { name: 'one.svg', set })
      return draft.drawing.text
    }
    // Its lines are the others’, and stay so when it takes their size; others become so once it has it.
    expect(mended(icon(20, '<path d="M5 10h10"/>'), 'set-size')).toBe(icon(24, '<path d="M6 12h12"/>'))
    expect(mended(icon(48, '<path d="M8 24h32"/>', 3), ['set-lines', 'set-size'])).toBe(icon(24, '<path d="M4 12h16"/>'))
    // What hangs over the edge is moved before anything else asks for its size.
    expect(mended(icon(24, '<path d="M4 23.5h16v-20h-16z"/>'), ['set-size', 'set-lines', 'cut'])).toBe(icon(24, '<path d="M4 22h16v-20h-16z"/>'))
  })

  it('writes files anew where they are, beside new ones, each in its own folder, and all of it goes back at once', async () => {
    const was = page('<path d="M0 0h4"/>')
    const { at, text, has } = await desk({ 'icons/bell.svg': was })
    const { paths } = await acts.create(at, 'icons', [{ name: 'bell', text: page(''), over: 'icons/bell.svg' }, { name: 'Bell', text: page('') }, { name: 'logo', text: page(''), folder: 'art' }], 'You', 'Draw three')
    expect(paths).toEqual(['icons/bell.svg', 'icons/bell-2.svg', 'art/logo.svg'])
    expect(await text('icons/bell.svg')).toBe(page(''))
    expect((await at.steps.undo()).step.title).toBe('Draw three')
    expect(await text('icons/bell.svg')).toBe(was)
    expect([has('icons/bell-2.svg'), has('art/logo.svg')]).toEqual([false, false])
  })

  it('calls a file as somebody writes it who writes in other letters', async () => {
    const { at } = await desk({ 'icons/arrow.svg': page('') })
    const { paths } = await acts.create(at, 'icons', [{ name: 'Красный дом', text: page('') }], 'You')
    expect(paths).toEqual(['icons/красный-дом.svg'])
    expect(await acts.rename(at, 'icons/arrow.svg', 'Стрелка_2', 'You')).toBe('icons/Стрелка_2.svg')
    expect(await acts.rename(at, 'icons/Стрелка_2.svg', 'Красная стрелка', 'You')).toBe('icons/красная-стрелка.svg')
  })

  it('gives a new file a name nobody has, and takes no other’s', async () => {
    const { at, text } = await desk({ 'icons/arrow.svg': page('<path d="M0 0h4"/>'), 'icons/bell.svg': page('') })
    const { paths } = await acts.create(at, 'icons', [{ name: 'Arrow', text: page('') }, { name: 'arrow', text: page('') }], 'You')
    expect(paths).toEqual(['icons/arrow-2.svg', 'icons/arrow-3.svg'])
    await at.library.load()
    await expect(acts.rename(at, 'icons/arrow.svg', 'Bell', 'You')).rejects.toThrow('Bell is there already')
    expect(await acts.rename(at, 'icons/arrow.svg', 'Left arrow', 'You')).toBe('icons/left-arrow.svg')
    await at.library.load()
    expect(await acts.moveTo(at, ['icons/left-arrow.svg', 'icons/bell.svg'], 'art', 'You')).toEqual(['art/left-arrow.svg', 'art/bell.svg'])
    await at.library.load()
    expect(await acts.copyAll(at, ['art/bell.svg'], 'You')).toEqual(['art/bell-copy.svg'])
    expect(await text('art/left-arrow.svg')).toBe(page('<path d="M0 0h4"/>'))
    await at.library.load()
    await acts.removeAll(at, ['art/bell.svg', 'art/bell-copy.svg'], 'You')
    await expect(text('art/bell.svg')).rejects.toThrow()
    await at.steps.undo()
    expect(await text('art/bell.svg')).toBe(page(''))
  })

  it('gives the second of two quick presses the next name, before the library has looked at the project again', async () => {
    const { at, put } = await desk({ 'icons/bell.svg': page('<path d="M0 0h4"/>') })
    const twice = (press) => Promise.all([press(), press()])
    const pasted = await twice(() => acts.create(at, 'icons', [{ name: 'pasted', text: page('') }], 'You'))
    expect(pasted.map(({ paths }) => paths)).toEqual([['icons/pasted.svg'], ['icons/pasted-2.svg']])
    expect(await twice(() => acts.copyAll(at, ['icons/bell.svg'], 'You'))).toEqual([['icons/bell-copy.svg'], ['icons/bell-copy-2.svg']])
    put('art/bell.svg', page('')) // by somebody else
    expect(await acts.moveTo(at, ['icons/bell.svg'], 'art', 'You')).toEqual(['art/bell-2.svg'])
    expect(at.steps.list.map(({ title }) => title)).toEqual(['Add pasted', 'Add pasted-2', 'Copy bell', 'Copy bell', 'Move bell'])
  })

  it('copies what a drawing says now, also when the library read it before the last change', async () => {
    const { at, text } = await desk({ 'art/bell.svg': page('<path fill="#f00" d="M0 0h4v4z"/>') })
    await at.library.text(at.library.entry('art/bell.svg'))
    await acts.recolorAll(at, ['art/bell.svg'], '#ff0000', 'currentColor', 'You')
    await acts.copyAll(at, ['art/bell.svg'], 'You')
    expect(await text('art/bell-copy.svg')).toBe(page('<path fill="currentColor" d="M0 0h4v4z"/>'))
    await expect(acts.copyAll(at, ['art/gone.svg'], 'You')).rejects.toThrow('there is no art/gone.svg')
  })

  it('makes one of a drawing for the ground that it is lost on, and calls it so', async () => {
    const logo = (word, leaf = '#f2b33d') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 30"><path fill="${leaf}" d="M0 0h30v30H0z"/><path fill="${word}" d="M40 5h40v20H40z"/></svg>\n`
    const { at, text } = await desk({ 'brand/logo.svg': logo('#1d2b26'), 'brand/bell-ring.svg': page(''), 'marks/SignLight.svg': logo('#f6f2ea', '#8a2432'), 'marks/BellRing.svg': page('') })
    expect(await acts.copyAll(at, ['brand/logo.svg', 'marks/SignLight.svg'], 'You', { ground: 'dark' })).toEqual(['brand/logo-on-dark.svg', 'marks/SignOnDark.svg'])
    const made = await text('brand/logo-on-dark.svg')
    expect(made).toMatch(/fill="#f2b33d"/)
    expect(made).not.toMatch(/#1d2b26/)
    // A light word is seen there as it is.
    expect(await text('marks/SignOnDark.svg')).toBe(logo('#f6f2ea', '#8a2432'))
    expect((await at.steps.undo()).step.title).toBe('Make 2 drawings for a dark ground')
  })
})

describe('a new shape', () => {
  const drawn = (drawing, kind, said) => {
    const draft = new Draft(drawing)
    const key = draw(draft, kind, said)
    return draft.drawing.source(draft.get(key))
  }
  const box = { x: 2, y: 3, width: 8, height: 8 }

  it('says nothing that the drawing says for it', () => {
    expect(drawn(of('', lines), 'rect', { box })).toBe('<rect x="2" y="3" width="8" height="8"/>')
    expect(drawn(of('', lines), 'ellipse', { box })).toBe('<circle cx="6" cy="7" r="4"/>')
    expect(drawn(of('', lines), 'ellipse', { box: { ...box, height: 6 } })).toBe('<ellipse cx="6" cy="6" rx="4" ry="3"/>')
    expect(drawn(of('', lines), 'line', { from: { x: 1, y: 2 }, to: { x: 9, y: 2 } })).toBe('<line x1="1" y1="2" x2="9" y2="2"/>')
  })

  it('is painted as most of the others are', () => {
    const art = of('<path fill="#c33" d="M0 0h4v4z"/><path fill="#36c" d="M9 0h4v4z"/><circle fill="#36c" cx="4" cy="4" r="2"/><g fill="none" stroke="#111" stroke-width="1.5"><path d="M0 9h9"/></g>')
    expect(drawn(art, 'rect', { box })).toBe('<rect x="2" y="3" width="8" height="8" fill="#36c"/>')
    expect(drawn(art, 'line', { from: { x: 0, y: 0 }, to: { x: 4, y: 4 } })).toBe('<line x1="0" y1="0" x2="4" y2="4" fill="none" stroke="#111" stroke-width="1.5"/>')
    expect(drawn(of(''), 'path', { commands: [['M', 2, 2], ['L', 8, 2]] })).toBe('<path d="M2 2h6" fill="none" stroke="currentColor" stroke-width="2"/>')
  })

  it('goes into the group that holds everything, and stands where it was drawn', () => {
    const draft = new Draft(of('<g transform="translate(4 4) scale(2)"><path d="M0 0h2v2z"/></g>'))
    draw(draft, 'rect', { box })
    expect(draft.drawing.text).toBe(page('<g transform="translate(4 4) scale(2)"><path d="M0 0h2v2z"/><rect x="-1" y="-.5" width="4" height="4"/></g>'))
  })

  it('has as many corners as it is told', () => {
    expect(drawn(of(''), 'polygon', { box, many: 4 })).toBe('<polygon points="6,3 10,7 6,11 2,7"/>')
    expect(drawn(of(''), 'star', { box, many: 4, inner: 0.5 }).match(/,/g)).toHaveLength(8)
  })

  it('of words is filled, also among lines, and is as large as the words that are there', () => {
    const text = (drawing) => {
      const draft = new Draft(drawing)
      const key = words(draft, 'A & B', { x: 1, y: 9 })
      return draft.drawing.source(draft.get(key))
    }
    expect(text(of('', lines))).toBe('<text x="1" y="9" font-family="sans-serif" font-size="4" fill="currentColor" stroke="none">A &amp; B</text>')
    expect(text(of('<text font-size="7" font-family="Inter" fill="#c33">x</text>'))).toBe('<text x="1" y="9" font-family="Inter" font-size="7" fill="#c33">A &amp; B</text>')
  })
})

describe('an element’s name', () => {
  const art = of('<defs><linearGradient id="sky"/></defs><style>#eye{opacity:.9}</style><g id="face"><circle id="eye" r="2" fill="url(#sky)"/><circle r="1"/><text>Hi  there</text></g><use href="#eye"/><path d="M0 0h1"/>')
  const [, , , , face, eye, dot, text, use] = art.elements.values()

  it('is its id, its words, or what it is', () => {
    expect([face, eye, dot, text, use].map(nameOf)).toEqual(['face', 'eye', 'Circle', 'Hi there', 'Copy'])
    expect([called([eye]), called([dot]), called([eye, dot]), called([art.root, art.byId('sky')])]).toEqual(['eye', 'a circle', '2 shapes', '2 elements'])
  })

  it('has a selector that finds it and nothing else', () => {
    expect([face, eye, dot, use].map((node) => selectorOf(art, node))).toEqual(['#face', '#eye', '#face > circle:nth-of-type(2)', 'svg > use'])
  })

  it('is given, and followed by all that say it', () => {
    const draft = new Draft(art)
    expect(rename(draft, eye.key, 'left eye')).toBe('left-eye')
    expect(draft.drawing.text).toContain('#left-eye{opacity:.9}')
    expect(draft.drawing.text).toContain('<use href="#left-eye"/>')
    expect(rename(draft, art.byId('sky').key, 'dawn')).toBe('dawn')
    expect(draft.drawing.text).toContain('fill="url(#dawn)"')
    expect(rename(draft, eye.key, 'left-eye')).toBe(null)
    expect(() => rename(draft, eye.key, 'face')).toThrow('Another one is called face')
    expect(() => rename(draft, eye.key, '2nd')).toThrow('begins with a letter')
    expect(rename(draft, eye.key, '')).toBe('')
    expect(draft.drawing.text).toContain('<circle r="2" fill="url(#dawn)"/>')
  })

  it('may be in any script, and one that begins with it is another', () => {
    const draft = new Draft(new Drawing(page('<style>#глаз{opacity:.9}#глаза{opacity:.8}</style><g id="глаза"><circle id="глаз" r="2"/></g>')))
    expect(rename(draft, draft.drawing.byId('глаз').key, 'हिन्दी नेत्र')).toBe('हिन्दी-नेत्र')
    expect(draft.drawing.text).toContain('<style>#हिन्दी-नेत्र{opacity:.9}#глаза{opacity:.8}</style>')
  })
})
