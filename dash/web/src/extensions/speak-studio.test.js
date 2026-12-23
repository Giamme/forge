// What Speak's page shows, when the project's files answer late: a person who went on stays where they went.
import { describe, expect, it } from 'vitest'
import { Studio } from '../../../extensions/speak/view/studio.js'
import { speakWorld } from './speak-world.js'

const SHOP = { id: 'shop', name: 'Shop', root: '/home/ada/shop' }
const FILES = {
  'voice/welcome.md': '# Welcome\n\nKenzie: Hello there.\n',
  'docs/brewing.md': '# Brewing\n\nPour the water slowly.\n',
}

async function opened() {
  const world = speakWorld(FILES)
  const studio = new Studio(world.bridge, { engine: world.engine })
  await studio.start(SHOP)
  return { world, studio }
}

// late holds one method of the project's files back until it is let go.
function late(world, method) {
  const { files } = world.bridge
  const answer = files[method]
  let go
  const held = new Promise((done) => (go = done))
  files[method] = async (what) => (await held, answer(what))
  return () => {
    files[method] = answer
    go()
  }
}

describe('a person who goes on before the answer comes', () => {
  const WAYS = [
    ['opens a script', 'read', (studio) => studio.open('welcome.md')],
    ['listens to a document', 'read', (studio) => studio.read('docs/brewing.md')],
    ['begins a script', 'write', (studio) => studio.make()],
    ['copies one', 'write', (studio) => studio.copy(studio.library.scripts[0])],
  ]
  it.each(WAYS)('%s, and stays where they went', async (_, method, does) => {
    const { world, studio } = await opened()
    const go = late(world, method)
    const did = does(studio)
    studio.go('words')
    go()
    await did
    expect([studio.place, studio.doc, studio.reading]).toEqual(['words', null, null])
    // What was written is there all the same.
    expect(studio.library.scripts).toHaveLength(method === 'write' ? 2 : 1)
  })

  it.each(WAYS)('%s, and has another project by then', async (_, method, does) => {
    const { world, studio } = await opened()
    const go = late(world, method)
    const did = does(studio)
    const next = studio.start({ ...SHOP, id: 'other' })
    go()
    await Promise.all([did, next])
    expect([studio.place, studio.doc, studio.reading]).toEqual(['home', null, null])
  })

  it('keeps what is read aloud as a script, and is not taken to it', async () => {
    const { world, studio } = await opened()
    await studio.read('docs/brewing.md')
    const go = late(world, 'write')
    const did = studio.keep()
    studio.go('aloud')
    go()
    expect(await did).toBe(false)
    expect([studio.place, world.text('voice/brewing.md')]).toEqual(['aloud', '# Brewing\n\nKenzie: Pour the water slowly.\n'])
  })
})

it('a person who waits is taken to the script that was made', async () => {
  const { studio } = await opened()
  expect(await studio.make()).toBe(true)
  expect([studio.place, studio.doc.path]).toEqual(['script', 'new-script.md'])
})
