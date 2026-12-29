// What extensions add to the app's own panels (Contract 10): which pieces an extension has, where each
// shows, what its action is filled with, and that every slot a manifest may name is one the app draws.
import { afterEach, describe, expect, it } from 'vitest'
import { harbor } from '@/test/pieces'
import { finding, runSummary, task } from '@/test/runs'
import slots from '@/workbench/slots.json'
import { setHidden } from './extension-hidden'
import { aboutFinding, aboutProject, aboutRun, aboutTask, filled, fits, piecesOf, share, type Piece, type SlotContext, type SlotName } from './extension-pieces'
import type { ManifestPiece } from './extensions'

afterEach(() => void setHidden({}))

const PIECES: ManifestPiece[] = [
  { id: 'ship', slot: 'runs.row', kind: 'key', title: 'Ship it', icon: 'rocket', act: 'ship', fields: { branch: '{context.branch}' }, when: { status: 'done' } },
  { id: 'out', slot: 'runs.row', kind: 'mark', title: 'Its deploy', open: 'deploys' },
  { id: 'log', slot: 'runs.row', kind: 'menu', title: 'Its log', open: 'deploys', state: true },
  { id: 'checks', slot: 'run.sections', kind: 'section', title: 'Deploys', page: 'section.html', height: 120 },
  { id: 'attach', slot: 'composer', kind: 'provider', title: 'From a deploy', open: 'pick' },
]

const ids = (pieces: readonly Piece[]) => pieces.map((p) => p.piece)

describe('piecesOf', () => {
  it('are what an extension that is on adds, as its manifest has them', () => {
    const pieces = piecesOf(harbor(PIECES))
    expect(ids(pieces)).toEqual(['ship', 'out', 'log', 'checks', 'attach'])
    const [ship, out, log, checks, attach] = pieces
    expect(ship).toMatchObject({
      id: 'harbor/ship',
      extension: 'harbor',
      extensionKey: 'user:harbor',
      extensionName: 'Harbor',
      icon: 'kit:rocket',
      when: { status: 'done' },
      act: { action: 'ship', fields: { branch: '{context.branch}' } },
      state: false,
      src: undefined,
    })
    // A mark always asks what it shows; a key or an entry only when its manifest says so.
    expect([out.state, log.state]).toEqual([true, true])
    expect(checks).toMatchObject({ src: '/ext/harbor/KEY/section.html', height: 120 })
    // A composer's opens the page of the panel it names.
    expect(attach).toMatchObject({ src: '/ext/harbor/KEY/pick.html', open: 'pick' })
  })

  it('leaves out what the user hid, and what would open a panel they hid', () => {
    setHidden({ harbor: ['piece:ship', 'panel:deploys'] })
    expect(ids(piecesOf(harbor(PIECES)))).toEqual(['checks', 'attach'])
  })

  it('adds nothing for an extension that is off, waits for an OK, or has no address yet', () => {
    expect(piecesOf(harbor(PIECES, { state: 'off' }))).toEqual([])
    expect(piecesOf(harbor(PIECES, { state: 'consent' }))).toEqual([])
    expect(piecesOf(harbor(PIECES, { frame: undefined }))).toEqual([])
  })
})

describe('a piece in its slot', () => {
  const [ship, out] = piecesOf(harbor(PIECES))

  it('shows where what its when names is so', () => {
    expect(fits(ship, { status: 'done' })).toBe(true)
    expect(fits(ship, { status: 'running' })).toBe(false)
    expect(fits(ship, {})).toBe(false)
    expect(fits(out, {})).toBe(true)
    // "" is a value: a run with no branch.
    expect(fits({ ...ship, when: { branch: '' } }, { status: 'done' })).toBe(true)
  })

  it('fills its action’s fields from what the slot is about, and nothing else', () => {
    const context = { run: 'k1', branch: 'forge/x-integration' }
    expect(filled({ branch: '{context.branch}', note: 'run {context.run}, {context.goal}.', plain: '{run}' }, context)).toEqual({
      branch: 'forge/x-integration',
      note: 'run k1, .',
      plain: '{run}',
    })
  })

  it('stands as a key up to two of an extension; the rest and the entries are in More', () => {
    const one = (extension: string, piece: string, kind: Piece['kind']) => ({ piece: { ...ship, extension, piece, kind } })
    const shown = [one('a', 'k1', 'key'), one('a', 'e1', 'menu'), one('a', 'k2', 'key'), one('b', 'k1', 'key'), one('a', 'k3', 'key'), one('a', 'm1', 'mark')]
    const { keys, more } = share(shown)
    const names = (list: typeof shown) => list.map(({ piece }) => `${piece.extension}/${piece.piece}`)
    expect(names(keys)).toEqual(['a/k1', 'a/k2', 'b/k1'])
    expect(names(more)).toEqual(['a/e1', 'a/k3'])
  })
})

// Every slot, by its name in the code: a slot the list gains without a line here does not build.
const SLOTS: Record<SlotName, SlotContext | null> = {
  'app.header': aboutProject('/src/api'),
  'runs.row': aboutRun(runSummary()),
  'run.header': aboutRun(runSummary()),
  'run.sections': aboutRun(runSummary()),
  'task.row': aboutTask('/src/api', 'k1', task()),
  'task.actions': aboutTask('/src/api', 'k1', task()),
  'needs-you.item': null, // written in place (panels/needs-you.tsx)
  'finding.row': aboutFinding('/src/api', finding() as never),
  'project.row': aboutProject('/src/api'),
  'project.sections': aboutProject('/src/api'),
  'diff.toolbar': null, // written in place (panels/diff.tsx)
  composer: null, // written in place (workbench/AttachFrom.tsx)
}

const sources = import.meta.glob<string>(['../panels/*.tsx', '../workbench/*.tsx', '!**/*.test.tsx'], { query: '?raw', import: 'default', eager: true })

describe('the slots', () => {
  it('a manifest may name are the ones the app knows, each with the context it says', () => {
    expect(slots.map((s) => s.name).sort()).toEqual(Object.keys(SLOTS).sort())
    for (const slot of slots) {
      const context = SLOTS[slot.name as SlotName]
      if (context) expect({ [slot.name]: Object.keys(context) }).toEqual({ [slot.name]: slot.context })
    }
  })

  it('are all drawn, with every kind they take', () => {
    // How each kind is drawn: a row's keys and marks through useRowSlot, its menu through useRowMenu, a
    // header's through usePlaced, a section by PieceSections.
    const code = Object.values(sources).join('\n')
    const drawn = (slot: string) => ['usePlaced(', 'useRowSlot('].some((use) => code.includes(`${use}'${slot}'`))
    for (const { name, kinds } of slots) {
      if (kinds.includes('section')) expect(code, name).toContain(`<PieceSections slot="${name}"`)
      else expect(drawn(name), name).toBe(true)
      // A list's rows have a menu, which the keyboard needs for their keys.
      if (name.endsWith('.row')) expect(code.replace(/\(\s+/g, '('), name).toContain(`useRowMenu('${name}'`)
    }
  })

  it('says the run’s own branch and the one it started from, and cuts a goal as long as a page', () => {
    expect(aboutRun(runSummary({ goal: 'x'.repeat(5000) }))).toEqual({
      project: '/src/payments-api',
      run: 'k1',
      status: 'running',
      branch: 'forge/20261216-101744-52e6-integration',
      base: 'main',
      goal: 'x'.repeat(2000),
    })
    // Only a plan's run lands on a branch of its own.
    expect(aboutRun(runSummary({ kind: 'solo', run_id: null, repo_branch: null }))).toMatchObject({ branch: '', base: '' })
  })
})
