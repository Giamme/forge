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

  it('are what the last listing found, though one from before it may come later', async () => {
    const { bridge, put } = fakeBridge(files)
    const { list } = bridge.files
    const library = new Library(bridge)
    let open
    const gate = new Promise((resolve) => (open = resolve))
    bridge.files.list = async (what) => {
      const found = await list(what)
      await gate
      return found
    }
    const slow = library.load()
    bridge.files.list = list
    await Promise.resolve()
    put('web/icons/new.svg', icon())
    expect(await library.load()).toBe(true)
    open()
    expect(await slow).toBe(false)
    expect(library.entry('web/icons/new.svg')).not.toBeNull()
  })

  it('may not be all of them, and then it says why', async () => {
    const { bridge } = fakeBridge(files)
    const { list } = bridge.files
    const library = new Library(bridge)
    const listed = (more) => (bridge.files.list = async (what) => ({ ...(await list(what)), ...more }))
    await library.load()
    expect(library.missing).toBe('')
    listed({ truncated: true })
    await library.load()
    expect(library.missing).toBe('The project has more drawings than can be listed: these are the first 6.')
    listed({ truncated: true, late: true })
    await library.load()
    expect(library.missing).toBe('This project takes long to look through: some of its files may be missing here.')
    listed({})
    await library.load()
    expect(library.missing).toBe('')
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

  it('say how the next one of a folder is, and which colours there are for it', async () => {
    const flag = (...colors) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20">${colors.map((color, i) => `<path fill="${color}" d="M${i * 10} 0h10v20H${i * 10}z"/>`).join('')}</svg>`
    const { bridge, put } = fakeBridge({ ...files, 'flags/it.svg': flag('#009246', '#fff', '#ce2b37'), 'flags/fr.svg': flag('#0055a4', '#fff', '#ef4135'), 'art/sky.svg': flag('#1b2a4a') })
    const library = new Library(bridge)
    await library.load()
    // Nothing is known of any yet.
    expect([library.usual('web/icons'), library.palette('flags')]).toEqual([{}, []])
    const read = () => Promise.all(library.entries.map((entry) => library.facts(entry)))
    await read()
    expect(library.usual('web/icons')).toMatchObject({ size: '24 × 24', lines: '2' })
    expect(library.usual('nowhere')).toEqual({})
    // Of a few drawings, as the one that changed last; one with nothing in it says nothing.
    expect(library.usual('flags')).toMatchObject({ size: '30 × 20' })
    put('flags/big.svg', flag('#111').replace('0 0 30 20', '0 0 60 40'))
    put('flags/new.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"/>')
    await library.load()
    await read()
    expect(library.usual('flags')).toMatchObject({ size: '60 × 40' })
    const colors = library.palette('flags').map(({ value, own }) => `${value}${own ? '' : ' elsewhere'}`)
    expect(colors[0]).toMatch(/^#fff/)
    expect(colors.slice(0, 6).sort()).toEqual(['#0055a4', '#009246', '#111', '#ce2b37', '#ef4135', '#fff'])
    expect(colors.slice(6)).toEqual(expect.arrayContaining(['#1b2a4a elsewhere']))
    expect(colors.slice(6).every((one) => one.endsWith(' elsewhere'))).toBe(true)
  })

  it('are not told twice of one thing, nor of what their set does too', async () => {
    const small = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 8h8v8"/></svg>'
    const dark = icon().replace('currentColor', '#111')
    const { bridge } = fakeBridge({ ...files, 'web/icons/small.svg': small, 'web/icons/dark.svg': dark, 'alone/small.svg': small })
    const library = new Library(bridge)
    await library.load()
    await Promise.all(library.entries.map((entry) => library.facts(entry)))
    const ids = async (path) => library.problems(library.entry(path), await library.facts(library.entry(path))).map(({ id }) => id)
    // It has the size of its set, where a cross is smaller than a house; alone it looks small.
    expect(await ids('web/icons/small.svg')).not.toContain('room')
    expect(await ids('alone/small.svg')).toContain('room')
    // It cannot be seen on a dark ground: that says it all.
    expect(await ids('web/icons/dark.svg')).toEqual(['ground'])
  })

  it('are told what is lost on one ground, while no other version of it is there', async () => {
    const logo = (word, leaf = '#1f7a5c') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 30"><path fill="${leaf}" d="M0 0h30v30H0z"/><path fill="${word}" d="M36 0h54v30H36z"/></svg>`
    const { bridge } = fakeBridge({ 'brand/logo.svg': logo('#1d2b26'), 'brand/night.svg': logo('#111', '#1d2b26'), 'brand/pale.svg': logo('#f7f3ea'), 'web/logo.svg': logo('#1d2b26'), 'web/logo-on-dark.svg': logo('#f7f3ea'), 'web/markLight.svg': logo('#f7f3ea') })
    const library = new Library(bridge)
    await library.load()
    const told = async (path) => library.problems(library.entry(path), await library.facts(library.entry(path))).filter((one) => /ground/.test(one.id))
    expect(await told('brand/logo.svg')).toEqual([{ id: 'other-ground', lamp: 'info', say: 'On a dark ground part of it can hardly be seen.', nodes: [], ground: 'dark' }])
    expect(await told('brand/pale.svg')).toMatchObject([{ say: 'On a light ground part of it can hardly be seen.', ground: 'light' }])
    expect(await told('brand/night.svg')).toMatchObject([{ id: 'ground', ground: 'dark' }])
    for (const path of ['web/logo.svg', 'web/logo-on-dark.svg', 'web/markLight.svg']) expect(await told(path)).toEqual([])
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
    expect(['Arrow (left)', 'ArrowLeft', 'Été 2', 'Логотип', 'ЛоготипЗимой', '★'].map((one) => fileName(one))).toEqual(['arrow-left', 'arrow-left', 'ete-2', 'логотип', 'логотип-зимой', 'drawing'])
    expect(nameOf('a/b.c.SVG')).toBe('b.c')
  })

  it.each([
    [['chevron-down', 'x'], 'arrow-left', 'arrow-left-2'],
    [['chevron_down', 'user_plus'], 'arrow_left', 'arrow_left_2'],
    [['ChevronDown', 'X'], 'ArrowLeft', 'ArrowLeft2'],
    [['chevronDown', 'userPlus', 'a-b'], 'arrowLeft', 'arrowLeft2'],
    [['ChevronDown', 'user-plus'], 'arrow-left', 'arrow-left-2'],
    [['красный_дом', 'синий_дом'], 'arrow_left', 'arrow_left_2'],
    [['ДомЗимой', 'Ёлка'], 'ArrowLeft', 'ArrowLeft2'],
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
  })

  it('are those that read, whatever else the store has among them', async () => {
    const { bridge } = fakeBridge()
    const takes = new Takes(bridge)
    await takes.add({ text: icon(), title: 'Fox', engine: 'tracer' })
    await bridge.store.update({ key: 'takes', scope: 'project' }, (list) => [null, 5, { title: 'nobody' }, ...list])
    await takes.load()
    expect(takes.list.map((take) => take.title)).toEqual(['Fox'])
    await takes.add({ text: icon(), title: 'Owl', engine: 'ai' })
    expect(takes.list.map((take) => take.title)).toEqual(['Owl', 'Fox'])
  })

  it('have a value of the store each, so that large ones find room, and take it along when they go', async () => {
    const { bridge } = fakeBridge()
    const [here, there] = [new Takes(bridge), new Takes(bridge)]
    const large = 'x'.repeat(900_000)
    const picture = `data:image/webp;base64,${'A'.repeat(200_000)}`
    const made = []
    for (const title of ['One', 'Two', 'Three']) made.push(...(await here.add({ text: large, title, picture, from: `${title}.png` })))
    // The list itself stays small, and another page has the texts from it.
    expect(JSON.stringify((await bridge.store.get({ key: 'takes', scope: 'project' })).value).length).toBeLessThan(1000)
    expect((await there.load()).map((take) => [take.title, take.text.length, take.copied])).toEqual([['Three', 900_000, true], ['Two', 900_000, true]])
    // Three of them are more than there is room for: the oldest went, with all that was kept of it.
    expect(here.list.map((take) => take.title)).toEqual(['Three', 'Two'])
    expect((await bridge.store.keys({ scope: 'project', prefix: 'takes/' })).keys.sort()).toEqual([made[1], made[2]].flatMap(({ id }) => [`takes/${id}`, `takes/${id}/picture`]).sort())
    expect(await there.picture(there.get(made[2].id))).toBe(picture)
    await expect(here.add({ text: 'x'.repeat(1_000_001), title: 'Huge' })).rejects.toThrow('too large to wait among the results')
    expect(here.list).toHaveLength(2)
  })

  it('make room themselves where the store of all projects is full', async () => {
    const { bridge } = fakeBridge()
    const { set } = bridge.store
    // The app counts what every value holds, but for the one that is written anew.
    const others = async (key) => {
      const { keys } = await bridge.store.keys({ scope: 'project' })
      const all = await Promise.all(keys.filter((one) => one !== key).map((one) => bridge.store.get({ key: one, scope: 'project' })))
      return JSON.stringify(all.map(({ value }) => value)).length
    }
    bridge.store.set = async (what) => {
      if ((await others(what.key)) + JSON.stringify(what.value).length > 5000) throw Object.assign(new Error('the extension’s storage is 5 MB at most'), { kind: 'too_large' })
      return set(what)
    }
    const takes = new Takes(bridge)
    const [first] = await takes.add({ text: 'a'.repeat(1500), title: 'First' })
    await takes.add({ text: 'b'.repeat(1500), title: 'Second' })
    await takes.remove(takes.list[0].id)
    // The one that was thrown away goes before the oldest.
    await takes.add({ text: 'c'.repeat(2400), title: 'Third' })
    expect(takes.list.map((take) => take.title)).toEqual(['Third', 'First'])
    expect(takes.thrown).toBe(0)
    await takes.add({ text: 'd'.repeat(2600), title: 'Fourth' })
    expect(takes.list.map((take) => take.title)).toEqual(['Fourth'])
    expect(takes.get(first.id)).toBeNull()
    await expect(takes.add({ text: 'e'.repeat(6000), title: 'Fifth' })).rejects.toThrow('no room for more results')
  })

  it('that were kept in the list itself, as at first, go on as they were', async () => {
    const { bridge } = fakeBridge()
    await bridge.store.set({ key: 'takes', scope: 'project', value: [{ id: 'old1', when: 1, title: 'Old', text: icon(), picture: 'data:image/png;base64,AA' }] })
    const takes = new Takes(bridge)
    expect((await takes.load()).map((take) => take.text)).toEqual([icon()])
    await takes.add({ text: '<svg/>', title: 'New' })
    await takes.set('old1', { title: 'Older' })
    expect(takes.list.map((take) => [take.title, take.text])).toEqual([['New', '<svg/>'], ['Older', icon()]])
    expect(await takes.picture(takes.get('old1'))).toBe('data:image/png;base64,AA')
    const again = new Takes(bridge)
    expect((await again.load()).map((take) => [take.title, take.text])).toEqual([['New', '<svg/>'], ['Older', icon()]])
  })
})
