// Words of a board said another way, everywhere at once.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { replaceWords, wordsOn } from '../../../internal/extensions/builtin/design/doc/replace.js'
import { Layers } from '../../../internal/extensions/builtin/design/view/layers.js'
import { studioOf } from './drawn-frame.js'

const HOME = [
  `<h1 class="tea">Tea &amp; biscuits</h1><p>The steam of tea,
      TEA, teas <b>Te</b>a &lt;tea&gt; T&#101;a</p><input placeholder="A tea" value="tea"><img alt="Tea" src="../assets/tea.png"><a href="tea.html" title="Teapot">All</a><p data-locked>Our tea</p><script>const tea = 1</script>`,
  '      .tea { color: red; }\n',
]
let on
beforeEach(async () => (on = await studioOf({ home: HOME, cart: ['<p>Two teas</p>', ''] }, {}, { 'shop/components/card.html': '<!doctype html><html><body><div class="card">Tea</div></body></html>' })))
afterEach(() => document.body.replaceChildren())
const replace = async (asked, words, more) => {
  const draft = on.board.draft()
  const found = replaceWords(draft, asked, words, more)
  await on.board.commit(draft, { title: 'Replace', by: 'You' })?.saved
  return found
}

describe('words', () => {
  it('are said another way in texts, hints and labels, with their capitals, and nowhere else', async () => {
    const { n, locked, files } = await replace('tea', 'coffee')
    expect([n, locked, files.map(({ file, n: times }) => `${file} ${times}`)]).toEqual([11, 1, ['components/card.html 1', 'frames/cart.html 1', 'frames/home.html 9']])
    const text = await on.text()
    expect(text).toContain('<h1 class="tea">Coffee &amp; biscuits</h1>')
    expect(text).toContain('The steam of coffee,\n      COFFEE, coffees <b>Te</b>a &lt;coffee&gt; Coffee</p>')
    expect(text).toContain('<input placeholder="A coffee" value="tea"><img alt="Coffee" src="../assets/tea.png"><a href="tea.html" title="Coffeepot">All</a><p data-locked>Our tea</p><script>const tea = 1</script>')
    expect(text).toContain('.tea { color: red; }')
    expect(on.project.text('shop/components/card.html')).toContain('<div class="card">Coffee</div>')
    await on.board.undo()
    expect(await on.text()).toContain(HOME[0])
  })
  it('are found across the lines of the file, and written as HTML', async () => {
    expect((await replace('steam  of Tea', 'x < y & z')).n).toBe(1)
    expect(await on.text()).toContain('<p>The x &lt; y &amp; z,')
    expect(wordsOn(on.board, 'eam').n).toBe(0)
    expect(wordsOn(on.board, '& biscuits').n).toBe(1)
    expect(wordsOn(on.board, '(tea').n).toBe(0)
    expect(wordsOn(on.board, ' ').n).toBe(0)
  })
  it('can be replaced on some pages only, and be taken out', async () => {
    expect((await replace('Two ', '', { only: ['frames/cart.html'] })).n).toBe(1)
    expect(await on.text('cart')).toContain('<p> teas</p>')
  })
})

it('a person says them where layers are looked for', async () => {
  const layers = new Layers(on.studio, document.body.appendChild(document.createElement('div')))
  layers.fresh()
  layers.look('tea')
  layers.draw()
  const key = () => layers.el.querySelector('.instead button')
  expect(key().textContent).toBe('Replace 11')
  expect(key().disabled).toBe(true)
  const field = layers.el.querySelector('.instead input')
  field.value = 'coffee'
  field.dispatchEvent(new Event('input'))
  layers.draw()
  key().click()
  layers.draw()
  expect(on.board.steps.list.concat(on.board.last?.step ?? []).at(-1).title).toBe('Say “coffee” instead of “tea”')
  expect(await on.text('cart')).toContain('<p>Two coffees</p>')
  expect(layers.find).toBe('coffee')
  layers.look('nothing')
  layers.draw()
  expect(key()).toBeNull()
})
