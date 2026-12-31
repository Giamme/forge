// Named versions of a board: kept beside its pages, held against the board as it is, and brought back as one step.
import { beforeEach, describe, expect, it } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { changesOf, pageChanges, sheetChanges } from '../../../internal/extensions/builtin/design/doc/changes.js'
import { boardAt, bringBack, lostIn, readVersion, saveVersion, versionsIn } from '../../../internal/extensions/builtin/design/doc/versions.js'
import { boardOf } from './drawn-frame.js'

let board
let project
const does = (work, title = 'x') => board.change(title, 'You', work)
const says = (path) => project.text(`shop/${path}`)
const edit = (file, from, to) => does((draft) => draft.write(file, draft.text(file).replace(from, to)))

beforeEach(async () => {
  ;({ board, project } = await boardOf({ home: ['<h1 class="big">Tea</h1>\n    <p style="color: red">Fresh</p>', '.big { font-size: 20px }\n'], cart: ['<p>Bag</p>', ''] }))
})

describe('a version', () => {
  it('is a file beside the board that nobody takes for a part of it, and no step', async () => {
    const path = await saveVersion(board, { title: 'First round', by: 'Ada', when: new Date('2026-12-30T10:00:00Z') })
    expect(path).toBe('versions/first-round.json')
    expect(await saveVersion(board, { title: 'First round' })).toBe('versions/first-round-2.json')
    expect(JSON.parse(says(path))).toMatchObject({ title: 'First round', at: '2026-12-30T10:00:00.000Z', by: 'Ada', files: { 'frames/home.html': says('frames/home.html'), 'board.json': says('board.json') } })
    expect(versionsIn(board).map((one) => one.path)).toEqual(['versions/first-round-2.json', 'versions/first-round.json'].sort())
    expect(board.text(path)).toBeNull()
    expect(board.undoes).toBeNull()
    expect(versionsIn(await Board.open(project.bridge, 'shop'))).toHaveLength(2)
  })
  it('leaves out the notes and what is not the board’s, and comes back from the trash', async () => {
    await does((draft) => draft.write('comments.json', '{ "forge_design_comments": 1, "comments": [] }\n'))
    const path = await saveVersion(board, { title: 'A' })
    expect(Object.keys((await readVersion(board, path)).files)).not.toContain('comments.json')
    const back = await board.putAside(path, null)
    expect(versionsIn(board)).toEqual([])
    await back()
    expect(versionsIn(board)).toHaveLength(1)
  })
  it('that does not read is said to be so', async () => {
    project.put('shop/versions/bad.json', '{')
    await expect(readVersion(board, 'versions/bad.json')).rejects.toThrow('versions/bad.json does not read')
    await expect(readVersion(board, 'versions/none.json')).rejects.toThrow('not there any more')
  })
  it('shows the board as it was, and what is done to that is written nowhere', async () => {
    const version = await readVersion(board, await saveVersion(board, { title: 'A' }))
    await edit('frames/home.html', 'Fresh', 'Old')
    const past = boardAt(board, version)
    expect(past.text('frames/home.html')).toContain('Fresh')
    expect(past.frames.map(({ id }) => id)).toEqual(['home', 'cart'])
    await expect(past.change('x', 'You', (draft) => draft.set(null, { name: 'Other' }))).rejects.toThrow('only looked at')
    expect(says('board.json')).toContain('"Shop"')
  })
})

describe('bringing back', () => {
  let version
  beforeEach(async () => {
    version = await readVersion(board, await saveVersion(board, { title: 'A' }))
    await edit('frames/home.html', 'Fresh', 'Old')
    await does((draft) => {
      draft.dropFrame('cart')
      draft.write('frames/new.html', '<p>New</p>')
      draft.addFrame({ id: 'new', title: 'New', file: 'frames/new.html', x: 0, y: 900, width: 400, height: 300 })
      draft.set('home', { width: 500 })
    })
  })
  it('all of it is one step, which is taken back as one', async () => {
    await does((draft) => bringBack(draft, version))
    expect(board.frames.map(({ id, width }) => [id, width])).toEqual([['home', 400], ['cart', 400]])
    expect([says('frames/new.html'), says('frames/cart.html') !== null, says('frames/home.html').includes('Fresh')]).toEqual([null, true, true])
    await board.undo()
    expect(board.frames.map(({ id }) => id)).toEqual(['home', 'new'])
    expect(says('frames/home.html')).toContain('Old')
  })
  it('of one frame leaves the others', async () => {
    await does((draft) => bringBack(draft, version, 'home'))
    expect([board.frame('home').width, says('frames/home.html').includes('Fresh'), board.frame('new').id]).toEqual([400, true, 'new'])
    await does((draft) => bringBack(draft, version, 'cart'))
    expect(board.frame('cart')).toMatchObject({ file: 'frames/cart.html', x: 500 })
    expect(says('frames/cart.html')).toContain('Bag')
  })
  it('names the pictures that the board has no more', () => {
    expect(lostIn(board, { files: { 'frames/a.html': '<img src="../assets/tea%20cup.png"><img src="../assets/tea%20cup.png">' } })).toEqual(['assets/tea cup.png'])
  })
})

describe('what is another', () => {
  const page = (body, css = '') => `<html><head><style>${css}</style></head><body>${body}</body></html>`
  it('is said of a page in words', () => {
    expect(pageChanges(page('<h1>Tea</h1><p style="color: red; margin: 0">Fresh</p>', '.a { gap: 8px }'), page('<h1>Green tea</h1><p style="color: blue; margin: 0">Fresh</p><button>Buy</button>', '.a { gap: 12px }'))).toEqual([
      'Buy is new',
      '“Tea” says “Green tea”',
      'Fresh: color red → blue',
      '.a: gap 8px → 12px',
    ])
    expect(pageChanges(page('<p>A</p>'), page('<p>A</p>'))).toEqual([])
    expect(pageChanges(page('<a href="a.html">Go</a><img src="x.png">'), page('<a href="b.html">Go</a>'))).toEqual(['x is gone', 'Go: href a.html → b.html'])
  })
  it('is said of tokens by their names, and of rules by where they hold', () => {
    expect(sheetChanges(':root { --ink: #111; --gone: 1px }', ':root { --ink: #222; --new: 2px }\n@media print { .a { color: red } }')).toEqual(['--ink #111 → #222', 'no --gone (it was 1px)', '--new 2px', '.a in @media print is new: color red'])
  })
  it('lists the frames that changed first, and last those that only look another way', async () => {
    const before = boardAt(board, await readVersion(board, await saveVersion(board, { title: 'A' })))
    await edit('frames/home.html', 'Fresh', 'Old')
    await edit('tokens.css', '#222', '#333')
    await does((draft) => {
      draft.write('frames/new.html', '<p>New</p>')
      draft.addFrame({ id: 'new', title: 'New', file: 'frames/new.html', x: 0, y: 900, width: 400, height: 300 })
      draft.set('cart', { x: 700 })
    })
    const { frames, board: whole } = changesOf(before, board)
    expect(frames.map(({ id, kind }) => [id, kind])).toEqual([['home', 'changed'], ['new', 'new'], ['cart', 'looks']])
    expect(frames[0].says).toEqual(['“Fresh” says “Old”'])
    expect(whole).toEqual(['cart stands elsewhere', 'Tokens: --ink #222 → #333'])
    expect(changesOf(before, before)).toEqual({ frames: [], board: [] })
  })
})
