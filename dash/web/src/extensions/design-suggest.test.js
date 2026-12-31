// What would make good components of a board: things built alike, on whatever frames they stand; and all of them made one in a step.
import { afterEach, describe, expect, it } from 'vitest'
import { boardOf, drawnFrame } from './drawn-frame.js'
import { componentsOf, copiesOf } from '../../../internal/extensions/builtin/design/doc/components.js'
import { makeOfAll } from '../../../internal/extensions/builtin/design/doc/making.js'
import { value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { suggestions } from '../../../internal/extensions/builtin/design/doc/suggest.js'

const icon = (name) => `<svg data-icon="${name}" viewBox="0 0 24 24"><path d="M1 1" /></svg>`
const card = (title, more = '') => `<article class="card${more}"><img src="../assets/${title}.jpg" alt="" /><h3>${title}</h3><p>About ${title}</p><a class="btn" href="${title}.html">Open</a></article>`
const button = (words, look = 'bg-accent text-white') => `<button type="button" class="inline-flex items-center gap-2 rounded-md px-3 py-2 ${look}">${words}</button>`
const found = (board) => suggestions(board).map(({ name, count, frames }) => [name, count, frames])
let board
const open = async (pages, files) => ({ board } = await boardOf(pages, files))
afterEach(() => document.body.replaceChildren())

describe('things that come back', () => {
  it('are found across the frames, the best first, and named by what they are', async () => {
    await open({
      home: [`<main><header class="bar"><b>Shop</b><nav><a href="a">A</a><a href="b">B</a></nav></header>${card('tea')}${card('milk')}${card('cake', ' late')}</main>`, ''],
      list: [`<main><header class="bar"><b>Shop</b><nav><a href="a">A</a><a href="b">B</a><a href="c">C</a></nav></header><p>Words</p><p>More words</p>${card('bread')}</main>`, ''],
    })
    expect(found(board).slice(0, 2)).toEqual([['card', 4, ['home', 'list']], ['bar', 2, ['home', 'list']]])
    const [first] = suggestions(board)
    expect(first.items.map(({ file, key }) => value(board.page(file).node(key), 'class'))).toEqual(['card', 'card', 'card late', 'card'])
    expect(first.differs).toEqual([{ kind: 'picture', n: 1 }, { kind: 'text', n: 2 }, { kind: 'link', n: 1 }, { kind: 'switch', values: [{ classes: ['late'], n: 1 }] }])
    // Its button is in each of them once, and no component by itself.
    expect(found(board).some(([name]) => /btn|button|link/.test(name))).toBe(false)
  })

  it('are one on a page of utilities, too, where one or two of those set some apart', async () => {
    const row = (icons, words) => `<div class="flex items-center gap-3 border-b py-2">${icon(icons)}<span class="text-sm">${words}</span></div>`
    await open({ home: [`<main class="grid gap-4">${button('Save')}${button('Send')}${button('Delete', 'bg-red text-white')}<div class="flex gap-2"><p class="text-sm">One</p></div>${row('plus', 'Add')}${row('trash', 'Bin')}</main>`, ''] })
    const all = suggestions(board)
    expect(all.map(({ name, count }) => [name, count])).toEqual([['button', 3], ['row', 2]])
    expect(all[0].differs).toEqual([{ kind: 'text', n: 1 }, { kind: 'choice', values: [{ classes: ['bg-accent'], n: 2 }, { classes: ['bg-red'], n: 1 }] }])
    expect(all[1].differs).toEqual([{ kind: 'icon', n: 1 }, { kind: 'text', n: 1 }])
  })

  it('are none that are copies already, that are plain words, or that say something else by the same tags', async () => {
    await open({ home: [`<main><p>One</p><p>Two</p><a class="key" data-component="key">A</a><a class="key" data-component="key">B</a><div class="price"><b>1</b><i>2</i></div><div class="person"><b>1</b><i>2</i></div></main>`, ''] }, { 'shop/components/key.html': '<!doctype html>\n<html><head></head><body><a class="key">A</a></body></html>\n' })
    expect(found(board)).toEqual([])
  })

  it('get a name that no component has', async () => {
    await open({ home: [`<main>${card('tea')}${card('milk')}</main>`, ''] }, { 'shop/components/card.html': '<!doctype html>\n<html><head></head><body><b class="x">A</b></body></html>\n' })
    expect(found(board)).toEqual([['card-2', 2, ['home']]])
  })

  it('are found in no time on a board of large pages', async () => {
    const large = Array.from({ length: 140 }, (_, i) => `<section class="s${i % 7}">${card(`n${i}`)}</section>`).join('\n')
    await open(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`f${i}`, [large, '']])))
    for (const { file } of board.frames) board.page(file)
    const from = performance.now()
    expect(suggestions(board)[0].count).toBe(1400)
    expect(performance.now() - from).toBeLessThan(1000)
  })
})

describe('making one of all of them', () => {
  const views = () => {
    const all = new Map(board.frames.map(({ id, file }) => [file, drawnFrame(board, id).view]))
    return (file) => all.get(file)
  }
  const make = async (name) => {
    const { items } = suggestions(board)[0]
    const draft = board.draft()
    const viewOf = views()
    makeOfAll(draft, items, name, viewOf)
    await board.commit(draft, { title: 'Make it', by: 'You' }).saved
  }

  it('has the ones on other pages follow it, each with its own words and place, and no rule left of what they were', async () => {
    const css = '      .card { padding: 8px; margin-top: 4px; }\n      .card h3 { color: red; }\n      .card.late { opacity: 0.5; }\n      p { margin: 0; }\n'
    await open({ home: [`<main>${card('tea')}${card('milk')}</main>`, css], list: [`<main>${card('bread')}${card('cake', ' late')}</main>`, css] })
    await make('Card')
    expect(copiesOf(board, 'card').map(({ file }) => file)).toEqual(['frames/home.html', 'frames/home.html', 'frames/list.html', 'frames/list.html'])
    const list = board.text('frames/list.html')
    expect(list).toMatch(/<h3>bread<\/h3><p class="card-p">About bread<\/p><a class="btn" href="bread.html">/)
    expect(list).toContain('src="../assets/cake.jpg"')
    expect(list).toContain('href="../components.css"')
    const [mark] = /class="([\w-]+) [^"]*" data-component="card"/.exec(list).slice(1)
    expect(board.text('components.css')).toMatch(new RegExp(`\\.${mark} \\{\\s*padding: 8px;`))
    expect(list).toMatch(new RegExp(`\\.${mark}\\.late \\{\\s*opacity: 0.5;`))
    expect(list).not.toMatch(/\.card h3|\.card \{/)
    expect(list).toMatch(/\.card-place-2 \{\s*margin-top: 4px;/)
    expect(list.match(/ card-place-2"/g)).toHaveLength(2)
    expect(list).toContain('p { margin: 0; }')
  })

  it('takes the names that a library gives its parts for no slots', async () => {
    const part = (words) => `<div class="item" data-slot="item"><span data-slot="item-title">${words}</span><button type="button" data-slot="button">Go</button></div>`
    await open({ home: [`<main>${part('One')}${part('Two')}</main>`, '      .item { padding: 8px; }\n'], list: [`<main>${part('Three')}</main>`, '      .item { padding: 8px; }\n'] })
    await make('Item')
    expect(componentsOf(board).map(({ name }) => name)).toEqual(['item'])
    for (const file of ['components/item.html', 'frames/home.html', 'frames/list.html']) expect(board.text(file)).not.toContain('data-slot')
    expect(board.text('frames/list.html')).toContain('Three')
  })

  it('keeps a slot that somebody made in it', async () => {
    const box = (words) => `<div class="box"><h3>${words}</h3><div class="in" data-slot="content"><p>${words}</p></div></div>`
    await open({ home: [`<main>${box('One')}${box('Two')}</main>`, '      .box { padding: 8px; }\n'] })
    await make('Box')
    expect(board.text('components/box.html')).toContain('data-slot="content"')
  })
})
