// What a page of a prototype wears at its root, for the dark and the modes of the tokens: the script that the app puts at its head
// (internal/server/live.js) has it from the frame's name, and hears of others by a message.
import { readFileSync } from 'node:fs'
import { afterEach, expect, it } from 'vitest'

const root = document.documentElement
const heard = []
function run(name) {
  const page = {
    name, window: {}, parent: { postMessage() {} }, location: { href: 'http://127.0.0.1/x/~project-light/design/a.html' },
    document: { currentScript: { remove() {} }, documentElement: root },
    addEventListener(...args) {
      heard.push(args)
      window.addEventListener(...args)
    },
  }
  new Function('page', `with (page) { ${readFileSync('../internal/server/live.js', 'utf8')} }`)(page)
  return (data, source = page.parent) => {
    for (const [type, work] of heard) if (type === 'message') work({ data, source })
  }
}
afterEach(() => {
  for (const args of heard.splice(0)) window.removeEventListener(...args)
  for (const { name } of [...root.attributes]) root.removeAttribute(name)
})

it('is worn from the first picture on, and gives way to other words', () => {
  root.className = 'app'
  root.dataset.theme = 'plain'
  const say = run(`wears ${JSON.stringify([{ name: 'class', value: 'dark' }, { name: 'data-theme', value: 'leaf' }])}`)
  expect([root.className, root.dataset.theme]).toEqual(['app dark', 'leaf'])
  say({ forge: 'wear', words: [{ name: 'data-density', value: 'compact' }] })
  expect([root.className, root.dataset.theme, root.dataset.density]).toEqual(['app', 'plain', 'compact'])
})

it('is nothing but a class or a word of data, and only from the page around it', () => {
  const say = run('the page has a name of its own')
  say({ forge: 'wear', words: [{ name: 'onclick', value: 'x' }, { name: 'style', value: 'x' }, { name: 'class', value: 'a b' }] })
  say({ forge: 'wear', words: [{ name: 'class', value: 'dark' }] }, {})
  expect(root.attributes).toHaveLength(0)
})
