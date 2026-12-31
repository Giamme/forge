// What an AI asks before and after a change: brief tells what one has to know of the places it touches, check says in its
// first word whether the architecture still holds.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Desks } from '../../../internal/extensions/builtin/architecture/ai/desks.js'
import { toolsOf } from '../../../internal/extensions/builtin/architecture/ai/tools.js'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { Atlas } from '../../../internal/extensions/builtin/architecture/map/atlas.js'
import { tidy } from '../../../internal/extensions/builtin/architecture/map/book.js'
import { changesOf, wordsOf } from '../../../internal/extensions/builtin/architecture/map/compare.js'
import { isKey, keyFor } from '../../../internal/extensions/builtin/architecture/map/words.js'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge, tinyRepo } from './git-bridge.js'
import { readProject } from './read-project.js'

const BOOK = {
  forge_architecture: 1,
  layers: [{ id: 'web', title: 'Pages' }, { id: 'core', title: 'Rules of the shop' }],
  parts: { web: { layer: 'web' }, core: { layer: 'core', about: 'What an order costs' } },
  rules: [{ id: 'r', from: 'web', never: 'store', why: 'pages ask the core' }],
}

describe('before and after a change', () => {
  let repo
  let bridge
  let tools
  beforeAll(() => {
    repo = tinyRepo()
    const files = {
      'docs/architecture/map.json': JSON.stringify(BOOK),
      '.gitignore': 'coverage/\n',
      'web/page.js': "import { price } from '../core/price.js'\nexport const page = () => price()\n",
      'core/price.js': "import { read } from '../store/read.js'\nexport const price = () => read()\nexport const free = () => 0\n",
      'store/read.js': 'export const read = () => 1\n',
      'core/price.test.js': "import { price } from './price.js'\ntest('costs', () => price())\n",
      'openspec/specs/orders/spec.md': '## Requirements\n\n### Requirement: Tell the price\nThe shop SHALL tell it.\n',
      'openspec/index.json': '{"orders/Tell the price":["core/price.js"]}',
    }
    repo.commit(files, 'First')
    for (const n of [1, 2, 3]) repo.commit({ 'core/price.js': `${files['core/price.js']}// ${n}\n`, 'store/read.js': `${files['store/read.js']}// ${n}\n` }, `Again ${n}`)
  }, 30_000)
  afterAll(() => repo.end())
  beforeEach(() => {
    repo.git('checkout', '-q', '-f', 'main')
    repo.git('clean', '-fdxq')
    const git = gitBridge(repo.folder, manifest)
    const act = async (name, fields, { base64 } = {}) => {
      const out = await git.act(name, fields)
      return base64 ? { ...out, stdout: '', data: Buffer.from(out.stdout).toString('base64') } : out
    }
    const fake = fakeBridge({ 'map.json': JSON.stringify(BOOK) }).bridge
    bridge = { ...fake, act, project: { get: async () => ({ id: 'p1', name: 'shop', root: repo.folder }) }, by: 'Claude Code', signal: new AbortController().signal }
    tools = toolsOf(new Desks(), { picture: null, shown: async () => false })
  })

  it('tells all that binds a file, who leans on it, what is asked of it and what goes with it', async () => {
    const said = await tools.brief({ of: ['core/price.js'] }, bridge)
    for (const words of ['Layer: Rules of the shop. It never uses what is over it: Pages', 'Used by 1 part: ', 'web/page.js:1', 'Tests that would notice: core/price.test.js:2', 'Is to do: orders/Tell the price (openspec/specs/orders/spec.md:3), which no test names', 'Often changes together with: store/read.js (3 of 3 times)']) expect(said).toContain(words)
  })
  it('tells of one function, of a file that is still to come by its folder, and of a test that nothing leans on it', async () => {
    const said = await tools.brief({ of: ['core/price.js#free', 'web/cart/list.js', 'core/price.test.js'] }, bridge)
    expect(said).toMatch(/## free \(core\/price\.js:3\)[\s\S]*Tests that would notice: none calls it/)
    expect(said).toMatch(/## web\/cart\/list\.js, not there yet: it comes to .*web[\s\S]*Rule: .*never uses.*because pages ask the core/)
    expect(said).toContain('## core/price.test.js\n- A test')
    await expect(tools.brief({ of: ['nowhere'] }, bridge)).rejects.toThrow('The map has no part nowhere')
  })
  it('passes what keeps to the architecture, and names what no test reaches', async () => {
    repo.write({ 'core/price.js': "import { read } from '../store/read.js'\nexport const price = () => read()\nexport const free = () => 7\n" })
    const said = await tools.check({}, bridge)
    expect(said).toMatch(/^PASS\. "Not committed yet"/)
    expect(said).toContain('no test calls it: free (core/price.js:3)')
    expect(said).toContain('Does each still hold?\n- orders/Tell the price')
  })
  it('fails what goes against a rule, a layer or closes a circle, with its lines', async () => {
    repo.write({ 'web/page.js': "import { price } from '../core/price.js'\nimport { read } from '../store/read.js'\nexport const page = () => price(read)\n", 'store/read.js': "import { page } from '../web/page.js'\nexport const read = () => page\n" })
    const said = await tools.check({}, bridge)
    expect(said).toMatch(/^FAIL: \d things to mend\./)
    expect(said).toMatch(/against a rule\n {2}At: web\/page\.js:2\n {2}The rule: web never uses store, because pages ask the core/)
    expect(said).toMatch(/is a circle now|now need each other/)
  })
  it('fails on lines no test ran only where that is asked, and says when it can’t be known', async () => {
    repo.write({ 'core/price.js': "import { read } from '../store/read.js'\nexport const price = () => read()\nexport const free = () => 8\n" })
    expect(await tools.check({ covered: true }, bridge)).toMatch(/^FAIL: 1 thing to mend[\s\S]*there is no coverage report/)
    repo.write({ 'coverage/lcov.info': 'SF:core/price.js\nDA:2,1\nDA:3,0\nend_of_record\n' })
    tools = toolsOf(new Desks(), { picture: null, shown: async () => false })
    expect(await tools.check({}, bridge)).toMatch(/^PASS[\s\S]*- core\/price\.js:3/)
    expect(await tools.check({ covered: true }, bridge)).toMatch(/^FAIL: 1 thing to mend[\s\S]*- core\/price\.js:3/)
  })
  it('judges a plan before there is a line of it', async () => {
    expect(await tools.check({ plan: { link: [{ from: 'web', to: 'store' }] } }, bridge)).toMatch(/^FAIL: 1 thing/)
    expect(await tools.check({ plan: { add: [{ path: 'mail' }], link: [{ from: 'core', to: 'mail' }] } }, bridge)).toMatch(/^PASS/)
  })
})

describe('words an AI gives back', () => {
  it('has a short key for a finding with a long one, and takes either', () => {
    const long = `cycle ${'src/a/long/path.js '.repeat(20)}`
    expect(keyFor('gap web core')).toBe('gap web core')
    expect(keyFor(long)).toMatch(/^cycle~\w{8,10}$/)
    expect([isKey(long, keyFor(long)), isKey(long, long), isKey(long, 'cycle~x')]).toEqual([true, true, false])
  })
  it('says the folders of a database’s steps in one line', () => {
    const before = readProject({ 'db/migrations/1_a/up.sql': 'create table a (id int);\n', 'src/a.js': 'export const a = 1\n' })
    const after = readProject({ 'db/migrations/1_a/up.sql': 'create table a (id int);\n', 'db/migrations/2_b/up.sql': 'create table b (id int);\n', 'db/migrations/3_c/up.sql': 'create table c (id int);\n', 'src/a.js': 'export const a = 1\n' })
    const atlas = new Atlas({ before, after, sizes: new Map(), book: tidy({}), name: 'shop' })
    const said = changesOf(atlas).map(({ say }) => wordsOf(atlas, say))
    expect(said.filter((one) => /migration/.test(one))).toEqual([expect.stringMatching(/^2 new migrations in /)])
    expect(said.join()).not.toContain('New part')
  })
})
