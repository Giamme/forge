// A screen brought in again once its app has moved on (doc/resync.js), and which code a frame stands for (doc/source.js).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { bringNew } from '../../../internal/extensions/builtin/design/doc/landing.js'
import { find, Page, texts, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { pairsOf } from '../../../internal/extensions/builtin/design/doc/pairing.js'
import { bringAgain, compareAgain } from '../../../internal/extensions/builtin/design/doc/resync.js'
import { movedOn, setSource, sourceOf } from '../../../internal/extensions/builtin/design/doc/source.js'
import { captureOf } from './captured.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'

const row = (name, more = '') => `<li class="row"><b>${name}</b><span class="sum">$1</span>${more}</li>`
const BODY = `<h1 class="title p-4">Orders</h1><p class="lead">All of them</p><ul class="list">${row('Ann')}${row('Bob')}${row('Cid')}</ul><a class="go" href="/new">New</a>`
const CSS = ':root { --brand: #0a0; }\n.p-4 { padding: 16px; }\n.title { color: var(--brand); font-size: 20px; }\n.row { gap: 4px; }\n@media (max-width: 600px) { .title { font-size: 14px; } }\n.go { border: 0; }'
const appOf = ({ body = BODY, css = CSS, height = 800, commit = 'a'.repeat(40) } = {}) => captureOf([{ id: 'orders', route: '/orders', title: 'Orders', views: [{ width: 1280, height, body, css }] }], { commit })

const FILE = 'frames/orders.html'
let project
let board
const text = (path) => project.text(`design/boards/shop/${path}`)
const byHand = (work) => board.change('By hand', 'you', work)
const swap = (path, from, to) =>
  byHand((draft) => {
    expect(draft.text(path)).toContain(from)
    draft.write(path, draft.text(path).replace(from, to))
  })
const again = (app, options) => bringAgain(board, appOf(app), options)

beforeEach(async () => {
  serveFiles()
  project = fakeBridge({}, { rooted: true })
  await bringNew(project.bridge, appOf(), { title: 'Shop' })
  board = await Board.open(project.bridge, 'shop')
})

describe('a screen that is brought in again', () => {
  it('is as it was where nothing changed in the app, whatever was done by hand', async () => {
    await swap(FILE, 'All of them', 'Every one')
    await swap('styles/orders.css', 'gap: 4px', 'gap: 9px')
    const [page, sheet] = [text(FILE), text('styles/orders.css')]
    const done = await again()
    expect([done.n, done.conflicts, done.lost, done.missing]).toEqual([0, [], [], []])
    expect([text(FILE), text('styles/orders.css')]).toEqual([page, sheet])
  })

  it('takes what the app changed and leaves every other letter alone', async () => {
    await swap(FILE, 'All of them', 'Every one')
    await swap('styles/orders.css', 'gap: 4px', 'gap: 9px')
    const [page, sheet] = [text(FILE), text('styles/orders.css')]
    const done = await again({ body: BODY.replace('>Orders<', '>Your orders<').replace('class="go"', 'class="go big"'), css: CSS.replace('font-size: 20px', 'font-size: 24px'), height: 900, commit: 'b'.repeat(40) })
    expect(done.conflicts).toEqual([])
    expect(text(FILE)).toBe(page.replace('>Orders</h1>', '>Your orders</h1>').replace('class="go"', 'class="go big"'))
    expect(text('styles/orders.css')).toBe(sheet.replace('font-size: 20px', 'font-size: 24px'))
    expect(board.frame('orders')).toMatchObject({ height: 900, source: { commit: 'b'.repeat(40) } })
    await board.undo()
    expect([text(FILE), text('styles/orders.css')]).toEqual([page, sheet])
  })

  it('asks where both changed the same, and does what the person says', async () => {
    await swap(FILE, 'All of them', 'Every one')
    await swap('styles/orders.css', 'font-size: 20px', 'font-size: 30px')
    const app = { body: BODY.replace('All of them', 'The latest'), css: CSS.replace('font-size: 20px', 'font-size: 24px') }
    const { conflicts } = await compareAgain(board, appOf(app))
    expect(conflicts.map(({ kind, mine, theirs }) => [kind, mine, theirs])).toEqual([['words', 'Every one', 'The latest'], ['look', '30px', '24px']])
    expect(text(FILE)).toContain('Every one')
    await again(app, { theirs: new Set([conflicts[0].id]) })
    expect(text(FILE)).toContain('The latest')
    expect(text('styles/orders.css')).toContain('font-size: 30px')
    // What was said once is not asked again.
    expect((await compareAgain(board, appOf(app))).conflicts).toEqual([])
  })

  it('gets rows that are new, loses those that are gone, and keeps the one that somebody changed', async () => {
    await swap(FILE, '<b>Bob</b>', '<b>Bobby</b>')
    const app = { body: BODY.replace(row('Ann'), row('Zoe') + row('Ann')).replace(row('Cid'), '').replace(row('Bob'), '') }
    const { conflicts } = await compareAgain(board, appOf(app))
    expect(conflicts.map(({ kind, theirs }) => [kind, theirs])).toEqual([['gone', null]])
    await again(app)
    const page = Page.of(text(FILE))
    expect(texts(page.text, find(page.root, ({ tag }) => tag === 'ul'))).toBe('Zoe $1 Ann $1 Bobby $1')
  })

  it('finds things in a box that somebody put around them, and leaves away what was taken out', async () => {
    await swap(FILE, /<ul class="list">[\s\S]*<\/ul>/.exec(text(FILE))[0], `<div class="card">${/<ul class="list">[\s\S]*<\/ul>/.exec(text(FILE))[0]}</div>`)
    await swap(FILE, /<p class="lead">.*?<\/p>/.exec(text(FILE))[0], '')
    await again({ body: BODY.replace('<b>Bob</b>', '<b>Rob</b>').replace('All of them', 'The latest') })
    const page = Page.of(text(FILE))
    expect(texts(page.text, find(page.root, (node) => value(node, 'class') === 'card'))).toBe('Ann $1 Rob $1 Cid $1')
    expect(page.text).not.toContain('The latest')
  })

  it('puts a new rule where it stood in the app, and a token among the tokens', async () => {
    await swap('tokens.css', '--brand: #0a0', '--brand: #00a')
    const done = await again({ body: BODY.replace('title p-4', 'title p-4 p-6'), css: CSS.replace('.title { color', '.p-6 { padding: var(--room); }\n.title { color').replace('--brand: #0a0;', '--brand: #0a0; --room: 24px;') })
    expect(done.conflicts).toEqual([])
    expect(text('tokens.css')).toMatch(/--brand: #00a;\s*--room: 24px;/)
    expect(text('styles/orders.css')).toMatch(/\.p-4 \{[^}]*\}\s*\.p-6 \{\s*padding: var\(--room\);\s*\}\s*\.title/)
  })

  it('reaches a component that was made of a part of it, and so all of its copies', async () => {
    const rows = [...text(FILE).matchAll(/<li class="row">/g)]
    expect(rows).toHaveLength(3)
    await byHand((draft) => {
      draft.write('components/row.html', '<!doctype html>\n<html>\n  <head>\n    <link rel="stylesheet" href="../components.css" />\n  </head>\n  <body>\n    <li class="row order-row"><b>Ann</b><span class="sum">$1</span></li>\n  </body>\n</html>\n')
      draft.write('components.css', '.order-row {\n  gap: 4px;\n}\n')
      draft.write(FILE, draft.text(FILE).replaceAll('<li class="row">', '<li class="row order-row" data-component="row">').replace('  </head>', '    <link rel="stylesheet" href="../components.css" />\n  </head>'))
      draft.write('styles/orders.css', draft.text('styles/orders.css').replace(/\.row \{[^}]*\}\n/, ''))
    })
    const wide = (name) => row(name).replace('class="sum"', 'class="sum strong"')
    await again({ body: BODY.replace(row('Ann'), wide('Ann')).replace(row('Bob'), wide('Bea')).replace(row('Cid'), wide('Cid')), css: CSS.replace('gap: 4px', 'gap: 6px') })
    expect(text('components.css')).toContain('gap: 6px')
    expect(text('components/row.html')).toContain('class="sum strong"')
    expect(text(FILE).match(/class="sum strong"/g)).toHaveLength(3)
    expect(text(FILE)).toContain('<b>Bea</b>')
  })

  it('makes a new thing a copy of what the things beside it are copies of', async () => {
    const of = (name, more) => row(name, more).replace('class="row"', 'class="row" data-component="row"')
    await byHand((draft) => {
      draft.write('components/row.html', `<!doctype html>\n<html lang="en">\n  <head>\n    <title>row</title>\n    <link rel="stylesheet" href="../styles/orders.css" />\n  </head>\n  <body>\n    ${row('Ann')}\n  </body>\n</html>\n`)
      draft.write(FILE, ['Ann', 'Bob', 'Cid'].reduce((said, name) => said.replace(row(name), of(name)), draft.text(FILE)))
    })
    expect(text(FILE)).toContain(of('Cid'))
    await again({ body: BODY.replace('</ul>', `${row('Dee')}${row('Eve', '<i>late</i>')}</ul>`), commit: 'b'.repeat(40) })
    expect(text(FILE)).toContain(of('Dee'))
    expect(text(FILE)).toContain(row('Eve', '<i>late</i>')) // it is built another way
    await again({ body: BODY.replace('</ul>', `${row('Dee')}${row('Eve', '<i>late</i>')}</ul>`).replace(row('Dee'), '').replace(row('Ann'), row('Dee') + row('Ann')), commit: 'c'.repeat(40) })
    expect(text(FILE)).toContain(`<ul class="list">${of('Dee')}${of('Ann')}${of('Bob')}`)
  })

  it('takes a thing where the app has moved it, unless a person did so already', async () => {
    const names = () => [...text(FILE).matchAll(/<b>(\w+)</g)].map(([, name]) => name)
    const moved = { body: BODY.replace(row('Ann'), '').replace(row('Cid'), row('Cid') + row('Ann')), commit: 'b'.repeat(40) }
    await again(moved)
    expect(names()).toEqual(['Bob', 'Cid', 'Ann'])
    await board.undo()
    await byHand((draft) => draft.write(FILE, draft.text(FILE).replace(row('Ann'), '').replace(row('Cid'), row('Cid') + row('Ann'))))
    const page = text(FILE)
    await again(moved)
    expect(text(FILE)).toBe(page)
  })

  it('knows the screens of an app that is at another port by now', async () => {
    const page = text(FILE)
    const app = appOf({ body: BODY.replace('>Orders<', '>All orders<'), commit: 'b'.repeat(40) })
    for (const screen of app.data.screens) screen.url = screen.url.replace(/:\d+/, ':4000')
    app.files.set('capture.json', JSON.stringify(app.data))
    const done = await bringAgain(board, app)
    expect([done.missing, done.n]).toEqual([[], 1])
    expect(text(FILE)).toBe(page.replace('>Orders</h1>', '>All orders</h1>'))
  })

  it('leaves out the port of an app that was started for it, which is another one each time', async () => {
    const { name } = await bringNew(project.bridge, appOf(), { title: 'Started', how: { starts: 'copy' } })
    expect(JSON.parse(project.text(`design/boards/${name}/board.json`)).frames[0].source.url).toBe('http://localhost/orders')
  })

  it('says which screen the app did not show', async () => {
    const other = captureOf([{ id: 'home', route: '/', views: [{ body: '<p>Hi</p>' }] }])
    const { missing, pages } = await compareAgain(board, other)
    expect([missing.map(({ route }) => route), pages]).toEqual([['/orders'], []])
  })
})

describe('which thing is which in two versions of a page', () => {
  const pairs = (a, b) => {
    const [one, two] = [a, b].map((html) => Page.of(html))
    const said = pairsOf(one, two).pairs
    return [...said].filter(([node]) => node.type === 'element' && value(node, 'id')).map(([node, twin]) => [value(node, 'id'), value(twin, 'data-is')])
  }

  it('is told by what they say and wear, not by their number', () => {
    expect(pairs('<p id="a">One</p><p id="b">Two</p>', '<p data-is="n">New</p><p data-is="a">One</p><p data-is="b">Two</p>')).toEqual([['a', 'a'], ['b', 'b']])
    expect(pairs('<div id="a" class="x">One</div><div id="b" class="y">Two</div>', '<div data-is="b" class="y">Second</div>')).toEqual([['b', 'b']])
  })
})

describe('the code that a frame stands for', () => {
  it('is said on the frame, and is told once it has changed', async () => {
    await byHand((draft) => setSource(draft, 'orders', { files: ['./src/Orders.tsx', 'src/Orders.tsx', 'src/Row.tsx'] }))
    expect(sourceOf(board, 'orders').files).toEqual(['src/Orders.tsx', 'src/Row.tsx'])
    const changed = vi.fn(async () => ['src/Row.tsx', 'README.md'])
    expect([...(await movedOn(board, changed))]).toEqual([['orders', ['src/Row.tsx']]])
    expect(changed.mock.calls).toEqual([['a'.repeat(40)]])
    const orders = board.frame('orders')
    await byHand((draft) => draft.addFrame({ ...orders, id: 'orders-390', width: 390, x: 2000 }))
    await byHand((draft) => setSource(draft, 'orders-390', { files: ['src/Orders.tsx'] }))
    expect(sourceOf(board, 'orders').files).toEqual(['src/Orders.tsx']) // one page, one code
    expect(sourceOf(board, 'orders').route).toBe('/orders')
    await byHand((draft) => setSource(draft, 'orders', { files: null, url: null, route: null, commit: null, hash: null, at: null }))
    expect(sourceOf(board, 'orders')).toBe(null)
  })
})
