// The tokens of a board in Design, as projects write them: in several rules and files, in every form of a colour, in modes, with
// words about them; and changed there in the words that are there.
import { describe, expect, it } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { asRoot, dropOwn, dropToken, moveToken, nameColor, rawColors, renameToken, replaceToken, resolve, setAbout, setToken, tokensOf, unsetToken, usesOf } from '../../../internal/extensions/builtin/design/doc/tokens.js'
import { fakeBridge } from './fake-bridge.js'

const PAGE = (css = '', body = '') => `<!doctype html>\n<html>\n  <head>\n    <link rel="stylesheet" href="../tokens.css" />\n    <style>${css}</style>\n  </head>\n  <body>${body}</body>\n</html>\n`

// of is a board with this sheet of tokens, and more files.
async function of(tokens, files = {}, shared = null) {
  const data = { forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 400, height: 800 }] }
  const project = fakeBridge({ 'shop/board.json': JSON.stringify(data), 'shop/tokens.css': tokens, 'shop/frames/home.html': PAGE(), ...Object.fromEntries(Object.entries(files).map(([path, text]) => [`shop/${path}`, text])) })
  const board = await Board.open(project.bridge, 'shop')
  // The sheets as a board has them that reads those of the project's shared system before its own.
  if (shared) Object.defineProperty(board, 'tokenSheets', { get() { return ['shared.css', 'tokens.css'].map((path) => ({ path, ...board.sheet(path), system: path === 'shared.css' })) } })
  const change = (work) => board.change('A change', 'person', work)
  return { project, board, change, text: (path = 'tokens.css') => project.text(`shop/${path}`), token: (name) => tokensOf(board).list.find((one) => one.name === name), names: () => tokensOf(board).list.map(({ name }) => name) }
}

describe('a sheet of tokens', () => {
  it('is read as projects write it, whatever the root is called there', async () => {
    const it = await of(`@import "tailwindcss";
:root, :host { --a: 1px; }
html { --b: 2px; }
:where(:root) { --c: 3px; }
@theme inline { --d: 4px; --color-*: initial; @keyframes spin { to { --z: 1px; } } }
@layer base { :root { --e: 5px; } }
@supports (color: oklch(0 0 0)) { :is(:root) { --f: 6px; } }
.card { --pad: 7px; color: red; }
@media (min-width: 600px) { :root { --a: 9px; } }
* { --tw-ring: 0 0 #0000; }
:root { --tw-shadow: 0 0 #0000; }
`)
    expect(tokensOf(it.board).list.map(({ name, value }) => `${name} ${value}`)).toEqual(['--a 1px', '--b 2px', '--c 3px', '--d 4px', '--e 5px', '--f 6px'])
    expect(it.token('--d').isTheme).toBe(true)
  })

  it('of several, what wins in a browser is the value: outside of a layer, then the stronger selector, then the later one', async () => {
    const it = await of(':root { --a: 1; --b: 1; --c: 1 }\nhtml { --a: 2 }\n:root { --b: 2 }\n@layer base { :root { --c: 2 } }\n')
    expect(['--a', '--b', '--c'].map((name) => it.token(name).value)).toEqual(['1', '2', '1'])
    await it.change((draft) => setToken(draft, 'tokens.css', '--b', '3'))
    expect(it.text()).toContain(':root { --b: 3 }')
  })

  it('goes on in the sheets that it imports, and a change goes into the one that says it', async () => {
    const it = await of('@import "./tokens/colors.css";\n@import url(tokens/more.css) layer(base);\n:root { --own: 1px; }\n', { 'tokens/colors.css': ':root { --ink: #111; }\n', 'tokens/more.css': ':root { --more: 2px; }\n' })
    expect(tokensOf(it.board).list.map(({ name, sheet }) => [name, sheet])).toEqual([['--ink', 'tokens/colors.css'], ['--more', 'tokens/more.css'], ['--own', 'tokens.css']])
    await it.change((draft) => setToken(draft, 'tokens.css', '--ink', '#222'))
    expect(it.text('tokens/colors.css')).toBe(':root { --ink: #222; }\n')
  })
})

describe('a colour of a token', () => {
  const FORMS = `:root {
  --a: oklch(0.7 0.1 200);
  --b: 222 84% 5%;
  --c: 255, 255, 255;
  --d: color-mix(in oklab, var(--a) 20%, white);
  --e: rebeccapurple;
  --f: hsl(var(--b) / 50%);
  --g: light-dark(#fff, #111);
  --h: var(--b);
  --i: color(display-p3 1 0 0);
  --n: 12 40 80;
}
`
  const USE = PAGE('p { color: hsl(var(--b)); background: rgba(var(--c), 0.5); }')
  it('is known in every form, also where only its numbers stand there', async () => {
    const it = await of(FORMS, { 'frames/home.html': USE })
    expect(tokensOf(it.board).list.map(({ name, kind }) => `${name.slice(2)} ${kind}`)).toEqual(['a color', 'b color', 'c color', 'd color', 'e color', 'f color', 'g color', 'h color', 'i color', 'n other'])
    expect(it.token('--b')).toMatchObject({ shows: 'hsl(222 84% 5%)', use: 'hsl(var(--b))' })
    expect(it.token('--c')).toMatchObject({ shows: 'rgb(255, 255, 255)', use: 'rgb(var(--c))' })
    expect(it.token('--h').use).toBe('hsl(var(--h))')
    expect(resolve(tokensOf(it.board), 'var(--f)')).toBe('hsl(222 84% 5% / 50%)')
  })
  it('keeps its form when another one is picked', async () => {
    const it = await of(FORMS, { 'frames/home.html': USE })
    for (const name of ['--a', '--b', '--c', '--e']) await it.change((draft) => setToken(draft, 'tokens.css', name, '#2f5fd0'))
    expect(it.text()).toMatch(/--a: oklch\(0\.52 0\.183 \d+(\.\d+)?\);\n {2}--b: 222 63(\.\d+)?% 50%;/)
    expect(it.text()).toContain('--e: #2f5fd0;')
    expect(it.token('--c').shows).toMatch(/^rgb\(47 95 208\)$/)
    await it.change((draft) => setToken(draft, 'tokens.css', '--b', 'hsl(var(--h2, 1 2% 3%))'))
    expect(it.token('--b').value).toBe('var(--h2, 1 2% 3%)')
    await expect(it.change((draft) => setToken(draft, 'tokens.css', '--c', '8px'))).rejects.toThrow('holds the numbers of rgb()')
  })
  it('says the light and the dark in one word where it did', async () => {
    const it = await of(FORMS)
    expect(it.token('--g')).toMatchObject({ value: '#fff', dark: '#111' })
    expect(tokensOf(it.board).dark).toBe('media')
    await it.change((draft) => setToken(draft, 'tokens.css', '--g', '#222', 'dark'))
    await it.change((draft) => setToken(draft, 'tokens.css', '--g', '#eee'))
    await it.change((draft) => setToken(draft, 'tokens.css', '--e', 'white', 'dark'))
    expect(it.text()).toContain('--g: light-dark(#eee, #222);')
    expect(it.text()).toContain('--e: light-dark(rebeccapurple, white);')
    await it.change((draft) => unsetToken(draft, '--g', 'dark'))
    expect(it.text()).toContain('--g: #eee;')
  })
  it('in the middle of a value has a light and a dark side too', async () => {
    const it = await of(':root {\n  --shadow: 0 1px 2px light-dark(#ccc, #000);\n}\n')
    expect(it.token('--shadow')).toMatchObject({ value: '0 1px 2px #ccc', dark: '0 1px 2px #000' })
    await it.change((draft) => setToken(draft, 'tokens.css', '--shadow', '0 2px 4px #ddd'))
    expect(it.token('--shadow')).toMatchObject({ value: '0 2px 4px #ddd', dark: '0 1px 2px #000' })
  })
})

it('what a token is for is told by its use where its name does not say it', async () => {
  const css = '.a { border-radius: var(--one); padding: 0 var(--two); font-size: var(--three); line-height: var(--four); transition: all var(--five) var(--six); } .b { font: var(--seven); letter-spacing: var(--eight); width: calc(var(--nine) * 2) }'
  const it = await of(':root { --one: 4px; --two: 8px; --three: 20px; --four: 1.5; --five: 200ms; --six: cubic-bezier(0, 0, 1, 1); --seven: 650 28px/1.2 "D-DIN", serif; --eight: 0.1em; --nine: 40px; --ten: 1px solid red; --text-lg: 3px }', { 'frames/home.html': PAGE(css) })
  expect(tokensOf(it.board).list.map(({ kind }) => kind)).toEqual(['radius', 'space', 'size', 'line', 'time', 'ease', 'type', 'tracking', 'length', 'border', 'size'])
})

describe('modes', () => {
  const MODES = `:root {
  --gap: 16px;
  --accent: #2f5fd0;
  --ink: #111;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --ink: #eee; } }
[data-theme="dark"] { --ink: #eee; }
:root[data-density="compact"] { --gap: 8px; }
.theme-ocean { --accent: teal; }
.theme-ocean.dark { --accent: aqua; }
@media (prefers-contrast: more) { :root { --ink: #000; } }
:root[data-density="airy"] {}
.sidebar { --width: 200px; }
[data-state="open"] { --gap: 1px; --other: 2px; }
`
  it('are read as groups with names, each with what it changes', async () => {
    const it = await of(MODES)
    const { groups, dark } = tokensOf(it.board)
    expect(dark).toBe('media')
    expect(groups).toEqual([
      { id: 'density', names: [{ name: 'compact', worn: ['[data-density="compact"]'], changes: 1 }, { name: 'airy', worn: ['[data-density="airy"]'], changes: 0 }] },
      { id: 'theme', names: [{ name: 'ocean', worn: ['.theme-ocean'], changes: 1 }] },
      { id: 'contrast', names: [{ name: 'more', worn: ['media'], changes: 1 }] },
    ])
    expect(it.token('--accent').modes).toEqual({ 'theme=ocean': 'teal', 'theme=ocean&dark': 'aqua' })
    const accent = (look) => resolve(tokensOf(it.board), 'var(--accent)', look)
    expect([accent('light'), accent('dark'), accent({ scheme: 'light', modes: { theme: 'ocean' } }), accent({ scheme: 'dark', modes: { theme: 'ocean' } })]).toEqual(['#2f5fd0', '#2f5fd0', 'teal', 'aqua'])
  })
  it('take a value where they say one, and the dark says it in both of its ways', async () => {
    const it = await of(MODES)
    await it.change((draft) => {
      setToken(draft, 'tokens.css', '--ink', '#ddd', 'dark')
      setToken(draft, 'tokens.css', '--gap', '6px', 'density=compact')
      setToken(draft, 'tokens.css', '--accent', 'navy', { theme: 'ocean' })
      setToken(draft, 'tokens.css', '--gap', '24px', 'density=airy')
    })
    expect(it.text()).toBe(MODES.replaceAll('--ink: #eee', '--ink: #ddd').replace('--gap: 8px', '--gap: 6px').replace('accent: teal', 'accent: navy').replace('[data-density="airy"] {}', '[data-density="airy"] {\n  --gap: 24px;\n}'))
  })
  it('get a rule of their own, in the way of the others of their group', async () => {
    const it = await of(':root {\n  --gap: 16px;\n}\n\n.theme-ocean {\n  --gap: 1px;\n}\n')
    await it.change((draft) => {
      setToken(draft, 'tokens.css', '--gap', '2px', 'theme=forest')
      setToken(draft, 'tokens.css', '--gap', '8px', 'density=compact')
      setToken(draft, 'tokens.css', '--gap', '3px', 'theme=ocean&dark')
      setToken(draft, 'tokens.css', '--gap', '4px', 'contrast=more')
    })
    const { modes } = it.token('--gap')
    expect(modes).toEqual({ 'theme=ocean': '1px', 'theme=forest': '2px', 'density=compact': '8px', 'theme=ocean&dark': '3px', 'contrast=more': '4px' })
    expect(it.text()).toContain(':root.theme-forest {\n  --gap: 2px;\n}')
    expect(it.text()).toContain(':root[data-density="compact"] {\n  --gap: 8px;\n}')
    expect(it.text()).toContain('@media (prefers-color-scheme: dark) {\n  :root.theme-ocean {\n    --gap: 3px;\n  }\n}')
    expect(it.text()).toContain('@media (prefers-contrast: more) {\n  :root {\n    --gap: 4px;\n  }\n}')
  })
  it('of the light alone, where the dark is what always holds', async () => {
    const it = await of(':root { --ink: #eee; }\n.light { --ink: #111; }\n')
    expect(tokensOf(it.board).light).toBe('.light')
    expect(resolve(tokensOf(it.board), 'var(--ink)', 'light')).toBe('#111')
    await it.change((draft) => setToken(draft, 'tokens.css', '--ink', '#222', 'light'))
    expect(it.text()).toBe(':root { --ink: #eee; }\n.light { --ink: #222; }\n')
  })
})

describe('what is said of a token', () => {
  const SAID = ':root {\n  --accent: #2f5fd0; /* What can be pressed */\n  --old: red; /* The first one. @deprecated use --accent */\n  --last: 1px /* No semicolon */\n}\n'
  it('stands behind it on its line, and stays with it', async () => {
    const it = await of(SAID)
    expect(['--accent', '--old', '--last'].map((name) => [it.token(name).about, it.token(name).outdated, it.token(name).instead])).toEqual([['What can be pressed', null, null], ['The first one.', 'use --accent', '--accent'], ['No semicolon', null, null]])
    await it.change((draft) => {
      setToken(draft, 'tokens.css', '--new', '2px')
      setToken(draft, 'tokens.css', '--accent', '#000')
    })
    expect(it.text()).toBe(SAID.replace('#2f5fd0', '#000').replace('--last: 1px /* No semicolon */', '--last: 1px; /* No semicolon */\n  --new: 2px;'))
    await it.change((draft) => dropToken(draft, 'tokens.css', '--old'))
    expect(it.text()).not.toContain('The first one')
  })
  it('is written, changed and taken away', async () => {
    const it = await of(':root {\n  --a: 1px;\n  --b: 2px\n}\n')
    await it.change((draft) => setAbout(draft, '--a', { about: 'Of a card */ x' }))
    await it.change((draft) => setAbout(draft, '--b', { outdated: true, instead: '--a' }))
    expect(it.text()).toBe(':root {\n  --a: 1px; /* Of a card * / x */\n  --b: 2px; /* @deprecated use --a */\n}\n')
    await it.change((draft) => setAbout(draft, '--a', {}))
    await it.change((draft) => setAbout(draft, '--b', { about: 'B', outdated: 'too large' }))
    expect(it.text()).toBe(':root {\n  --a: 1px;\n  --b: 2px; /* B @deprecated too large */\n}\n')
    expect(it.token('--b')).toMatchObject({ about: 'B', outdated: 'too large', instead: null })
  })
})

it('a token goes before another one or behind it, with what is said of it', async () => {
  const it = await of(':root {\n  --a: 1px; /* A */\n  --b: 2px;\n\n  --c: 3px\n}\n')
  await it.change((draft) => moveToken(draft, '--a', '--c', 'after'))
  expect(it.text()).toBe(':root {\n  --b: 2px;\n\n  --c: 3px;\n  --a: 1px; /* A */\n}\n')
  await it.change((draft) => moveToken(draft, '--c', '--b', 'before'))
  expect(it.names()).toEqual(['--c', '--b', '--a'])
  expect(await it.change((draft) => moveToken(draft, '--b', '--c', 'after'))).toBeNull()
})

describe('one token in the place of another', () => {
  it('stands wherever the board uses that, but in what it is made of itself', async () => {
    const it = await of(':root { --old: red; --mid: var(--old); --new: var(--mid); --more: var(--old); }\n', { 'frames/home.html': PAGE('p { color: var(--old, #000); border-color: var(--none, var(--old)) }', '<p style="fill: var( --old )">a</p>'), 'components.css': '.a { color: var(--older); }\n' })
    await it.change((draft) => replaceToken(draft, '--old', '--new'))
    expect(it.text()).toBe(':root { --old: red; --mid: var(--old); --new: var(--mid); --more: var(--new); }\n')
    expect(it.text('frames/home.html')).toContain('p { color: var(--new, #000); border-color: var(--none, var(--new)) }')
    expect(it.text('frames/home.html')).toContain('style="fill: var( --new )"')
    expect(it.text('components.css')).toBe('.a { color: var(--older); }\n')
    await expect(it.change((draft) => replaceToken(draft, '--old', '--gone'))).rejects.toThrow('There is no token --gone')
  })
  it('says as much of a colour as was seen, also where only its numbers stood there', async () => {
    const it = await of(':root { --bare: 0 0% 0%; --full: teal; --other: 1 2% 3%; }\n', { 'frames/home.html': PAGE('p { color: hsl(var(--bare)); fill: hsl(var(--bare) / 20%); } b { color: var(--full) }') })
    await it.change((draft) => replaceToken(draft, '--bare', '--full'))
    expect(it.text('frames/home.html')).toContain('p { color: var(--full); fill: color-mix(in srgb, var(--full) 20%, transparent); }')
    await it.change((draft) => replaceToken(draft, '--full', '--other'))
    expect(it.text('frames/home.html')).toContain('p { color: hsl(var(--other));')
  })
})

describe('the parts of a text style', () => {
  const TYPE = ':root {\n  --type-title: 650 28px/1.2 var(--sans);\n  --type-title-tracking: -0.01em;\n  --type-title-case: uppercase;\n  --sans: serif;\n}\n'
  it('go with it, to another name and away', async () => {
    const it = await of(TYPE)
    expect(tokensOf(it.board).list.map(({ kind, of }) => [kind, of ?? null])).toEqual([['type', null], ['tracking', '--type-title'], ['case', '--type-title'], ['font', null]])
    await it.change((draft) => renameToken(draft, 'tokens.css', '--type-title', '--type-head'))
    expect(it.text()).toBe(TYPE.replaceAll('type-title', 'type-head'))
    await it.change((draft) => dropToken(draft, 'tokens.css', '--type-head'))
    expect(it.names()).toEqual(['--sans'])
  })
})

describe('the shared system’s tokens', () => {
  const SHARED = ':root {\n  --accent: #2f5fd0;\n  --gap: 8px;\n}\n.dark { --accent: #88aaff; }\n'
  const open = () => of(':root {\n  --gap: 4px;\n}\n', { 'shared.css': SHARED }, true)
  it('come before the board’s own, which win', async () => {
    const it = await open()
    expect(it.token('--accent')).toMatchObject({ value: '#2f5fd0', system: true, sheet: 'shared.css', over: null })
    expect(it.token('--gap')).toMatchObject({ value: '4px', system: false, sheet: 'tokens.css', over: { sheet: 'shared.css', value: '8px' } })
    expect(tokensOf(it.board)).toMatchObject({ path: 'tokens.css', dark: '.dark' })
  })
  it('are changed where they stand, or said anew on the board alone', async () => {
    const it = await open()
    await it.change((draft) => setToken(draft, null, '--accent', '#111111'))
    expect(it.text('shared.css')).toBe(SHARED.replace('#2f5fd0', '#111111'))
    expect(it.text()).toBe(':root {\n  --gap: 4px;\n}\n')
    await it.change((draft) => setToken(draft, null, '--accent', '#222222', 'base', { own: true }))
    await it.change((draft) => setToken(draft, null, '--accent', '#333333', 'dark', { own: true }))
    expect(it.text()).toBe(':root {\n  --gap: 4px;\n  --accent: #222222;\n}\n\n:root.dark {\n  --accent: #333333;\n}\n')
    await it.change((draft) => dropOwn(draft, '--accent'))
    expect(it.token('--accent')).toMatchObject({ value: '#111111', dark: '#88aaff', system: true })
  })
})

describe('colours without a name', () => {
  it('are one in every way of saying them, and are not taken for one where they are none', async () => {
    const css = '#fff { color: #FFF; background: white } .a { fill: #ffffff; border: 1px solid oklch(1 0 0); color: rgb(from red r g b); background: url(#abc.png) } .red { font-family: Tan, "red"; animation: red 1s; color: hsl(var(--bare)); outline-color: hsl(1 50% 50%) }'
    const it = await of(':root { --paper: #ffffff; --bare: 0 0% 0%; }\n', { 'frames/home.html': PAGE(css) })
    expect(rawColors(it.board)).toEqual([{ color: '#fff', n: 4, token: '--paper' }, { color: 'hsl(1 50% 50%)', n: 1, token: null }])
    await it.change((draft) => nameColor(draft, '#fff', '--paper'))
    expect(it.text('frames/home.html')).toContain('#fff { color: var(--paper); background: var(--paper) } .a { fill: var(--paper); border: 1px solid var(--paper);')
    await it.change((draft) => nameColor(draft, 'hsl(1 50% 50%)', '--rust'))
    expect(it.token('--rust').value).toBe('hsl(1 50% 50%)')
    expect(usesOf(it.board).get('--paper')).toBe(4)
  })
})

it('what only Tailwind reads can be said for a page too', async () => {
  const it = await of('@theme static {\n  --a: 1px;\n}\n')
  await it.change((draft) => asRoot(draft, 'tokens.css'))
  expect(it.text()).toBe(':root {\n  --a: 1px;\n}\n')
})
