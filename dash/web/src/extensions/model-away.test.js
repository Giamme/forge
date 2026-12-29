// Model's page, from its own main.js, while the project's folder is away and once it is back.
import { expect, it, vi } from 'vitest'
import { AWAY, openPage, SHOP } from './folder-away.js'
import { project, worker } from './model-kit.js'
import { until } from './page-app.js'

const kit = vi.hoisted(() => ({ forge: null }))
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({ get forge() { return kit.forge } }))

it('begins once the folder is back, and then goes on through its next absence', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {}) // three.js, where there is no WebGL
  const lab = project({ 'models/cup/scene.json': '{"forge_model": 1, "objects": [{"name": "Body", "shape": "box"}]}\n' })
  const { now } = await openPage({ kit, id: 'model', page: '../extensions/model/index.html', load: () => import('../../../extensions/model/main.js'), lab, project: AWAY, more: { worker } })
  const { studio } = window.model
  expect(studio.loaded).toBe(false)
  await now(SHOP)
  await until(() => expect(studio.library?.models.map(({ path }) => path)).toEqual(['models/cup']))
  const { library } = studio
  await now(AWAY)
  await now(SHOP)
  expect(studio.library).toBe(library)
})
