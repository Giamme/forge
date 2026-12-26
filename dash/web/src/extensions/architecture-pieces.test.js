// Architecture in the app's own pages: on a run, what its work so far does to the architecture, on a real repository.
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge, tinyRepo } from './git-bridge.js'

let bridge
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({
  get forge() {
    return bridge
  },
}))
vi.mock('../../../internal/extensions/builtin/architecture/view/picture.js', () => ({ still: () => {} })) // nothing is painted here

let repo
beforeAll(() => {
  repo = tinyRepo()
  repo.commit({ 'web/page.js': "import { price } from '../core/price.js'\nexport const page = () => price()\n", 'core/price.js': 'export const price = () => 1\n' }, 'First')
  repo.git('branch', 'forge/r1-integration')
}, 30_000)
afterAll(() => repo.end())
afterEach(() => vi.unstubAllGlobals())

const until = (does) => vi.waitFor(does, { timeout: 5000, interval: 10 })
const words = () => document.getElementById('app').textContent.replace(/\s+/g, ' ').trim()

it('goes on with what a run at work brings together', async () => {
  const heard = new Map()
  const { asked, act } = gitBridge(repo.folder, manifest)
  bridge = {
    ...fakeBridge({}, { base64: true }).bridge,
    act,
    hello: Promise.resolve({ piece: { slot: 'run.sections', kind: 'section' }, context: { run: 'k1', status: 'running', branch: 'forge/r1-integration' }, theme: {}, settings: {} }),
    on: (event, then) => heard.set(event, then),
    panel: { actions: vi.fn() },
    project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) },
    runs: { get: async () => ({ run: { key: 'k1', run_id: 'r1', goal: 'Say hi', base: 'main', tasks: [] } }), follow: vi.fn(async () => {}) },
    ui: { toast: vi.fn(async () => {}), open: vi.fn(async () => {}) },
  }
  bridge.for = () => bridge
  bridge.files.watch = async () => {}
  document.body.innerHTML = '<div id="app"></div>'
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
  })
  await import('../../../internal/extensions/builtin/architecture/view/pieces.js')
  expect(words()).toBe('Nothing is committed for this run yet.')
  expect(bridge.runs.follow).toHaveBeenCalledWith({ run: 'k1' })
  // The core asks the page now: a circle, which the first look could not know of.
  repo.git('switch', '-q', 'forge/r1-integration')
  repo.commit({ 'core/price.js': "import { page } from '../web/page.js'\nexport const price = () => (page ? 1 : 0)\n" }, 'Circle')
  repo.git('switch', '-q', 'main')
  heard.get('runs.changed')({ run: 'k1' })
  await until(() => expect(words()).toMatch(/core/))
  expect(words()).toMatch(/web/)
  // What else is told of the run while nothing new is committed has nothing read again.
  const reads = asked.filter((name) => name !== 'refs').length
  const shown = document.querySelector('ul')
  heard.get('runs.changed')({ run: 'k1' })
  await new Promise((done) => setTimeout(done, 450))
  expect(asked.filter((name) => name !== 'refs')).toHaveLength(reads)
  expect(document.querySelector('ul')).toBe(shown)
})
