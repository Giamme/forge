// How the reviews of a project see its pages, in words; what the app asks forge for; and what a look now has found.
import { describe, expect, it } from 'vitest'
import { ended, looked, seen, served, unseen as nobody, WHY } from '@/test/project-screens'
import { howSeen, letStart, lookNoMore, lookNow, pagesOf, passedOver, PlanScreens, ProjectScreens, serverSaid, startNothing, triedIn, unseen, willSee } from './project-screens'
import { problemsOf } from './shape'

const shop = { id: 'p1', name: 'shop' }

describe('how the reviews see the pages of a project', () => {
  it.each([
    ['its files', seen(), 'forge opens the pages from their files.'],
    ['its files, where it has a server too', seen({ offer: 'npm run dev' }), 'forge opens the pages from their files. Do they need the project’s own server, `npm run dev`? Then pick Server.'],
    ['its server', served(), 'forge starts `npm run dev` in a throwaway copy of the project for that, and opens the pages there.'],
    ['a script of its own', seen({ by: 'hook' }), 'The project’s own .forge/screenshots takes them, for each task with a Screens section in its brief.'],
    ['nobody, for its server', nobody(), "Nobody sees them now: they need the project's own server (`npm run dev`), which nobody has allowed forge to start."],
    ['nobody, for the browser', nobody({ offer: null, why: 'there is no Chrome, Chromium, Edge or Brave on this computer' }), 'Nobody sees them now: there is no Chrome, Chromium, Edge or Brave on this computer.'],
    ['nobody, for how it starts', nobody({ offer: null, why: 'it has no index.html, and nothing says how its server is started' }), 'Nobody sees them now: the project has no index.html, and nothing says how its server is started.'],
    ['nobody, as the user said', nobody({ off: true, offer: null, why: 'it is turned off for this project', setting: 'off' }), 'That is turned off here: its reviewers read the code alone.'],
    ['nothing, for it has none', nobody({ pages: false, offer: null }), 'forge knows of no web pages in this one.'],
  ])('is said of %s', (_, state, words) => {
    expect(howSeen(state)).toBe(words)
  })

  it('is said of the tasks of a plan, before it runs', () => {
    expect(willSee(['a'], seen())).toBe('forge opens the pages that a changes and tries their buttons, for the reviews.')
    expect(willSee(['a', 'c'], served())).toBe(
      'forge opens the pages that a and c change and tries their buttons, for the reviews. It starts `npm run dev` for that, in a throwaway copy of the project.',
    )
    expect(willSee(['a'], seen({ by: 'hook' }))).toBe('The project’s own .forge/screenshots takes pictures of the pages that a changes, for their reviews.')
    expect(passedOver(['a'])).toBe('The project’s own .forge/screenshots takes no picture of the pages that a changes: its brief has no Screens section.')
    expect(passedOver(['a', 'b'])).toBe('The project’s own .forge/screenshots takes no picture of the pages that a and b change: their briefs have no Screens section.')
    expect(unseen('will see its pages', null)).toBe('Nobody will see its pages.')
    expect(unseen('will see its pages', WHY)).toBe("Nobody will see its pages: they need the project's own server (`npm run dev`), which nobody has allowed forge to start.")
  })

  it('takes forge at its word: nothing is missing, and more is no harm', () => {
    expect(problemsOf(ProjectScreens, { ...seen(), later: 1 })).toEqual([])
    expect(problemsOf(PlanScreens, { ...nobody(), setting: undefined, tasks: ['a'], unasked: [] })).toEqual([])
    expect(problemsOf(ProjectScreens, {})).not.toEqual([])
  })
})

describe('what the app asks forge for', () => {
  it('passes the command that it shows, and none where none is needed', () => {
    expect(letStart(shop, 'npm run dev').request).toEqual({ kind: 'screens.on', project: 'p1', start: 'npm run dev' })
    expect(startNothing(shop, false).request).toEqual({ kind: 'screens.auto', project: 'p1' })
    expect(lookNoMore(shop).request).toEqual({ kind: 'screens.off', project: 'p1' })
    expect(lookNow(shop, 'npm run dev', () => {}).request).toEqual({ kind: 'screens.try', project: 'p1', start: 'npm run dev' })
    expect(lookNow(shop, null, () => {}).request).toEqual({ kind: 'screens.try', project: 'p1' })
  })

  it('says what comes back on, where all of it was off', () => {
    expect([startNothing(shop, true), startNothing(shop, false)].map(({ title, action }) => [title, action])).toEqual([
      ['Look at the pages of shop again?', 'Turn it on again'],
      ['Look at the pages of shop without its server?', 'Look at its files'],
    ])
  })
})

describe('a look now', () => {
  it('has the pages that it took, each look at an address of its own', () => {
    const covered = 'A click on “Buy” does not reach it.'
    const state = ended('screens.try', 0, looked([covered], []))
    const tried = triedIn(state)!
    const pages = pagesOf('p1', 'c1', tried)
    expect(pages.map(({ name, wide, narrow, looks }) => [name, wide, narrow, looks.map(({ address, notes }) => [address, notes])])).toEqual([
      ['Start page', 1280, false, [['/app/screens/p1/look/index-1280.png?of=c1', [covered]]]],
      ['Start page', 390, true, [['/app/screens/p1/look/index-390-1.png?of=c1', []]]],
    ])
    expect(pagesOf('p1', 'c2', tried)[0].looks[0].address).toBe('/app/screens/p1/look/index-1280.png?of=c2')
    expect(serverSaid('p1', 'c1')).toBe('/app/screens/p1/look/look.log?of=c1')
  })

  it('has the reason where no page opened, and nothing where it never came to look', () => {
    expect(triedIn(ended('screens.try', 1, { status: 'failed', reason: '`npm run dev` ended by itself (exit 1)', images: [], dir: '/state' }))).toMatchObject({
      status: 'failed',
      reason: '`npm run dev` ended by itself (exit 1)',
    })
    expect(triedIn(ended('screens.try', 3, { by: null, why: 'it is turned off for this project', error: 'it is turned off' }))).toBeNull()
    expect(triedIn(ended('screens.try', 1))).toBeNull()
  })
})
