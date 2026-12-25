// The script that the server puts at the head of each page of an extension (internal/server/watch.js): the page wears the
// app's theme before anything else of it runs. It is a classic script, so it runs here with a window of its own.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it } from 'vitest'

const code = readFileSync(resolve('../internal/server/watch.js'), 'utf8')
const root = document.documentElement
const worn = () => [root.dataset.theme, root.dataset.palette, root.style.getPropertyValue('--fd-module')]

afterEach(() => {
  root.removeAttribute('style')
  delete root.dataset.theme
  delete root.dataset.palette
})

// begins has it in a frame of that name: what the name is after it, and what the page told the app.
function begins(name: string) {
  const said: unknown[] = []
  const currentScript = { remove() {}, previousSibling: new Comment() }
  const frame = { name, document: { currentScript, documentElement: root }, parent: { postMessage: (data: unknown) => said.push(data) }, window: {}, addEventListener() {} }
  new Function('frame', `with (frame) { ${code} }`)(frame)
  return { name: frame.name, said }
}

it('has a page wear the theme that its frame is named after, and leaves it the name', () => {
  const page = begins(JSON.stringify({ mode: 'light', palette: 'ember', tokens: { module: 'white' }, scale: 1 }))
  expect(worn()).toEqual(['light', 'ember', 'white'])
  expect(page).toEqual({ name: '', said: [{ forge: 'here' }] })
})

it('leaves a name alone that is no theme, and says nothing of it', () => {
  for (const name of ['', 'notes', '7', 'null', '{"mode":"dark"}', '{"mode":"wide","tokens":{"module":"red"}}']) {
    expect(begins(name)).toEqual({ name, said: [{ forge: 'here' }] })
    expect(worn()).toEqual([undefined, undefined, ''])
  }
})
