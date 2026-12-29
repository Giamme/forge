// The typefaces a board brings, and its files that are no text: what a step says of them goes and comes back.
import { beforeEach, describe, expect, it } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { isUsed } from '../../../internal/extensions/builtin/design/doc/edit.js'
import { addFonts, askedFor, dropFont, faceOf, facesSay, firstOf, fontsOf, isFontUsed, looseFonts, valueOf } from '../../../internal/extensions/builtin/design/doc/fonts.js'
import { fakeBridge } from './fake-bridge.js'

const HOME = `<!doctype html>
<html>
  <head>
    <link rel="stylesheet" href="../tokens.css" />
  </head>
  <body>
    <h1 style="font-family: 'Fraunces', serif">Tea</h1>
    <img src="../assets/the%20cup.png" alt="" />
  </body>
</html>
`
const TOKENS = `:root {
  --font-sans: "Inter Tight", system-ui, sans-serif;
}

body {
  margin: 0;
}
`
let project
let board
const file = (path) => project.text(`shop/${path}`)
const assets = () => project.paths().filter((path) => path.startsWith('shop/assets/')).map((path) => path.slice('shop/assets/'.length))
beforeEach(async () => {
  project = fakeBridge({
    'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 400, height: 800 }] }),
    'shop/tokens.css': TOKENS,
    'shop/frames/home.html': HOME,
    'shop/assets/the cup.png': new Uint8Array(3),
    'shop/assets/Fraunces-Regular.woff2': new Uint8Array(4),
    'shop/assets/Fraunces-SemiBoldItalic.woff2': new Uint8Array(5),
  })
  board = await Board.open(project.bridge, 'shop')
})

describe('the name of a font file', () => {
  it.each([
    ['Inter-Regular.woff2', 'Inter', '400', 'normal'],
    ['Inter-SemiBoldItalic.woff2', 'Inter', '600', 'italic'],
    ['Inter_18pt-SemiBoldItalic.ttf', 'Inter', '600', 'italic'],
    ['InterVariable-Italic.woff2', 'Inter', '100 900', 'italic'],
    ['inter-v13-latin-600italic.woff2', 'Inter', '600', 'italic'],
    ['open-sans-latin-700-normal.woff2', 'Open Sans', '700', 'normal'],
    ['fraunces-latin-wght-normal.woff2', 'Fraunces', '100 900', 'normal'],
    ['roboto-flex-latin-full-normal.woff2', 'Roboto Flex', '100 900', 'normal'],
    ['Recursive[slnt,wght].ttf', 'Recursive', '100 900', 'normal'],
    ['NotoSansJP-VariableFont_wght.ttf', 'Noto Sans JP', '100 900', 'normal'],
    ['EBGaramond-Italic-VariableFont_wght.ttf', 'EB Garamond', '100 900', 'italic'],
    ['SourceSans3VF-Upright.ttf.woff2', 'Source Sans 3', '100 900', 'normal'],
    ['ArchivoBlack-Regular.ttf', 'Archivo Black', '400', 'normal'],
    ['lato-bolditalic-webfont.woff', 'Lato', '700', 'italic'],
    ['D-DINCondensed-Bold.woff2', 'D-DIN Condensed', '700', 'normal'],
    ['Bold.ttf', 'Bold', '400', 'normal'],
  ])('%s says %s, %s, %s', (name, family, weight, style) => {
    expect(faceOf(name)).toEqual({ family, weight, style })
  })
})

it('says a typeface with what stands in for it, and reads it back', () => {
  expect(['Fraunces', 'Space Mono', 'Roboto Slab', 'PT Serif', 'Source Sans Serif'].map(valueOf)).toEqual(['"Fraunces", sans-serif', '"Space Mono", monospace', '"Roboto Slab", serif', '"PT Serif", serif', '"Source Sans Serif", sans-serif'])
  expect([`'EB Garamond', serif`, 'Inter,sans-serif', ' system-ui ', null].map(firstOf)).toEqual(['EB Garamond', 'Inter', 'system-ui', ''])
  expect(facesSay({ faces: [{ weight: 'bold', style: 'normal' }, { weight: '400', style: 'italic' }, { weight: 'normal', style: 'normal' }] })).toBe('400, 700, italic')
  expect(facesSay({ faces: [{ weight: '100 900', style: 'normal' }] })).toBe('100 to 900')
})

describe('fonts of a board', () => {
  const both = ['assets/Fraunces-Regular.woff2', 'assets/Fraunces-SemiBoldItalic.woff2']
  it('are files at first that no page knows of', () => {
    expect(fontsOf(board)).toEqual([])
    expect(looseFonts(board)).toEqual([{ family: 'Fraunces', faces: [{ path: both[0], family: 'Fraunces', weight: '400', style: 'normal' }, { path: both[1], family: 'Fraunces', weight: '600', style: 'italic' }] }])
  })
  it('are said in the sheet of the tokens, one after the other', async () => {
    let names
    await board.change('Add the font', 'You', (draft) => (names = addFonts(draft, both)))
    expect(names).toEqual(['Fraunces'])
    expect(file('tokens.css')).toBe(`${TOKENS}
@font-face {
  font-family: "Fraunces";
  src: url("assets/Fraunces-Regular.woff2") format("woff2");
  font-weight: 400;
  font-style: normal;
}

@font-face {
  font-family: "Fraunces";
  src: url("assets/Fraunces-SemiBoldItalic.woff2") format("woff2");
  font-weight: 600;
  font-style: italic;
}
`)
    expect(fontsOf(board)).toEqual([{ family: 'Fraunces', faces: [{ path: both[0], weight: '400', style: 'normal' }, { path: both[1], weight: '600', style: 'italic' }] }])
    expect(looseFonts(board)).toEqual([])
  })
  it('are what a stylesheet called them, where it spoke of a file that was not there yet', async () => {
    await board.change('Lost', 'You', (draft) => draft.write('tokens.css', `${TOKENS}@font-face { font-family: "Display"; src: url("assets/Fraunces-Regular.woff2"); }\n`))
    let names
    await board.change('Add the font', 'You', (draft) => (names = addFonts(draft, both)))
    expect(names).toEqual(['Display', 'Fraunces'])
    expect(file('tokens.css').match(/@font-face/g)).toHaveLength(2)
  })
  it('get a sheet that every page links, where the board has no tokens', async () => {
    await board.change('None', 'You', (draft) => (draft.write('tokens.css', null), draft.edit('frames/home.html', [{ start: HOME.indexOf('    <link'), end: HOME.indexOf('  </head>'), text: '' }])))
    await board.change('Add the font', 'You', (draft) => addFonts(draft, both.slice(0, 1)))
    expect(file('tokens.css')).toMatch(/^@font-face \{/)
    expect(file('frames/home.html')).toContain('<link rel="stylesheet" href="../tokens.css" />')
  })
  it('are in use where a style or a token names them', () => {
    expect(isFontUsed(board, 'Fraunces')).toBe(true)
    expect(isFontUsed(board, 'Inter Tight')).toBe(true)
    expect(isFontUsed(board, 'Space Mono')).toBe(false)
    expect(isUsed(board, 'assets/the cup.png')).toBe(true)
    expect(isUsed(board, 'assets/Fraunces-Regular.woff2')).toBe(false)
  })
  it('are asked for by a token, a style and a page, the first of each list, but for those that come with a system', async () => {
    expect([...askedFor(board)]).toEqual([['Inter Tight', ['system-ui', 'sans-serif']], ['Fraunces', ['serif']]])
    await board.change('More', 'You', (draft) => draft.write('more.css', 'a { font: italic 600 20px/1.2 "Space Mono", monospace !important } b { font-family: -apple-system, "Not Told" } i { font-family: var(--font-sans) } u { font: inherit } s { font-family: Helvetica Neue, Arial }'))
    expect([...askedFor(board)].at(-1)).toEqual(['Space Mono', ['monospace']])
    expect(askedFor(board).size).toBe(3)
  })
  it('go with their files, and come back with them', async () => {
    await board.change('Add the font', 'You', (draft) => addFonts(draft, both))
    const said = file('tokens.css')
    await board.change('Delete the font', 'You', (draft) => dropFont(draft, fontsOf(board)[0]))
    expect(file('tokens.css')).toBe(TOKENS)
    expect(assets()).toEqual(['the cup.png'])
    expect(board.assets.map(({ path }) => path)).toEqual(['assets/the cup.png'])
    expect((await board.undo()).title).toBe('Delete the font')
    expect(file('tokens.css')).toBe(said)
    expect(assets()).toEqual(['Fraunces-Regular.woff2', 'Fraunces-SemiBoldItalic.woff2', 'the cup.png'])
    expect(fontsOf(board)[0].faces.every(({ path }) => board.assets.some((asset) => asset.path === path))).toBe(true)
    await board.redo()
    expect(file('tokens.css')).toBe(TOKENS)
    expect(assets()).toEqual(['the cup.png'])
  })
})

describe('a file that a step brings or takes away', () => {
  const bring = async () => {
    await project.bridge.files.put({ path: 'shop/assets/new.png', data: new Uint8Array(9) })
    await board.follow()
    await board.change('Add new.png', 'You', (draft) => draft.assets.push('assets/new.png'))
  }
  const drop = (path = 'assets/the cup.png') => board.change('Delete it', 'You', (draft) => draft.gone.push(path))

  it('is a step of its own, that a restart remembers', async () => {
    await drop()
    expect(assets()).not.toContain('the cup.png')
    const again = await Board.open(project.bridge, 'shop')
    expect(again.steps.list.map(({ title }) => title)).toEqual(['Delete it'])
    await again.undo()
    expect(assets()).toContain('the cup.png')
    expect(again.assets.map(({ path }) => path)).toContain('assets/the cup.png')
  })
  it('comes before the pages speak of it, and goes after', async () => {
    await board.change('Swap it', 'You', (draft) => {
      draft.gone.push('assets/the cup.png')
      draft.edit('tokens.css', [{ start: 0, end: 0, text: '/* no cup */\n' }])
    })
    project.log.length = 0
    await board.undo()
    expect(project.log.filter((line) => !line.startsWith('read'))).toEqual(['restore shop/assets/the cup.png', 'write shop/tokens.css'])
    project.log.length = 0
    await board.redo()
    expect(project.log.filter((line) => !line.startsWith('read'))).toEqual(['write shop/tokens.css', 'remove shop/assets/the cup.png'])
  })
  it('does not stand in the way when somebody else deleted it', async () => {
    await board.change('Say the shop', 'You', (draft) => draft.set(null, { about: 'Tea' }))
    await bring()
    await project.bridge.files.remove({ path: 'shop/assets/new.png' })
    expect((await board.undo()).title).toBe('Add new.png')
    await expect(board.redo()).rejects.toThrow('"Add new.png" cannot be done again: assets/new.png was deleted by somebody else')
    expect((await board.undo()).title).toBe('Say the shop')
  })
  it('that left the trash says so, and lets the steps behind it be taken back', async () => {
    await board.change('Say the shop', 'You', (draft) => draft.set(null, { about: 'Tea' }))
    await drop()
    project.trash.clear()
    await expect(board.undo()).rejects.toThrow('"Delete it" cannot be undone: it is no longer in the trash')
    expect((await board.undo()).title).toBe('Say the shop')
  })
})
