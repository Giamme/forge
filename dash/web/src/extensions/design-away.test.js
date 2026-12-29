// Design's page, from its own main.js, while the project's folder is away and once it is back.
import { expect, it, vi } from 'vitest'
import { newBoard } from '../../../internal/extensions/builtin/design/doc/begin.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'
import { AWAY, openPage, SHOP } from './folder-away.js'
import { until } from './page-app.js'

const kit = vi.hoisted(() => ({ forge: null }))
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({ get forge() { return kit.forge } }))
Object.defineProperties(HTMLElement.prototype, { clientWidth: { get: () => 900 }, clientHeight: { get: () => 700 } })

it('begins once the folder is back, on the board that was open, and then goes on through its next absence', async () => {
  serveFiles()
  const lab = fakeBridge()
  for (const title of ['Tea', 'Coffee']) await newBoard(lab.bridge, { title, about: '', frame: { title: 'Home', width: 390, height: 844 } })
  const { now } = await openPage({
    kit,
    id: 'design',
    load: () => import('../../../internal/extensions/builtin/design/main.js'),
    lab,
    project: AWAY,
    state: { boards: { shop: 'tea' } },
  })
  const { studio } = window
  expect(studio.boards).toBeNull()
  document.documentElement.dispatchEvent(new Event('pointerleave')) // of somebody who goes to put the folder back
  await now(SHOP)
  await until(() => expect(studio.board?.name).toBe('tea'))
  const { board } = studio
  await now(AWAY)
  await now(SHOP)
  expect(studio.board).toBe(board)
})
