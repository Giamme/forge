// What a copy of a component keeps when the component is built another way: its own words, icons, pictures, links and rows find
// their place in there, and what has none is told by name.
import { describe, expect, it, vi } from 'vitest'
import { deskOf, drawsInJsdom } from './design-desk.js'
import { studioOf } from './drawn-frame.js'
import { fakeBridge } from './fake-bridge.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { copiesOf, lostIn, refreshAll } from '../../../internal/extensions/builtin/design/doc/components.js'
import { outer } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { calledLost } from '../../../internal/extensions/builtin/design/doc/says.js'

const FILE = 'frames/home.html'
const page = (body) => `<!doctype html>\n<html>\n  <head>\n    <link rel="stylesheet" href="../components.css" />\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
const isCopy = (html) => html.replace(/^<\w+/, '$& data-component="part"')

async function open(was, copies) {
  const frames = [{ id: 'home', title: 'Home', file: FILE, x: 0, y: 0, width: 390, height: 844 }]
  const all = { 'board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames }), 'components.css': '', 'components/part.html': page(was), [FILE]: page(copies.map(isCopy).join('\n    ')) }
  const shop = await Board.open(fakeBridge(Object.fromEntries(Object.entries(all).map(([path, text]) => [`shop/${path}`, text]))).bridge, 'shop')
  // change has the component be another, and answers what had no place in a copy any more.
  const change = async (html, more = () => {}) => {
    const draft = shop.draft()
    draft.write('components/part.html', page(html))
    more(draft)
    refreshAll(draft)
    await shop.commit(draft, { title: 'Change it', by: 'You' })?.saved
    return lostIn(draft).map(calledLost)
  }
  const said = () => copiesOf(shop, 'part').map(({ file, key }) => outer(shop.text(file), shop.page(file).node(key)).replace(/ data-component="part"/, '').replace(/\n\s*/g, ''))
  return { shop, change, said }
}
// becomes is what a copy says once its component went from one markup to another, and what it lost.
async function becomes(was, copy, now) {
  const { change, said } = await open(was, [copy])
  const lost = await change(now)
  return { html: said()[0], lost }
}
const PLUS = '<svg data-icon="plus" viewBox="0 0 24 24" width="16" height="16"><path d="M5 12h14" /></svg>'
const BIN = '<svg data-icon="trash" viewBox="0 0 24 24" width="16" height="16"><path d="M3 6h18" /></svg>'

describe('the words of a copy', () => {
  it('stay where the component puts its own into a tag of their own', async () => {
    const button = (words) => `<button class="b">${words}</button>`
    const { change, said } = await open(button('Save'), ['Save', 'Cancel', 'Delete'].map(button))
    expect(await change(button(`${PLUS}<span>Save</span>`))).toEqual([])
    expect(said()).toEqual(['Save', 'Cancel', 'Delete'].map((words) => button(`${PLUS}<span>${words}</span>`)))
    // And back, with another word for those that have none of their own.
    expect(await change(button('Keep'))).toEqual([])
    expect(said()).toEqual(['Keep', 'Cancel', 'Delete'].map(button))
  })

  it.each([
    ['a box that is new around them', '<div class="c"><h3>Title</h3><p>Words</p></div>', '<div class="c"><h3>Tea</h3><p>Green</p></div>', '<div class="c"><header class="top"><h3>Title</h3></header><div class="body"><p>Words</p></div></div>', '<div class="c"><header class="top"><h3>Tea</h3></header><div class="body"><p>Green</p></div></div>'],
    ['a box that went', '<div class="c"><header class="top"><h3>Title</h3></header><p>Words</p></div>', '<div class="c"><header class="top"><h3>Tea</h3></header><p>Green</p></div>', '<div class="c"><h3>Title</h3><p>Words</p></div>', '<div class="c"><h3>Tea</h3><p>Green</p></div>'],
    ['another order', '<div class="c"><b>Name</b><i>Price</i><p>Words</p></div>', '<div class="c"><b>Tea</b><i>€3</i><p>Green</p></div>', '<div class="c"><p>Words</p><i>Price</i><b>Name</b></div>', '<div class="c"><p>Green</p><i>€3</i><b>Tea</b></div>'],
    ['another tag, with the same words', '<div class="c"><h3>Title</h3><p>Words</p></div>', '<div class="c"><h3>Tea</h3><p>Green</p></div>', '<div class="c"><div class="t">Title</div><p>Words</p></div>', '<div class="c"><div class="t">Tea</div><p>Green</p></div>'],
    ['another tag of the same kind, with other words', '<div class="c"><h3>Title</h3><p>Words</p></div>', '<div class="c"><h3>Tea</h3><p>Green</p></div>', '<div class="c"><small>New</small><h2>A name</h2><p>Words</p></div>', '<div class="c"><small>New</small><h2>Tea</h2><p>Green</p></div>'],
    ['something of the same tag before them', '<div class="c"><p>Words</p></div>', '<div class="c"><p>Green</p></div>', '<div class="c"><p>Offer</p><p>Words</p></div>', '<div class="c"><p>Offer</p><p>Green</p></div>'],
    ['a class for each', '<div class="c"><span>Name</span><span>Price</span></div>', '<div class="c"><span>Tea</span><span>€3</span></div>', '<div class="c"><span class="n">Name</span><span class="p">Price</span></div>', '<div class="c"><span class="n">Tea</span><span class="p">€3</span></div>'],
  ])('stay through %s', async (_, was, copy, now, then) => {
    expect(await becomes(was, copy, now)).toEqual({ html: then, lost: [] })
  })

  it('stay in their faces, and follow where only the rest of them is another', async () => {
    const line = (...words) => `<p class="c">${words[0]} <a href="${words[2] ?? '#'}">${words[1]}</a></p>`
    expect(await becomes(line('See', 'terms'), line('See', 'terms', 'terms.html'), line('Read', 'terms'))).toEqual({ html: line('Read', 'terms', 'terms.html'), lost: [] })
    expect(await becomes(line('See', 'terms'), line('See', 'rules'), line('Read', 'terms'))).toEqual({ html: line('Read', 'rules'), lost: [] })
    expect(await becomes('<p class="c">Words</p>', '<p class="c">Some <b>own</b> words</p>', '<div class="c"><p>Words</p></div>')).toEqual({ html: '<div class="c"><p>Some <b>own</b> words</p></div>', lost: [] })
  })

  it('stay away where the copy has taken them out', async () => {
    expect((await becomes('<div class="c"><b>New</b><p>Words</p></div>', '<div class="c"><b></b><p>Words</p></div>', '<div class="c"><p>Words</p><b>New</b></div>')).html).toBe('<div class="c"><p>Words</p><b></b></div>')
  })

  it('are told by name where the component has no place for them', async () => {
    expect(await becomes('<div class="c"><h3>Title</h3><p>Words</p></div>', '<div class="c"><h3>Tea</h3><p>Green &amp; fresh</p></div>', '<div class="c"><h3>Title</h3></div>')).toEqual({ html: '<div class="c"><h3>Tea</h3></div>', lost: ['“Green & fresh”'] })
    // What the component never said otherwise is no loss.
    expect((await becomes('<div class="c"><h3>Title</h3><p>Words</p></div>', '<div class="c"><h3>Tea</h3><p>Words</p></div>', '<div class="c"><h3>Title</h3></div>')).lost).toEqual([])
    // A badge is no place for a title.
    expect(await becomes('<div class="c"><h3 class="t">Title</h3><p>Words</p></div>', '<div class="c"><h3 class="t">Tea</h3><p>Green</p></div>', '<div class="c"><p>Words</p><small class="n">New</small></div>')).toEqual({ html: '<div class="c"><p>Green</p><small class="n">New</small></div>', lost: ['“Tea”'] })
  })
})

describe('the icons, pictures and links of a copy', () => {
  it('stay, an icon as large as the component has it now', async () => {
    const button = (icon, words) => `<button class="b">${icon}<span>${words}</span></button>`
    const large = (icon) => icon.replaceAll('16', '20').replace('<svg', '<svg class="lead"')
    const { html, lost } = await becomes(button(PLUS, 'Add'), button(BIN, 'Delete'), `<button class="b"><span>Add</span><i>${large(PLUS)}</i></button>`)
    expect(html).toMatch(/^<button class="b"><span>Delete<\/span><i><svg data-icon="trash" [^>]*><path d="M3 6h18" \/><\/svg><\/i><\/button>$/)
    for (const said of ['width="20"', 'height="20"', 'class="lead"']) expect(html).toContain(said)
    expect(lost).toEqual([])
    expect((await becomes(button(PLUS, 'Add'), button(BIN, 'Delete'), '<button class="b">Add</button>')).lost).toEqual(['the icon trash'])
  })

  it('stay in another place, or are told', async () => {
    const card = (src, alt, more = '') => `<article class="c"><img src="${src}" alt="${alt}" /><p>Words</p>${more}</article>`
    expect(await becomes(card('none.svg', ''), card('tea.jpg', 'Tea'), '<article class="c"><p>Words</p><figure><img src="none.svg" alt="" /></figure></article>')).toEqual({ html: '<article class="c"><p>Words</p><figure><img src="tea.jpg" alt="Tea" /></figure></article>', lost: [] })
    expect((await becomes(card('none.svg', ''), card('tea.jpg', 'Tea'), '<article class="c"><p>Words</p></article>')).lost).toEqual(['the picture “Tea”'])
  })

  it('lead where they did, also from within a new box, or as a button', async () => {
    const card = (to, words) => `<article class="c"><a class="go" href="${to}">${words}</a></article>`
    expect(await becomes(card('#', 'More'), card('tea.html', 'Tea'), '<article class="c"><footer><a class="go" href="#">More</a></footer></article>')).toEqual({ html: '<article class="c"><footer><a class="go" href="tea.html">Tea</a></footer></article>', lost: [] })
    expect((await becomes(card('#', 'More'), card('tea.html', 'Tea'), '<article class="c"><button type="button" class="key">More</button></article>')).html).toMatch(/<a class="key" href="tea\.html"[^>]*>Tea<\/a>/)
    expect((await becomes(card('#', 'More'), card('tea.html', 'More'), '<article class="c"><p>Words</p></article>')).lost).toEqual(['the link to tea.html'])
  })
})

describe('the rows of a copy', () => {
  const list = (rows, row = (name) => `<li>${name}</li>`) => `<ul class="l">${rows.map(row).join('')}</ul>`
  const wide = (name) => `<li class="row"><span>${name}</span><b>›</b></li>`
  const OWN = ['Tea', 'Coffee', 'Milk', 'Water']

  it('stay as many as they are, each built as the component has them now', async () => {
    expect(await becomes(list(['Inbox', 'Drafts', 'Sent']), list(OWN), list(['Inbox', 'Drafts', 'Sent'], wide))).toEqual({ html: list(OWN, wide), lost: [] })
    expect(await becomes(list(['Inbox', 'Drafts', 'Sent']), list(['Inbox', 'Sent']), list(['Inbox', 'Drafts', 'Sent'], wide))).toEqual({ html: list(['Inbox', 'Sent'], wide), lost: [] })
    expect(await becomes(list(['Row']), list(OWN), list(['Row'], wide))).toEqual({ html: list(OWN, wide), lost: [] })
  })

  it('stand among those that the component gets, and are told where it has fewer', async () => {
    expect(await becomes(list(['One', 'Two']), list(['Tea', 'Milk']), list(['One', 'Two', 'Three']))).toEqual({ html: list(['Tea', 'Milk', 'Three']), lost: [] })
    expect(await becomes(list(['One', 'Two', 'Three']), list(['Tea', 'Milk', 'Water']), list(['One', 'Three']))).toEqual({ html: list(['Tea', 'Water']), lost: ['“Milk”'] })
  })

  it('stay in a list of lists', async () => {
    const table = (rows, cell = 'td') => `<table class="t"><tbody>${rows.map((cells) => `<tr>${cells.map((one) => `<${cell}>${one}</${cell}>`).join('')}</tr>`).join('')}</tbody></table>`
    const own = [['Tea', '3'], ['Milk', '1'], ['Water', '0']]
    expect(await becomes(table([['Name', 'Price']]), table(own), table([['Name', 'Price']]).replace('<tbody>', '<caption>All</caption><tbody>'))).toEqual({ html: table(own).replace('<tbody>', '<caption>All</caption><tbody>'), lost: [] })
  })
})

describe('what was put into a copy', () => {
  it('stays beside the same neighbours', async () => {
    expect(await becomes('<div class="c"><h3>Title</h3><p>Words</p></div>', '<div class="c"><h3>Tea</h3><em class="new">New</em><p>Green</p></div>', '<div class="c"><div class="in"><h3>Title</h3><p>Words</p></div></div>')).toEqual({ html: '<div class="c"><div class="in"><h3>Tea</h3><em class="new">New</em><p>Green</p></div></div>', lost: [] })
    expect((await becomes('<div class="c"><h3>Title</h3><p>Words</p></div>', '<div class="c"><h3>Tea</h3><em class="new">New</em><p>Green</p></div>', '<div class="c" title="It"><h3>Title</h3><p>Words</p></div>')).html).toBe('<div class="c" title="It"><h3>Tea</h3><em class="new">New</em><p>Green</p></div>')
  })

  it('is there once, however often the board looks before it writes', async () => {
    const button = (words) => `<button class="b">${words}</button>`
    const { shop, said } = await open(button('Save'), [button('Delete')])
    const draft = shop.draft()
    draft.write('components/part.html', page(button(`${PLUS}<span>Save</span>`)))
    refreshAll(draft)
    refreshAll(draft)
    draft.write('components/part.html', page(button(`${PLUS}<span>Save</span><b>!</b>`)))
    refreshAll(draft)
    await shop.commit(draft, { title: 'Change it', by: 'You' }).saved
    expect(said()).toEqual([button(`${PLUS}<span>Delete</span><b>!</b>`)])
  })
})

describe('how a copy looks', () => {
  it('stays with the element, wherever that goes', async () => {
    expect((await becomes('<div class="c"><h3>Title</h3><p>Words</p></div>', '<div class="c"><h3 style="color: red" class="big">Title</h3><p>Words</p></div>', '<div class="c"><p>Words</p><header><h3>Title</h3></header></div>')).html).toBe('<div class="c"><p>Words</p><header><h3 style="color: red" class="big">Title</h3></header></div>')
  })
  it('has one class for another, as utilities are', async () => {
    expect((await becomes('<a class="px-4 bg-blue">Go</a>', '<a class="px-4 bg-red">Go</a>', '<a class="px-4 bg-blue" title="Go">Go</a>')).html).toBe('<a class="px-4 bg-red" title="Go">Go</a>')
  })
})

describe('whoever changed the component', () => {
  const files = (home) => ({
    'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: [{ id: 'home', title: 'Home', file: FILE, x: 0, y: 0, width: 390, height: 844 }] }),
    'shop/components.css': '.c { display: grid; }\n',
    'shop/components/part.html': page('<div class="c"><h3>Title</h3><p>Words</p></div>'),
    'shop/frames/home.html': page(home),
  })
  const HOME = '<main><div class="c" data-component="part"><h3>Tea</h3><p>Green</p></div><div class="c" data-component="part"><h3>Milk</h3><p>Words</p></div></main>'

  it('hears of it as an AI', async () => {
    drawsInJsdom()
    const { use, text } = deskOf(files(HOME))
    expect(await use('write', { frame: 'component:part', element: 'p', where: 'replace', html: '' })).toContain('“Green” on home')
    expect(text(FILE)).toContain('<h3>Tea</h3></div>')
    expect(await use('write', { frame: 'component:part', element: 'h3', where: 'replace', html: '<header><h3>Title</h3></header>' })).not.toContain('no place')
    expect(text(FILE)).toMatch(/<header><h3>Tea<\/h3><\/header>[\s\S]*<header><h3>Milk<\/h3><\/header>/)
  })

  it('is told of it in Design, once it is so and not while it is tried', async () => {
    const { studio, board } = await studioOf({ home: [HOME, ''] }, {}, { 'shop/components/part.html': files('')['shop/components/part.html'] })
    studio.bridge.ui.toast = vi.fn(async () => {})
    const work = (draft) => draft.write('components/part.html', page('<div class="c"><h3>Title</h3></div>'))
    studio.preview(work)
    expect(studio.bridge.ui.toast).not.toHaveBeenCalled()
    studio.act('Change it', work)
    await board.busy
    expect(studio.bridge.ui.toast.mock.calls.map(([{ title }]) => title)).toEqual(['“Green” had no place on home'])
    studio.close()
  })
})

it('is quick with many copies of a large component', async () => {
  const row = (i) => `<li class="row"><b>Name ${i}</b><span>${i}</span>${PLUS}</li>`
  const list = (words, more = '') => `<section class="s"${more}><h2>${words}</h2><ul>${Array.from({ length: 40 }, (_, i) => row(i)).join('')}</ul></section>`
  const { change, said } = await open(list('Title'), Array.from({ length: 30 }, (_, i) => list(`List ${i}`)))
  const from = performance.now()
  await change(list('Title', ' title="All"').replace('<h2>Title</h2>', '<header><h2>Title</h2></header>'))
  expect(performance.now() - from).toBeLessThan(4000)
  expect(said()[7]).toContain('<header><h2>List 7</h2></header>')
})
