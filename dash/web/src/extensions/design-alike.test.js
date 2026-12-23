// What is built alike on a page, and how it becomes copies of one component.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { alike } from '../../../internal/extensions/builtin/design/doc/alike.js'
import { makeComponent } from '../../../internal/extensions/builtin/design/doc/making.js'
import { command } from '../../../internal/extensions/builtin/design/view/commands.js'
import { value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { studioOf } from './drawn-frame.js'

const row = (id, name, more = '', icon = 'M1 1') => `<li class="order${more}" id="${id}"><a href="#"${more ? ' aria-current="true"' : ''}><svg><path d="${icon}" /></svg><b class="name">${name}</b><span class="state${more}">New</span></a></li>`
const HOME = [
  `<ul id="orders">${row('r1', 'Ada')}${row('r2', 'Ben', ' late', 'M2 2')}${row('r3', 'Cleo')}<li class="order" id="d"><b class="name">Dana</b></li></ul><ul><li class="tea" id="e"><a href="#"><svg></svg><b class="name">Tea</b><span class="state">New</span></a></li></ul><button class="key" id="k">Go</button><button class="key quiet" id="q">Stay</button><button class="key" id="l">Leave</button>`,
  '      .order a { display: grid; }\n      .order .state { color: green; }\n      .order.late .state { color: red; }\n',
]
let on
beforeEach(async () => (on = await studioOf({ home: HOME })))
afterEach(() => document.body.replaceChildren())
const page = () => on.board.page('frames/home.html')
const like = (id) => alike(page(), page().node(on.key(id))).map((node) => value(node, 'id'))

it('is what holds the same, whatever it says and whatever class one has more', () => {
  expect(like('r1')).toEqual(['r2', 'r3'])
  expect(like('r2')).toEqual(['r1', 'r3'])
  expect(like('d')).toEqual([])
  expect(like('e')).toEqual([])
  expect(like('k')).toEqual(['l'])
})

it('is told by what it stands in, where it wears no class itself', async () => {
  const items = (more) => ['One', 'Two'].map((name, i) => `<li${more ? ' class="item"' : ''}><a href="#"><b id="${more}${i}">${name}</b> to read</a></li>`).join('')
  on = await studioOf({ home: [`<p>At <b id="t">16:00</b></p><ul>${items('a')}</ul><ul id="u">${items('')}</ul><nav>${items('').replaceAll('id="', 'id="n')}</nav>`, ''] })
  expect(like('a0')).toEqual(['a1'])
  expect(like('0')).toEqual(['1'])
  expect(like('n1')).toEqual(['n0'])
  expect(like('t')).toEqual([])
})

it('becomes copies that keep their words, classes, icons and states, and look as they did', async () => {
  const view = on.studio.canvas.viewOf('home')
  const draft = on.board.draft()
  const others = alike(view.page, view.page.node(on.key('r1'))).map((node) => node.key)
  expect(makeComponent(draft, view, on.key('r1'), 'Order', others)).toBe('order')
  await on.board.commit(draft, { title: 'Make a component', by: 'You' }).saved
  const text = await on.text('home')
  expect(text.match(/data-component="order"/g)).toHaveLength(3)
  // Something else wears these classes, so theirs have other names.
  expect(text).toMatch(/<li [^>]*class="order-2 late"[^>]*><a href="#" aria-current="true"><svg><path d="M2 2" \/><\/svg><b class="name">Ben<\/b><span class="order-state late">New<\/span><\/a><\/li>/)
  // What all of them wear went to the component; what only one does stayed on the page, and still finds it.
  expect(text).toMatch(/\.order-2\.late \.order-state \{\s*color: red;?\s*\}/)
  expect(text).not.toContain('.order.late')
  expect(on.project.text('shop/components.css')).toMatch(/\.order-2 \.order-state \{\s*color: green;?\s*\}/)
})

it('is picked by one key, and made one component by another: the plainest is what the others follow', async () => {
  const { studio } = on
  const picked = () => studio.items.map(({ node }) => value(node, 'id'))
  on.pick(['r2'])
  expect(command('alike').when(studio)).toBe(true)
  command('alike').run(studio)
  expect(picked().sort()).toEqual(['r1', 'r2', 'r3'])
  expect(command('alike').when(studio)).toBe(false)
  studio.bridge.ui.prompt = vi.fn(async () => ({ value: 'Order' }))
  expect(command('component').when(studio)).toBe(true)
  await command('component').run(studio)
  expect(studio.bridge.ui.prompt).toHaveBeenCalledWith(expect.objectContaining({ title: 'Make these 3 one component' }))
  expect((await on.text('home')).match(/data-component="order"/g)).toHaveLength(3)
  expect(on.project.text('shop/components/order.html')).toContain('>Ada<')
  expect(studio.board.steps.list).toHaveLength(1)
})

it('is told of when only one becomes a component, and things that differ do not become one', async () => {
  const { studio } = on
  studio.bridge.ui.prompt = vi.fn(async () => ({ value: null }))
  on.pick(['r1'])
  await command('component').run(studio)
  expect(studio.bridge.ui.prompt.mock.calls[0][0].text).toContain('2 more on this page are built like it: pick them too, with Ctrl Alt A')
  on.pick(['r1', 'd'])
  expect(command('component').when(studio)).toBe(false)
  on.pick(['d'])
  expect(command('alike').when(studio)).toBe(false)
})

it('stand where they stood, each by its own words', async () => {
  const box = (id, left, more = '') => `<div id="${id}" class="tile" style="position: absolute; left: ${left}px; top: 20px; background: teal${more}"><b>${id}</b></div>`
  on = await studioOf({ home: [`<main>${box('one', 20)}${box('two', 220)}${box('three', 420, '; opacity: 0.5')}</main>`, ''] })
  const view = on.studio.canvas.viewOf('home')
  await on.board.change('Make', 'person', (draft) => makeComponent(draft, view, on.key('one'), 'Tile', [on.key('two'), on.key('three')]))
  const said = await on.text()
  expect(said.match(/<div[^>]*data-component="tile"[^>]*>/g).map((tag) => /style="([^"]*)"/.exec(tag)[1])).toEqual(['position: absolute; left: 20px; top: 20px', 'position: absolute; left: 220px; top: 20px', 'position: absolute; left: 420px; top: 20px; opacity: 0.5'])
  expect(on.board.text('components.css')).toMatch(/\.tile \{\s*background: teal;\s*\}/)
})
