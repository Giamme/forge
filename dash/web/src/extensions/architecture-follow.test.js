// What is open follows the project: when it is read again while a flow, what a change reaches, or the lines of a file
// show, those are of the files as they are now, and who looks at them stays where they are.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { Code } from '../../../internal/extensions/builtin/architecture/view/code.js'
import { Flows } from '../../../internal/extensions/builtin/architecture/view/flows.js'
import { MapView } from '../../../internal/extensions/builtin/architecture/view/map.js'
import { Studio } from '../../../internal/extensions/builtin/architecture/view/studio.js'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge } from './git-bridge.js'
import { smallShop } from './small-shop.js'

const PLACE = 'api/orders/place.js'
const CHARGE = 'api/pay/charge.js#charge'

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {} }))
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Element.prototype.scrollIntoView = () => {}
  HTMLCanvasElement.prototype.getContext = () => ({ measureText: (text) => ({ width: text.length * 6 }), clearRect() {}, fillRect() {}, getImageData: () => ({ data: [40, 50, 60, 255] }) })
})
afterAll(() => vi.unstubAllGlobals())

let repo
let commits
let studio
let code
let flows
beforeEach(async () => {
  ;({ repo, commits } = smallShop())
  const { bridge } = fakeBridge()
  studio = new Studio({ ...bridge, ...gitBridge(repo.folder, manifest), project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) }, ui: { ...bridge.ui, toast: vi.fn(async () => {}) } }, { paint: () => {} })
  const el = document.createElement('div')
  Object.defineProperties(el, { clientWidth: { value: 900 }, clientHeight: { value: 600 } })
  studio.map = new MapView(el, { look: () => studio.look() })
  studio.map.now = () => {} // nothing is painted here
  code = new Code(studio, document.createElement('div'))
  flows = new Flows(studio, document.createElement('div'))
  // What the page adds to it (main.js).
  Object.assign(studio, { note: vi.fn(), go: vi.fn(), sight: vi.fn(), peek: (spot) => code.open(spot), along: () => code.along() })
  await studio.open({ id: 'p1', name: 'shop' })
}, 30_000)
afterEach(() => {
  expect(studio.forge.ui.toast).not.toHaveBeenCalled()
  studio.clear()
  repo.end()
})
// written puts files into the project and has it read again.
const written = async (files) => {
  repo.commit(files, 'More')
  await studio.refresh()
}
const names = () => studio.openFlow?.steps.map(({ name }) => name)
const read = (file) => `${repo.git('show', `HEAD:${file}`)}\n`
const words = (text) => (file) => ({ [file]: text(read(file)) })
const CHECKS = "import { check } from './check.js'\n"
// check joins the way of an order, before it is paid.
const checked = () => ({ ...words((text) => `${CHECKS}${text}`.replace('  const sum', '  check(cart)\n  const sum'))(PLACE), 'api/orders/check.js': "import { db } from '../db/pool.js'\n\nexport const check = (cart) => db.query('SELECT id FROM products WHERE id = ANY($1)', [cart.lines])\n" })
const free = () => words((text) => text.replace(/^.*charge.*\n/gm, ''))(PLACE)
const door = (text) => studio.doorFor(text)

describe('an open flow', () => {
  it('has the steps of now, and one stays at the step one is at', async () => {
    await studio.trail(await door('POST /orders'), 2)
    expect([names(), studio.openStep.name]).toEqual([['POST /orders', 'place', 'charge'], 'charge'])
    const [arrive, span] = [vi.spyOn(studio.map, 'arrive'), vi.spyOn(studio.map, 'span')]
    await written(checked())
    // Until it is worked out the one before stays.
    expect(studio.openFlow).toBeTruthy()
    await vi.waitFor(() => expect(names()).toEqual(['POST /orders', 'place', 'check', 'charge']))
    expect([studio.openStep.name, studio.step.step]).toEqual(['charge', 3])
    expect([arrive.mock.calls.length, span.mock.calls.length]).toEqual([0, 0])
    flows.draw()
    expect(flows.el.querySelectorAll('.steps .step').length).toBe(4)
  })
  it('is lit on the map as it goes now', async () => {
    await studio.trail(await door('POST /orders'))
    expect(studio.spot.parts.has('api/pay/charge.js')).toBe(true)
    await written(checked())
    await vi.waitFor(() => expect(studio.spot.parts.has('api/orders/check.js')).toBe(true))
    expect(studio.look().flow).toEqual({ flow: studio.openFlow, step: null })
  })
  it('goes on at the last step there is where the one it was at is gone', async () => {
    await studio.trail(await door('POST /orders'), 2)
    await written(free())
    await vi.waitFor(() => expect([names(), studio.step.step]).toEqual([['POST /orders', 'place'], 1]))
  })
  it('ends with a word where nothing comes in there any more, and goes on where that is answered in another file', async () => {
    await studio.trail(await door('POST /orders'))
    const route = 'api/routes/orders.js'
    const text = read(route)
    await written({ [route]: null, 'api/routes/order.js': text })
    await vi.waitFor(() => expect(studio.openFlow.door.path).toBe('api/routes/order.js'))
    expect([names(), studio.note.mock.calls]).toEqual([['POST /orders', 'place', 'charge'], []])
    await written({ 'api/routes/order.js': text.replace("orders.post('/orders'", "orders.post('/buy'") })
    await vi.waitFor(() => expect(studio.note).toHaveBeenCalledWith('POST /orders is no longer in the project', 'info'))
    expect([studio.step, studio.openFlow, studio.view.tab]).toEqual([null, null, 'flows'])
  })
  it('stays closed when it was left while the project was read', async () => {
    await studio.trail(await door('POST /orders'))
    const reading = written(checked())
    studio.leaveFlow()
    await reading
    await new Promise((next) => setTimeout(next, 60))
    expect(studio.openFlow).toBeNull()
    await studio.trail(await door('POST /orders'))
    expect(names()).toEqual(['POST /orders', 'place', 'check', 'charge'])
  })
})

describe('what a change reaches', () => {
  const reached = () => vi.waitFor(() => expect(studio.radius?.done).toBe(true))
  // aimed asks it of the function that charges.
  const aimed = async () => {
    await studio.into('api/pay/charge.js', { id: 'charge' })
    studio.reach(CHARGE)
    await reached()
  }
  it('is asked again of the files as they are now, also of a function', async () => {
    await aimed()
    expect(studio.radius.far.has('api/mail/send.js')).toBe(false)
    const before = studio.radius
    await written(words((text) => `import { charge } from '../pay/charge.js'\n${text}\nexport const dun = (cart) => charge(cart.card, 1)\n`)('api/mail/send.js'))
    await vi.waitFor(() => expect(studio.radius?.done && studio.radius !== before).toBe(true))
    expect([studio.aimed, studio.radius.far.has('api/mail/send.js')]).toEqual([CHARGE, true])
    await written(words((text) => text.replace('charge(', 'debit('))('api/pay/charge.js'))
    expect([studio.aimed, studio.radius]).toEqual([null, null])
  })
  it('keeps the way down to it open, and shows all of it again after that', async () => {
    await aimed()
    await studio.openFelt(studio.radius, studio.radius.doors[0].id)
    expect(names()).toEqual(['POST /orders', 'place', 'charge'])
    const old = studio.openFlow
    await written(words((text) => text.replace('orders.post(', 'const pay = (cart) => place(cart)\n\norders.post(').replace('await place(', 'await pay('))('api/routes/orders.js'))
    await vi.waitFor(() => expect(studio.openFlow).not.toBe(old))
    expect([names(), studio.note.mock.calls]).toEqual([['POST /orders', 'pay', 'place', 'charge'], []])
    studio.leaveFlow()
    expect(studio.aimed).toBe(CHARGE)
    await reached()
    await studio.openFelt(studio.radius, studio.radius.doors[0].id)
    await written(free())
    await vi.waitFor(() => expect(studio.note).toHaveBeenCalledWith('POST /orders no longer leads to what changed', 'info'))
    expect([studio.step, studio.aimed]).toEqual([null, CHARGE])
    await reached()
    expect(studio.radius.doors).toEqual([])
  })
  it('of a comparison goes on with it', async () => {
    await studio.compareWith({ from: commits[0], to: 'main', title: 'What came' })
    await vi.waitFor(() => expect(studio.felt).toBeTruthy())
    await studio.openFelt(studio.felt, studio.felt.doors[0].id)
    const old = studio.openFlow
    expect([old.felt, names()]).toEqual([true, ['POST /orders', 'place', 'charge']])
    await written(checked())
    // Both it and what it calls are what changed now.
    await vi.waitFor(() => expect(studio.openFlow).not.toBe(old))
    expect(names()).toEqual(['POST /orders', 'place'])
  })
})

describe('the list of the flows', () => {
  const rows = () => {
    flows.draw()
    return [...flows.el.querySelectorAll('.ways .row b')].map((one) => one.textContent)
  }
  it('has those of before until the ones of now are there, and each opens as it is now', async () => {
    studio.set({ tab: 'flows' })
    rows()
    await vi.waitFor(() => expect(rows()).toEqual(['POST /orders']))
    await written(checked())
    expect(rows()).toEqual(['POST /orders'])
    expect([studio.found.busy, flows.el.querySelector('.looking')]).toEqual([true, null])
    flows.el.querySelector('.ways .row').click()
    await vi.waitFor(() => expect(names()).toEqual(['POST /orders', 'place', 'check', 'charge']))
    studio.leaveFlow()
    const [old] = studio.ways.shown.length ? studio.ways.shown : studio.older.shown
    await written({ 'api/routes/orders.js': 'export const orders = []\n', 'api/routes/bills.js': "import { place } from '../orders/place.js'\nimport { Router } from 'express'\n\nconst bills = Router()\nbills.post('/bills', (req) => place(req.body))\n" })
    await vi.waitFor(() => expect(rows()).toEqual(['POST /bills']))
    await studio.openFound(old)
    expect([studio.note.mock.calls, studio.openFlow]).toEqual([[['POST /orders is no longer in the project', 'info']], null])
  })
})

describe('the code beside the map', () => {
  const shown = async (text) => {
    await vi.waitFor(() => {
      code.draw()
      expect(code.at.text ?? code.at.same).toContain(text)
    })
    return code.at
  }
  const here = () => code.el.querySelector('[data-here]')?.textContent.trim()
  it('is that of now, with the line one came for', async () => {
    await code.open({ path: PLACE, line: 7 })
    await shown('total(cart.lines)')
    expect(here()).toBe('7  await charge(cart.card, sum)')
    await written(checked())
    expect(await shown('check(cart)')).toMatchObject({ line: 9, view: 'after' })
    expect(here()).toBe('9  await charge(cart.card, sum)')
    // Of a line that is gone the place stays.
    await written(free())
    expect(await shown('check(cart)')).toMatchObject({ line: 9 })
  })
  it('of a comparison is what changed until now, and the file where nothing in it did any more', async () => {
    const before = read(PLACE)
    await studio.compareWith({ from: commits[2], to: 'main', title: 'What comes' })
    await written(words((text) => text.replace('// Puts', '// Now puts'))(PLACE))
    await code.open({ path: PLACE })
    expect(await shown('+// Now puts')).toMatchObject({ view: 'diff' })
    await written(words((text) => text.replace('// Now puts', '// It puts'))(PLACE))
    expect(await shown('+// It puts')).toMatchObject({ view: 'diff', changed: true })
    await written({ [PLACE]: before })
    await vi.waitFor(() => {
      code.draw()
      expect(code.at).toMatchObject({ view: 'after', changed: false, text: before })
    })
  })
  it('goes along with a flow, from function to function or from one line that leads on to the next', async () => {
    const press = (words) => {
      flows.draw()
      ;[...flows.el.querySelectorAll('.more-of button')].find((one) => one.textContent.includes(words)).click()
    }
    const at = async (line) => {
      await vi.waitFor(() => {
        code.draw()
        expect(here()).toBe(line)
      })
      return code.at.path
    }
    await studio.trail(await door('POST /orders'), 0)
    expect(code.at).toBeNull() // nothing opens by itself
    await studio.pickStep(studio.openFlow.id, 1)
    press('Read it')
    expect(await at('5export async function place(cart) {')).toBe(PLACE)
    // The lines of the step before stay until those of the next are there.
    const seen = []
    const { draw } = code
    code.draw = () => (draw.call(code), seen.push(code.at?.text === null))
    studio.pickStep(studio.openFlow.id, 2)
    code.draw()
    expect(await at('1export async function charge(card, sum) {')).toBe('api/pay/charge.js')
    expect(seen).not.toContain(true)
    code.draw = draw
    // All of the flow, or the end of it, leaves what one reads.
    await studio.pickStep(studio.openFlow.id, -1)
    expect(await at('1export async function charge(card, sum) {')).toBe('api/pay/charge.js')
    await studio.pickStep(studio.openFlow.id, 2)
    press('await charge(')
    expect(await at('7  await charge(cart.card, sum)')).toBe(PLACE)
    await studio.pickStep(studio.openFlow.id, 1)
    expect(await at('6  res.json(await place(req.body))')).toBe('api/routes/orders.js')
    // What one opens or closes meanwhile goes before it.
    studio.pickStep(studio.openFlow.id, 2)
    code.close()
    await new Promise((next) => setTimeout(next, 60))
    expect(code.at).toBeNull()
  })
  it('goes along with a written flow too, where a step names its code', async () => {
    await studio.say('Write a flow', [[['flows', 'f'], { id: 'f', title: 'An order', steps: [{ to: 'api/routes/orders.js', where: 'api/routes/orders.js:7' }, { from: 'api/routes/orders.js', to: 'api/orders' }, { from: 'api/orders', to: CHARGE }] }]])
    await studio.pickStep('f', 0)
    await code.open({ path: 'api/mail/send.js' })
    await studio.pickStep('f', 0)
    await vi.waitFor(() => expect(code.at).toMatchObject({ path: 'api/routes/orders.js', line: 7, text: expect.any(String) }))
    // A folder has no code.
    await studio.pickStep('f', 1)
    expect(code.next).toBeNull()
    await studio.pickStep('f', 2)
    await vi.waitFor(() => expect(code.at).toMatchObject({ path: 'api/pay/charge.js', line: 1, text: expect.any(String) }))
  })
  it('goes by what one asks for while it is read again', async () => {
    await studio.compareWith({ from: commits[0], to: 'main', title: 'What came' })
    await code.open({ path: 'api/pay/charge.js' })
    await shown('+  if (!card)')
    await written(words((text) => text.replace('No card', 'No card at all'))('api/pay/charge.js'))
    code.draw()
    await code.set('before')
    await new Promise((next) => setTimeout(next, 60))
    expect(code.at).toMatchObject({ view: 'before', text: expect.not.stringContaining('No card') })
  })
})
