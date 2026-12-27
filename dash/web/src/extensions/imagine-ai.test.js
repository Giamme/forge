// The tools that Imagine gives an AI: what each does in the project and in the library, and what its answer says.
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest'
import { headOf } from '../../../extensions/imagine/pictures/head.js'
import { browser, drawing, imagineWorld, Painter, until, written } from './imagine-world.js'

const manifest = JSON.parse(readFileSync('../extensions/imagine/forge-extension.json', 'utf8'))

const png = (width, height, weight) => written('image/png', { width, height, weight })
const FILES = {
  'README.md': '# Shop',
  'public/img/hero.png': png(1600, 900, 900_000),
  'public/img/team.jpg': written('image/jpeg', { width: 800, height: 600, weight: 33_000 }),
  'public/img/old/hero.png': png(320, 180, 20_000),
  'tests/shots/a.png': png(100, 100, 400),
  'tests/shots/b.png': png(100, 100, 400),
  'tests/shots/c.png': png(100, 100, 400),
  'docs/spin.gif': Uint8Array.from([...'GIF89a'].map((one) => one.charCodeAt(0)).concat([32, 0, 32, 0], new Array(500).fill(1))),
}

let world, painter, tools, library, room
beforeEach(() => {
  drawing()
  world = imagineWorld(FILES)
  painter = new Painter()
  ;({ tools, library, room } = world.unseen([painter]))
})

const call = (name, input = {}, how = world.call()) => tools[name](input, how)
const words = (answer) => (typeof answer === 'string' ? answer : answer.content[0])
const pictures = (answer) => answer.content.slice(1).map(({ of }) => of)
const fileAt = async (path) => (await world.bridge.files.read({ folder: '.', path })).data
const steps = async () => (await world.bridge.files.read({ folder: '.', path: 'README.md' }), world.log.filter((one) => /^(put|write|remove|move) /.test(one)))
const draws = async (input = {}) => {
  const answer = await call('draw', { words: 'A red kettle on a table', seed: 7, ...input })
  return { answer, ref: /^\S+/.exec(words(answer))[0] }
}

describe('the tools', () => {
  it('are those of the manifest, which says what each one takes', () => {
    expect(Object.keys(tools).sort()).toEqual(Object.keys(manifest.tools).sort())
    // An app that is started to look only refuses those that change something.
    const changes = Object.keys(manifest.tools).filter((name) => manifest.tools[name].changes)
    expect(changes.sort()).toEqual(['delete', 'draw', 'fit', 'keep', 'save_look', 'undo'])
  })
})

describe('draw', () => {
  it('draws, shows what came of it, and says what it is called', async () => {
    const { answer, ref } = await draws({ shape: 'wide', look: 'flat' })
    expect(words(answer)).toMatch(/^[a-z0-9]{4}-1 \(seed 7\): 1344 × 752, look Flat, by Bonsai Image 4B, \d+ s each\.\nThe user has them in Imagine\. keep puts one into the project\.$/)
    const [seen] = pictures(answer)
    expect([seen.width, seen.height]).toEqual([1024, 573])
    expect(painter.asked).toEqual([{ words: 'A red kettle on a table. Flat vector illustration, few clean shapes, limited palette, no outlines', width: 1344, height: 752, seed: 7 }])
    expect(library.find(ref).drawing).toMatchObject({ by: 'Claude', look: 'Flat', words: 'A red kettle on a table', project: { id: 'shop', name: 'Shop' } })
    expect(world.log.filter((one) => one.startsWith('put'))).toEqual([])
  })

  it('draws several from seeds that follow each other, and shows them on one sheet', async () => {
    const { answer, ref } = await draws({ count: 3 })
    const [id] = ref.split('-')
    expect(words(answer)).toContain(`${id}-1 (seed 7), ${id}-2 (seed 8), ${id}-3 (seed 9): 1024 × 1024`)
    expect(pictures(answer)).toHaveLength(1)
    expect(pictures(answer)[0].said).toEqual([`${id}-1`, `${id}-2`, `${id}-3`])
    // The last seed there is has none after it.
    await draws({ seed: 2 ** 32 - 1, count: 2 })
    expect(painter.asked.slice(-2).map(({ seed }) => seed)).toEqual([2 ** 32 - 2, 2 ** 32 - 1])
  })

  it('uses the look of the project, unless it is told another or none', async () => {
    await call('save_look', { name: 'Shop paper', words: 'Matte paper, two inks', project: true })
    for (const look of [undefined, 'none', 'Ink line']) await draws(look === undefined ? {} : { look })
    expect(painter.asked.map(({ words: sent }) => sent)).toEqual(['A red kettle on a table. Matte paper, two inks', 'A red kettle on a table', 'A red kettle on a table. Fine black ink line drawing on white paper, no shading'])
    await expect(draws({ look: 'rococo' })).rejects.toThrow('There is no look rococo. There are Shop paper, photo, night, flat')
  })

  it('puts the first into the project at once when it is told where', async () => {
    const { answer, ref } = await draws({ keep: 'public/img/kettle.webp', count: 2, width: 640, height: 400 })
    expect(words(answer)).toMatch(/\npublic\/img\/kettle\.webp: 640 × 400, 17\.3 KB$/)
    expect(headOf(await fileAt('public/img/kettle.webp'))).toMatchObject({ kind: 'webp', width: 640, height: 400 })
    await library.load()
    expect(library.find(ref).picture.kept).toEqual([{ project: 'shop', path: 'public/img/kettle.webp' }])
  })

  it('refuses what cannot be kept, or drawn, before it draws', async () => {
    for (const [input, why] of [
      [{ keep: 'public/img/hero.png' }, 'public/img/hero.png is there already. Say replace: true to write over it, or another path: public/img/hero-2.png is free.'],
      [{ keep: 'public/kettle.svg' }, 'public/kettle.svg: a picture is written as .webp, .png or .jpg.'],
      [{ keep: '../kettle.webp' }, 'is not in the project'],
      [{ width: 640 }, 'Say both, width and height, or a shape.'],
    ]) await expect(draws(input), JSON.stringify(input)).rejects.toThrow(why)
    expect(painter.asked).toEqual([])
    painter.lacks = 'The model is not on this computer.'
    await expect(draws()).rejects.toThrow('The model is not on this computer.')
  })

  it('says when it is another size than was asked for', async () => {
    const { answer } = await draws({ width: 700, height: 100 })
    expect(words(answer)).toContain('704 × 256')
    expect(words(answer)).toContain('Both sides of a picture are multiples of 16, from 256 to 1920.')
  })

  it('says why there are fewer than it was asked for', async () => {
    painter.hold = () => painter.asked.length === 2 && room.stop(room.orders[0].id)
    expect(words((await draws({ count: 3 })).answer)).toContain('The user stopped it there.')
    painter.asked = []
    painter.hold = () => painter.asked.length === 2 && (painter.wrong = 'The graphics card went away.')
    expect(words((await draws({ count: 3 })).answer)).toContain('The others failed: The graphics card went away.')
    Object.assign(painter, { wrong: null, hold: () => room.stop(room.orders[0].id) })
    await expect(draws()).rejects.toThrow('The user stopped it.')
    // The harness that asked is gone: nothing is drawn for nobody.
    const gone = new AbortController()
    painter.hold = () => gone.abort()
    await expect(call('draw', { words: 'A cup' }, world.call('Claude', gone.signal))).rejects.toThrow('The user stopped it.')
  })
})

describe('keep', () => {
  it('writes a file where the project has its pictures, and says what it weighs', async () => {
    const { ref } = await draws()
    const answer = await call('keep', { picture: ref })
    // Not where the tests have theirs, though they are more.
    expect(answer).toBe('public/img/red-kettle-table.webp: 1024 × 1024, 69.3 KB. For those who cannot see it, its alt text says what is on it: “A red kettle on a table”')
    expect(await call('keep', { picture: ref, format: 'jpg', shape: 'banner', width: 800, quality: 60 })).toContain('public/img/red-kettle-table.jpg: 800 × 334')
    expect(await call('keep', { picture: ref, path: 'site/kettle' })).toContain('site/kettle.webp: ')
    expect(await call('keep', { picture: ref, path: '/home/ada/shop/site/kettle.png' })).toMatch(/^site\/kettle\.png: 1024 × 1024, 4\d\d KB\. That is heavy for a page/)
    await expect(call('keep', { picture: ref, path: 'site/kettle.png', format: 'webp' })).rejects.toThrow('site/kettle.png ends in .png, and format says webp. Say one of them.')
    await library.load()
    expect(library.find(ref).picture.kept.map(({ path }) => path)).toEqual(['public/img/red-kettle-table.webp', 'public/img/red-kettle-table.jpg', 'site/kettle.webp', 'site/kettle.png'])
  })

  it('writes over a file only when it is told to, and that can be undone', async () => {
    const { ref } = await draws()
    await expect(call('keep', { picture: ref, path: 'public/img/HERO.png' })).rejects.toThrow('is there already')
    await call('keep', { picture: ref, path: 'public/img/hero.png', replace: true })
    expect(headOf(await fileAt('public/img/hero.png'))).toMatchObject({ width: 1024, height: 1024 })
    expect(await call('undo')).toBe('Undone: “Keep hero.png”.')
    expect(headOf(await fileAt('public/img/hero.png'))).toMatchObject({ width: 1600, height: 900 })
  })

  it('says which pictures there are when it is asked for one that is not', async () => {
    await expect(call('keep', { picture: 'x9x9-1' })).rejects.toThrow('Imagine made no picture x9x9-1. It has made none yet: draw makes one.')
    const { ref } = await draws()
    await expect(call('keep', { picture: 'x9x9-1' })).rejects.toThrow(`The newest is ${ref}; made lists them.`)
  })
})

describe('what there is', () => {
  it('is listed: what Imagine made', async () => {
    expect(await call('made')).toBe('Imagine has made nothing yet. draw makes the first.')
    const { ref } = await draws({ count: 2 })
    await draws({ words: 'A blue cup', look: 'line' })
    await library.set([ref], (picture) => (picture.star = true))
    const all = await call('made')
    expect(all.split('\n')).toEqual([expect.stringMatching(/^\w{4}-1 \(seed 7\): “A blue cup”, ink line, 1024 × 1024, by Bonsai Image 4B for Claude, \d{4}-\d\d-\d\d \d\d:\d\d$/), expect.stringMatching(/\(seed 7, starred by the user\), \w{4}-2 \(seed 8\): “A red kettle on a table”/)])
    expect(await call('made', { find: 'blue INK' })).toContain('A blue cup')
    expect((await call('made', { starred: true })).split('\n')).toHaveLength(1)
    expect(await call('made', { limit: 1 })).toMatch(/\nand 1 drawings before these$/)
    expect(await call('made', { find: 'zebra' })).toBe('None is like that.')
  })

  it('is listed: the project’s own pictures, the heaviest first', async () => {
    const [first, second, third] = (await call('pictures')).split('\n')
    expect(first).toBe('7 pictures, 955 KB together. New ones go to public/img.')
    expect([second, third]).toEqual(['public/img/hero.png: 1600 × 900, 900 KB', 'public/img/team.jpg: 800 × 600, 33 KB'])
    expect((await call('pictures', { heavy: true })).split('\n')).toHaveLength(2)
    expect(await call('pictures', { folder: 'docs' })).toContain('docs/spin.gif: 32 × 32, 510 bytes, it moves')
    expect(await call('pictures', { folder: 'src' })).toBe('There is no picture in src. New ones go to public/img.')
    expect(await call('pictures', { limit: 1 })).toContain('\nand 6 lighter ones')
  })

  it('is said to be not all, where it may not be', async () => {
    const { list } = world.bridge.files
    const listed = (more) => (world.bridge.files.list = async (what) => ({ ...(await list(what)), ...more }))
    onTestFinished(() => (world.bridge.files.list = list))
    listed({ truncated: true })
    expect(await call('pictures')).toMatch(/\nThe project has more pictures than can be listed: these are 7 of them\.$/)
    listed({ truncated: true, late: true })
    expect(await call('pictures', { folder: 'src' })).toMatch(/^There is no picture in src\. .*\nThis project takes long to look through: some of its pictures may be missing here\.$/)
  })

  it('can be looked at, both kinds together', async () => {
    const { ref } = await draws({ width: 640, height: 400 })
    const answer = await call('see', { pictures: [ref, 'public/img/hero.png'] })
    expect(words(answer)).toBe(`${ref}: 640 × 400, “A red kettle on a table”\npublic/img/hero.png: 1600 × 900, 900 KB`)
    expect(pictures(answer).map(({ width, height }) => [width, height])).toEqual([[640, 400], [1024, 576]])
    const [sheet] = pictures(await call('see', { pictures: [ref, 'team.jpg'], sheet: true }))
    expect(sheet.said).toEqual([ref, 'public/img/team.jpg'])
    await expect(call('see', { pictures: ['hero.png'] })).rejects.toThrow('2 pictures are called hero.png: public/img/hero.png, public/img/old/hero.png. Say which, by its path.')
    await expect(call('see', { pictures: ['nothing.png'] })).rejects.toThrow('The project has no picture nothing.png. pictures lists them.')
  })

  it('is what the person has before them', async () => {
    const { ref } = await draws()
    expect(await call('selection')).toBe('The user has no picture open or picked in Imagine.')
    const picks = (value) => world.bridge.store.set({ key: 'picked', scope: 'global', value })
    await picks({ open: ref, picked: [] })
    expect(words(await call('selection'))).toContain(`The user has this open:\n${ref} (seed 7)`)
    await picks({ open: null, picked: [ref, 'public/img/team.jpg', 'gone/from/here.png'] })
    const answer = await call('selection')
    expect(words(answer)).toContain('The user has 2 pictures picked:')
    expect(pictures(answer)[0].said).toEqual([ref, 'public/img/team.jpg'])
  })

  it('is offered to the person, who opens it when they like', async () => {
    const { ref } = await draws()
    expect(await call('show', { picture: ref })).toBe(`The user has a key in the app that opens ${ref} in Imagine.`)
    await call('show', { picture: 'public/img/team.jpg' })
    expect(world.opened).toEqual([{ panel: 'imagine', context: { picture: ref } }, { panel: 'imagine', context: { file: 'public/img/team.jpg' } }])
  })
})

describe('fit', () => {
  it('says first what would be spared', async () => {
    const answer = await call('fit', { pictures: ['public/img/hero.png', 'public/img/team.jpg', 'docs/spin.gif'], check: true })
    expect(answer.split('\n')).toEqual([
      'public/img/hero.png: 1600 × 900, 900 KB → 1600 × 900, 94.4 KB',
      'public/img/team.jpg: 800 × 600, 33 KB → 800 × 600, 31.4 KB: it would gain little, so it stays',
      'docs/spin.gif: it moves, and stays as it is',
      'Nothing was written. Together they would be 806 KB lighter.',
    ])
    expect(await steps()).toEqual([])
  })

  it('makes lighter ones in the place of the old, and says which names went', async () => {
    const answer = await call('fit', { pictures: ['public/img/hero.png', 'tests/shots/a.png'], width: 800, replace: true })
    expect(answer).toContain('public/img/hero.png: 1600 × 900, 900 KB → 800 × 450, 23.6 KB, as public/img/hero.webp')
    expect(answer).toContain('These have another name now, so whatever names the old one must be changed: public/img/hero.png → public/img/hero.webp')
    expect([world.has('public/img/hero.png'), headOf(await fileAt('public/img/hero.webp')).width]).toEqual([false, 800])
    // It is one step, whatever it changed.
    await call('undo')
    expect([world.has('public/img/hero.png'), world.has('public/img/hero.webp'), world.has('tests/shots/a.png')]).toEqual([true, false, true])
  })

  it('writes what the browser can where nobody names a kind', async () => {
    browser.writes = ['image/png', 'image/jpeg'] // WebKit, in the app's own window
    expect(await call('fit', { pictures: ['public/img/hero.png'], width: 800 })).toContain(', as public/img/hero-800.jpg')
    const { ref } = await draws()
    expect(await call('keep', { picture: ref, path: 'public/img/kettle' })).toMatch(/^public\/img\/kettle\.jpg: /)
    await expect(call('keep', { picture: ref, path: 'public/img/kettle.webp' })).rejects.toThrow('This browser cannot write WebP: take JPEG or PNG.')
  })

  it('makes others beside the old ones, whose names say how wide they are', async () => {
    await call('fit', { pictures: ['public/img/hero.png'], width: 800 })
    await call('fit', { pictures: ['public/img/hero.png'], shape: 'square', at: [1, 0.5], format: 'jpg' })
    expect(world.paths().filter((path) => path.startsWith('public/img/hero'))).toEqual(['public/img/hero-800.webp', 'public/img/hero-900.jpg', 'public/img/hero.png'])
  })
})

describe('compare', () => {
  it('says how much of two pictures differs, and shows where', async () => {
    const [one, two] = [(await draws()).ref, (await draws({ seed: 8 })).ref]
    expect(words(await call('compare', { before: one, after: one }))).toBe('Nothing differs that an eye would see.')
    const answer = await call('compare', { before: one, after: two })
    expect(words(answer)).toBe('100 % of the picture differs. Below, bright is where.')
    expect(pictures(answer)[0].said).toEqual([`before: ${one}`, `after: ${two}`, 'where they differ'])
    expect(words(await call('compare', { before: one, after: 'public/img/hero.png' }))).toBe('They have not the same shape, so only looking tells them apart.')
  })
})

describe('looks', () => {
  it('are listed, with the one of the project', async () => {
    expect(await call('looks')).toMatch(/^This project has no look of its own yet; save_look with project gives it one\.\n\nphoto \(Photo\): Photograph, natural light/)
    expect(await call('save_look', { name: 'Shop paper', words: 'Matte  paper,\n two inks', project: true })).toBe('Shop paper: Matte paper, two inks. It is the look of this project now: draw uses it unless look says another or none.')
    expect(await call('looks')).toMatch(/^This project’s pictures are drawn in the look Shop paper, unless look says another or none\.\n\nThe user’s own:\nShop paper: Matte paper, two inks\n\nphoto/)
    // One that comes with Imagine can be the project's as well, as it is.
    expect(await call('save_look', { name: 'line', project: true })).toContain('Ink line: ')
    await expect(call('save_look', { name: 'line', words: 'Thick' })).rejects.toThrow('Ink line comes with Imagine. Give yours another name.')
    await expect(call('save_look', { name: 'Fog' })).rejects.toThrow('There is no look Fog. Say its words too, to make it.')
  })
})

describe('engines', () => {
  it('says what draws, how fast it is here, and what else waits', async () => {
    expect(await call('engines')).toBe('draw uses Imagine’s own model now.\n- Imagine’s own model (engine bonsai): ready, it has not drawn on this computer yet, so nothing is known of its speed')
    let go
    painter.hold = () => new Promise((done) => (go = done))
    const first = draws()
    await until(() => expect(go).toBeDefined())
    const second = draws({ words: 'A blue cup', count: 2 })
    await until(() => expect(room.orders).toHaveLength(2))
    expect(await call('engines')).toContain('Being drawn, one after the other: “A red kettle on a table” (1 of 1, for Claude), “A blue cup” (waits, for Claude)')
    painter.hold = null
    go()
    await Promise.all([first, second])
    expect(await call('engines')).toMatch(/ready, about .+ for a picture of 1024 × 1024 on this computer/)
    room.orders.push({ id: 'k3f9', words: 'A yellow boat', count: 4, n: 3, by: 'You', stage: 'left', lasts: true })
    expect(await call('engines')).toMatch(/\nNot done, since the window that drew went away: “A yellow boat” \(2 of 4 drawn\)\. Only the user has the rest drawn, or lets go of it, in Imagine\.$/)
    room.orders.length = 0
    painter.lacks = 'The model is not on this computer.'
    expect(await call('engines')).toBe('Nothing can draw now.\n- Imagine’s own model (engine bonsai): The model is not on this computer.')
  })
})

describe('taking back', () => {
  it('deletes only what Imagine made, all of it or nothing', async () => {
    const { ref } = await draws({ count: 2 })
    await expect(call('delete', { pictures: [ref, 'public/img/hero.png'] })).rejects.toThrow('Imagine made no picture public/img/hero.png, so none was deleted. Files of the project are not deleted here.')
    expect(library.pictures).toHaveLength(2)
    expect(await call('delete', { pictures: [ref, ref] })).toBe('1 picture deleted from what Imagine made. The user can take that back with undo.')
    expect(library.pictures).toHaveLength(1)
  })

  it('undoes only its own steps', async () => {
    await expect(call('undo')).rejects.toThrow('There is nothing to undo.')
    const { ref } = await draws()
    await call('keep', { picture: ref }, world.call('Codex'))
    await expect(call('undo')).rejects.toThrow('You have no step to undo. What the user did, only they take back.')
    await call('keep', { picture: ref, path: 'site/a.webp' })
    expect(await call('undo')).toBe('Undone: “Keep a.webp”.')
    expect(await call('undo', {}, world.call('Codex'))).toBe('Undone: “Keep red-kettle-table.webp”.')
    expect(world.paths()).toEqual(expect.not.arrayContaining(['public/img/red-kettle-table.webp', 'site/a.webp']))
  })
})
