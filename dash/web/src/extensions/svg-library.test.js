// The SVG studio's library: a project's drawings wherever it keeps them, and what is no file yet.
import { describe, expect, it } from 'vitest'
import { fileName, Library, nameOf } from '../../../internal/extensions/builtin/svg/doc/library.js'
import { Takes } from '../../../internal/extensions/builtin/svg/doc/takes.js'
import { fakeBridge } from './fake-bridge.js'

const icon = (size = 24, width = 2) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" fill="none" stroke="currentColor" stroke-width="${width}"><path d="M${size / 8} ${size / 2}h${(size * 3) / 4}"/></svg>`
const files = { 'logo.svg': icon(48, 4), 'web/icons/a.svg': icon(), 'web/icons/b.svg': icon(), 'web/icons/c.svg': icon(), 'web/icons/d.svg': icon(), 'web/icons/odd.svg': icon(32, 2), 'shots/home.png': 'png', 'readme.md': '#' }

describe('a project’s drawings', () => {
  it('are listed with their folders, and the pictures beside them', async () => {
    const { bridge, put } = fakeBridge(files)
    const library = new Library(bridge)
    expect(await library.load()).toBe(true)
    expect(library.entries.map((entry) => [entry.folder, entry.name])).toEqual([['', 'logo'], ...['a', 'b', 'c', 'd', 'odd'].map((name) => ['web/icons', name])])
    expect(library.pictures.map((entry) => entry.path)).toEqual(['shots/home.png'])
    expect(library.folders).toEqual([{ path: 'web/icons', n: 5 }, { path: '', n: 1 }])
    expect(await library.load()).toBe(false)
    put('web/icons/a.svg', icon(24, 1))
    expect(await library.load()).toBe(true)
  })

  it('are read once, and again when the file changes', async () => {
    const { bridge, put, log } = fakeBridge(files)
    const library = new Library(bridge)
    await library.load()
    const first = await library.drawing(library.entry('web/icons/a.svg'))
    await library.facts(library.entry('web/icons/a.svg'))
    expect(log).toEqual(['read web/icons/a.svg'])
    put('web/icons/a.svg', icon(24, 1))
    await library.load()
    const next = await library.drawing(library.entry('web/icons/a.svg'))
    expect(next.text).toBe(icon(24, 1))
    // The same elements, for who has one picked.
    expect([...next.elements.keys()]).toEqual([...first.elements.keys()])
  })

  it('know what sets one of them apart', async () => {
    const { bridge } = fakeBridge(files)
    const library = new Library(bridge)
    await library.load()
    expect(library.set('web/icons')).toBeUndefined()
    await Promise.all(library.entries.map((entry) => library.facts(entry)))
    expect(library.set('web/icons').shared.size).toEqual({ value: '24 × 24', n: 4 })
    const odd = library.entry('web/icons/odd.svg')
    expect(library.problems(odd, await library.facts(odd))).toContainEqual({ id: 'set-size', lamp: 'info', say: 'The others here are 24 × 24, and it is 32 × 32.', nodes: [], title: 'Make it 24 × 24' })
    expect(library.set('')).toBeNull()
  })

  it('have a home for the next one', async () => {
    const { bridge } = fakeBridge(files)
    const library = new Library(bridge)
    expect(library.home).toBe('design/svg')
    await library.load()
    expect(library.home).toBe('web/icons')
    await library.choose('')
    const other = new Library(bridge)
    await other.load()
    expect(other.home).toBe('') // the project's own folder, chosen for everybody
    await other.choose(null)
    expect(other.home).toBe('web/icons')
    expect(library.pathFor('web/icons', 'A')).toBe('web/icons/a-2.svg')
    expect(library.pathFor('', 'Paper plane.svg')).toBe('paper-plane.svg')
    expect(['Arrow (left)', 'ArrowLeft', 'Été 2', '★'].map((one) => fileName(one))).toEqual(['arrow-left', 'arrow-left', 'ete-2', 'drawing'])
    expect(nameOf('a/b.c.SVG')).toBe('b.c')
  })

  it.each([
    [['chevron-down', 'x'], 'arrow-left', 'arrow-left-2'],
    [['chevron_down', 'user_plus'], 'arrow_left', 'arrow_left_2'],
    [['ChevronDown', 'X'], 'ArrowLeft', 'ArrowLeft2'],
    [['chevronDown', 'userPlus', 'a-b'], 'arrowLeft', 'arrowLeft2'],
    [['ChevronDown', 'user-plus'], 'arrow-left', 'arrow-left-2'],
    [[], 'arrow-left', 'arrow-left-2'],
  ])('names a new one as those beside it are: %j', async (names, name, second) => {
    const { bridge, put } = fakeBridge(Object.fromEntries(names.map((one) => [`icons/${one}.svg`, icon()])))
    const library = new Library(bridge)
    await library.load()
    expect(library.pathFor('icons', 'Arrow left')).toBe(`icons/${name}.svg`)
    put(`icons/${name}.svg`, icon())
    await library.load()
    expect(library.pathFor('icons', 'arrow-left')).toBe(`icons/${second}.svg`)
  })
})

describe('takes', () => {
  it('are one list, the newest first, those made at once as they came, with the oldest gone when there are many', async () => {
    const { bridge } = fakeBridge()
    const [here, there] = [new Takes(bridge), new Takes(bridge)]
    const [one] = await here.add({ text: icon(), title: 'Fox', engine: 'tracer' })
    await there.add({ text: icon(), title: 'Owl', engine: 'ai' }, { text: icon(), title: 'Elk', engine: 'ai' })
    await here.load()
    expect(here.list.map((take) => take.title)).toEqual(['Owl', 'Elk', 'Fox'])
    await there.set(one.id, { kept: 'a.svg' })
    await here.remove(here.list[0].id)
    expect(here.list.map((take) => [take.title, take.kept])).toEqual([['Elk', undefined], ['Fox', 'a.svg']])
    for (let i = 0; i < 4; i++) await here.add(...Array.from({ length: 20 }, (_, n) => ({ text: '<svg/>', title: `${i}.${n}` })))
    expect(here.list.length).toBe(60)
    expect(here.get(one.id)).toBeNull()
    await here.add({ text: 'x'.repeat(2_999_990), title: 'Large' })
    expect(here.list.length).toBe(2)
  })
})
