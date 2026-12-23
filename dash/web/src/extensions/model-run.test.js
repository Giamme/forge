// The models that a run of Forge changed: what git says of them, what is another between two versions of one, and how the
// page shows it.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { write as writeScene } from '../../../extensions/model/doc/format.js'
import { changesOf, differences, fieldsOf, textsOf } from '../../../extensions/model/doc/run.js'
import { find } from '../../../extensions/model/doc/scene.js'
import { Outliner } from '../../../extensions/model/view/outliner.js'
import { Version, openRun, strip, told } from '../../../extensions/model/view/versions.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { gitProject } from './git-project.js'
import { sceneOf } from './model-kit.js'

const lamp = (more = {}) => sceneOf([
  { name: 'Lamp', children: [{ name: 'Foot', shape: 'cylinder', material: 'enamel' }, { name: 'Shade', shape: 'cylinder', position: [0, 1, 0], material: 'enamel' }] },
  { name: 'Pencil', shape: 'box' },
], { materials: { enamel: { color: '#cc3311' } }, clips: { nod: { length: 1, tracks: [{ object: 'Shade', property: 'rotation', keys: [{ time: 0, value: [0, 0, 0] }, { time: 1, value: [0, 0, 20] }] }] } }, ...more })
const brass = () => {
  const { objects: [group], clips } = lamp()
  group.children[1] = { ...group.children[1], position: [0, 1.2, 0] }
  return sceneOf([group, { name: 'Eraser', shape: 'box' }], { materials: { enamel: { color: '#d9a441' }, rubber: { color: '#222222' } }, clips: { nod: { ...clips.nod, length: 2 } } })
}
const at = (name) => `models/${name}/scene.json`
const BEFORE = { 'readme.md': 'The game.\n', [at('lamp')]: writeScene(lamp()), [at('rocket')]: writeScene(sceneOf([{ name: 'Hull', shape: 'cylinder' }])), [at('small boat')]: writeScene(sceneOf([{ name: 'Boat', shape: 'box', size: [1, 0.4, 0.5] }])) }
const CHANGED = {
  'readme.md': 'The game, with a friendlier lamp.\n',
  'models/lamp/lamp.glb': 'no model of its own',
  [at('lamp')]: writeScene(brass()),
  [at('rocket')]: null,
  [at('small boat')]: null,
  [at('boat 2')]: BEFORE[at('small boat')],
  [at('cup')]: writeScene(sceneOf([{ name: 'Bowl', shape: 'sphere' }])),
}

let project
let base
let detail
const runs = { get: vi.fn(async () => ({ run: detail })), follow: vi.fn(async () => ({})) }
const bridge = () => ({ runs, act: project.actOf('model') })
beforeAll(() => {
  project = gitProject()
  base = project.commit(BEFORE)
  project.git('checkout', '-q', '-b', 'forge/r1-integration')
  project.commit(CHANGED)
  project.git('checkout', '-q', 'main')
})
afterAll(() => project.remove())
beforeEach(() => {
  detail = { run_id: 'r1', goal: 'A friendlier lamp', integration: { base, accepted: null }, final_review: null, base: null }
})
const ALL = [['moved', 'models/boat 2', 'models/small boat'], ['new', 'models/cup'], ['changed', 'models/lamp'], ['gone', 'models/rocket']]
const brief = (list) => list.map(({ how, path, was }) => [how, path, ...(was && was !== path ? [was] : [])]).sort((a, b) => (a[1] < b[1] ? -1 : 1))

describe('the models that a run changed', () => {
  it('are those that git finds others on its branch, each a folder', async () => {
    const { goal, list } = await changesOf(bridge(), { run: 'k1' })
    expect(goal).toBe('A friendlier lamp')
    expect(brief(list)).toEqual(ALL)
  })

  it('are there once the run was merged and its branch is gone, and are none before it has work', async () => {
    const accepted = project.git('rev-parse', 'forge/r1-integration')
    detail = { ...detail, run_id: 'r2', integration: { base, accepted } }
    expect(brief((await changesOf(bridge(), { run: 'k1' })).list)).toEqual(ALL)
    detail = { ...detail, integration: { base, accepted: null } }
    expect(await changesOf(bridge(), { run: 'k1' })).toEqual({ goal: 'A friendlier lamp', list: [] })
  })

  it('have the text of both sides', async () => {
    const { list } = await changesOf(bridge(), { run: 'k1' })
    const came = vi.fn()
    await textsOf(bridge(), list, came)
    expect(came).toHaveBeenCalledTimes(4)
    const of = Object.fromEntries(list.map((one) => [one.path, one]))
    expect([of['models/lamp'].before, of['models/lamp'].after]).toEqual([BEFORE[at('lamp')], CHANGED[at('lamp')]])
    expect([of['models/cup'].before, of['models/cup'].after]).toEqual([null, CHANGED[at('cup')]])
    expect([of['models/rocket'].before, of['models/rocket'].after]).toEqual([BEFORE[at('rocket')], null])
    expect(of['models/boat 2'].before).toBe(of['models/boat 2'].after)
  })

  it('wait their turn when the app has its hands full', async () => {
    const act = bridge().act
    let busy = 3
    const some = vi.fn((...args) => (busy-- > 0 ? Promise.reject(Object.assign(new Error('busy'), { kind: 'busy' })) : act(...args)))
    expect(brief((await changesOf({ runs, act: some }, { run: 'k1' })).list)).toEqual(ALL)
  })
})

describe('what is another between two versions', () => {
  it('is told of objects, materials and movements by their names', () => {
    expect(differences(lamp(), brass())).toEqual({
      objects: { came: ['Eraser'], went: ['Pencil'], changed: ['Shade'] },
      looks: { came: ['rubber'], went: [], changed: ['enamel'] },
      clips: { came: [], went: [], changed: ['nod'] },
      world: false,
    })
    expect(differences(null, lamp()).objects.came).toEqual(['Lamp', 'Foot', 'Shade', 'Pencil'])
    expect(differences(lamp(), lamp({ world: { light: 'night' } }))).toMatchObject({ objects: { came: [], went: [], changed: [] }, world: true })
  })

  it('counts a part that lies in another group, and not the group for its parts', () => {
    const now = sceneOf([{ name: 'Lamp', children: [{ name: 'Foot', shape: 'cylinder', material: 'enamel' }] }, { name: 'Shade', shape: 'cylinder', position: [0, 1, 0], material: 'enamel' }, { name: 'Pencil', shape: 'box' }], { materials: { enamel: { color: '#cc3311' } } })
    expect(differences(lamp(), now).objects).toEqual({ came: [], went: [], changed: ['Shade'] })
  })

  it('names the fields', () => {
    expect(fieldsOf({ name: 'A', position: [0, 0, 0], shape: 'box' }, { name: 'A', position: [0, 0, 0], size: [1, 1, 1], shape: 'box', children: [] })).toEqual(['size'])
  })
})

describe('a model as a run left it', () => {
  const studioOf = () => {
    const studio = {
      bridge: bridge(), went: 0, library: { model: (path) => (path === 'models/lamp' ? { path } : null) },
      enter: vi.fn((doc) => (studio.doc = doc)), open: vi.fn(async () => {}), pick: vi.fn(), show: vi.fn(), keep: vi.fn(), draw: vi.fn(), say: vi.fn(), attempt: (work) => work(),
    } // prettier-ignore
    return studio
  }
  const see = (what) => {
    const el = document.createElement('div')
    render(what, el)
    return el
  }
  const words = (el) => el.textContent.replace(/\s+/g, ' ').trim()

  it('opens at the one that was asked for, or at the first', async () => {
    const studio = studioOf()
    await openRun(studio, 'k1', 'models/cup')
    expect(studio.doc).toMatchObject({ fixed: true, name: 'cup', path: 'models/cup/scene.json', side: 'after', both: false, says: 'New', marks: [], undoes: null })
    await openRun(studio, 'k1')
    expect(studio.doc).toMatchObject({ name: 'lamp', both: true })
    expect(studio.doc.folder).not.toBe('models/lamp') // the project has another of that name
  })

  it('stays where the person went in the meantime', async () => {
    const studio = studioOf()
    const opened = openRun(studio, 'k1')
    studio.went++
    await opened
    expect(studio.enter).not.toHaveBeenCalled()
  })

  it('says so when the run changed none', async () => {
    const studio = studioOf()
    detail = { ...detail, run_id: 'none' }
    await openRun(studio, 'k1')
    expect(studio.say).toHaveBeenCalledWith('The run changed no models', undefined, 'amber')
  })

  it('has two sides, with what is another marked on each', async () => {
    const studio = studioOf()
    await openRun(studio, 'k1', 'models/lamp')
    const { doc } = studio
    expect(doc.marks.sort()).toEqual(['Eraser', 'Foot', 'Shade']) // the foot wears the enamel
    expect(doc.says).toBe('Eraser new, Shade changed, Pencil gone, material rubber new, material enamel changed, movement nod changed')
    doc.turn('before')
    expect(doc.marks.sort()).toEqual(['Foot', 'Pencil', 'Shade'])
    expect(doc.text).toBe(BEFORE[at('lamp')])
  })

  it('is told line by line, and a line shows its thing on the side that has it', async () => {
    const studio = studioOf()
    await openRun(studio, 'k1', 'models/lamp')
    const el = see(told(studio, null))
    expect([...el.querySelectorAll('li')].map(words)).toEqual(['Erasernew', 'Shadeplace', 'Pencilgone', 'rubbernew', 'enamelcolour', 'nodchanged'])
    const [eraser, , pencil, , enamel, nod] = el.querySelectorAll('button')
    eraser.click()
    expect([studio.doc.side, studio.pick.mock.lastCall]).toEqual(['after', [['Eraser']]])
    pencil.click()
    expect([studio.doc.side, studio.pick.mock.lastCall]).toEqual(['before', [['Pencil']]])
    expect(studio.marks).toContain('Pencil')
    enamel.click()
    expect(studio).toMatchObject({ pane: 'materials', look: 'enamel', doc: { side: 'before' } })
    nod.click()
    expect(studio.show).toHaveBeenCalledWith({ clip: 'nod' })
  })

  it('is marked in the list of its objects, also on a group that is closed', async () => {
    const studio = studioOf()
    await openRun(studio, 'k1', 'models/lamp')
    const list = new Outliner(Object.assign(studio, { marks: studio.doc.marks, open_: new Set(['Lamp']) }), document.createElement('div'), {})
    const tones = () => Object.fromEntries(['Lamp', 'Foot', 'Eraser'].map((name) => [name, list.row(find(studio.doc.scene, name).object, 0).tone]))
    expect(tones()).toEqual({ Lamp: undefined, Foot: 'new', Eraser: 'new' })
    studio.open_.clear()
    expect(tones()).toEqual({ Lamp: 'new', Foot: 'new', Eraser: 'new' })
  })

  it('leads from one to the next, and to the model of the project', async () => {
    const studio = studioOf()
    await openRun(studio, 'k1', 'models/lamp')
    expect(words(see(strip(studio)))).toBe('1 of 4 Open the model')
    see(strip(studio)).querySelector('[aria-label="The next one"]').click()
    await vi.waitFor(() => expect(studio.doc.name).toBe('cup'))
    expect(words(see(strip(studio)))).toBe('New 2 of 4') // the project has no cup yet
    see(strip(studio)).querySelector('[aria-label="The one before"]').click()
    await vi.waitFor(() => expect(studio.doc.name).toBe('lamp'))
    see(strip(studio)).querySelector('.fd-key').click()
    expect(studio.open).toHaveBeenCalledWith('models/lamp')
  })

  it('shows what there is of a file that does not read', () => {
    const doc = new Version({ path: 'models/x', was: 'models/x', how: 'changed', before: writeScene(lamp()), after: '{' }, { id: 'k', goal: '', list: [] })
    expect(doc.problems[0].where).toBe('the file')
    expect(doc.scene.objects).toEqual([])
    doc.turn('before')
    expect(doc.scene.objects).toHaveLength(2)
  })
})
