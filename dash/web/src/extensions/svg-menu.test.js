// What the menus of SVG Studio offer that other extensions of the app do.
import { expect, it } from 'vitest'
import { drawingsMenu, findDesign, pictureMenu } from '../../../internal/extensions/builtin/svg/view/menu.js'
import { fakeBridge } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24z"/></svg>'

it('a drawing or a picture goes on a board, while the app has an extension for them', async () => {
  const { bridge } = fakeBridge({ 'a.svg': ICON, 'b.svg': ICON, 'cup.png': 'x' })
  const opened = []
  let openers = [{ id: 'design', title: 'Design', icon: 'pen-tool' }]
  bridge.ui.openers = async (asked) => (expect(asked).toEqual({ extension: 'design', panel: 'design' }), { openers })
  bridge.ui.open = async (what) => void opened.push(what)
  const studio = studioOn(bridge)
  await studio.start({ id: 'p', name: 'Shop', root: '/' })
  const { library } = studio
  const titles = (menu) => menu.filter(Boolean).map(({ title }) => title)
  const menu = (entries) => drawingsMenu(studio, entries, { rename: () => {}, ask: () => {} })
  expect(titles(menu(library.entries)).join()).not.toContain('board')
  await findDesign(studio)
  await menu([library.entries[0]]).find((one) => one?.title === 'Put it on a board in Design').run()
  await menu(library.entries).find((one) => one?.title === 'Put them on a board in Design').run()
  await pictureMenu(studio, { path: 'cup.png' }, { trace: () => {} }).find((one) => one?.title === 'Put it on a board in Design').run()
  expect(opened.map(({ context, ...where }) => [where, context.put])).toEqual([['a.svg'], ['a.svg', 'b.svg'], ['cup.png']].map((put) => [{ extension: 'design', panel: 'design' }, put]))
  openers = []
  await findDesign(studio)
  expect(titles(menu(library.entries)).join()).not.toContain('board')
})
