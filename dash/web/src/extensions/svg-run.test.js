// What SVG Studio shows of a run: the drawings it changed, as git has them, and what a person can do with each.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { changesOf, textsOf } from '../../../internal/extensions/builtin/svg/doc/run.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { Changed } from '../../../internal/extensions/builtin/svg/view/changed.js'
import { marksOf } from '../../../internal/extensions/builtin/svg/view/marks.js'
import { fakeBridge } from './fake-bridge.js'
import { gitProject } from './git-project.js'
import { studioOn } from './svg-studio.js'

// This page draws no pictures to compare.
const other = vi.hoisted(() => ({ came: 0.2, went: 0.1, other: 0 }))
vi.mock('../../../internal/extensions/builtin/svg/view/marks.js', async (original) => ({ ...(await original()), marksOf: vi.fn(async () => ({ address: 'blob:marks', ...other })) }))

const icon = (body, line = 2) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${line}">${body}</svg>\n`
const BEFORE = {
  'readme.md': 'The shop.\n',
  'src/icons/bell.svg': icon('<path d="M4 12h16"/>'),
  'src/icons/menu.svg': icon('<path d="M4 6h16M4 12h16M4 18h16"/>'),
  'src/icons/minus.svg': icon('<path d="M5 12h14"/>'),
  'src/icons/plus.svg': icon('<path d="M5 12h14"/><path d="M12 5v14"/>'),
  'assets/Logo.SVG': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#0b1020"/></svg>\n',
}
const CHANGED = {
  'readme.md': 'The shop, with other icons.\n',
  'src/icons/bell.svg': icon('<path d="M4 12h16"/>', 1.5),
  'src/icons/menu.svg': null,
  'src/icons/ui/menü rows.svg': BEFORE['src/icons/menu.svg'],
  'src/icons/minus.svg': null,
  'src/icons/plus.svg': null,
  'src/icons/ui/plus.svg': icon('<path d="M5 12h14"/><path d="M12 5v14"/>', 3),
  'src/icons/truck.svg': icon('<circle cx="12" cy="12" r="9"/>'),
  'assets/Logo.SVG': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#f4f1ea"/></svg>\n',
}

let project
let base
let tip
let detail // what the app says of the run
const runs = { get: vi.fn(async () => ({ run: detail })), follow: vi.fn(async () => ({})) }
beforeAll(() => {
  project = gitProject()
  base = project.commit(BEFORE)
  project.git('checkout', '-q', '-b', 'forge/r1-integration')
  tip = project.commit(CHANGED)
  project.git('checkout', '-q', '-b', 'forge/r1/arrows')
  project.commit({ 'src/icons/arrow.svg': icon('<path d="M4 12h16"/>'), 'src/icons/truck.svg': icon('<circle cx="12" cy="12" r="8"/>') })
  project.git('checkout', '-q', 'main')
})
afterAll(() => project.remove())
beforeEach(() => {
  detail = { run_id: 'r1', goal: 'Lighter icons', integration: { base, accepted: null }, final_review: null, base: null }
})
const brief = ({ list }) => list.map(({ how, path, was }) => [how, path, ...(was && was !== path ? [was] : [])]).sort((a, b) => (a[1] < b[1] ? -1 : 1))
const ALL = [
  ['changed', 'assets/Logo.SVG'],
  ['changed', 'src/icons/bell.svg'],
  ['gone', 'src/icons/minus.svg'],
  ['new', 'src/icons/truck.svg'],
  ['moved', 'src/icons/ui/menü rows.svg', 'src/icons/menu.svg'],
  ['changed', 'src/icons/ui/plus.svg', 'src/icons/plus.svg'],
]

describe('the drawings that a run changed', () => {
  const bridge = () => ({ runs, act: project.actOf('svg') })

  it('are those that git finds others on its branch, whatever they are called', async () => {
    const said = await changesOf(bridge(), { run: 'k1' })
    expect(said.goal).toBe('Lighter icons')
    expect(brief(said)).toEqual(ALL)
  })

  it('are there once the run was merged and its branch is gone', async () => {
    detail = { ...detail, run_id: 'r2', integration: { base, accepted: tip } }
    expect(brief(await changesOf(bridge(), { run: 'k1' }))).toEqual(ALL)
    detail = { ...detail, integration: null, final_review: { base, integration: 'gone', tip } }
    expect(brief(await changesOf(bridge(), { run: 'k1' }))).toEqual(ALL)
  })

  it('are of a task what it has on its own branch too', async () => {
    const { list } = await changesOf(bridge(), { run: 'k1', task: 'arrows' })
    expect(brief({ list })).toEqual([ALL[0], ['new', 'src/icons/arrow.svg'], ...ALL.slice(1)])
    // What the run brings together counts before what a task had.
    expect(list.find((one) => one.path === 'src/icons/truck.svg').to).toBe(tip)
  })

  it('are not one icon for another that went, however alike git finds them', async () => {
    const act = async (name, fields) => {
      const said = await project.actOf('svg')(name, fields)
      return name === 'changed' ? { ...said, stdout: ['R086', 'src/minus.svg', 'src/arrow.svg', 'R091', 'src/bell.svg', 'src/ui/bell.svg', 'M', 'src/x.svg', ''].join('\0') } : said
    }
    expect((await changesOf({ runs, act }, { run: 'k1' })).list.map(({ how, path, was }) => [how, path, was])).toEqual([
      ['gone', 'src/minus.svg', 'src/minus.svg'],
      ['new', 'src/arrow.svg', null],
      ['changed', 'src/ui/bell.svg', 'src/bell.svg'],
      ['changed', 'src/x.svg', 'src/x.svg'],
    ])
  })

  it('are none where nothing is known of the run’s work', async () => {
    detail = { ...detail, integration: null }
    expect(await changesOf(bridge(), { run: 'k1' })).toEqual({ goal: 'Lighter icons', list: [] })
    detail = { run_id: 'r9', integration: { base } }
    expect(await changesOf(bridge(), { run: 'k1' })).toEqual({ goal: 'r9', list: [] })
  })

  it('are read as they were and as they are, also while the extension’s other pages keep git busy', async () => {
    const act = project.actOf('svg')
    let busy = 3
    const waits = { runs, act: async (...asked) => (busy-- > 0 ? Promise.reject(Object.assign(new Error('four at once'), { kind: 'busy' })) : act(...asked)) }
    const { list } = await changesOf(waits, { run: 'k1' })
    const came = []
    await textsOf(waits, list, (one) => came.push(one.path))
    expect(came.sort()).toEqual(list.map((one) => one.path).sort())
    const of = (path) => list.find((one) => one.path === path)
    expect([of('src/icons/bell.svg').before, of('src/icons/bell.svg').after]).toEqual([BEFORE['src/icons/bell.svg'], CHANGED['src/icons/bell.svg']])
    expect([of('src/icons/truck.svg').before, of('src/icons/truck.svg').after]).toEqual([null, CHANGED['src/icons/truck.svg']])
    expect([of('src/icons/minus.svg').before, of('src/icons/minus.svg').after]).toEqual([BEFORE['src/icons/minus.svg'], null])
    expect(of('src/icons/ui/menü rows.svg').after).toBe(BEFORE['src/icons/menu.svg'])
    expect(of('src/icons/ui/plus.svg').before).toBe(BEFORE['src/icons/plus.svg'])
  })

  it('say what went wrong where the app cannot run git', async () => {
    const wrong = { runs, act: async () => Promise.reject(Object.assign(new Error('git is not on this computer'), { kind: 'unavailable' })) }
    await expect(changesOf(wrong, { run: 'k1' })).rejects.toThrow('git is not on this computer')
  })
})

describe('the page that shows them', () => {
  let disk
  let studio
  let page
  const start = async (files) => {
    disk = fakeBridge(files)
    const { bridge } = disk
    studio = studioOn({ ...bridge, runs, act: project.actOf('svg'), ui: { ...bridge.ui, toast: vi.fn(async () => {}) } })
    await studio.start({ id: 'p', name: 'Shop', root: '/' })
    page = new Changed(studio)
    studio.open = vi.fn()
  }
  // see is what stands at the right, once all that it waits for is there.
  const see = async (path) => {
    page.path = path
    await vi.waitFor(() => expect(page.stands(page.one)).toBeDefined())
    page.marks(page.one)
    await Promise.resolve()
    const right = document.createElement('div')
    render(page.right(), right)
    return right
  }
  const keys = (el) => [...el.querySelectorAll('.keys button')].map((one) => one.textContent.trim())
  const MERGED = { ...BEFORE, ...CHANGED }
  for (const [path, text] of Object.entries(MERGED)) if (text === null) delete MERGED[path]
  beforeEach(() => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:look', revokeObjectURL: () => {} }))
  })

  it('lists them by what became of them, and shows the one that somebody came for', async () => {
    await start(BEFORE)
    await page.begin({ run: 'k1', file: 'src/icons/truck.svg' })
    expect(runs.follow).toHaveBeenCalledWith({ run: 'k1' })
    expect(page.path).toBe('src/icons/truck.svg')
    const left = document.createElement('div')
    render(page.left(), left)
    expect(left.querySelector('.goal').textContent).toBe('Lighter icons')
    expect([...left.querySelectorAll('section')].map((one) => [one.querySelector('h3').textContent.replace(/\d+$/, '').trim(), [...one.querySelectorAll('.entry')].map((entry) => entry.title)])).toEqual([
      ['Changed', ['assets/Logo.SVG', 'src/icons/bell.svg', 'src/icons/ui/plus.svg']],
      ['New', ['src/icons/truck.svg']],
      ['Moved', ['src/icons/ui/menü rows.svg']],
      ['Gone', ['src/icons/minus.svg']],
    ])
    expect(left.querySelector('[aria-current="true"]').title).toBe('src/icons/truck.svg')
    page.press('ArrowDown')
    expect(page.path).toBe('src/icons/ui/menü rows.svg')
    page.press('ArrowUp')
    page.press('ArrowUp')
    expect(page.path).toBe('src/icons/ui/plus.svg')
  })

  it('stays on the one that somebody came for, or went on to, whichever answer comes late', async () => {
    await start(BEFORE)
    const gates = [0, 1, 2].map(() => {
      let open
      const shut = new Promise((resolve) => (open = resolve))
      return { shut, open }
    })
    const asked = runs.get.mock.calls.length
    for (const { shut } of gates) runs.get.mockImplementationOnce(async () => (await shut, detail))
    const came = page.begin({ run: 'k1', file: 'src/icons/truck.svg' })
    await vi.waitFor(() => expect(runs.get).toHaveBeenCalledTimes(asked + 1))
    // The run goes on meanwhile: its drawings are asked for again, and once more.
    const [again, last] = [page.load(), page.load()]
    gates[1].open()
    await again
    expect(page.path).toBe('src/icons/truck.svg')
    page.press('ArrowDown')
    expect(page.path).toBe('src/icons/ui/menü rows.svg')
    const { list } = page
    gates[0].open() // older than what shows
    await came
    expect(page.list).toBe(list)
    gates[2].open()
    await last
    expect(page.list).not.toBe(list)
    expect(page.path).toBe('src/icons/ui/menü rows.svg')
  })

  it('opens a drawing that the run did not change as it is', async () => {
    await start(BEFORE)
    await page.begin({ run: 'k1', file: 'src/icons/menu.svg' })
    expect(studio.open).toHaveBeenCalledWith('src/icons/menu.svg')
  })

  it('says of each what is other, and what merging the run does', async () => {
    await start(BEFORE)
    await page.begin({ run: 'k1' })
    const bell = await see('src/icons/bell.svg')
    expect([...bell.querySelectorAll('.was tbody tr')].map((row) => [...row.children].slice(0, 3).map((cell) => cell.textContent.trim()))).toEqual([['Size', '24 × 24', '24 × 24'], ['Shapes', '1', '1'], ['File', '138 bytes', '140 bytes'], ['Colours', '', '']])
    expect(bell.textContent).toContain('30 % of what is drawn looks different.')
    expect([keys(bell), bell.querySelector('.fine').textContent]).toEqual([['Keep a copy'], 'Your project still has the old one. Merging the run brings this one in.'])
    const truck = await see('src/icons/truck.svg')
    expect([keys(truck), truck.querySelector('.fine').textContent]).toEqual([['Keep a copy'], 'It is not in your project yet. Merging the run brings it in.'])
    const minus = await see('src/icons/minus.svg')
    expect([keys(minus), minus.querySelector('.fine').textContent]).toEqual([['Edit'], 'Your project still has it. Merging the run takes it away.'])
    const plus = await see('src/icons/ui/plus.svg')
    expect(plus.querySelector('.path').textContent).toBe('src/icons/plus.svg')
  })

  it('tells the problems that came with the run from those that went', async () => {
    await start(BEFORE)
    await page.begin({ run: 'k1' })
    const logo = await see('assets/Logo.SVG')
    const [fresh, mended] = [...logo.querySelectorAll('.problems')].map((list) => list.textContent.trim())
    expect(fresh).toContain('On a light ground it can hardly be seen')
    expect(mended).toContain('On a dark ground it can hardly be seen')
  })

  it('shows one on the ground it can be seen on, and what is other on it there too', async () => {
    await start(BEFORE)
    await page.begin({ run: 'k1', file: 'assets/Logo.SVG' })
    expect(studio.ground).toBe('light')
    page.middle()
    expect(page.compared.ground).toBe('dark')
    page.compared.mode = 'marks'
    page.middle()
    expect(marksOf.mock.lastCall[2]).toBe('dark')
    page.path = 'src/icons/bell.svg'
    page.middle()
    expect(page.compared.ground).toBe('light')
  })

  it('keeps a copy among the results, to work on before the run is merged', async () => {
    await start(BEFORE)
    await page.begin({ run: 'k1' })
    await see('src/icons/bell.svg')
    await page.keep(page.one)
    expect(studio.takes.list).toMatchObject([{ title: 'bell', engine: 'run', folder: 'src/icons', about: 'Lighter icons', text: CHANGED['src/icons/bell.svg'] }])
  })

  it('puts the old one back where the run was merged, as a step that can be taken back', async () => {
    await start(MERGED)
    await page.begin({ run: 'k1' })
    const bell = await see('src/icons/bell.svg')
    expect(keys(bell)).toEqual(['Edit', 'Put the old one back'])
    await page.back(page.one)
    expect(disk.text('src/icons/bell.svg')).toBe(BEFORE['src/icons/bell.svg'])
    expect(keys(await see('src/icons/bell.svg'))).toEqual(['Keep a copy'])
    await studio.back()
    expect(disk.text('src/icons/bell.svg')).toBe(CHANGED['src/icons/bell.svg'])
    // One that the run took away comes back too.
    expect(keys(await see('src/icons/minus.svg'))).toEqual(['Bring it back'])
    await page.back(page.one)
    expect(disk.text('src/icons/minus.svg')).toBe(BEFORE['src/icons/minus.svg'])
  })

  it('knows a file whose lines end as Windows ends them, and one that says something else by now', async () => {
    await start({ ...MERGED, 'src/icons/bell.svg': CHANGED['src/icons/bell.svg'].replace(/\n/g, '\r\n'), 'src/icons/truck.svg': icon('<path d="M0 0h24"/>') })
    await page.begin({ run: 'k1' })
    expect(keys(await see('src/icons/bell.svg'))).toEqual(['Edit', 'Put the old one back'])
    const truck = await see('src/icons/truck.svg')
    expect([keys(truck), truck.querySelector('.fine').textContent]).toEqual([['Open yours', 'Keep a copy'], 'Your project’s file says something else by now.'])
  })

  it('takes in what the run does meanwhile, and reads nothing twice', async () => {
    await start(BEFORE)
    await page.begin({ run: 'k1', file: 'src/icons/bell.svg' })
    const bell = page.one
    detail = { ...detail, integration: { base, accepted: tip } }
    await page.load()
    expect(page.one).toBe(bell)
    expect(page.path).toBe('src/icons/bell.svg')
  })
})
