// A captured app as a board: doc/bring.js makes pages of its screens, and doc/landing.js puts them there.
import { beforeEach, describe, expect, it } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { cssOf, rulesIn } from '../../../internal/extensions/builtin/design/doc/blend.js'
import { convert } from '../../../internal/extensions/builtin/design/doc/bring.js'
import { readCapture } from '../../../internal/extensions/builtin/design/doc/capture.js'
import { nameOf } from '../../../internal/extensions/builtin/design/doc/edit.js'
import { bringNew, bringOn } from '../../../internal/extensions/builtin/design/doc/landing.js'
import { find, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { lookAgain } from '../../../internal/extensions/builtin/design/doc/project.js'
import { putRules } from '../../../internal/extensions/builtin/design/doc/sheeting.js'
import { captureOf, elementsOf } from './captured.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'

const flat = (text) => text.replace(/\s+/g, ' ').trim()
const convertOf = async (capture, options) => convert(await readCapture(capture.read), options)
const own = (page) => flat(cssOf(page.own))

describe('the widths of a screen', () => {
  const WIDE = '<header class="top"><nav class="links"><a href="/">Home</a></nav></header><p class="lead">Hello</p>'
  const views = (narrow, css = '.lead { color: red; }') => [
    { width: 1280, body: WIDE, css: `.links { display: flex; }\n@media (max-width: 700px) { .links { display: none; } }\n${css}` },
    { width: 390, height: 844, body: narrow, css: `.links { display: flex; }\n@media (max-width: 700px) { .links { display: none; } }\n${css}` },
  ]

  it('are frames of one page, where the rules say what differs', async () => {
    const { pages } = await convertOf(captureOf([{ id: 'home', views: views(WIDE) }]))
    expect(pages.map(({ id, widths, heights }) => [id, widths, heights])).toEqual([['home', [1280, 390], [800, 844]]])
    expect(own(pages[0])).toContain('@media (max-width: 700px) { .links { display: none; } }')
  })

  it('keep a thing that only one of them has to that one, and leave alone what the rules hide', async () => {
    const narrow = '<header class="top"><button class="menu">Menu</button></header><p class="lead">Hello</p>'
    const { pages } = await convertOf(captureOf([{ id: 'home', views: views(narrow) }]))
    const only = [...elementsOf('<i></i>'), ...nodes(pages[0].tree)].filter(({ attrs }) => attrs.has?.('data-only'))
    expect(only.map(({ tag, attrs }) => [tag, attrs.get('data-only')])).toEqual([['button', '390']])
    expect(own(pages[0])).toContain('[data-only]:not([data-only~="1280"]) { display: none !important; }')
  })

  it('say otherwise of one thing where the page turns', async () => {
    const [wide, narrow] = views(WIDE)
    const { pages } = await convertOf(captureOf([{ id: 'home', views: [{ ...wide, css: '.lead { height: 900px; }\n@media (max-width: 700px) { .top { gap: 1px; } }' }, { ...narrow, css: '.lead { height: 700px; }\n@media (max-width: 700px) { .top { gap: 1px; } }' }] }]))
    expect(own(pages[0])).toMatch(/^\.lead \{ height: 900px; \} @media \(max-width: 700px\) \{ \.lead \{ height: 700px; \}/)
  })

  it('are pages of their own where the app builds them another way', async () => {
    const other = '<div class="app"><ul class="list"><li>One</li><li>Two</li><li>Three</li></ul><footer class="tabs"><a href="/">A</a><a href="/b">B</a></footer></div>'
    const { pages, notes } = await convertOf(captureOf([{ id: 'home', views: views(other) }]))
    expect(pages.map(({ id, widths }) => [id, widths])).toEqual([['home', [1280]], ['home-390', [390]]])
    expect(notes.join()).toContain('390')
  })

  it('take the dark from its rules, by whatever the app marks it with', async () => {
    const css = ':root { --ink: #111; }\n.dark { --ink: #eee; }\nbody { color: var(--ink); }'
    const { tokens } = await convertOf(captureOf([{ id: 'home', views: [{ body: WIDE, css }, { body: WIDE, css, scheme: 'dark', attrs: 'lang="en" class="dark"' }] }]))
    expect(flat(cssOf(tokens))).toBe(':root { --ink: #111; } .dark { --ink: #eee; }')
  })
})

const nodes = (tree) => [tree, ...(tree.children ?? []).flatMap(nodes)].filter(({ type }) => type === 'element')

describe('what dresses the screens', () => {
  const view = (body, css) => [{ body, css }]

  it('is a token where the page uses it, without what a tool made for itself', async () => {
    const css = ':root, :host { --brand: #0a0; --deep: var(--brand); --unused: 1px; --tw-ring: 0; }\n.a { color: var(--deep); outline-width: var(--tw-ring); }'
    const made = await convertOf(captureOf([{ id: 'home', views: view('<p class="a">A</p>', css) }]))
    expect(flat(cssOf(made.tokens))).toBe(':root { --brand: #0a0; --deep: var(--brand); }')
    expect(own(made.pages[0])).toContain('--tw-ring: 0')
  })

  it('stands in one sheet where several pages have it, and wins as it did', async () => {
    const a = view('<p class="b c">A</p>', '.b { color: red; }\n.c { color: blue; }')
    const b = view('<p class="c">B</p>', '.c { color: blue; }')
    const made = await convertOf(captureOf([{ id: 'a', views: a }, { id: 'b', route: '/b', views: b }]))
    // .b is the one page's alone, but behind the shared .c it would win.
    expect(flat(cssOf(made.shared))).toBe('.b { color: red; } .c { color: blue; }')
    expect(made.pages.map(own)).toEqual(['', ''])
  })

  it('is not shared where it would reach a page that did not know it', async () => {
    const title = '.title { font-size: 40px; }'
    const made = await convertOf(captureOf([
      { id: 'a', views: view('<h1 class="title">A</h1>', title) },
      { id: 'b', route: '/b', views: view('<h1 class="title">B</h1>', title) },
      { id: 'c', route: '/c', views: view('<h1 class="title">C</h1>', '.other { gap: 0; }') },
    ]))
    expect(made.shared).toEqual([])
    expect(made.pages.map(own)).toEqual([flat(title), flat(title), '.other { gap: 0; }'])
  })

  it('keeps the names that Design has for itself apart from those of the app', async () => {
    const css = '[data-slot="card"] { gap: 4px; }\n.x[data-icon=inline] { gap: 1px; }\n.data-\\[slot\\=card\\]\\:p-2[data-slot="card"] { padding: 2px; }'
    const { pages } = await convertOf(captureOf([{ id: 'home', views: view('<div data-slot="card" class="data-[slot=card]:p-2"><i class="x" data-icon="inline">A</i></div>', css) }]))
    const said = nodes(pages[0].tree).flatMap(({ attrs }) => [...attrs.keys()]).filter((name) => name.startsWith('data-'))
    expect(said).toEqual(['data-was-slot', 'data-was-icon'])
    expect(own(pages[0])).toBe('[data-was-slot="card"] { gap: 4px; } .x[data-was-icon=inline] { gap: 1px; } .data-\\[slot\\=card\\]\\:p-2[data-was-slot="card"] { padding: 2px; }')
  })
})

describe('a board of it', () => {
  let project
  const shop = (more = {}) =>
    captureOf(
      [
        { id: 'home', title: 'Home | Shop', views: [{ width: 1280, body: '<main class="box"><a class="go" href="/orders?x=1#top">Orders</a><a href="https://else.where/">Else</a><a href="#here">Here</a><form action="/find"><button>Find</button></form></main>', css: `:root { --ink: #111; }\n@font-face { font-family: "Own"; src: url("../../assets/own-1.woff2"); }\n.box { color: var(--ink); font-family: "Own"; }\n.go { background: url("../../assets/go-1.png"); }` }] },
        { id: 'orders', route: '/orders?x=1', title: 'Orders | Shop', component: undefined, hints: [{ path: 'main', component: 'OrderList', file: 'src/OrderList.tsx' }], file: 'src/app/orders/page.tsx', views: [{ width: 1280, body: '<main class="box"><section><a href="/">Back</a></section></main>', css: ':root { --ink: #111; }\n.box { color: var(--ink); font-family: "Own"; }' }] },
      ],
      { files: { 'assets/own-1.woff2': 'font', 'assets/go-1.png': 'png' }, ...more },
    )
  // The pages of a real capture are one folder deep, as those of a board are.
  const near = (capture) => {
    for (const [path, text] of capture.files) if (/\.(css|html)$/.test(path)) capture.files.set(path, text.replaceAll('../../assets/', '../assets/'))
    return capture
  }
  const json = (path) => JSON.parse(project.text(path))
  beforeEach(() => {
    serveFiles()
    project = fakeBridge({}, { rooted: true })
  })

  it('has a frame for each view, says where it is from, and leads from one to the other', async () => {
    const { name } = await bringNew(project.bridge, near(shop()), { title: 'Shop' })
    const at = `design/boards/${name}/`
    const { frames, start } = json(`${at}board.json`)
    expect(frames.map(({ id, title, file }) => [id, title, file])).toEqual([['home', 'Home', 'frames/home.html'], ['orders', 'Orders', 'frames/orders.html']])
    expect(start).toBe('home')
    expect(frames[1].source).toMatchObject({ url: 'http://localhost:3000/orders?x=1', route: '/orders?x=1', files: ['src/app/orders/page.tsx', 'src/OrderList.tsx'], commit: 'a'.repeat(40) })
    const page = elementsOf(project.text(`${at}frames/home.html`))
    expect(page.filter(({ tag }) => tag === 'a').map((node) => [value(node, 'href'), value(node, 'data-href')])).toEqual([['orders.html#top', null], ['#', 'https://else.where/'], ['#here', null]])
    expect(value(page.find(({ tag }) => tag === 'form'), 'data-action')).toBe('/find')
    expect(value(elementsOf(project.text(`${at}frames/orders.html`)).find(({ tag }) => tag === 'main'), 'data-name')).toBe('OrderList')
    expect(project.text(`${at}tokens.css`)).toContain('url("assets/own-1.woff2")')
    expect(project.text(`${at}styles/home.css`)).toContain('url("../assets/go-1.png")')
    expect(project.paths()).toEqual(expect.arrayContaining([`${at}assets/own-1.woff2`, `${at}imported/home.html`, `${at}imported/home.css`, `${at}imported/home.webp`, `${at}shared.css`]))
  })

  it('is one page in the light and in the dark, though the app marks the dark on its root', async () => {
    const view = { width: 1280, css: '.dark .box { color: white; }' }
    const body = (more) => `<main class="box"><p>Words</p>${more}<form><form><b>In</b></form></form></main>`
    const app = captureOf([{ id: 'home', title: 'Home', views: [{ ...view, body: body('') }, { ...view, scheme: 'dark', body: body('<i>Night</i>'), attrs: ' class="dark"' }] }])
    const { name } = await bringNew(project.bridge, app, { title: 'Shop' })
    const page = elementsOf(project.text(`design/boards/${name}/frames/home.html`))
    expect(['html', 'body', 'main', 'p'].map((tag) => page.filter((node) => node.tag === tag).length)).toEqual([1, 1, 1, 1])
  })

  it('names what a component made in the view that the capture tells it of, and in no other', async () => {
    const [wide, narrow] = [{ width: 1280, body: '<main><nav>Menu</nav><section>List</section></main>' }, { width: 390, body: '<main><section>List</section></main>' }]
    const named = async (title, views, path) => {
      const { name } = await bringNew(project.bridge, captureOf([{ id: 'home', title, hints: [{ path, component: 'OrderList', file: 'src/OrderList.tsx' }], views }]), { title })
      return elementsOf(project.text(`design/boards/${name}/frames/home.html`)).filter((node) => value(node, 'data-name')).map(({ tag }) => tag)
    }
    expect(await named('Wide first', [wide, narrow], 'body > main > *:nth-child(2)')).toEqual(['section'])
    expect(await named('Narrow first', [narrow, wide], 'body > main > *:nth-child(1)')).toEqual([])
  })

  it('goes by the files of the project where these say the same token', async () => {
    project.put('src/old.css', ':root { --ink: #999; /* Not this one */ }')
    project.put('src/styles/theme.css', ':root { --ink: #111111; /* Text */ --else: 1px; --asked: 9px; }\n@media (prefers-contrast: more) { :root { --ink: #000; } }')
    const app = near(shop())
    for (const [path, css] of app.files) if (path.endsWith('.css')) app.files.set(path, `${css}\n.box { margin: var(--asked, 0); }`)
    const { name } = await bringNew(project.bridge, app, { title: 'Shop' })
    const text = flat(project.text(`design/boards/${name}/tokens.css`))
    expect(text).toContain('Text')
    expect(text).toMatch(/contrast.*--ink: #000/)
    expect(text).toContain('--else: 1px') // no page wears it, and the palette is whole
    expect(text).not.toContain('--asked') // the app had none: the pages would look otherwise
    expect(text).not.toContain('Not this one')
    project.put('src/styles/theme.css', ':root { --ink: #111111; --else: 2px; }')
    expect((await lookAgain(project.bridge, await Board.open(project.bridge, name))).rows.map(({ token, state }) => [token.name, state])).toContainEqual(['--else', 'changed'])
  })

  it('comes all the same where the app does not let Design read those files', async () => {
    const { list } = project.bridge.files
    project.bridge.files.list = async (place) => {
      if (place.folder === '.') throw Object.assign(new Error('css is no kind'), { kind: 'invalid' })
      return list(place)
    }
    const { name } = await bringNew(project.bridge, near(shop()), { title: 'Shop' })
    expect(project.text(`design/boards/${name}/tokens.css`)).toContain('--ink: #111')
  })

  it('gives its tokens to the design system where a person wants that, and says itself what that one says otherwise', async () => {
    await bringNew(project.bridge, near(shop()), { title: 'Shop', into: 'system', only: ['home'] })
    expect(project.text('design/system/tokens.css')).toContain('--ink: #111')
    expect(project.has('design/system/assets/own-1.woff2')).toBe(true)
    const other = captureOf([{ id: 'home', views: [{ body: '<p class="a">A</p>', css: ':root { --ink: #222; --own: 1px; }\n.a { color: var(--ink); margin: var(--own); }' }] }])
    const { name } = await bringNew(project.bridge, other, { title: 'Other', into: 'system' })
    expect(flat(project.text('design/system/tokens.css'))).toContain('--ink: #111')
    expect(project.text('design/system/tokens.css')).toContain('--own: 1px')
    expect(flat(project.text(`design/boards/${name}/tokens.css`))).toMatch(/:root \{ --ink: #222; \}$/)
  })

  it('takes more screens in one step, goes on with what is there, and gives them back', async () => {
    const { name } = await bringNew(project.bridge, near(shop()), { title: 'Shop', only: ['home'] })
    const board = await Board.open(project.bridge, name)
    const at = `design/boards/${name}/`
    const before = new Map(project.paths().map((path) => [path, project.text(path)]))
    expect(project.text(`${at}frames/home.html`)).toContain('data-href="/orders?x=1#top"')
    const { step, frames } = await bringOn(board, near(shop()), { only: ['orders'] })
    expect(frames).toEqual(['orders'])
    expect(project.text(`${at}frames/home.html`)).toContain('href="orders.html"')
    expect(step.title).toBe('Bring in Orders')
    await board.undo()
    expect(new Map(project.paths().map((path) => [path, project.text(path)]))).toEqual(before)
    await board.redo()
    expect(board.frames.map(({ id }) => id)).toEqual(['home', 'orders'])
    expect(project.has(`${at}frames/orders.html`)).toBe(true)
  })

  it('looks like the app on a board that has looks of its own', async () => {
    project = fakeBridge({ 'design/boards/mine/board.json': JSON.stringify({ forge_design_board: 1, name: 'Mine', tokens: 'tokens.css', frames: [] }), 'design/boards/mine/tokens.css': ':root {\n  --ink: #f00;\n}\n\nbody {\n  margin: 0;\n  color: var(--ink);\n}\n' }, { rooted: true })
    const board = await Board.open(project.bridge, 'mine')
    await bringOn(board, captureOf([{ id: 'home', views: [{ body: '<p class="a">A</p>', css: ':root { --ink: #111; }\n* { margin: 3px; }\n.a { color: var(--ink); }' }] }]))
    expect(flat(project.text('design/boards/mine/styles/home.css'))).toBe('body { margin: 3px; color: revert; } :root { --ink: #111; } * { margin: 3px; } .a { color: var(--ink); }')
    expect(project.text('design/boards/mine/tokens.css')).toContain('--ink: #f00')
  })

  it('says a token of the dark where the board says its own, however the app marks it', async () => {
    project = fakeBridge({ 'design/boards/mine/board.json': JSON.stringify({ forge_design_board: 1, name: 'Mine', tokens: 'tokens.css', frames: [] }), 'design/boards/mine/tokens.css': ':root {\n  --own: #fff;\n}\n\n@media (prefers-color-scheme: dark) {\n  :root {\n    --own: #000;\n  }\n}\n' }, { rooted: true })
    const board = await Board.open(project.bridge, 'mine')
    const css = ':root { --ink: #111; }\n.dark { --ink: #eee; }\n.a { color: var(--ink); }'
    await bringOn(board, captureOf([{ id: 'home', views: [{ body: '<p class="a">A</p>', css }, { body: '<p class="a">A</p>', css, scheme: 'dark', attrs: 'class="dark"' }] }]))
    expect(flat(project.text('design/boards/mine/tokens.css'))).toBe(':root { --own: #fff; --ink: #111; } @media (prefers-color-scheme: dark) { :root { --own: #000; --ink: #eee; } }')
  })

  it('leaves nothing behind where a file cannot be written', async () => {
    const { name } = await bringNew(project.bridge, near(shop()), { title: 'Shop', only: ['home'] })
    const board = await Board.open(project.bridge, name)
    const before = project.paths()
    const { write } = project.bridge.files
    project.bridge.files.write = async (place) => {
      if (place.path.endsWith('imported/orders.css')) throw new Error('the disk is full')
      return write(place)
    }
    await expect(bringOn(board, near(shop()), { only: ['orders'] })).rejects.toThrow('the disk is full')
    expect(project.paths()).toEqual(before)
  })
})

describe('a sheet that is there', () => {
  it('gets a rule where it stands among the others, and keeps what somebody wrote', () => {
    const text = '/* mine */\n.a {\n  color: red; /* why */\n}\n\n@media (min-width: 9px) {\n  .c {\n    gap: 1px;\n  }\n}\n'
    const [a, c] = rulesIn(text)
    const [b, d] = rulesIn('.b { gap: 2px; }\n@media (min-width: 9px) { .d { gap: 3px; } }')
    expect(putRules(text, [a, { ...b, item: null }, c, { ...d, item: null }])).toBe('/* mine */\n.a {\n  color: red; /* why */\n}\n.b {\n  gap: 2px;\n}\n\n@media (min-width: 9px) {\n  .c {\n    gap: 1px;\n  }\n  .d {\n    gap: 3px;\n  }\n}\n')
  })
})

describe('the layers of a page with utility classes', () => {
  it('go by what they are and say, and not by such a class', async () => {
    const { Page } = await import('../../../internal/extensions/builtin/design/doc/markup.js')
    const page = Page.of('<div id="a" class="group mx-auto p-4"><h2 class="text-lg">Customers</h2><p class="mt-2">Some</p></div><div id="b" role="tablist" class="flex gap-2"></div><div id="c" class="flex p-3"><span class="text-sm">LA</span><b class="font-bold">Leo</b></div><section id="d" class="hero mt-4"></section><nav id="e" class="flex w-full"></nav>')
    const named = (id) => nameOf(page, find(page.root, (node) => node.type === 'element' && value(node, 'id') === id))
    // An id stands for a name only where nothing else does.
    const bare = Page.of(page.text.replace(/ id="\w"/g, ''))
    expect(bare.root.children.map((node) => nameOf(bare, node))).toEqual(['Customers', 'Tabs', 'LA', 'hero', 'Navigation'])
    expect(named('d')).toBe('hero')
  })
})
