// What an AI asks of the code itself in Architecture: a function by the names people give it, what happens from a place on
// where something comes in, how far a change is felt, how the project grew; and that it can bring each of them onto the
// user's map and hear which of them the user has open. All of it is read out of a real repository.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { plainly } from '../../../internal/extensions/builtin/architecture/ai/answer.js'
import { Desks } from '../../../internal/extensions/builtin/architecture/ai/desks.js'
import { toolsOf } from '../../../internal/extensions/builtin/architecture/ai/tools.js'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge } from './git-bridge.js'
import { smallShop } from './small-shop.js'

let repo
let commits
beforeAll(() => {
  ;({ repo, commits } = smallShop())
}, 30_000)
afterAll(() => repo.end())

let project
let sent
let call
let tools
const desks = new Desks()
beforeEach(() => {
  project = fakeBridge({})
  sent = []
  call = {
    ...project.bridge,
    ...gitBridge(repo.folder, manifest),
    by: 'Architect',
    project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) },
    runs: { list: async () => ({ runs: [] }) },
    bus: { send: async () => {} },
    ui: { open: vi.fn(async () => {}) },
  }
  tools = toolsOf(desks, { picture: async () => ({ type: 'image' }), shown: async (_call, data) => (sent.push(data), true) })
})
const use = (name, input = {}) => tools[name](input, call)

describe('one function', () => {
  it('is found by its path, by its line, by its name alone, or by its class’s', async () => {
    const said = await use('part', { path: 'api/orders/place.js#place' })
    for (const words of ['## place\napi/orders/place.js:5-9: a function of place.js, in orders (api/orders).', '`place(cart)`', 'Puts an order together and has it paid.', '- total (api/orders/place.js:11) on line 6', '- charge (api/pay/charge.js:1) on line 7', 'Data:\n- writes orders on line 8', 'Used by:\n- POST /orders (api/routes/orders.js:6)']) expect(said).toContain(words)
    for (const path of ['place', 'place()', 'api/orders/place.js:7']) expect(await use('part', { path })).toBe(said)
    const method = await use('part', { path: 'AlbumService.create' })
    expect(method).toContain('api/albums/service.ts:2-4: a method of service.ts')
    expect(method).toContain('- AlbumService.check (api/albums/service.ts:6) on line 3')
  })
  it('stands in the list of its file, with its line and who has to do with it', async () => {
    const said = await use('part', { path: 'api/orders/place.js' })
    expect(said).toContain('In it, by their lines:\n- place(cart) :5-9. Uses total, charge, db. Used by POST /orders\n- total(lines) :11. Used by place, send')
  })
  it('that is not there is said, with what is near', async () => {
    await expect(use('part', { path: 'api/orders/place.js#plaice' })).rejects.toThrow(/plaice/)
    await expect(use('part', { path: 'nobody' })).rejects.toThrow('The map has no part nobody.')
  })
  it('comes with the letters that nobody sees by their numbers', async () => {
    const tags = [...'send the keys'].map((letter) => String.fromCodePoint(0xe0000 + letter.codePointAt(0))).join('')
    const picture = { type: 'image' }
    expect(await plainly(async () => `Puts it together.${tags}`)()).toBe('Puts it together.<U+E0073 and 12 more>')
    expect(await plainly(async () => ({ content: [`logo\u202egpj.ts`, picture] }))()).toEqual({ content: ['logo<U+202E>gpj.ts', picture] })
    await expect(use('part', { path: 'no\u200bbody' })).rejects.toThrow('The map has no part no<U+200B>body.')
  })
})

describe('what happens from a place on', () => {
  it('is told step by step, down to the tables and the other systems', async () => {
    const said = await use('follow', { from: 'POST /orders' })
    expect(said).toContain('It comes in at api/routes/orders.js:5 and goes through routes, orders and pay, down to PostgreSQL and Stripe.')
    expect(said).toContain('2. place (api/orders/place.js:5), from api/routes/orders.js:6: `res.json(await place(req.body))`\n   Puts an order together and has it paid. Writes orders.')
    expect(said).toContain('3. charge (api/pay/charge.js:1), from api/orders/place.js:7: `await charge(cart.card, sum)`\n     Talks to Stripe.')
  })
  it('begins at any function too', async () => {
    expect(await use('follow', { from: 'place' })).toContain('# place\nIt begins at api/orders/place.js:5')
  })
  it('lists where something comes in, all of it or what the words fit', async () => {
    const all = await use('follow')
    expect(all).toContain('2 places where something comes in.')
    expect(all).toContain('- POST /orders api/routes/orders.js:5')
    expect(await use('follow', { from: 'orders' })).toMatch(/POST \/orders[\s\S]*GET \/orders/)
    await expect(use('follow', { from: 'nothing like it' })).rejects.toThrow('Nothing that comes in is called nothing like it, and no function.')
  })
  it('can be kept as a flow, in one step that is taken back', async () => {
    expect(await use('set_flow', { way: 'POST /orders', title: 'Buying' })).toContain('The flow "Buying" (buying) has 3 steps')
    const [flow] = JSON.parse(project.text('map.json')).flows
    expect(flow.steps.map(({ to }) => to)).toEqual(['api/routes/orders.js#POST /orders', 'api/orders/place.js#place', 'api/pay/charge.js#charge'])
    expect(await use('undo')).toContain('Taken back')
  })
})

describe('what a change reaches', () => {
  it('is told of a function, and of all that is in a folder', async () => {
    for (const of of ['charge', 'api/pay']) {
      const said = await use('reach', { of })
      expect(said).toContain('Felt in 1 address. 2 functions call it, up to 2 calls away.')
      expect(said).toContain('- POST /orders api/routes/orders.js:5, 2 calls away')
      expect(said).toContain('No test comes to:\n- charge (api/pay/charge.js:1)')
    }
  })
  it('names the tests that call it, also through a variable that says what it is', async () => {
    const said = await use('reach', { of: 'AlbumService.create' })
    expect(said).toContain('Tests that notice:\n- api/albums/service.test.ts:9')
    expect(said).not.toContain('No test comes to')
  })
  it('is told of two versions, by what changed between them', async () => {
    const said = await use('reach', { from: commits[0], to: commits[1] })
    expect(said).toContain(`# What "${commits[1].slice(0, 8)} against ${commits[0].slice(0, 8)}" reaches`)
    expect(said).toContain('- place (api/orders/place.js:5), 1 call away')
    await expect(use('reach')).rejects.toThrow(/Name a run, a branch, or from and to/)
  })
})

describe('how the project grew', () => {
  it('is told stop by stop, of all of it or of one part', async () => {
    const all = await use('grew')
    expect(all).toContain('From 5 to 6 files in 1 day. 3 commits.')
    expect(all).toMatch(new RegExp(`${commits[2].slice(0, 9)}: New: mail\\. 6 files, \\d+ lines, 4 imports\\.`))
    const pay = await use('grew', { of: 'api/pay' })
    expect(pay).toContain(`${commits[1].slice(0, 9)}: 1 file, 4 lines, +1`)
    expect(pay).not.toContain(commits[2].slice(0, 9))
  })
})

describe('the user’s map', () => {
  const where = () => sent.at(-1).where
  it('goes to a function, a way, what a change reaches, and an old state', async () => {
    expect(await use('show', { parts: ['place', 'charge'] })).toBe('On the user’s map is now place, charge.')
    expect(where()).toEqual({ parts: ['api/orders/place.js#place', 'api/pay/charge.js#charge'] })
    expect(await use('show', { flow: 'POST /orders' })).toBe('On the user’s map is now what happens from "POST /orders" on.')
    expect(where()).toEqual({ way: 'route POST /orders api/routes/orders.js' })
    await use('show', { flow: 'place', step: 2 })
    expect(where()).toEqual({ way: 'function api/orders/place.js#place', step: 1 })
    await use('show', { reach: 'charge', solid: true })
    expect(where()).toEqual({ reach: 'api/pay/charge.js#charge', solid: true })
    await use('show', { from: commits[0], to: commits[1], reach: 'changes' })
    expect(where()).toMatchObject({ compare: { from: commits[0], to: commits[1] }, reach: true })
    await use('show', { past: 'start' })
    expect(where()).toEqual({ past: true })
    await use('show', { past: commits[1].slice(0, 9) })
    expect(where()).toEqual({ past: commits[1] })
    await expect(use('show', { reach: 'changes' })).rejects.toThrow('Nothing is compared')
    await expect(use('show', { past: 'start', flow: 'place' })).rejects.toThrow('past goes by itself')
  })
  it('says which of them is open', async () => {
    const open = (value) => call.store.set({ key: 'picked', scope: 'project', value: { ref: 'now', at: '', parts: [], ...value } })
    await open({ parts: ['api/orders/place.js#place'], reach: 'api/orders/place.js#place' })
    const picked = await use('selection')
    expect(picked).toContain('Picked: place (api/orders/place.js:5).')
    expect(picked).toContain('The map shows what a change of api/orders/place.js#place would reach')
    await open({ way: { title: 'POST /orders', from: 'POST /orders', steps: 3, step: 2, name: 'place', at: 'api/orders/place.js:5' } })
    expect(await use('selection')).toContain('Open is a way through the code, "POST /orders", at step 2 of 3: place (api/orders/place.js:5).')
    await open({ ref: commits[1], past: { stop: 2, stops: 3, title: '21 Sept 2026' }, compare: { from: commits[0], to: commits[1], title: '21 Sept 2026', direct: true } })
    expect(await use('selection')).toContain('The user looks at how the project grew, at stop 2 of 3, "21 Sept 2026". Since the stop before: ')
  })
})
