// Which lines the tests ran: the reports of the usual test tools, whose files they mean, what of them still holds, and
// which of the lines that a change brings no test ran.
import { rmSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Desks } from '../../../internal/extensions/builtin/architecture/ai/desks.js'
import { toolsOf } from '../../../internal/extensions/builtin/architecture/ai/tools.js'
import { Desk } from '../../../internal/extensions/builtin/architecture/desk.js'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { Atlas } from '../../../internal/extensions/builtin/architecture/map/atlas.js'
import { tidy } from '../../../internal/extensions/builtin/architecture/map/book.js'
import { bareIn, barest, percent, rangeWords, shareOf } from '../../../internal/extensions/builtin/architecture/map/covered.js'
import { addedIn, chosen, covering, fits, isReport, linesIn, placer, runsIn } from '../../../internal/extensions/builtin/architecture/read/coverage.js'
import { lensOf } from '../../../internal/extensions/builtin/architecture/view/spot.js'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge, tinyRepo } from './git-bridge.js'
import { readProject } from './read-project.js'

const said = (path, text) => linesIn(path, text).map(({ path: file, lines, covered, total }) => [file, lines ? [...lines].map(([line, ran]) => `${line}${ran ? '+' : '-'}`).join(' ') : `${covered}/${total}`])

describe('the reports', () => {
  it('are known by their names, one of each folder, and never those of a package', () => {
    expect(['coverage/lcov.info', 'a/coverage-final.json', 'target/site/jacoco/jacoco.xml', 'cover.out', 'x.coverprofile', 'coverage/.resultset.json', 'coverage.xml'].every(isReport)).toBe(true)
    expect(['node_modules/x/lcov.info', 'coverage.js', 'docs/coverage.md', 'info'].some(isReport)).toBe(false)
    expect(chosen(['coverage/clover.xml', 'coverage/coverage-final.json', 'coverage/lcov.info', 'api/coverage/coverage-summary.json', 'cover.out'])).toEqual(['api/coverage/coverage-summary.json', 'cover.out', 'coverage/lcov.info'])
  })
  it('of lcov', () => {
    expect(said('lcov.info', 'TN:\nSF:src/a.ts\nDA:1,3\nDA:2,0\nDA:2,1\nend_of_record\nSF:src/b.ts\nDA:5,0\nend_of_record\n')).toEqual([['src/a.ts', '1+ 2+'], ['src/b.ts', '5-']])
  })
  it('of Istanbul, by its lines or by its sums', () => {
    const at = (line) => ({ start: { line }, end: { line } })
    expect(said('coverage-final.json', JSON.stringify({ '/p/a.ts': { path: '/p/a.ts', statementMap: { 0: at(1), 1: at(1), 2: at(4) }, s: { 0: 0, 1: 2, 2: 0 } } }))).toEqual([['/p/a.ts', '1+ 4-']])
    expect(said('coverage-summary.json', JSON.stringify({ total: { lines: { total: 9, covered: 9 } }, '/p/a.ts': { lines: { total: 4, covered: 3 } } }))).toEqual([['/p/a.ts', '3/4']])
  })
  it('of Cobertura, JaCoCo and Clover', () => {
    expect(said('coverage.xml', '<coverage><sources><source>/p/src</source></sources><packages><class name="a" filename="a&amp;b.py"><methods/><lines><line number="1" hits="1"/><line number="2" hits="0"/></lines></class></packages></coverage>')).toEqual([['a&b.py', '1+ 2-']])
    expect(said('jacoco.xml', '<report name="x"><package name="com/tea"><sourcefile name="Pot.java"><line nr="3" mi="0" ci="4"/><line nr="4" mi="2" ci="0"/></sourcefile></package></report>')).toEqual([['com/tea/Pot.java', '3+ 4-']])
    expect(said('clover.xml', '<coverage><project><file name="Pot.php" path="/p/Pot.php"><line num="2" type="method" count="1"/><line num="3" type="stmt" count="0"/></file></project></coverage>')).toEqual([['/p/Pot.php', '3-']])
  })
  it('of Go, coverage.py and SimpleCov', () => {
    expect(said('cover.out', 'mode: set\nx.com/tea/pot.go:3.20,5.2 2 1\nx.com/tea/pot.go:7.1,7.9 1 0\n')).toEqual([['x.com/tea/pot.go', '3+ 4+ 5+ 7-']])
    expect(said('coverage.json', JSON.stringify({ meta: {}, files: { 'tea/pot.py': { executed_lines: [1, 2], missing_lines: [4] } } }))).toEqual([['tea/pot.py', '1+ 2+ 4-']])
    expect(said('.resultset.json', JSON.stringify({ RSpec: { coverage: { '/p/pot.rb': { lines: [null, 1, 0] } } } }))).toEqual([['/p/pot.rb', '2+ 3-']])
  })
  it('say nothing where they are cut off, or something else', () => {
    expect([linesIn('coverage-final.json', '{"a":'), linesIn('coverage.json', '[1]'), linesIn('coverage.json', 'null'), linesIn('lcov.info', 'hello')]).toEqual([[], [], [], []])
  })
})

describe('whose lines they are', () => {
  const files = new Set(['web/src/a.ts', 'api/src/a.ts', 'api/src/b.ts', 'src/main/java/com/tea/Pot.java', 'tea/pot.go'])
  it('goes by the path, from the report’s own folder, or by the longest end that one file has', () => {
    const place = placer(files, 'api/coverage/lcov.info', '/home/ada/shop')
    expect(['/home/ada/shop/web/src/a.ts', 'src/a.ts', './src/b.ts', 'com/tea/Pot.java', 'x.com/shop/tea/pot.go'].map((path) => place(path))).toEqual(['web/src/a.ts', 'api/src/a.ts', 'api/src/b.ts', 'src/main/java/com/tea/Pot.java', 'tea/pot.go'])
  })
  it('is not guessed where two files would do, or only a name agrees', () => {
    const place = placer(files, 'coverage/lcov.info', '/shop')
    expect(['src/a.ts', 'b.ts', '/other/place/none.ts'].map((path) => place(path))).toEqual([null, null, null])
    expect(place('a.py', ['/shop/none'])).toBe(null)
  })
  it('puts together what several tests ran', () => {
    const { files: all, reports } = covering(files, [{ path: 'one/lcov.info', text: 'SF:web/src/a.ts\nDA:1,1\nDA:2,0\n' }, { path: 'two/lcov.info', text: 'SF:web/src/a.ts\nDA:2,4\nDA:3,0\nSF:gone.ts\nDA:1,1\n' }], '/shop')
    expect([all.get('web/src/a.ts').covered, all.get('web/src/a.ts').total, reports.map(({ files: own, strange }) => [own, strange])]).toEqual([2, 3, [[1, 0], [1, 1]]])
  })
})

describe('a report that is older than the file', () => {
  const told = (...lines) => new Map(lines.map((line) => [line, true]))
  const text = 'const a = 1\n\nconst b = 2\n'
  it('tells of lines past its end, or of empty ones', () => {
    expect([fits(told(1, 3), text), fits(told(1, 4), text), fits(told(2), text)]).toEqual([true, false, false])
  })
  it('is not taken for one where the tool tells of every line, or of whole blocks', () => {
    expect([fits(told(1, 2, 3), text), fits(told(1, 2), `${text}const c = 3\n`), fits(told(2, 3), text, 'a.go')]).toEqual([true, false, true])
  })
})

describe('what it says of a map', () => {
  const state = readProject({ 'web/a.js': 'const a = 1\nconst b = 2\n', 'web/b.js': 'const c = 1\n', 'core/c.js': 'const d = 1\n', 'core/c.test.js': "import './c.js'\n" })
  const atlas = new Atlas({ after: state, book: tidy({}), name: 'shop' })
  const covered = { ...covering(new Set(state.files.keys()), [{ path: 'lcov.info', text: 'SF:web/a.js\nDA:1,1\nDA:2,0\nSF:web/b.js\nDA:1,0\n' }], '/shop'), stale: new Set(['core/c.js']) }
  it('sums the parts up, without the tests, and says what is not known', () => {
    expect([shareOf(atlas, covered, 'web'), shareOf(atlas, covered, 'core')]).toEqual([{ covered: 1, total: 3, files: 2, known: 2, stale: 0 }, { covered: 0, total: 0, files: 1, known: 0, stale: 1 }])
    expect([percent(shareOf(atlas, covered, '')), percent({ covered: 0, total: 0 }), shareOf(atlas, null, '')]).toEqual([33, 0, null])
    expect(barest(atlas, covered).map(({ id, missed }) => [id, missed])).toEqual([['web/a.js', 1], ['web/b.js', 1]])
  })
  it('colours them, and says so where there is no report', () => {
    const colours = { green: 'g', amber: 'a', red: 'r' }
    const { tint, legend } = lensOf(atlas, 'coverage', { colours, covered })
    expect([tint('web/a.js')[0], tint('web/b.js')[0], tint('core/c.js'), legend.at(-1).title]).toEqual(['a', 'r', null, '33% in all; 1 changed since'])
    expect([undefined, null].map((none) => lensOf(atlas, 'coverage', { colours, covered: none }).legend[0].title)).toEqual(['Looking for coverage reports', 'No coverage report here: run the tests with coverage'])
  })
  it('knows the lines a change brings, and which of them no test ran', () => {
    expect(addedIn('@@ -1,2 +1,3 @@\n a\n-b\n+c\n+d\n@@ -9 +10,2 @@ x\n+e\n f\n\\ No newline at end of file\n')).toEqual([2, 3, 10])
    expect([runsIn([6, 4, 5, 9]), rangeWords([[4, 6], [9, 9], [12, 13]], 2)]).toEqual([[[4, 6], [9, 9]], '4-6, 9 and 1 more'])
    expect(bareIn(atlas, covered, new Map([['web/a.js', [1, 2, 7]], ['core/c.js', [1]], ['core/c.test.js', [1]]]))).toEqual({ files: [{ path: 'web/a.js', lines: [2], runs: [[2, 2]] }], lines: 1, told: 2, unknown: ['core/c.js'] })
  })
})

describe('the reports of a project', () => {
  let repo
  beforeAll(() => {
    repo = tinyRepo()
    repo.commit({ '.gitignore': 'coverage/\nnode_modules/\n', 'src/a.js': 'export const a = 1\nexport const b = 2\n', 'src/b.js': 'export const c = 1\n' }, 'First')
  }, 30_000)
  afterAll(() => repo.end())
  let bridge
  let desk
  beforeEach(async () => {
    const { bridge: fake } = fakeBridge({}, { base64: true })
    const git = gitBridge(repo.folder, manifest)
    bridge = { ...fake, act: async (name, fields, { base64 } = {}) => { const out = await git.act(name, fields); return base64 ? { ...out, stdout: '', data: Buffer.from(out.stdout).toString('base64') } : out }, project: { get: async () => ({ id: 'p1', name: 'shop', root: repo.folder }) }, by: 'Claude Code', signal: new AbortController().signal }
    repo.git('checkout', '-q', '--', '.')
    desk = new Desk(bridge)
    await desk.open()
  })
  const now = async (some = desk) => some.state((await some.status()).commit, { now: true })
  const report = (lines) => repo.write({ 'coverage/lcov.info': lines, 'node_modules/x/lcov.info': 'SF:src/b.js\nDA:1,1\n' })

  it('are none where nobody ran the tests with coverage', async () => {
    expect(await desk.covered(await now())).toBe(null)
  })
  it('are found though git ignores them, and hold until a file changes', async () => {
    report('SF:src/a.js\nDA:1,1\nDA:2,0\nend_of_record\nSF:src/b.js\nDA:1,1\nend_of_record\n')
    const first = await desk.covered(await now())
    expect([[...first.files.keys()], [...first.stale], first.reports[0].path]).toEqual([['src/a.js', 'src/b.js'], [], 'coverage/lcov.info'])
    await desk.ran.keep.saving
    // Another visit knows what the files held then, whatever they hold by now.
    repo.write({ 'src/a.js': 'export const a = 1\nexport const b = 3\n' })
    const later = new Desk(bridge)
    await later.open()
    const then = await later.covered(await now(later))
    expect([[...then.files.keys()], [...then.stale]]).toEqual([['src/b.js'], ['src/a.js']])
  })
  it('do not count where their lines are of an older file, though nobody saw it change', async () => {
    report('SF:src/a.js\nDA:1,1\nDA:9,0\nend_of_record\nSF:src/b.js\nDA:1,1\nend_of_record\n')
    const { files, stale } = await desk.covered(await now())
    expect([[...files.keys()], [...stale]]).toEqual([['src/b.js'], ['src/a.js']])
  })
  it('tell of work that is not committed, also once it is', async () => {
    repo.write({ 'src/a.js': 'export const a = 1\nexport const b = 4\nexport const d = 5\n' })
    report('SF:src/a.js\nDA:1,1\nDA:2,0\nDA:3,1\nend_of_record\n')
    const { commit: before } = await desk.status()
    const both = await desk.between({ from: before, to: 'now', direct: true })
    expect(await desk.bare(desk.atlas({ ...both, name: 'shop' }), both)).toMatchObject({ lines: 1, told: 2, files: [{ path: 'src/a.js', runs: [[2, 2]] }] })
    const commit = repo.commit({}, 'Second')
    expect([...(await desk.covered(await desk.state(commit))).files.keys()]).toEqual(['src/a.js'])
  })
  it('are found by an AI that ran the tests the moment before it asks', async () => {
    const tools = toolsOf(new Desks(), { picture: null, shown: async () => false })
    rmSync(`${repo.folder}/coverage`, { recursive: true })
    expect(await tools.coverage({}, bridge)).toContain('There is no coverage report here')
    report('SF:src/b.js\nDA:1,1\nend_of_record\n')
    expect(await tools.coverage({}, bridge)).toContain('Tests ran 100%')
    report('SF:src/b.js\nDA:1,0\nend_of_record\n')
    expect(await tools.check({ from: 'main~1', to: 'main' }, bridge)).not.toContain('There is no coverage')
    expect(await tools.coverage({ path: 'src/b.js' }, bridge)).toContain('Not run: lines 1')
  })
  it('are told by the tools', async () => {
    const tools = toolsOf(new Desks(), { picture: null, shown: async () => false })
    report('SF:src/a.js\nDA:1,1\nDA:2,0\nDA:3,0\nend_of_record\n')
    expect(await tools.coverage({}, bridge)).toMatch(/Tests ran 33%, 1 of 3 lines in 1 of 2 files of shop\.[\s\S]*src\/a\.js: 2 of 3[\s\S]*coverage\/lcov\.info \(1 file/)
    expect(await tools.coverage({ path: 'src/a.js' }, bridge)).toContain('Not run: lines 2-3.')
    expect(await tools.coverage({ path: 'src/b.js' }, bridge)).toContain('No report tells of')
    const said = await tools.changes({ from: 'main~1', to: 'main' }, bridge)
    expect(said).toContain('No test ran 2 of the 2 changed lines that the reports tell of:\n- src/a.js:2-3')
  })
})
