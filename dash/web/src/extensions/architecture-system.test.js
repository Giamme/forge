// A system as the page and the tools work with it: several repositories of the app, each its own clone, on one map.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Desks } from '../../../internal/extensions/builtin/architecture/ai/desks.js'
import { toolsOf } from '../../../internal/extensions/builtin/architecture/ai/tools.js'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { changesOf, wordsOf } from '../../../internal/extensions/builtin/architecture/map/compare.js'
import { foldersFor, repoOf, SHARED, SystemDesk, systemsOf } from '../../../internal/extensions/builtin/architecture/system.js'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge, tinyRepo } from './git-bridge.js'

const CALLS = (path) => `const payUrl = process.env.PAY_API_URL\nexport const pay = () => fetch(\`\${payUrl}${path}\`)\n`
const SERVER = "import express from 'express'\nconst app = express()\napp.get('/api/payments', (req, res) => res.json({}))\n"

let repos
let at
beforeAll(() => {
  repos = { shop: tinyRepo(), pay: tinyRepo(), other: tinyRepo() }
  at = {}
  at.shop = repos.shop.commit({ 'package.json': '{"name":"tea-shop"}', 'src/calls.js': CALLS('/api/payments') }, 'Shop')
  at.pay = repos.pay.commit({ 'package.json': '{"name":"tea-pay","dependencies":{"express":"4"}}', 'src/server.js': SERVER, 'docs/architecture/map.json': '{"forge_architecture":1,"about":"Takes the money.","parts":{"src":{"title":"Till"}}}' }, 'Pay')
  repos.other.commit({ 'a.js': 'export const a = 1\n' }, 'Other')
  for (const [name, repo] of Object.entries(repos)) repo.git('remote', 'add', 'origin', `git@github.com:Tea/tea-${name}.git`)
  // A branch of the shop asks for what the other has not.
  repos.shop.git('switch', '-q', '-c', 'refund')
  at.refund = repos.shop.commit({ 'src/calls.js': CALLS('/api/refunds') }, 'Refund')
  repos.shop.git('switch', '-q', 'main')
}, 30_000)
afterAll(() => Object.values(repos).forEach((repo) => repo.end()))

const SYSTEM = { forge_system: 1, title: 'Tea', members: [{ id: 'shop', repo: 'github.com/tea/tea-shop' }, { id: 'pay', repo: 'github.com/tea/tea-pay' }, { id: 'gone', repo: 'github.com/tea/tea-gone' }], parts: { 'shop/src': { title: 'Counter' } } }
const projects = [{ id: 'p1', name: 'Shop', root: '/tea/shop' }, { id: 'p2', name: 'Pay', root: '/tea/pay' }, { id: 'p3', name: 'Other', root: '/tea/other' }, { id: 'p4', name: 'Lost', root: '/tea/lost', missing: true }]
let forge
let disks
beforeEach(() => {
  const names = { '/tea/shop': 'shop', '/tea/pay': 'pay', '/tea/other': 'other' }
  disks = {}
  for (const project of projects.filter(({ missing }) => !missing)) {
    const name = names[project.root]
    const files = name === 'shop' ? { 'system.json': JSON.stringify(SYSTEM) } : name === 'pay' ? { 'map.json': JSON.stringify({ forge_architecture: 1, about: 'Takes the money.', parts: { src: { title: 'Till' } } }) } : {}
    disks[project.root] = fakeBridge(files, { base64: true })
    disks[project.root].bridge = { ...disks[project.root].bridge, ...gitBridge(repos[name].folder, manifest), project: { get: async () => project } }
  }
  forge = { ...disks['/tea/shop'].bridge, projects: { list: async () => ({ projects }) }, for: ({ root }) => disks[root].bridge }
})
const deskOf = async (from = projects[0]) => {
  const desk = new SystemDesk(forge, { home: projects[0], from })
  await desk.open()
  return desk
}

describe('the name of a repository', () => {
  it('is its address without who cloned it', () => {
    expect(['git@github.com:Tea/Shop.git', 'https://token@github.com/tea/shop.git', 'ssh://git@github.com:22/tea/shop', 'https://github.com/tea/shop/'].map(repoOf)).toEqual(Array(4).fill('github.com/tea/shop'))
    expect(['/home/ada/shop', '../shop.git', 'C:\\work\\shop'].map(repoOf)).toEqual(['', '', ''])
  })
  it('gives the folder without what all of them begin with', () => {
    expect(foldersFor(['h/t/tea-shop', 'h/t/tea-pay', 'h/t/kettle'])).toEqual(['shop', 'pay', 'kettle'])
    expect(foldersFor(['h/a/api', 'h/b/api'], ['web'])).toEqual(['api', 'api-2'])
    expect(foldersFor(['h/t/tea-shop', 'h/t/tea-tools-pay', 'h/t/tea-tools-mail'])).toEqual(['shop', 'pay', 'mail'])
  })
})

describe('a system', () => {
  it('is found from each of its repositories, and from no other', async () => {
    const found = await Promise.all(projects.slice(0, 3).map((project) => systemsOf(forge, project)))
    expect(found.map((all) => all.map(({ title, own }) => [title, own]))).toEqual([[['Tea', true]], [['Tea', false]], []])
  })
  it('joins those that are here, and knows which is not', async () => {
    const desk = await deskOf()
    expect(desk.members.map(({ id, project }) => [id, project?.name ?? null])).toEqual([['shop', 'Shop'], ['pay', 'Pay'], ['gone', null]])
    const state = await desk.state(SHARED)
    expect(state.wires.calls.map(({ from, to, text }) => [from, to, text])).toEqual([['shop/src/calls.js', 'pay/src/server.js', 'GET /api/payments']])
    expect(await desk.state(SHARED)).toBe(state)
  })
  it('takes the words of each on its own map, and its own before them', async () => {
    const desk = await deskOf()
    const { parts } = desk.bookOf
    expect([parts.pay, parts['pay/src'], parts['shop/src']]).toEqual([{ about: 'Takes the money.' }, { title: 'Till' }, { title: 'Counter' }])
  })
  it('reads the text of a file, and what changed in it, where it is', async () => {
    const desk = await deskOf()
    const state = await desk.state(SHARED)
    expect(await desk.textOf(state, 'pay/src/server.js')).toBe(SERVER)
    expect([...(await desk.texts(state, ['shop/src/calls.js', 'pay/src/server.js'])).keys()].sort()).toEqual(['pay/src/server.js', 'shop/src/calls.js'])
    const both = await desk.between({ of: 'shop', from: SHARED, to: 'refund' })
    expect(await desk.diffOf(both, 'shop/src/calls.js')).toContain('/api/refunds')
    expect(await desk.diffOf(both, 'pay/src/server.js')).toBe('')
  })
  it('tells what a branch of one of them does to the others', async () => {
    const desk = await deskOf()
    const atlas = desk.atlas({ ...(await desk.between({ of: 'shop', from: SHARED, to: 'refund' })), name: 'Tea' })
    const [first] = changesOf(atlas)
    expect(wordsOf(atlas, first.say)).toBe('shop asks pay for what nothing there answers: GET /api/refunds')
    await expect(desk.between({ of: 'gone', from: SHARED, to: 'refund' })).rejects.toThrow('gone is not one of the repositories here: shop, pay.')
  })
  it('shows what is on this computer against what is shared', async () => {
    repos.shop.write({ 'src/calls.js': CALLS('/api/refunds') })
    try {
      const both = await (await deskOf()).between({ from: SHARED, to: 'now' })
      expect([both.now, both.before.gaps.length, both.after.gaps.length, [...both.sizes.keys()]]).toEqual([true, 0, 1, ['shop/src/calls.js']])
    } finally {
      repos.shop.git('checkout', '-q', '--', '.')
    }
  })
  it('has no version of its own', async () => {
    await expect((await deskOf()).resolve('main')).rejects.toThrow('A system is shown as its repositories are shared')
  })
})

describe('the tools', () => {
  let shown
  // use asks a tool as an AI that works in one of the projects does.
  const use = async (name, input = {}, at = 0) => {
    const { bridge } = disks[projects[at].root]
    const call = { ...bridge, by: 'Architect', signal: new AbortController().signal, bus: { send: async (said) => void shown.push(said.data) } }
    return tools[name](input, call)
  }
  let tools
  beforeEach(() => {
    shown = []
    tools = toolsOf(new Desks(null, forge), { picture: null, shown: async (_call, data) => (shown.push(data), true) })
  })
  const systemAt = (root) => JSON.parse(disks[root].text('system.json'))

  it('tell a system: its repositories, what goes between them, and which is not here', async () => {
    const said = await use('system')
    for (const words of ['# Tea', 'shop (github.com/tea/tea-shop): at main', 'gone (github.com/tea/tea-gone): not on this computer', 'shop → pay: 1 call', 'None: all that one asks another for is there.', 'The app also has Other (github.com/tea/tea-other).']) expect(said).toContain(words)
    expect(await use('system', {}, 2)).toContain('This project belongs to no system yet.')
  })
  it('take all repositories with system, and one project without', async () => {
    expect(await use('overview', { system: true })).toContain('This is the system Tea: its repositories as they are shared')
    expect(await use('overview')).not.toContain('pay')
    expect(await use('links', { from: 'shop', to: 'pay', system: true })).toContain('GET /api/payments')
    await expect(use('overview', { system: true }, 2)).rejects.toThrow('This project belongs to no system yet')
  })
  it('follow the code from one repository into the other, and back', async () => {
    const way = await use('follow', { from: 'shop/src/calls.js#pay', system: true })
    expect(way).toContain('pay/src/server.js')
    expect(await use('reach', { of: 'pay/src/server.js', system: true })).toContain('shop/src/calls.js')
  })
  it('say what a branch does to the others, and bring that onto the map', async () => {
    expect(await use('changes', { branch: 'refund', system: true })).toContain('GET /api/refunds')
    await use('show', { branch: 'refund', system: true })
    expect(shown.at(-1).where).toMatchObject({ system: true, compare: { of: 'shop', from: SHARED, to: 'refund' } })
  })
  it('make a system of projects of the app', async () => {
    const said = await use('set_system', { title: 'All', add: [{ repository: 'Shop' }, { repository: 'github.com/tea/tea-pay', branch: 'main' }] }, 2)
    expect(systemAt('/tea/other')).toMatchObject({ forge_system: 1, title: 'All', members: [{ id: 'other' }, { id: 'shop' }, { id: 'pay', ref: 'main' }] })
    expect(said).toContain('shop → pay: 1 call')
    await expect(use('set_system', { add: [{ repository: 'Nobody' }] }, 2)).rejects.toThrow('No project of the app is called Nobody')
  })
  it('change it, with services and without a repository', async () => {
    await use('set_system', { remove: ['gone'], services: { ledger: 'pay' } })
    expect(systemAt('/tea/shop')).toMatchObject({ members: [{ id: 'shop' }, { id: 'pay' }], names: { ledger: 'pay' } })
    await expect(use('set_system', { services: { ledger: 'nobody' } })).rejects.toThrow('The system has no nobody')
  })
  it('write its layers and rules beside it, and only in the project that keeps it', async () => {
    await use('set_rule', { from: 'pay', never: 'shop', system: true })
    expect(systemAt('/tea/shop').rules).toEqual([{ id: 'till-without-counter', from: 'pay', never: 'shop' }].map((rule) => ({ ...rule, id: expect.any(String) })))
    await expect(use('set_rule', { from: 'pay', never: 'shop', system: true }, 1)).rejects.toThrow('What is said of Tea is kept in Shop')
    await expect(use('set_system', { about: 'x' }, 1)).rejects.toThrow('is kept in Shop')
  })
  it('know that the person looks at a system', async () => {
    await disks['/tea/shop'].bridge.store.set({ key: 'picked', scope: 'project', value: { ref: SHARED, system: true, at: '', parts: ['pay'] } })
    expect(await use('selection')).toContain('at the map of the system Tea, as its repositories are shared')
  })
})
