// The kit's watch.js, the script the app puts at the head of an extension's page: what is wrong with a page whose kit does
// not run, in one sentence that names the file. It is a classic script, so it runs here with a window of its own.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const code = readFileSync(resolve('../internal/extensions/kit/watch.js'), 'utf8')
const BASE = 'http://127.0.0.1:8790/ext/notes/KEY/'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
})

function page(files: Record<string, string> = {}) {
  const window = new EventTarget() as EventTarget & { forgeWatch?: (tell: (problem: unknown) => void) => void }
  const posted: Record<string, unknown>[] = []
  const parent = { postMessage: (data: Record<string, unknown>) => posted.push(data) }
  const fetch = (address: string) => Promise.resolve({ ok: address.slice(BASE.length) in files, text: () => Promise.resolve(files[address.slice(BASE.length)]) })
  new Function('window', 'parent', 'location', 'fetch', code)(window, parent, { href: `${BASE}index.html` }, fetch)
  const script = document.createElement('script')
  script.type = 'module'
  script.src = `${BASE}main.js`
  document.body.append(script)
  const fail = (what: Partial<ErrorEvent>) => window.dispatchEvent(Object.assign(new Event('error'), what))
  const lose = () => {
    const event = new Event('error')
    Object.defineProperty(event, 'target', { value: script })
    window.dispatchEvent(event)
  }
  return { window, posted, fail, lose }
}

const settled = () => vi.advanceTimersByTimeAsync(0)

it('says which line keeps a page from starting', () => {
  const { posted, fail } = page()
  fail({ message: "Uncaught SyntaxError: Unexpected token '='", filename: `${BASE}main.js`, lineno: 11, error: new SyntaxError("Unexpected token '='") })
  expect(posted).toEqual([{ forge: 'broken', message: "SyntaxError: Unexpected token '='", where: 'main.js:11', stopped: true }])
})

it('finds the file that a module asks for and that is not there', async () => {
  const { posted, lose } = page({
    'main.js': "import { a } from './lib/a.js'\nimport './b.js'\nconst c = 1",
    'lib/a.js': "export * from '../b.js'\nexport {\n  one,\n  two\n} from './more.js'",
    'b.js': 'export const b = 1',
  })
  lose()
  await settled()
  expect(posted).toEqual([{ forge: 'broken', message: 'lib/more.js, which lib/a.js imports, is not there', where: '', stopped: true }])
})

it('says so of the script itself', async () => {
  const { posted, lose } = page()
  lose()
  await settled()
  expect(posted).toMatchObject([{ message: 'main.js is not there', stopped: true }])
})

it('names the module that imports a package, and what to do', async () => {
  const { posted, fail } = page({ 'main.js': "import './a.js'", 'a.js': "import { html } from 'lit'" })
  fail({ message: 'Uncaught TypeError: Failed to resolve module specifier "lit". Relative references must start with either "/", "./", or "../".', filename: `${BASE}index.html`, lineno: 0, error: new TypeError() })
  await settled()
  expect(posted).toMatchObject([{ message: 'a.js imports "lit", which is no file: put it in the extension\'s folder and import it as ./lit.js', stopped: true }])
})

it('leaves the rest to the kit once that runs, and says where in the page’s own files it was', () => {
  const { window, posted, fail } = page()
  const told = vi.fn()
  window.forgeWatch!(told)
  const error = Object.assign(new Error('no'), { kind: 'permission', stack: `ForgeError: no\n    at call (${BASE}~kit/forge-kit.js:300:5)\n    at async start (${BASE}main.js?v=2:20:9)` })
  fail({ message: 'Uncaught ForgeError: no', filename: `${BASE}~kit/forge-kit.js`, lineno: 300, error })
  window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: error }))
  expect(told.mock.calls).toEqual([
    [{ message: 'ForgeError: no', where: 'main.js:20', stopped: false }],
    [{ message: 'a promise nobody caught: permission: no', where: 'main.js:20', stopped: false }],
  ])
  // Who says no to what a page asks makes no mistake of it.
  window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: Object.assign(new Error('you said no'), { kind: 'cancelled' }) }))
  // A script that waits for its first answers as its page is left.
  fail({ message: 'Uncaught ForgeError: the call was cancelled', filename: `${BASE}main.js`, lineno: 41, error: Object.assign(new Error('the call was cancelled'), { kind: 'cancelled' }) })
  expect(told).toHaveBeenCalledTimes(2)
  expect(posted).toEqual([])
})

it('tells ten errors at most', () => {
  const { posted, fail } = page()
  for (let n = 0; n < 14; n++) fail({ message: `Uncaught Error: ${n}` })
  expect(posted).toHaveLength(10)
})

it('says when a page shows nothing after an error, and when it does after all', async () => {
  const { window, posted, fail } = page()
  window.forgeWatch!(vi.fn())
  // jsdom has no innerText: what is drawn is all it sees here.
  Object.defineProperty(document.body, 'innerText', { value: '', configurable: true })
  fail({ message: 'Uncaught TypeError: x is null', filename: `${BASE}main.js`, lineno: 3, error: new TypeError() })
  await vi.advanceTimersByTimeAsync(800)
  expect(posted).toEqual([{ forge: 'broken', message: 'TypeError: x is null', where: 'main.js:3', empty: true }])
  document.body.append(document.createElement('button'))
  await vi.advanceTimersByTimeAsync(2000)
  expect(posted.slice(1)).toEqual([{ forge: 'broken', empty: false }])
  // A page that shows something is not empty, whatever goes wrong in it.
  const other = page()
  other.window.forgeWatch!(vi.fn())
  other.fail({ message: 'Uncaught TypeError: x is null' })
  await vi.advanceTimersByTimeAsync(2000)
  expect(other.posted).toEqual([])
})
