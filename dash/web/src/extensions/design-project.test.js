// The tokens that the project has already: which files say them, what a board begins with, and what became of them since. The projects
// are as people have them: Tailwind 4, shadcn's variables with Tailwind 3, Sass, several apps in one, and one with nothing.
import { beforeEach, describe, expect, it } from 'vitest'
import { Board, SYSTEM } from '../../../internal/extensions/builtin/design/doc/board.js'
import { give } from '../../../internal/extensions/builtin/design/doc/bringing.js'
import { begin, beginWith, besides, fontsFor, fromProject, inOrder, lookAgain, lookIn, lookOf } from '../../../internal/extensions/builtin/design/doc/project.js'
import { newBoard } from '../../../internal/extensions/builtin/design/doc/begin.js'
import { readCss, resolve, tokensOf } from '../../../internal/extensions/builtin/design/doc/tokens.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'

const TAILWIND = {
  'src/app.css': `@import "tailwindcss";
@import "./theme.css";
@layer base { body { @apply bg-paper text-ink font-sans; line-height: 1.6 } }
.card { border: 1px solid var(--color-line) }
`,
  'src/theme.css': `@theme {
  --color-*: initial;
  --color-ink: oklch(0.21 0.01 260);
  --color-paper: #fbfaf7;
  --color-line: #e5e1d8;
  --color-brand: oklch(0.62 0.17 250); /* What can be pressed */
  --font-sans: "Figtree", ui-sans-serif, system-ui;
  --radius-lg: 12px;
}
@font-face { font-family: "Figtree"; src: url("/fonts/figtree-var.woff2") format("woff2"), url("/fonts/figtree.ttf"); font-weight: 300 900 }
`,
  'public/fonts/figtree-var.woff2': new Uint8Array([1, 2, 3]),
  'public/fonts/figtree.ttf': new Uint8Array([1, 2]),
  'dist/app.css': ':root { --built: 1px; --color-ink: red }',
  'node_modules/x/tokens.css': ':root { --theirs: 1px }',
  'src/vendor.min.css': ':root { --a: 1px; --b: 2px; --c: 3px }',
}
const SHADCN = {
  'app/globals.css': `@tailwind base;
@layer base {
  :root {
    --background: 0 0% 100%;
    --foreground: 222.2 84% 4.9%;
    --primary: 221 83% 53%;
    --primary-foreground: 210 40% 98%;
    --radius: 0.5rem;
  }
  .dark {
    --background: 222.2 84% 4.9%;
    --foreground: 210 40% 98%;
  }
}
@layer base {
  * { @apply border-border; }
  body { @apply bg-background text-foreground; }
}
`,
  'tailwind.config.ts': `import type { Config } from 'tailwindcss'
const config = {
  darkMode: ['class'],
  theme: { extend: {
    colors: { background: 'hsl(var(--background))', primary: { DEFAULT: 'hsl(var(--primary))', foreground: 'hsl(var(--primary-foreground))' } },
    borderRadius: { lg: 'var(--radius)', md: 'calc(var(--radius) - 2px)' },
    fontFamily: { sans: ['var(--font-geist-sans)', 'sans-serif'] },
  } },
  plugins: [require('tailwindcss-animate')],
} satisfies Config
export default config
`,
}
const SASS = {
  'src/styles/main.scss': "@use 'abstracts/variables' as *;\n@import 'components/card';\nbody { color: $ink; font-family: $font-body; }\n",
  'src/styles/abstracts/_variables.scss': '$ink: #222831;\n$teal: #00adb5 !default;\n$paper: #eeeeee;\n$font-body: "Lora", Georgia, serif;\n$space: (small: 8px, large: 24px);\n$dark-teal: darken($teal, 10%);\n$alert: map-get($all, alert);\n',
  'src/styles/components/_card.scss': '$card-pad: 12px;\n.card { padding: $card-pad; color: $ink; border-color: $teal }\n.card b { color: $teal }\n.card i { color: $ink }\n',
}
const project = (files, more) => fakeBridge(files, { rooted: true, ...more })
const NONE = { 'src/app.css': '.a { color: red }', 'theme.json': '{"$schema": "x", "version": 2}', 'tokens.json': '{"n": 1}', 'README.md': '# Hi', 'design/system/tokens.css': ':root { --a: 1px }' }
const looked = async (files) => (await lookIn(project(files).bridge)).map(({ path, count, take }) => [path, count, take])
const values = ({ tokens }) => Object.fromEntries(tokens.map(({ name, value }) => [name, value]))

describe('what is found', () => {
  it('is the theme that the entry sheet takes in, and nothing that a build or a package made', async () => {
    const found = await lookIn(project(TAILWIND).bridge)
    expect(found.map(({ path, form, count, take }) => ({ path, form, count, take }))).toEqual([{ path: 'src/theme.css', form: 'css', count: 6, take: true }])
    expect(found[0].why).toBe('its names are used once in another sheet, src/app.css takes it in')
  })
  it('is the variables before the names that Tailwind gives them', async () => {
    expect(await looked(SHADCN)).toEqual([['app/globals.css', 5, true], ['tailwind.config.ts', 2, true]])
  })
  it('is the variables of Sass before those of one part, whatever takes them in', async () => {
    expect(await looked(SASS)).toEqual([['src/styles/abstracts/_variables.scss', 7, true], ['src/styles/components/_card.scss', 1, false]])
  })
  it('is a resolver with the files that it names, whose modes the look has', async () => {
    const { files } = give('files', { tokens: readCss(':root { --color-ink: #111111; --color-paper: #ffffff }\n@media (prefers-color-scheme: dark) { :root { --color-ink: #eeeeee } }'), name: 'shop' })
    const { bridge } = project(Object.fromEntries(files.map(({ name, text }) => [`tokens/${name}`, text])))
    const found = (await lookIn(bridge)).filter(({ take }) => take)
    const { tokens } = await lookOf(bridge, inOrder(found))
    expect(tokens.map(({ name, value, modes }) => [name, value.toLowerCase(), Object.values(modes).map((one) => one.toLowerCase())])).toEqual([['--color-ink', '#111111', ['#eeeeee']], ['--color-paper', '#ffffff', []]])
    // Without one, a file for the dark is known by its name.
    const plain = project(Object.fromEntries(['light', 'dark'].map((mode, i) => [`tokens/${mode}.tokens.json`, `{"ink": {"$type": "color", "$value": "#${i}${i}${i}"}}`])))
    const both = (await lookIn(plain.bridge)).filter(({ take }) => take)
    expect((await lookOf(plain.bridge, inOrder(both))).tokens).toMatchObject([{ name: '--ink', value: '#000', modes: { dark: '#111' } }])
  })
  it('is nothing in a project that says none, or whose files are something else', async () => {
    expect(await looked(NONE)).toEqual([])
    expect(await looked({})).toEqual([])
  })
  it('of several apps is the look of one, with what it takes from a package', async () => {
    const app = (name, accent) => ({ [`apps/${name}/src/app.css`]: `@import "@acme/ui/theme.css";\n:root { --accent: ${accent}; --accent-2: ${accent}; --gap: 8px; --wide: 90px }\n.a { color: var(--accent); gap: var(--gap) }` })
    const files = { ...app('web', '#111111'), ...app('admin', '#990000'), 'packages/ui/src/theme.css': ':root { --ink: #222222; --paper: #ffffff; --line: #dddddd }', 'packages/ui/src/old-theme.css': ':root { --ink: #000000; --paper: #ffffff; --line: #dddddd; --more: 1px; --most: 2px }' }
    const found = await lookIn(project(files).bridge)
    const taken = found.filter(({ take }) => take)
    expect(taken.map(({ path }) => path).sort()).toEqual(['apps/admin/src/app.css', 'packages/ui/src/theme.css'])
    expect(inOrder(taken)).toEqual(['packages/ui/src/theme.css', 'apps/admin/src/app.css'])
    expect(found.find(({ path }) => path.includes('old')).why).toContain('an old one')
  })
  it('is a DESIGN.md or design tokens where no sheet says any, and those are read together', async () => {
    const design = '---\nversion: alpha\nname: A\ncolors:\n  accent: "#2f5fd0"\n---\n\n# A\n'
    expect(await looked({ 'DESIGN.md': design, 'docs/NOTES.md': design })).toEqual([['DESIGN.md', 1, true]])
    const files = { 'tokens/base.tokens.json': '{"blue": {"$type": "color", "$value": "#2f5fd0"}}', 'tokens/names.tokens.json': '{"accent": {"$type": "color", "$value": "{blue}"}}' }
    const { bridge } = project(files)
    const taken = (await lookIn(bridge)).filter(({ take }) => take)
    expect(taken).toHaveLength(2)
    expect(values(await lookOf(bridge, inOrder(taken)))).toMatchObject({ '--accent': 'var(--blue)', '--blue': '#2f5fd0' })
  })
  it('does not fail for a file that cannot be read, nor for an app that gives no files', async () => {
    const { bridge } = project({ ...TAILWIND, 'src/other.css': ':root { --x: 1px', 'tailwind.config.js': 'module.exports = {' })
    const { read } = bridge.files
    bridge.files.read = async (what) => (what.path === 'src/other.css' ? Promise.reject(Object.assign(new Error('git ignores it'), { kind: 'permission' })) : read(what))
    expect((await lookIn(bridge)).map(({ path }) => path)).toEqual(['src/theme.css'])
    bridge.files.list = async () => Promise.reject(Object.assign(new Error('no'), { kind: 'permission' }))
    expect(await lookIn(bridge)).toEqual([])
  })
  it('goes on past the end of a listing, and reads of a large project what promises most', async () => {
    const many = Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`src/parts/p${i}/part.css`, `.p${i} { color: var(--ink) }`]))
    const { bridge, log } = project({ ...many, 'web/styles/tokens.css': ':root { --ink: #111111; --paper: #ffffff }' }, { most: 100 })
    const found = await lookIn(bridge, { time: 0 })
    expect(found.map(({ path }) => path)).toEqual(['web/styles/tokens.css'])
    expect(log.length).toBeLessThan(40)
    expect(log[0]).toBe('read web/styles/tokens.css')
  })
})

describe('a board that begins with it', () => {
  const begun = async (files) => {
    const { bridge } = project(files)
    const taken = (await lookIn(bridge)).filter(({ take }) => take)
    const faces = await fontsFor(bridge, await lookOf(bridge, inOrder(taken), { beside: besides(taken) }))
    const { tokens: text, look, left, files: bytes } = await beginWith(bridge, taken, async ({ path }) => files[path])
    return { look, faces, text, left, bytes, tokens: readCss(text) }
  }
  const shown = (tokens, name, look) => resolve(tokens, tokens.list.find((token) => token.name === name).use, look)

  it('has its colours, its typeface with the file, and pages that look like its own', async () => {
    const { text, tokens, faces, left, bytes } = await begun(TAILWIND)
    expect([...bytes]).toEqual([['assets/figtree-var.woff2', new Uint8Array([1, 2, 3])]])
    expect(tokens.list.map(({ name, kind }) => `${name} ${kind}`)).toEqual(['--color-ink color', '--color-paper color', '--color-line color', '--color-brand color', '--font-sans font', '--radius-lg radius'])
    expect(tokens.list[3].about).toBe('What can be pressed')
    expect(faces.map(({ file, path, weight }) => [file.path, path, weight])).toEqual([['public/fonts/figtree-var.woff2', 'assets/figtree-var.woff2', '300 900']])
    expect(text).toMatch(/@font-face \{\s*font-family: "Figtree";\s*src: url\("assets\/figtree-var\.woff2"\) format\("woff2"\);\s*font-weight: 300 900;/)
    expect(text).toMatch(/body \{[^}]*background-color: var\(--color-paper\);\s*color: var\(--color-ink\);\s*font-family: var\(--font-sans\);\s*line-height: 1\.6;/)
    expect([text.includes('@theme'), text.includes('color-scheme'), left]).toEqual([false, false, []])
  })
  it('is light first with its dark, also where the project is dark until somebody asks for the light', async () => {
    const dark = '--ink: #eee; --paper: #111; --gap: 8px; --line: var(--ink);'
    const light = '--ink: #222; --paper: #fff;'
    for (const css of [
      `:root, [data-theme="dark"] { color-scheme: dark; ${dark} }\n@media (prefers-color-scheme: light) { :root:not([data-theme="dark"]) { color-scheme: light; ${light} } }\n[data-theme="light"] { color-scheme: light; ${light} }\n`,
      `:root { ${dark} }\n.light { ${light} }\n`,
      `:root { --gap: 8px; --line: var(--ink); }\n[data-theme="dark"] { --ink: #eee; --paper: #111; }\n[data-theme="light"] { ${light} }\n`,
      `:root { --gap: 8px; --line: var(--ink); ${light} }\n.dark { --ink: #eee; --paper: #111; }\n`,
    ]) {
      const { text, tokens, left } = await begun({ 'src/app.css': `${css}main { color: var(--ink); background: var(--paper); border: 1px solid var(--line); gap: var(--gap) }\n` })
      expect(['light', 'dark'].map((scheme) => ['--ink', '--paper', '--line', '--gap'].map((name) => shown(tokens, name, scheme)))).toEqual([['#222', '#fff', '#222', '8px'], ['#eee', '#111', '#eee', '8px']])
      expect([left, text.match(/--ink:/g).length, text.includes('color-scheme: light dark')]).toEqual([[], 2, true])
    }
  })
  it('keeps the numbers of a colour as the project has them, with its dark, and leaves out what only Tailwind asks for', async () => {
    const { text, tokens, look, left } = await begun(SHADCN)
    expect(tokens.list.map(({ name }) => name).sort()).toEqual(['--background', '--font-sans', '--foreground', '--primary', '--primary-foreground', '--radius', '--radius-md'])
    expect(look.aliases).toHaveLength(4)
    expect([shown(tokens, '--background', 'light'), shown(tokens, '--background', 'dark')]).toEqual(['hsl(0 0% 100%)', 'hsl(222.2 84% 4.9%)'])
    expect(text).toMatch(/color-scheme: light dark;[\s\S]*body \{[^}]*background-color: hsl\(var\(--background\)\);\s*color: hsl\(var\(--foreground\)\);/)
    // Next.js names a typeface by a variable that no sheet says.
    expect(tokens.list.find(({ name }) => name === '--font-sans').value).toBe('"Geist Sans", sans-serif')
    expect(look.problems.map(({ where }) => where)).toContain('--font-sans')
    expect(left).toEqual([])
  })
  it('has the variables of Sass as tokens', async () => {
    const { tokens, look, text } = await begun(SASS)
    expect(text).toMatch(/body \{[^}]*color: var\(--ink\);/)
    expect(Object.fromEntries(tokens.list.map(({ name, kind }) => [name, kind]))).toEqual({ '--ink': 'color', '--teal': 'color', '--dark-teal': 'color', '--paper': 'color', '--font-body': 'font', '--space-small': 'space', '--space-large': 'space' })
    expect(look.problems).toEqual([{ where: '$alert', text: 'is map-get($all, alert), which only Sass can count' }])
  })
  it('has a typeface by the names of its files where no sheet says which they are', async () => {
    const { bridge } = project({ 'a.css': ':root { --font-sans: "Geist Sans", sans-serif; --font-mono: Menlo, monospace }', 'app/fonts/GeistSans-Regular.woff2': '1', 'app/fonts/GeistSans-Regular.ttf': '1', 'app/fonts/GeistSans-Bold.woff2': '2', 'app/fonts/Other.woff2': '3' })
    const faces = await fontsFor(bridge, await lookOf(bridge, ['a.css']))
    expect(faces.map(({ family, path, weight }) => [family, path, weight])).toEqual([['Geist Sans', 'assets/GeistSans-Bold.woff2', '700'], ['Geist Sans', 'assets/GeistSans-Regular.woff2', '400']])
  })
  it('has it as its first step: taken back, it has the set that every new board has, and no look to follow', async () => {
    serveFiles()
    const made = project(TAILWIND)
    const { bridge } = made
    const name = await newBoard(bridge, { title: 'Checkout', system: false })
    const old = made.text(`design/boards/${name}/tokens.css`)
    await begin(bridge, name, await beginWith(bridge, (await lookIn(bridge)).filter(({ take }) => take), async ({ path }) => TAILWIND[path]))
    const board = await Board.open(bridge, name)
    expect(board.text('tokens.css')).toContain('--color-brand: oklch(0.62 0.17 250);')
    expect(made.has(`design/boards/${name}/assets/figtree-var.woff2`)).toBe(true)
    expect(board.steps.list.map(({ title }) => title)).toEqual(['Begin with the look of src/theme.css'])
    expect(await lookAgain(bridge, board)).toMatchObject({ rows: [], files: ['src/theme.css'] })
    await board.undo()
    expect([board.text('tokens.css') === old, made.has(`design/boards/${name}/assets/figtree-var.woff2`)]).toEqual([true, false])
    expect(await lookAgain(bridge, board)).toBeNull()
    await board.redo()
    expect(await lookAgain(bridge, board)).toMatchObject({ rows: [] })
  })
  it('keeps two files of one name apart, and leaves out one that does not load', async () => {
    const face = (family, from) => `@font-face { font-family: "${family}"; src: url(./${from}/Regular.woff2) }\n`
    const { bridge } = project({ 'src/a.css': `${face('Inter', 'inter')}${face('Lora', 'lora')}:root { --font-body: Inter; --font-head: Lora }`, 'src/inter/Regular.woff2': '1', 'src/lora/Regular.woff2': '2' })
    const found = await lookIn(bridge)
    const { tokens, files } = await beginWith(bridge, found, async ({ path }) => path)
    expect([...files]).toEqual([['assets/Regular.woff2', 'src/inter/Regular.woff2'], ['assets/Regular-2.woff2', 'src/lora/Regular.woff2']])
    expect(tokens).toContain('url("assets/Regular-2.woff2")')
    const none = await beginWith(bridge, found, async () => Promise.reject(new Error('gone')))
    expect([none.files.size, none.tokens.includes('@font-face')]).toEqual([0, false])
  })
})

describe('a board that is there', () => {
  const PAGE = '<!doctype html><html><head><link rel="stylesheet" href="../tokens.css" /></head><body><p style="color: hsl(var(--primary)); padding: var(--radius)">a</p></body></html>'
  let it2
  const open = (name = 'shop') => Board.open(it2.bridge, name)
  const setUp = (files, tokens = ':root {\n}\n', data = {}) => {
    it2 = project({
      ...files,
      'design/boards/shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', ...data, frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 400, height: 400 }] }),
      'design/boards/shop/tokens.css': tokens, 'design/boards/shop/frames/home.html': PAGE,
    })
  }
  const say = (name, board) => tokensOf(board).list.find((token) => token.name === name)?.value ?? null
  beforeEach(() => setUp(SHADCN))

  it('takes it all by itself in one step, and tells the names and not the text', async () => {
    const board = await open()
    const told = await fromProject(it2.bridge, board, { by: 'Claude Code' })
    expect(told).toMatchObject({ files: ['tailwind.config.ts', 'app/globals.css'], changed: [], gone: [], same: 0, left: [], aliases: 4 })
    expect(told.new).toHaveLength(7)
    expect(board.steps.list.map(({ title, by }) => [title, by])).toEqual([['Bring in the tokens of 2 files', 'Claude Code']])
    expect(say('--primary', board)).toBe('221 83% 53%')
    // Once more it has nothing to do.
    expect(await fromProject(it2.bridge, board)).toMatchObject({ new: [], changed: [], same: 7 })
    expect(board.steps.list).toHaveLength(1)
  })
  it('of a project that is dark first hears no news in what it has, and what is another in its light or its dark', async () => {
    const css = ':root { --ink: #eee; --gap: 8px; }\n.light { --ink: #222; }\nmain { color: var(--ink); gap: var(--gap) }\n'
    setUp({ 'src/app.css': css })
    const board = await open()
    await fromProject(it2.bridge, board)
    const ink = () => tokensOf(board).list.find(({ name }) => name === '--ink')
    expect([ink().value, ink().dark, (await lookAgain(it2.bridge, board)).rows]).toEqual(['#222', '#eee', []])
    it2.put('src/app.css', css.replace('#eee', '#ddd').replace('#222', '#333'))
    expect(await fromProject(it2.bridge, board, { again: true })).toMatchObject({ changed: ['--ink'], left: [] })
    expect([ink().value, ink().dark]).toEqual(['#333', '#ddd'])
  })
  it('stays as it is on a board that is dark first itself', async () => {
    const css = ':root {\n  --ink: #eee;\n  --gap: 8px;\n}\n.light {\n  --ink: #222;\n}\n'
    setUp({ 'src/app.css': `${css}main { color: var(--ink); gap: var(--gap) }\n` }, css)
    const board = await open()
    expect(await fromProject(it2.bridge, board)).toMatchObject({ new: [], changed: [], same: 2 })
  })
  it('hears what the project changed since: new, changed and gone, and what was changed on both sides', async () => {
    const board = await open()
    await fromProject(it2.bridge, board)
    expect((await lookAgain(it2.bridge, board)).rows).toEqual([])
    await board.change('Mine', 'You', (draft) => draft.write('tokens.css', draft.text('tokens.css').replace('--primary: 221 83% 53%', '--primary: 10 80% 50%').replace('--foreground: 222.2 84% 4.9%', '--foreground: 0 0% 10%')))
    // What only the board changed is no news of the project.
    expect((await lookAgain(it2.bridge, board)).rows).toEqual([])
    it2.put('app/globals.css', SHADCN['app/globals.css'].replace('--primary: 221 83% 53%', '--primary: 160 80% 30%').replace('--background: 0 0% 100%', '--background: 40 20% 98%').replace('    --radius: 0.5rem;\n', '    --accent: 12 90% 60%;\n'))
    const { rows } = await lookAgain(it2.bridge, board)
    expect(rows.map(({ token, state }) => [token.name, state]).sort()).toEqual([['--accent', 'new'], ['--background', 'changed'], ['--primary', 'clash'], ['--radius', 'gone'], ['--radius-lg', 'new']])
    const told = await fromProject(it2.bridge, board, { again: true })
    expect(told).toMatchObject({ changed: ['--background'], gone: ['--radius'] })
    expect(told.new.sort()).toEqual(['--accent', '--radius-lg'])
    expect(told.left).toEqual([{ name: '--primary', why: 'it was changed here, too' }])
    // The value of the one that went stands where it was used.
    expect(['--radius', '--radius-lg', '--background', '--primary'].map((name) => say(name, board))).toEqual([null, '0.5rem', '40 20% 98%', '10 80% 50%'])
    expect(board.text('frames/home.html')).toContain('padding: 0.5rem')
    expect(board.steps.list.at(-1).title).toBe('Follow the tokens of 2 files')
    // Taken back, all of it is news again.
    await board.undo()
    expect((await lookAgain(it2.bridge, board)).rows).toHaveLength(5)
    await board.redo()
    // What was left comes up again, and nothing else.
    expect((await lookAgain(it2.bridge, board)).rows.map(({ token }) => token.name)).toEqual(['--primary'])
  })
  it('does not take a file that went for one that says nothing any more', async () => {
    const board = await open()
    await fromProject(it2.bridge, board, { paths: ['app/globals.css'] })
    await it2.bridge.files.remove({ folder: '.', path: 'app/globals.css' })
    expect(await lookAgain(it2.bridge, board)).toMatchObject({ missing: ['app/globals.css'], rows: [] })
    expect(await lookAgain(it2.bridge, await open('shop'))).not.toBeNull()
  })
  it('brings the typeface that they ask for, once', async () => {
    setUp(TAILWIND)
    const board = await open()
    const take = async (files) => {
      const names = new Map(files.map(({ path }) => [path, `assets/${path.split('/').at(-1)}`]))
      for (const [path, to] of names) await it2.bridge.files.put({ folder: 'design/boards', path: `shop/${to}`, data: new Uint8Array([path.length]) })
      await board.follow()
      return { names, added: [...names.values()] }
    }
    expect((await fromProject(it2.bridge, board, { take })).fonts).toEqual(['Figtree'])
    expect(board.text('tokens.css').match(/@font-face/g)).toHaveLength(1)
    expect((await fromProject(it2.bridge, board, { take, paths: ['src/theme.css'] })).fonts).toEqual([])
  })
  it('of a design system puts them there for every board, and looks again from any', async () => {
    setUp({ ...SHADCN, 'design/system/board.json': JSON.stringify({ forge_design_board: 1, kind: 'system', name: 'S', tokens: 'tokens.css', frames: [] }), 'design/system/tokens.css': ':root {\n  --primary: 1 1% 1%;\n}\n' }, ':root {\n}\n', { system: true })
    const board = await open()
    await fromProject(it2.bridge, board, { into: 'system' })
    expect(it2.text('design/system/tokens.css')).toContain('--primary: 221 83% 53%')
    expect(board.text('tokens.css')).toBe(':root {\n}\n')
    it2.put('app/globals.css', SHADCN['app/globals.css'].replace('221 83% 53%', '160 80% 30%'))
    for (const name of ['shop', SYSTEM]) expect((await lookAgain(it2.bridge, await open(name))).rows.map(({ token, state }) => [token.name, state])).toEqual([['--primary', 'changed']])
    setUp(SHADCN)
    await expect(fromProject(it2.bridge, await open(), { into: 'system' })).rejects.toThrow('does not use the design system')
  })
  it('says so where the project has none', async () => {
    setUp(NONE)
    expect(await fromProject(it2.bridge, await open())).toMatchObject({ files: [], new: [] })
    expect(await lookAgain(it2.bridge, await open())).toBeNull()
  })
})
