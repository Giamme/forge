// What goes to another board of the project looks there as it did, or as that board has it look.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { copy, isForeign, paste } from '../../../internal/extensions/builtin/design/view/clipboard.js'
import { drawnFrame, studioOf } from './drawn-frame.js'

const TOKENS = `:root { --ink: #111; --paper: #fff; --line: 1px solid var(--ink); }
@media (prefers-color-scheme: dark) { :root { --ink: #eee; } }
@font-face { font-family: "Fraunces"; src: url("assets/fraunces.woff2"); font-weight: 600; }
@font-face { font-family: "Unused"; src: url("assets/unused.woff2"); }
h1 { font-family: "Fraunces"; }
.card { border: var(--line); background: url("assets/cup.png"); }
.unused { color: red; }
`
const HOME = [`<main><h1>Tea</h1><a id="go" class="card" href="tea.html#top">One</a><img id="cup" src="../assets/cup.png" alt="" /></main>`, '      body { color: var(--ink); font: 500 15px/1.5 "Inter"; }\n']
const TEA = [`<main><a href="home.html">Back</a><a href="bag.html">Bag</a></main>`, '']
const frame = (id, width, file = id) => ({ id, title: id, file: `frames/${file}.html`, x: 0, y: 0, width, height: 800 })

let on
const words = (path) => on.project.text(`other/${path}`)
const said = (path) => words(path).replace(/\s+/g, ' ')

// there opens the other board in the studio, as a person does between a copy and a paste.
const there = async (tokens = ':root { --ink: #00f; --paper: #fff; }\n', files = {}) => {
  on.project.put('other/board.json', JSON.stringify({ forge_design_board: 1, name: 'Other', tokens: 'tokens.css', frames: [frame('home', 400)] }))
  on.project.put('other/tokens.css', tokens)
  on.project.put('other/frames/home.html', '<!doctype html>\n<html>\n  <head>\n    <link rel="stylesheet" href="../tokens.css" />\n  </head>\n  <body><p id="p">Here</p></body>\n</html>\n')
  for (const [path, text] of Object.entries(files)) on.project.put(`other/${path}`, text)
  const board = await Board.open(on.project.bridge, 'other')
  on.studio.board = board
  on.studio.canvas.viewOf = (id) => drawnFrame(board, id, on.said[id]).view
  on.studio.pick([{ frame: 'home', key: drawnFrame(board, 'home').key('p') }])
  return board
}
const pasted = async (more) => {
  await paste(on.studio, null, null, more)
  await on.studio.board.busy
}

beforeEach(async () => {
  on = await studioOf({ home: HOME, tea: TEA }, {}, {
    'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames: [frame('home', 400), frame('phone', 390, 'home'), frame('tea', 400)] }),
    'shop/tokens.css': TOKENS,
    'shop/assets/cup.png': 'a cup',
    'shop/assets/fraunces.woff2': 'a face',
    'shop/assets/unused.woff2': 'no face',
  })
  on.studio.project = { id: 'shop' }
  vi.stubGlobal('fetch', async (url) => {
    const text = on.project.text(decodeURIComponent(/(?:shop|other)\/.*?(?=\?|$)/.exec(url)[0]))
    return text === null ? new Response('', { status: 404 }) : new Response(text)
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe('whole pages', () => {
  const copied = (...ids) => {
    on.studio.pick(ids.map((id) => ({ frame: id })))
    copy(on.studio)
  }

  it('say themselves what dressed them, and what tokens say there and not here', async () => {
    copied('tea', 'home')
    const board = await there()
    await pasted()
    expect(board.frames.map((one) => one.file)).toEqual(['frames/home.html', 'frames/tea.html', 'frames/home-2.html'])
    const home = said('frames/home-2.html')
    expect(home).toContain('h1 { font-family: "Fraunces"; } .card { border: var(--line); background: url("../assets/cup.png"); }')
    expect(home).toContain(':root { --line: 1px solid var(--ink); --ink: #111; } @media (prefers-color-scheme: dark) { :root { --ink: #eee; } }')
    expect(home).not.toMatch(/unused|--paper/)
    expect(said('tokens.css')).toContain(':root { --ink: #00f; --paper: #fff; --line: 1px solid var(--ink); }')
  })

  it('bring the files and the typefaces that they show, and no others', async () => {
    copied('home')
    const board = await there()
    await pasted()
    expect(board.assets.map((one) => one.path)).toEqual(['assets/cup.png', 'assets/fraunces.woff2'])
    expect(said('tokens.css')).toContain('@font-face { font-family: "Fraunces"; src: url("assets/fraunces.woff2") format("woff2"); font-weight: 600;')
    expect(said('tokens.css')).not.toContain('Unused')
    // One step takes it all back.
    await board.undo()
    expect(on.project.paths().filter((path) => path.startsWith('other/'))).toEqual(['other/board.json', 'other/frames/home.html', 'other/tokens.css'])
  })

  it('bring a file under another name where that one is another file', async () => {
    copied('home')
    await there(undefined, { 'assets/cup.png': 'my own cup', 'assets/fraunces.woff2': 'a face' })
    await pasted()
    expect(words('assets/cup.png')).toBe('my own cup')
    expect(words('assets/cup-2.png')).toBe('a cup')
    expect(said('frames/home-2.html')).toContain('src="../assets/cup-2.png"')
    expect(on.project.has('other/assets/fraunces-2.woff2')).toBe(false)
  })

  it('lead to each other, and two sizes of one stay one', async () => {
    copied('home', 'phone', 'tea')
    const board = await there()
    await pasted()
    expect(board.frames.slice(1).map(({ file, width }) => [file, width])).toEqual([['frames/home-2.html', 400], ['frames/home-2.html', 390], ['frames/tea.html', 400]])
    expect(words('frames/home-2.html')).toContain('href="tea.html#top"')
    expect(words('frames/tea.html')).toContain('<a href="home-2.html">Back</a><a href="bag.html">Bag</a>')
  })

  it('take on the look of the board when they are to match it', async () => {
    copied('home')
    await there()
    await pasted({ match: true })
    expect(said('frames/home-2.html')).toContain('.card { border: var(--line);')
    expect(said('frames/home-2.html')).not.toContain('--ink: #111')
  })
})

describe('a part of a page', () => {
  const copied = (id) => {
    on.pick([id])
    copy(on.studio)
  }

  it('keeps the colours and the type it had there', async () => {
    copied('go')
    await there()
    await pasted()
    const home = said('frames/home.html')
    expect(home).toContain('<a id="go" class="card card-2" href="tea.html#top"')
    expect(home).toMatch(/\.card-2 \{ color: var\(--ink\); font-family: "Inter"; font-size: 15px; font-weight: 500; font-style: normal; line-height: 1.5; --line: 1px solid var\(--ink\); --ink: #111; \}/)
    expect(home).toContain('@media (prefers-color-scheme: dark) { .card-2 { --ink: #eee; } }')
    expect(on.project.has('other/assets/cup.png')).toBe(true)
  })

  it('comes a second time without saying it again', async () => {
    copied('go')
    await there()
    await pasted()
    const rules = () => /<style>([\s\S]*)<\/style>/.exec(words('frames/home.html'))[1]
    const once = rules()
    await pasted()
    expect(rules()).toBe(once)
    expect(words('frames/home.html').match(/class="card card-2"/g)).toHaveLength(2)
  })

  it('has the colours of what it stood in, not of the board', async () => {
    on.board.change('Colour it', 'person', (draft) => draft.write('frames/home.html', on.board.text('frames/home.html').replace('<main>', '<main style="--ink: #fff; --gap: 3px">').replace('</style>', '      #go { padding: var(--gap); }\n    </style>')))
    await on.board.busy
    copied('go')
    await there()
    await pasted()
    expect(said('frames/home.html')).toContain('<a id="go" class="card" href="tea.html#top" style="--gap: 3px; --ink: #fff; color: var(--ink);')
    expect(said('frames/home.html')).not.toContain('dark')
  })

  it('takes on the colours of the board when it is to match it', async () => {
    copied('go')
    await there()
    await pasted({ match: true })
    expect(said('frames/home.html')).not.toMatch(/--ink: #|15px/)
  })

  it('is not from elsewhere on its own board', async () => {
    copied('go')
    expect(isForeign(on.studio)).toBe(false)
    await there()
    expect(isForeign(on.studio)).toBe(true)
  })

  it('goes nowhere once the person left the board', async () => {
    copied('go')
    const board = await there()
    const done = pasted()
    on.studio.board = await Board.open(on.project.bridge, 'shop')
    await done
    expect(board.steps.list).toEqual([])
    expect(on.studio.board.steps.list).toEqual([])
  })
})
