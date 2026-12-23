// What was copied, put in the place of something else; and what is picked, as a mirror shows it.
import { afterEach, expect, it } from 'vitest'
import { copy } from '../../../internal/extensions/builtin/design/view/clipboard.js'
import { command } from '../../../internal/extensions/builtin/design/view/commands.js'
import { studioOf } from './drawn-frame.js'

const free = (more) => ({ position: 'absolute', ...more })
const CSS = '      .row { display: flex; }\n      .card { margin: 8px; flex: 1; }\n      .nav { margin: 4px; }\n      @media (max-width: 300px) { .card { order: 2; } }\n'
const HOME = [
  `<div class="row" id="row"><p class="card" id="a" style="align-self: end">A</p><p class="nav" id="b">B</p></div>
    <main id="main"><i id="x" style="position: absolute; left: 10px; top: 10px; width: 20px">X</i><b id="y" style="position: absolute; right: 24px; bottom: 30px; width: 60px">Y</b><u id="z" style="position: relative">Z</u></main>`,
  CSS,
]
const SAID = {
  home: {
    styles: { row: { display: 'flex' }, x: free({ left: '10px', top: '10px', width: '20px', right: '370px', bottom: '270px' }), y: free({ left: '316px', top: '250px', right: '24px', bottom: '30px', width: '60px' }), z: { position: 'relative' } },
    boxes: { main: [0, 0, 400, 300], x: [10, 10, 20, 20], y: [316, 250, 60, 20] },
  },
}
let on
const start = async (said = SAID) => (on = await studioOf({ home: HOME }, structuredClone(said)))
const over = async (from, ...to) => {
  on.pick([from])
  copy(on.studio)
  on.pick(to)
  await command('paste-over').run(on.studio)
  return (await on.text()).replace(/\s+/g, ' ')
}
afterEach(() => document.body.replaceChildren())

it('stands among the same neighbours, with the words of that place and none of its own', async () => {
  await start()
  const page = await over('b', 'a')
  // The card's margin and share of the row are its own words now; what holds on a phone alone is no word of the place.
  expect(page).toMatch(/<div class="row" id="row"><p class="nav" style="(?=[^"]*margin: 8px)(?=[^"]*flex: 1)(?=[^"]*align-self: end)[^"]*">B<\/p><p class="nav" id="b">B<\/p><\/div>/)
  expect(page).not.toContain('order: 2"')
  expect(on.studio.picked).toHaveLength(1)
  expect(on.studio.board.steps.list.at(-1).title).toBe('Paste in its place')
})

it('says so where a rule for others gives it words that the place does not have', async () => {
  await start()
  expect(await over('a', 'z')).toMatch(/<p class="card" style="(?=[^"]*margin: 0)(?=[^"]*flex: 0 1 auto)[^"]*position: relative[^"]*">A<\/p><\/main>/)
})

it('is free where that one was, held by the side that held it', async () => {
  // Where a browser would have what is new, by its tag: it is asked whether that is the place.
  const said = structuredClone(SAID)
  Object.assign(said.home.boxes, { p: [10, 12, 100, 24], i: [340, 246, 20, 24] })
  Object.assign(said.home.styles, { p: free({ left: '10px', top: '10px' }), i: free({ left: '340px', top: '246px', right: '24px', bottom: '30px' }) })
  await start(said)
  expect(await over('b', 'x')).toContain('<main id="main"><p class="nav" style="margin: 0; position: absolute; left: 10px; top: 8px">B</p>')
  await command('undo').run(on.studio)
  delete on.said.home.styles.x
  delete on.said.home.boxes.x
  // Its right edge goes where that one's was: 16 pixels on.
  expect(await over('x', 'y')).toMatch(/<i style="[^"]*right: 8px[^"]*">X<\/i><u/)
  expect(await on.text()).not.toMatch(/<i style="[^"]*left:[^"]*">X<\/i><u/)
})

it('goes in the place of each that is picked, as one step', async () => {
  await start()
  const page = await over('z', 'a', 'b')
  expect(page).toMatch(/id="row"><u style="[^"]*">Z<\/u><u[^>]*>Z<\/u><\/div>/)
  expect(on.studio.picked).toHaveLength(2)
  await command('undo').run(on.studio)
  expect(await on.text()).toContain('<p class="nav" id="b">B</p>')
})

it('is there for elements that were copied, not for a frame', async () => {
  await start()
  on.pick([null])
  copy(on.studio)
  on.pick(['a'])
  expect(command('paste-over').when(on.studio)).toBe(false)
  copy(on.studio)
  on.pick([null])
  expect(command('paste-over').when(on.studio)).toBe(false)
})

const tag = async (id) => (await on.text()).match(new RegExp(`<\\w+[^>]*id="${id}"[^>]*>`))[0]
const flip = async (axis) => (command(`flip-${axis}`).run(on.studio), on.studio.board.busy)
const drawn = (id, more) => Object.assign(on.said.home.styles[id], more)

it('a mirror shows one thing in its place, and once more as it was', async () => {
  await start()
  const was = await on.text()
  on.pick(['x'])
  await flip('x')
  expect(await tag('x')).toContain('left: 10px; top: 10px; width: 20px; scale: -1 1')
  drawn('x', { scale: '-1 1' })
  await flip('y')
  expect(await tag('x')).toContain('scale: -1 -1')
  drawn('x', { scale: '-1' })
  await flip('x')
  expect(await tag('x')).toContain('scale: 1 -1')
  drawn('x', { scale: '1 -1' })
  await flip('y')
  expect((await on.text()).replace('width: 20px;"', 'width: 20px"')).toBe(was)
})

it('one that is turned leans the other way there, and several change sides', async () => {
  await start()
  on.pick(['x', 'y'])
  drawn('x', { rotate: '30deg' })
  await flip('x')
  expect(await tag('x')).toMatch(/left: 356px;.*scale: -1 1; rotate: -30deg/)
  expect(await tag('y')).toMatch(/right: 330px;.*scale: -1 1/)
})

it('what a transform moves by its own size stays where it is seen, both ways', async () => {
  await start()
  on.pick(['x'])
  drawn('x', { transform: 'matrix(1, 0, 0, 1, -10, 0)' })
  await flip('x')
  expect(await tag('x')).toContain('left: -10px')
  drawn('x', { left: '-10px', scale: '-1 1' })
  await flip('x')
  expect(await tag('x')).toContain('left: 10px')
})
