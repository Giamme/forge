// What the page says of a newer Forge: what is out, what came while the app ran, and the question of the key Update, which says
// where each way of having forge gets what the update brings.
import { describe, expect, it } from 'vitest'
import { withForge } from '@/test/harnesses'
import { newForge, newsOf, newsWord, notesOf, updateForgeAsk } from './forge-update'

describe('the news of Forge', () => {
  it('is what came while the app ran, what is out, or that there is nothing', () => {
    expect(newsOf(undefined, '')).toEqual({ kind: 'unsaid' })
    expect(newsOf(withForge(), '')).toEqual({ kind: 'ready', version: '0.25' })
    expect(newsOf(withForge(), '0.25')).toEqual({ kind: 'skipped', version: '0.25' })
    expect(newsOf(withForge({}, { version: '0.26' }), '0.25')).toEqual({ kind: 'ready', version: '0.26' }) // a skip is of one version
    expect(newsOf(withForge({}, { version: '0.24', state: 'current', checked: 7 }), '')).toEqual({ kind: 'current', read: 7 })
    expect(newsOf(withForge({ version: '0.25' }), '')).toEqual({ kind: 'apart', version: '0.25' }) // forge was updated in a terminal
    expect(newsOf(withForge({ version: '0.25', next: '0.25' }), '')).toEqual({ kind: 'next', version: '0.25' })
  })

  it('says why nobody knows, or knows only what was so before', () => {
    const missed = 'not checked again: npm could not be reached'
    expect(newsOf(withForge({}, { version: '0.24', state: 'current', checked: 7, detail: missed }), '')).toEqual({ kind: 'current', read: 7, missed })
    expect(newsOf(withForge({}, { state: 'offline', detail: 'npm could not be reached' }), '')).toEqual({ kind: 'unsaid', why: 'npm could not be reached' })
    expect(newsOf({ ...withForge(), newest: {} }, '')).toEqual({ kind: 'unsaid', why: undefined })
  })

  it('has a word for the frame where there is something to do', () => {
    const { self } = withForge({ next: '0.25' })
    expect(newsWord({ kind: 'next', version: '0.25' }, self)).toBe('Forge 0.25 is here')
    expect(newsWord({ kind: 'ready', version: '0.25' }, self)).toBe('Forge 0.25 is out')
    expect(newsWord({ kind: 'apart', version: '0.25' }, self)).toBe('The app is still 0.24')
    for (const kind of ['skipped', 'current', 'unsaid'] as const) expect(newsWord({ kind, version: '0.25' }, self), kind).toBe('')
  })

  it('names the Forge that came by its version, or as another build', () => {
    expect(newForge(withForge({ next: '0.25' }).self)).toBe('Forge 0.25')
    expect(newForge(withForge({ next: '0.24' }).self)).toBe('a newer build of Forge') // built again from the same version
    expect(newForge(withForge({ app: 'dev', next: 'dev' }).self)).toBe('a newer build of Forge')
    expect(newForge(undefined)).toBe('a newer build of Forge')
    // Right after an update the app does not say yet what came. What it says then counts.
    expect(newForge(withForge().self, '0.25')).toBe('Forge 0.25')
    expect(newForge(withForge({ next: '0.24' }).self, '0.25')).toBe('a newer build of Forge')
  })

  it('leads to what is new in a released version only', () => {
    expect(notesOf('0.25')).toBe('https://github.com/Giamme/forge/releases/tag/v0.25')
    expect(notesOf('1.0.2')).toBe('https://github.com/Giamme/forge/releases/tag/v1.0.2')
    for (const own of ['dev', '0.25-rc1', '', undefined]) expect(notesOf(own), `${own}`).toBeUndefined()
  })
})

describe('the question of an update of Forge', () => {
  const git = { id: 'git', name: 'a checkout' }
  const later = 'Agents at work are waited for, and Forge starts again only when you say so.'

  it.each([
    ['from npm', {}, `forge comes from npm, and the app from its release, about 40 MB. ${later}`],
    ['from npm, with an app from elsewhere', { comes: undefined }, 'forge comes from npm. Agents at work are waited for.'],
    ['from a checkout', { channel: git }, `The checkout moves on to the newest of its branch, and the app comes from its release, about 40 MB. ${later}`],
    ['from a checkout that builds its app', { channel: git, comes: 'build' }, `The checkout moves on to the newest of its branch, and the app is built from the checkout. ${later}`],
    ['from a checkout, with an app from elsewhere', { channel: git, comes: undefined }, 'The checkout moves on to the newest of its branch. Agents at work are waited for.'],
    ['of the app alone', { version: '0.25' }, `forge is 0.25 already. The app that goes with it comes from its release, about 40 MB. ${later}`],
    ['of the app alone, built here', { version: '0.25', channel: git, comes: 'build' }, `forge is 0.25 already. The app that goes with it is built from the checkout. ${later}`],
  ] as const)('says where it comes from: %s', (_, self, text) => {
    const ask = updateForgeAsk(withForge(self), '0.25')
    expect(ask).toMatchObject({ title: 'Update Forge to 0.25?', text, action: 'Update', request: { kind: 'harness.update', harness: 'forge' }, wait: true })
    // What came with it starts with the app: that question follows at once, and nothing does where only forge moved on.
    const app = !('comes' in self) || self.comes !== undefined
    expect(!!ask.closeOnDone).toBe(app)
    expect(!!ask.goOn).toBe(app)
  })
})
