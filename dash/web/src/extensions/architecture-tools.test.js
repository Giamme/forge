// The tools an AI has in Architecture: what they read out of a real repository, what they write on its map, and what
// they answer when they are asked for something that is not there. What a picture shows is tried in a browser
// (e2e/extensions.mjs): jsdom has no canvas.
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Desks } from '../../../internal/extensions/builtin/architecture/ai/desks.js'
import { toolsOf } from '../../../internal/extensions/builtin/architecture/ai/tools.js'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge, tinyRepo } from './git-bridge.js'

const SHOP = {
  'package.json': '{ "name": "shop", "dependencies": { "pg": "8" } }',
  'README.md': '# Shop\n\nA shop that sells things to people.\n',
  'web/pages/cart.js': "import { price } from '../../core/price.js'\nimport '../parts/card.js'\nfetch('/orders')\n",
  'web/parts/card.js': 'export const card = 1\n',
  'core/price.js': "import { read } from '../store/read.js'\nexport const price = 1\n",
  'core/tax.js': 'export const tax = 1\n',
  'store/read.js': "import 'pg'\nexport const read = 1\n",
  'store/orders.js': "router.get('/orders', list)\n",
}
const MAP = {
  forge_architecture: 1,
  layers: [{ id: 'pages', title: 'Pages' }, { id: 'rules', title: 'Rules' }, { id: 'data', title: 'Data' }],
  parts: { web: { layer: 'pages', title: 'Website' }, core: { layer: 'rules' }, store: { layer: 'data' } },
  flows: [{ id: 'buy', title: 'Buying', steps: [{ to: 'web/pages', says: 'Someone opens the cart' }, { from: 'web/pages', to: 'core/price.js', says: 'It asks for the price' }] }],
}

// Every icon of Lucide, which a page reads when it needs one the kit has not.
vi.stubGlobal('fetch', async () => new Response(readFileSync('../internal/extensions/kit/lucide.json')))

let repo
let commits
// One repository serves all tests, so what git said once is not asked again until something is written there.
const heard = new Map()
const heardOnce = ({ act }) => async (name, fields) => {
  const asked = JSON.stringify([name, fields])
  if (!heard.has(asked)) heard.set(asked, await act(name, fields))
  return heard.get(asked)
}
beforeAll(() => {
  repo = tinyRepo()
  const first = repo.commit(SHOP, 'First')
  repo.git('switch', '-q', '-c', 'forge/r1-integration')
  repo.git('switch', '-q', '-c', 'forge/r1/tax')
  repo.commit({ 'store/read.js': "import 'pg'\nimport { tax } from '../core/tax.js'\nexport const read = 1\n" }, 'Read the tax')
  repo.git('switch', '-q', 'forge/r1-integration')
  repo.git('merge', '-q', '--no-ff', '-m', 'forge: merge tax', 'forge/r1/tax')
  const last = repo.commit({ 'mail/send.js': "import { price } from '../core/price.js'\n" }, 'Send mails')
  repo.git('switch', '-q', 'main')
  commits = { first, last }
}, 30_000)
afterAll(() => repo.end())

let project
let sent
let call
let tools
let open // what the open page answers: whether it shows what it was sent
const RUN = { key: 'k1', run_id: 'r1', repo: '/shop/services/api', repo_root: '/shop', goal: 'Read the tax', status: 'done' }
beforeEach(() => {
  project = fakeBridge({ 'map.json': `${JSON.stringify(MAP, null, 2)}\n` })
  sent = []
  open = false
  call = {
    ...project.bridge,
    act: heardOnce(gitBridge(repo.folder, manifest)),
    by: 'Architect',
    project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) },
    runs: { list: async () => ({ runs: [RUN, { key: 'k2', run_id: 'r2', repo: '/other', goal: 'Else' }] }), get: async ({ run }) => ({ run: { ...RUN, run_id: run === 'k1' ? 'r1' : 'r2', integration: { base: commits.first } } }) },
    bus: { send: async (message) => void sent.push(message) },
    ui: { open: vi.fn(async () => {}) },
  }
  tools = toolsOf(new Desks(), { picture: async () => ({ type: 'image' }), shown: async (_call, data) => (sent.push({ topic: 'shown', data }), open) })
})
const use = (name, input = {}) => tools[name](input, call)
const map = () => JSON.parse(project.text('map.json'))
const steps = async () => (await call.store.get({ key: 'steps', scope: 'project' })).value.list.map((step) => `${step.by}: ${step.title}`)

describe('the manifest', () => {
  it('has a tool for each handler, and says which of them write', () => {
    expect(Object.keys(manifest.tools).sort()).toEqual(Object.keys(tools).sort())
    const writing = Object.keys(manifest.tools).filter((name) => manifest.tools[name].changes === 'document')
    expect(writing.sort()).toEqual(['accept', 'add_link', 'describe', 'explain', 'link_spec', 'set_flow', 'set_layers', 'set_rule', 'set_scan', 'set_system', 'undo'])
  })
})

describe('reading', () => {
  it('tells the whole project', async () => {
    const said = await use('overview')
    for (const words of ['A shop that sells things to people.', 'Website (web)', '1. Pages', 'Buying', 'PostgreSQL', 'as it stands on the disk, on main']) expect(said).toContain(words)
    expect(await use('overview', { path: 'store', ref: commits.first.slice(0, 10) })).toContain(`at ${commits.first.slice(0, 10)}.`)
  })
  it('tells one part, by its path or its name', async () => {
    const said = await use('part', { path: 'website' })
    expect(said).toContain('## Website')
    expect(said).toContain('web/pages/cart.js:1 price')
    expect(await use('part', { path: './core/price.js' })).toContain('- price :2')
    expect(await use('part', { path: './core/price.js:2' })).toContain('## price')
    expect(await use('part', { path: 'PostgreSQL' })).toContain('Outside the project: database.')
  })
  it('tells how two are joined, or by which way one comes to the other', async () => {
    expect(await use('links', { from: 'web', to: 'store' })).toContain('web/pages/cart.js:3')
    expect(await use('links', { from: 'web/parts', to: 'store' })).toMatch(/not|no /i)
    await expect(use('links', { from: 'web', to: 'web/pages' })).rejects.toThrow(/is inside/)
    await expect(use('links', { from: 'web', to: 'Website' })).rejects.toThrow('These are the same part.')
  })
  it('finds things, and says what is near when it does not', async () => {
    expect(await use('find', { text: 'price' })).toContain('core/price.js')
    expect(await use('find', { text: 'zebra' })).toContain('Nothing on the map is called "zebra"')
    await expect(use('part', { path: 'core/prise.js' })).rejects.toThrow('The map has no part core/prise.js. Near it are core/price.js')
    // Nothing in core is called so: what is in it, and only then what is called so elsewhere.
    await expect(use('part', { path: 'core/web' })).rejects.toThrow(/Near it are core\/[^,]+(, core\/[^,]+)*, web\b/)
  })
  it('compares a run, one of its tasks, a branch and two commits', async () => {
    const said = await use('changes', { run: 'r1' })
    expect(said).toContain('## Architecture: Read the tax')
    expect(said).toContain('store now uses core')
    expect(said).toContain('New part mail')
    const task = await use('changes', { run: 'k1', task: 'tax' })
    expect(task).toContain('store now uses core')
    expect(task).not.toContain('mail')
    expect(await use('changes', { branch: 'forge/r1-integration' })).toContain('New part mail')
    expect(await use('changes', { from: commits.last, to: commits.first, direct: true })).toContain('mail is gone')
    await expect(use('changes', { run: 'r9' })).rejects.toThrow('There is no run r9. This project has r1 (Read the tax).')
    await expect(use('changes')).rejects.toThrow(/nothing to compare by itself/)
    await expect(use('changes', { from: 'nope' })).rejects.toThrow('This project has no branch, tag or commit nope.')
  })
  it('tells what is worth mending, by its kinds', async () => {
    expect(await use('health')).toBe('Nothing to mend.')
    repo.write({ 'core/price.js': "import { read } from '../store/read.js'\nimport '../web/parts/card.js'\nexport const price = 1\n" })
    heard.clear()
    try {
      const said = await use('health')
      expect(said).toContain('## Mend these first')
      expect(said).toContain('layer rules pages')
      expect(said).toContain('cycle core web')
      expect(await use('health', { kind: 'cycle' })).not.toContain('layer rules pages')
      // What is not committed is compared when nothing else is named.
      expect(await use('changes')).toContain('core now uses Website, against the layers: from Rules up to Pages')
    } finally {
      repo.git('checkout', '-q', '--', 'core/price.js')
      heard.clear()
    }
  })
  it('lists the parts nobody described', async () => {
    const said = await use('undescribed', { most: 1 })
    expect(said).toMatch(/^\d+ parts without a word/)
    expect(said).toContain('these are the first 1')
  })
})

describe('writing', () => {
  it('describes parts as one step, under the name of who did it', async () => {
    const said = await use('describe', { about: 'Sells things', parts: [{ path: 'core', about: 'What a thing costs', icon: 'tag' }, { path: 'store', title: 'Keeper', layer: 'Rules' }, { path: 'nope', about: 'x' }, { path: 'web', icon: 'no-such' }] })
    expect(said).toContain('Described 2 parts, and the project.')
    expect(said).toContain('The map has no part nope.')
    expect(said).toContain('No icon is called no-such: try database')
    expect(map()).toMatchObject({ about: 'Sells things', parts: { core: { about: 'What a thing costs', icon: 'tag', layer: 'rules' }, store: { title: 'Keeper', layer: 'rules' }, web: { title: 'Website' } } })
    expect(await steps()).toEqual(['Architect: Describe 2 parts'])
    expect(sent).toEqual([{ topic: 'done', data: { project: 'p1', by: 'Architect', title: 'described 2 parts', where: null } }])
    expect(await use('describe', { parts: [{ path: 'core', icon: 'tag' }] })).toBe('Nothing changed: the map said this already.')
    // Any icon of Lucide will do, and an empty one takes it away again.
    expect(await use('describe', { parts: [{ path: 'core', icon: 'truck' }] })).toBe('Described core. 2 parts left without a word.')
    expect(map().parts.core.icon).toBe('truck')
    await use('describe', { parts: [{ path: 'core', icon: '' }] })
    expect(map().parts.core).toEqual({ about: 'What a thing costs', layer: 'rules' })
  })
  it('sets the layers anew, and tells every line against them', async () => {
    const said = await use('set_layers', { layers: [{ title: 'Data', parts: ['store'] }, { title: 'Pages', parts: ['web', 'core'] }] })
    expect(said).toContain('2 layers, from the top: Data, Pages.')
    expect(said).toContain('- core/price.js:1 → store/read.js')
    expect(map().layers.map(({ id }) => id)).toEqual(['data', 'pages'])
    expect(map().parts.core).toEqual({ layer: 'pages' })
    await expect(use('set_layers', { layers: [{ title: 'A', parts: ['web'] }, { title: 'B', parts: ['web'] }] })).rejects.toThrow('web is in two layers.')
    expect(await use('set_layers', { layers: [] })).toBe('The layers are gone.')
  })
  it('makes a rule of either kind, says what breaks it, and drops it', async () => {
    expect(await use('set_rule', { from: 'web', never: 'core', why: 'x' })).toContain('The code goes against it on 1 line.\n- web/pages/cart.js:1 → core/price.js')
    expect(await use('set_rule', { only: 'store', to: 'postgres' })).toContain('Only store uses PostgreSQL.\nAll of the code keeps to it.')
    expect(map().rules).toEqual([{ id: 'website-without-core', from: 'web', never: 'core', why: 'x' }, { id: 'only-store-postgresql', only: 'store', to: 'system:postgres' }])
    expect(await use('set_rule', { remove: 'website-without-core' })).toBe('The rule is gone: Website never uses core.')
    await expect(use('set_rule', { remove: 'x' })).rejects.toThrow('The rules are only-store-postgresql.')
    await expect(use('set_rule', { from: 'web' })).rejects.toThrow(/Give from and never/)
    await expect(use('set_rule', { from: 'postgres', never: 'web' })).rejects.toThrow('What is outside the project can only be what is used.')
  })
  it('knows a rule and a link by whichever name they are given', async () => {
    await use('set_rule', { from: './web/', never: 'store', why: 'x' })
    expect(await use('set_rule', { from: 'Website', never: 'store/', why: 'y' })).toContain('Website never uses store')
    expect(map().rules).toEqual([{ id: 'website-without-store', from: 'web', never: 'store', why: 'y' }])
    await use('add_link', { from: 'web', to: 'store', about: 'a' })
    await use('add_link', { from: 'Website', to: './store', about: 'b' })
    expect(map().links).toEqual([{ from: 'web', to: 'store', about: 'b' }])
  })
  it('writes a flow, changes it, and says where nothing in the code joins its ends', async () => {
    const said = await use('set_flow', { title: 'Counting the tax', steps: [{ from: 'web', to: 'core/tax.js', says: 'Asks' }, { from: 'core/tax.js', to: 'store', says: 'Reads', where: 'core/tax.js:1' }] })
    expect(said).toContain('The flow "Counting the tax" (counting-the-tax) has 2 steps')
    expect(said).toContain('2. tax.js → store')
    await use('set_flow', { id: 'counting-the-tax', about: 'Once a day' })
    expect(map().flows[1]).toMatchObject({ about: 'Once a day', steps: [{ to: 'core/tax.js' }, { where: 'core/tax.js:1' }] })
    expect(await use('set_flow', { id: 'buy', remove: true })).toBe('The flow Buying is gone.')
    await expect(use('set_flow', { title: 'Empty' })).rejects.toThrow('A new flow has a title and steps.')
  })
  it('writes a link the code does not show, and takes it away', async () => {
    expect(await use('add_link', { from: 'web/parts', to: 'store', about: 'through the browser’s store' })).toContain('as a dotted line')
    expect(await use('links', { from: 'web/parts', to: 'store' })).toContain('through the browser’s store')
    expect(await use('add_link', { from: 'web/parts', to: 'store', remove: true })).toContain('is gone')
    await expect(use('add_link', { from: 'web', to: 'store' })).rejects.toThrow('Say in about how')
  })
  it('explains a comparison: the note goes along with it', async () => {
    call.by = 'forge dash ext call'
    expect(await use('explain', { run: 'r1', title: 'Why', text: 'Because.' })).toContain('The note stands over the changes of "Read the tax"')
    const [[key, note]] = Object.entries(map().notes)
    expect(key).toBe(`${commits.first.slice(0, 12)}..${commits.last.slice(0, 12)}`)
    expect(note).toEqual({ title: 'Why', text: 'Because.', by: 'An AI in a terminal' })
    expect(await use('changes', { run: 'r1' })).toContain('Because.')
    expect(sent.at(-1).data).toMatchObject({ by: 'An AI in a terminal', title: 'explained Read the tax', where: { run: 'k1' } })
  })
  it('changes how the project is read', async () => {
    expect(await use('set_scan', { hide: ['web/parts/'], aliases: { '~kit/': 'core' } })).toContain('The project is read anew: 5 files')
    expect(map()).toMatchObject({ hidden: ['web/parts'], aliases: { '~kit/': 'core' } })
    await expect(use('part', { path: 'web/parts' })).rejects.toThrow('was taken off the map')
    await use('set_scan', { show: ['web/parts'], aliases: { '~kit/': '' } })
    expect(map().hidden).toBeUndefined()
    await expect(use('set_scan', { hide: ['nope'] })).rejects.toThrow('The project has no nope.')
  })
  it('accepts a finding with a reason, and tells it again', async () => {
    await use('set_rule', { from: 'web', never: 'core' })
    await expect(use('accept', { finding: 'rule website-without-core' })).rejects.toThrow('Say why')
    expect(await use('accept', { finding: 'rule website-without-core', why: 'For now' })).toContain('Accepted, with your reason')
    expect(await use('health')).toContain('## Accepted\n- Website never uses core, but 1 line does: For now (rule website-without-core)')
    expect(await use('accept', { finding: 'rule website-without-core', remove: true })).toBe('It is told again from now on.')
    await expect(use('accept', { finding: 'x', why: 'y' })).rejects.toThrow('Their keys are: rule website-without-core.')
  })
  it('takes back its own steps only', async () => {
    await use('describe', { about: 'One' })
    await use('describe', { about: 'Two' })
    expect(await use('undo', { steps: 5 })).toBe('Taken back: "Describe the project", "Describe the project".')
    expect(map().about).toBeUndefined()
    await expect(use('undo')).rejects.toThrow('There is nothing to take back.')
    await use('describe', { about: 'Three' })
    call.by = 'Claude Code'
    await expect(use('undo')).rejects.toThrow('is of Architect, not yours')
  })
  it('writes nothing over a map that is broken', async () => {
    project.put('map.json', '{ "parts": ')
    await expect(use('describe', { about: 'x' })).rejects.toThrow('is not valid JSON')
    expect(project.text('map.json')).toBe('{ "parts": ')
  })
})

describe('with the open map', () => {
  it('shows what it is asked to, or leaves a key to open it', async () => {
    expect(await use('show', { parts: ['core', 'store'] })).toBe('The map is not open: the user has a key in the app that opens it there.')
    expect(call.ui.open).toHaveBeenCalledWith({ panel: 'map', context: { parts: ['core', 'store'] } })
    open = true
    expect(await use('show', { link: { from: 'web', to: 'core' }, say: 'here' })).toBe('On the user’s map is now Website → core.')
    expect(sent.at(-1).data).toMatchObject({ title: 'here', where: { road: ['web', 'core'] } })
    await use('show', { flow: 'Buying', step: 9 })
    expect(sent.at(-1).data).toMatchObject({ title: 'shows step 2 of "Buying"', where: { flow: 'buy', step: 1 } })
    await use('show', { file: 'core/price.js:2' })
    expect(sent.at(-1).data.where).toEqual({ file: 'core/price.js:2' })
    await use('show', { run: 'r1', task: 'tax' })
    expect(sent.at(-1).data.where).toMatchObject({ run: 'k1', task: 'tax' })
    await expect(use('show', { link: { from: 'core', to: 'web' } })).rejects.toThrow('core does not use Website (web)')
    await expect(use('show')).rejects.toThrow('Say what to show')
  })
  it('tells what the person has picked there', async () => {
    expect(await use('selection')).toBe('The user has not looked at the map of this project yet.')
    const pick = (value) => call.store.set({ key: 'picked', scope: 'project', value: { ref: 'now', at: '', parts: [], ...value } })
    await pick({ parts: ['core'] })
    expect(await use('selection')).toMatch(/^The map is not open now\. When it last was, the user looked at the map as the project stands now\.\n\nPicked: core\./)
    open = true
    await pick({ road: ['web', 'core'] })
    expect(await use('selection')).toContain('Picked: what one part uses of another.')
    await pick({ flow: 'buy', step: 1 })
    expect(await use('selection')).toContain('Open is the flow "Buying" (buy), at step 2 of 2.')
    await pick({ compare: { from: commits.first, to: commits.last, title: 'Read the tax', run: 'k1' } })
    expect(await use('selection')).toContain('The user compares two versions, "Read the tax"')
    // The comparison the person has open is the one that is meant when none is named.
    expect(await use('changes')).toContain('## Architecture: Read the tax')
  })
})

describe('a project that has nothing to read', () => {
  it('says so', async () => {
    const empty = tinyRepo()
    try {
      Object.assign(call, gitBridge(empty.folder, manifest), { project: { get: async () => ({ id: 'p2', name: 'new', root: '/new' }) } })
      for (const tool of ['overview', 'changes', 'grew']) await expect(use(tool)).rejects.toThrow('Nothing is committed in this project yet.')
      empty.commit({ 'README.md': '# Hi' })
      expect(await use('overview')).toContain('There is no code to map here yet.')
      call.project.get = async () => null
      await expect(use('overview')).rejects.toThrow('No project is picked')
    } finally {
      empty.end()
    }
  })
})
