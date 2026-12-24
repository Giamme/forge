// The page of the words that a project says its own way, as a person sees it.
import { beforeEach, expect, it } from 'vitest'
import '../../../internal/extensions/kit/controls.js'
import { Another, Saying } from '../../../extensions/speak/view/saying.js'
import { Studio } from '../../../extensions/speak/view/studio.js'
import { drawn, words } from './page-app.js'
import { speakWorld } from './speak-world.js'

const SHOP = { id: 'shop', name: 'Shop', root: '/home/ada/shop' }
const SCRIPT = '# Welcome\n\nKenzie: The constructor asks Qwen.\n'
let el

async function page(list) {
  const world = speakWorld({ 'voice/welcome.md': SCRIPT, 'voice/words.json': list }, { guesses: ['constructor', 'Qwen'] })
  const studio = new Studio(world.bridge, { engine: world.engine })
  await studio.model.load()
  await studio.start(SHOP)
  const saying = new Saying(studio, el)
  studio.draw = () => saying.draw()
  saying.draw()
  for (let i = 0; i < 5; i++) await drawn()
  return { studio, world }
}
const rows = () => [...el.querySelectorAll('.saying:not(.new)')].map((row) => [...row.querySelectorAll('input')].map(({ value }) => value).join(': '))

beforeEach(() => {
  document.body.innerHTML = '<div id="words"></div>'
  el = document.querySelector('#words')
  HTMLElement.prototype.showPopover = () => {} // which jsdom lacks
})

it('shows them, and which other ones the voices would guess, whatever those are called', async () => {
  const { studio } = await page('{"Qwen": "kwen"}')
  expect(rows()).toEqual(['Qwen: kwen'])
  expect([...el.querySelectorAll('.guess')].map(words)).toEqual(['constructor'])
  const another = new Another(studio)
  another.open(el, 'constructor', null)
  expect(another.el.querySelector('input').value).toBe('')
  another.open(el, 'Qwen', null)
  expect(another.el.querySelector('input').value).toBe('kwen')
})

it('says what is wrong with their file, and that a new word is not kept in it', async () => {
  const { studio, world } = await page('{"Qwen": "kwen",}')
  expect(rows()).toEqual([])
  expect(words(el.querySelector('.wrong'))).toBe('voice/words.json does not read as a list of words and how they are said. Put the file right, or delete it.')
  const form = el.querySelector('form')
  const { word, said } = form.elements
  Object.assign(form, { word, said }) // as a browser has them, which jsdom does not
  word.value = 'API'
  said.value = 'A P I'
  form.dispatchEvent(new Event('submit', { cancelable: true }))
  await drawn()
  expect(world.toasts.map(({ title }) => title)).toEqual([studio.library.unread])
  expect(world.text('voice/words.json')).toBe('{"Qwen": "kwen",}')
  world.put('voice/words.json', '{"Qwen": "kwen"}')
  await studio.reload()
  expect([rows(), el.querySelector('.wrong')]).toEqual([['Qwen: kwen'], null])
})
