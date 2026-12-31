import { describe, expect, it } from 'vitest'
import { whole } from '../../../internal/extensions/builtin/design/doc/bits.js'
import { walk } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { PAGES } from '../../../internal/extensions/builtin/design/doc/pages.js'
import { SPOKEN } from '../../../internal/extensions/builtin/design/doc/spoken.js'
import { boardOf } from './drawn-frame.js'

// What the rules say of a page, by its files alone, and the page once each has had its mend.
async function heard(body, kinds = Object.keys(SPOKEN), files = {}) {
  const { board } = await boardOf({ home: [body] }, files)
  const file = 'frames/home.html'
  const page = board.page(file)
  const nodes = [...walk(page.body)].filter((node) => node.type === 'element')
  const found = kinds.flatMap((kind) => whole((function* all() { return [...({ ...SPOKEN, ...PAGES })[kind]({ board, page, file, nodes, frame: board.frame('home') })].filter(Boolean) })()))
  const mended = async () => {
    await board.change('Mend', 'You', (draft) => found.forEach(({ key, mend }) => mend?.work(draft, [key], { file, keep: () => null })))
    return board.text(file).split('<body>')[1].split('</body>')[0].trim()
  }
  return { found, mended, said: found.map(({ title, mend }) => [title, mend?.title ?? null]) }
}

describe('what a page says aloud', () => {
  it('something to press has a name: that of its icon is meant, and of a picture somebody has to say it', async () => {
    const { said, mended } = await heard('<button><svg data-icon="trash-2"></svg></button><a href="#x"><img src="a.png" alt=""></a><button aria-label="Menu"></button><button>Go</button><button aria-hidden="true"></button><button title="Close"></button>', ['names'])
    expect(said).toEqual([['A button without a name', 'Call it Delete'], ['A link without a name', null]])
    expect(await mended()).toContain('<button aria-label="Delete"><svg data-icon="trash-2"></svg></button>')
  })
  it('a picture has words, or says that it only decorates, as beside the words of a button', async () => {
    const { said, mended } = await heard('<img src="a.png"><img src="b.png" alt=""><img src="c.png" alt="Tea"><button><img src="d.png">Buy</button>', ['pictures'])
    expect(said).toEqual([['A picture without words', null], ['A picture without words', 'Say that it only decorates']])
    expect(await mended()).toContain('<button><img src="d.png" alt="">Buy</button>')
  })
  it('a field has a label, and a label a field', async () => {
    const { said, mended } = await heard('<div><label for="mail">Mail</label><input type="email"></div><input placeholder="Search"><input type="hidden"><label>Name <input></label>', ['labels'])
    expect(said).toEqual([['A label that names nothing', 'Join it to its field'], ['A field without a label', null], ['A field without a label', 'Call it what its hint says']])
    expect(await mended()).toBe('<div><label for="mail">Mail</label><input type="email" id="mail"></div><input placeholder="Search" aria-label="Search"><input type="hidden"><label>Name <input></label>')
  })
  it('headings go down one step at a time from one first one', async () => {
    const { said, mended } = await heard('<h1>Tea</h1><h3>Green</h3><h4>Sencha</h4><h3>Black</h3><h1>Coffee</h1>', ['headings'])
    expect(said.map(([title]) => title)).toEqual(['More than one first heading', 'A heading skips a step', 'A heading skips a step', 'A heading skips a step'])
    expect(await mended()).toBe('<h1>Tea</h1><h2>Green</h2><h3>Sencha</h3><h2>Black</h2><h2>Coffee</h2>')
    expect((await heard('<h1>Tea</h1><h2>Green</h2><h3>Sencha</h3><h2>Black</h2>', ['headings'])).said).toEqual([])
  })
  it('an id is one thing\'s, and what stands around the second and means it goes along', async () => {
    const { said, mended } = await heard('<p><label for="a">One</label><input id="a"></p><p><label for="a">Two</label><input id="a"></p>', ['ids'])
    expect(said).toEqual([['Two things with one id', 'Give each its own']])
    expect(await mended()).toBe('<p><label for="a">One</label><input id="a"></p><p><label for="a-2">Two</label><input id="a-2"></p>')
  })
  it('Tab goes as the page does, and a page of several parts has a main one', async () => {
    const { said, mended } = await heard('<header>Shop</header><nav>Teas</nav><div tabindex="3">Body</div>', ['order', 'landmarks'])
    expect(said).toEqual([['Its turn is out of order', 'Leave it where it stands'], ['No main part', 'Make this the main part']])
    expect(await mended()).toBe('<header>Shop</header><nav>Teas</nav><main tabindex="0">Body</main>')
    expect((await heard('<header>Shop</header><p>One part is no page of parts</p>', ['landmarks'])).said).toEqual([])
  })
  it('a dialog is called as its heading, and the head of a table is headers', async () => {
    const { said, mended } = await heard('<dialog><h2>Sure?</h2></dialog><table><thead><tr><td>Tea</td><td>Price</td></tr></thead><tbody><tr><td>Sencha</td><td>4</td></tr></tbody></table>', ['dialogs', 'tables'])
    expect(said).toEqual([['A dialog without a name', 'Call it as its heading'], ['A table without headers', 'Make its head headers']])
    expect(await mended()).toBe('<dialog aria-labelledby="dialog-title"><h2 id="dialog-title">Sure?</h2></dialog><table><thead><tr><th scope="col">Tea</th><th scope="col">Price</th></tr></thead><tbody><tr><td>Sencha</td><td>4</td></tr></tbody></table>')
  })
  it('a page says its language', async () => {
    expect((await heard('<p>Hi</p>', ['page'])).said).toEqual([])
    expect((await heard('', ['page'], { 'shop/frames/home.html': '<!doctype html><html><body><p>Hi</p></body></html>' })).said).toEqual([['No language', null]])
  })
})
