// SVG Studio's page, from its own main.js, while the project's folder is away and once it is back.
import { expect, it, vi } from 'vitest'
import { fakeBridge } from './fake-bridge.js'
import { AWAY, openPage, SHOP } from './folder-away.js'
import { until } from './page-app.js'

const kit = vi.hoisted(() => ({ forge: null }))
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({ get forge() { return kit.forge } }))

it('begins once the folder is back, where the person was, and then goes on through its next absence', async () => {
  const lab = fakeBridge({ 'art/leaf.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M5 12h12v5H5z"/></svg>\n' })
  const { now } = await openPage({
    kit,
    id: 'svg',
    load: () => import('../../../internal/extensions/builtin/svg/main.js'),
    lab,
    project: AWAY,
    state: { at: { shop: { open: 'art/leaf.svg', picked: [], view: { middle: { x: 12, y: 12 }, zoom: 1 } } } },
  })
  const { studio } = window
  expect([studio.loaded, studio.place]).toEqual([false, 'gallery'])
  await now(SHOP)
  await until(() => expect([studio.loaded, studio.place, studio.doc?.path]).toEqual([true, 'edit', 'art/leaf.svg']))
  const { doc } = studio
  await now(AWAY)
  await now(SHOP)
  expect(studio.doc).toBe(doc)
})
