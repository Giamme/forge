import { describe, expect, it } from 'vitest'
import type { Shot, Task, TaskDetail } from '@/lib/forge'
import { askedFor, merged, partTask, planGroup, reviewed, finalReview, runDetail, shot, shots, splitTask, task, taskDetail } from '@/test/runs'
import {
  aboutPictures,
  notesInWords,
  notesOf,
  pageName,
  pagesBy,
  pictured,
  placesOf,
  placesOfGroup,
  placesOfReview,
  screensOf,
  screensOfGroup,
  screensOfReview,
  screensOfRun,
  seenWith,
  unseenIn,
  unseenInWords,
  unseenOf,
  whereOf,
  type Pictures,
} from './looks'

const place = '/api/runs/k1/tasks/cart'
const start = shot('1-start.png', { title: 'The start page', state: 'empty' })
const phone = shot('2-phone.png', { width: 390, title: 'The start page on a phone' })
const cart = shot('3-cart.png', { title: 'The cart', route: '/cart' })
const seen = (over: Partial<TaskDetail>) => screensOf(place, taskDetail(over))
const there = { images: 1, taking: null, at: 1 }

describe('the pages of a task', () => {
  it('have their looks from the oldest to the newest', () => {
    const { screens } = seen({
      screenshots: merged([start]),
      review_screens: reviewed({ before: [start], after: [start] }, { attempt: '2' }),
      capture_request: askedFor([start], 'the start page at 1280'),
    })
    expect(screens).toHaveLength(1)
    expect(screens[0]).toMatchObject({ name: 'The start page', route: '/', width: '1280 wide', wide: 1280, narrow: false })
    expect(screens[0].looks.map(({ of, name, about }) => [of, name, about])).toEqual([
      ['before', 'Before', 'As it was before the task.'],
      ['work', 'At work', 'Its implementer asked to see it. “the start page at 1280”'],
      ['review', 'In review', 'What the reviewer of try 2 saw.'],
      ['merged', 'Merged', 'With the task merged, and all that was merged before it.'],
    ])
    expect(screens[0].looks.map(({ state }) => state)).toEqual(Array(4).fill('empty'))
    // A state that says nothing is none.
    expect(seen({ screenshots: merged([shot('1.png', { state: 'default' })]) }).screens[0].looks[0].state).toBeNull()
  })

  it('are read at addresses that change with each new capture', () => {
    const at = (ended: number) =>
      screensOf('/api/runs/k%201/tasks/cart%2Fa', taskDetail({ screenshots: merged([shot('1 a&b.png')], { ended }), review_screens: reviewed({ before: [shot('1 a&b.png')] }, { ended }) })).screens[0].looks.map(
        ({ address }) => address,
      )
    expect(at(7)).toEqual(['/api/runs/k%201/tasks/cart%2Fa/qa-screens/before/1%20a%26b.png?v=7', '/api/runs/k%201/tasks/cart%2Fa/screenshots/1%20a%26b.png?v=7'])
    expect(at(8)).not.toEqual(at(7))
  })

  it('stand in the order of the newest pictures, and one that is not in them comes after', () => {
    const { screens } = seen({ screenshots: merged([phone, start]), review_screens: reviewed({ before: [shot('0-old.png')], after: [start, phone] }) })
    expect(screens.map(({ id }) => id)).toEqual(['2-phone.png', '1-start.png', '0-old.png'])
    expect(screens[2].looks.map(({ of }) => of)).toEqual(['before'])
  })

  it.each<[string, Partial<Shot>, string]>([
    ['1-start.png', { title: '  the board, open ' }, 'The board, open'],
    ['03_check-out page.png', {}, 'Check out page'],
    ['7.png', { route: '/cart' }, '/cart'],
    ['screenshot-2.png', { route: '/cart' }, '/cart'],
    ['12.png', { route: null }, '12.png'],
    ['7.png', {}, 'Start page'],
    // As forge names those it takes itself: after the page's address, the window and what was pressed.
    ['index-1280.png', {}, 'Start page'],
    ['index-390-after-pressing-start-night.png', { width: 390 }, 'Start page'],
    ['about-html-1280.png', { route: '/about.html' }, 'About'],
    ['shop-cart-390.png', { route: '/shop/cart', width: 390 }, 'Shop cart'],
    ['year-2012-1280.png', { route: '/year/2012' }, 'Year 2012'],
    ['board-12800.png', {}, 'Board 12800'],
  ])('are named so that one knows them: %s %j', (file, over, name) => {
    expect(seen({ screenshots: merged([shot(file, over)]) }).screens[0].name).toBe(name)
  })

  it.each<[Shot['width'], string | null, boolean]>([
    [390, '390 wide', true],
    ['390px', '390 wide', true],
    ['1024', '1024 wide', false],
    ['a tablet', 'a tablet', false],
    [null, null, false],
  ])('say how wide the window was: %j', (width, says, narrow) => {
    expect(seen({ screenshots: merged([shot('1.png', { width })]) }).screens[0]).toMatchObject({ width: says, narrow })
  })

  it('are none where forge took no picture, and with an older forge', () => {
    expect(seen({})).toEqual({ screens: [], wanted: [] })
    expect(seen({ screenshots: null, review_screens: null, capture_request: null })).toEqual({ screens: [], wanted: [] })
  })
})

describe('the pictures that a brief names', () => {
  const wants = (...references: { file: string; path: string | null; note: string | null }[]) =>
    seen({ screenshots: merged([start, phone]), review_screens: reviewed({}, { references }) })

  it('are held against every page where there is one, and stand after the pages', () => {
    const { screens, wanted } = wants({ file: 'design.jpg', path: 'docs/design.jpg', note: 'the start page as drawn' })
    expect(wanted).toMatchObject([{ name: 'The start page as drawn', width: null, looks: [{ of: 'wanted', name: 'Wanted', about: 'From its brief: docs/design.jpg.' }] }])
    expect(wanted[0].looks[0].address).toBe('/api/runs/k1/tasks/cart/qa-screens/reference/design.jpg?v=1765900320')
    expect(screens.map((screen) => screen.wanted)).toEqual([wanted[0].looks[0], wanted[0].looks[0]])
  })

  it('belong to the page of the same name where there are more', () => {
    const { screens, wanted } = wants({ file: '2-phone.jpg', path: null, note: null }, { file: 'footer.png', path: null, note: null })
    expect(screens.map((screen) => screen.wanted?.address)).toEqual([undefined, wanted[0].looks[0].address])
    expect(wanted.map(({ name, looks }) => [name, looks[0].about])).toEqual([
      ['Phone', 'From its brief.'],
      ['Footer', 'From its brief.'],
    ])
  })
})

describe('what there is to say of the pictures', () => {
  const about = (over: Partial<TaskDetail>, own: Pick<Task, 'id' | 'screens'> = { id: 'cart' }, kind: 'plan' | 'solo' = 'plan') =>
    aboutPictures(taskDetail(over), placesOf({ kind }, own), !!own.screens?.taking)
  const broke = (reason: string | null, status = 'failed') => ({ ...shots(), status, reason })

  it('is nothing where all of them came', () => {
    expect(about({ screenshots: merged([start]), review_screens: reviewed({ before: [start], after: [start] }) }, { id: 'cart', screens: there })).toEqual([])
    expect(about({})).toEqual([])
  })

  it('is that forge takes more', () => {
    expect(about({}, { id: 'cart', screens: { images: 0, taking: 5, at: null } })).toEqual(['forge takes pictures of it now.'])
  })

  it('is what went wrong after the merge, and where to read more', () => {
    expect(about({ screenshots: merged([], { status: 'failed', reason: 'the hook exited 1' }) }, { id: 'cart/totals' })).toEqual([
      "No picture came after the merge: .forge/screenshots exited 1. What it printed is in tasks/cart/sub/tasks/totals/screenshots/hook.log in the run's folder.",
    ])
    expect(about({ screenshots: merged([start], { status: 'timeout', reason: 'the hook ran past 600s and was stopped' }) })).toEqual([
      "Not all pictures came after the merge: .forge/screenshots ran past 600s and was stopped. What it printed is in tasks/cart/screenshots/hook.log in the run's folder.",
    ])
    expect(about({ screenshots: merged([], { status: 'failed', reason: 'no worktree could be made.' }) })).toEqual(['No picture came after the merge: no worktree could be made.'])
    expect(about({ screenshots: merged([], { status: 'failed' }) })).toEqual(['No picture came after the merge.'])
  })

  it('is what its review lacked, for as long as there is nothing newer', () => {
    const lacked = reviewed({}, { after: broke('the hook exited 2'), before: broke('the hook exited 2') })
    expect(about({ review_screens: lacked })).toEqual(["No picture came for its review: .forge/screenshots exited 2. What it printed is in tasks/cart/qa-screens/after.log in the run's folder."])
    expect(about({ review_screens: lacked, screenshots: merged([start]) })).toEqual([])
    expect(about({ review_screens: reviewed({ after: [start] }, { before: broke('the hook wrote no PNG into its out dir') }) })).toEqual([
      "No picture came of how it was before: .forge/screenshots wrote no PNG into its out dir. What it printed is in tasks/cart/qa-screens/before.log in the run's folder.",
    ])
  })

  it('names the folder where what a script printed is, whoever it was for', () => {
    const lacked = { review_screens: reviewed({}, { after: broke('the hook exited 2') }) }
    const log = (said: string[]) => said[0].match(/is in (.*) in the run's folder/)?.[1]
    expect(log(about(lacked, { id: 'solo' }, 'solo'))).toBe('screens/after.log')
    expect(log(aboutPictures(lacked, placesOfGroup({ id: 'shop' })))).toBe('groups/shop/screens/after.log')
    expect(log(aboutPictures(lacked, placesOfReview(finalReview())))).toBe('final-review-1765900500-7/screens/after.log')
    expect(log(aboutPictures(lacked, placesOfReview(finalReview({ name: 'integrate-1765900500-7', source: 'integrate' }))))).toBe('integrate-1765900500-7/final-review/screens/after.log')
  })

  it('is that there was nothing to see, until something newer shows it', () => {
    const same = { ...reviewed({})!, status: 'same' }
    expect(about({ review_screens: same })).toEqual(['Its reviewer got no pictures: the pages look the same with the change and without it.'])
    expect(about({ review_screens: same, screenshots: merged([start]) })).toEqual([])
  })

  it('is not that nobody could look, which is told apart, with what would let forge do it', () => {
    const unseen = { ...reviewed({})!, status: 'unseen', reason: 'its pages need a server', offer: 'npm run dev' }
    expect(about({ review_screens: unseen })).toEqual([])
    expect(unseenOf(taskDetail({ review_screens: unseen }))).toEqual({ reason: 'its pages need a server', offer: 'npm run dev' })
    expect(unseenOf(taskDetail({ review_screens: unseen, screenshots: merged([start]) }))).toBeNull()
    expect(unseenOf(taskDetail({ review_screens: reviewed({ after: [start] }) }))).toBeNull()
    expect(unseenOf(taskDetail({}))).toBeNull()
  })

  it('is which picture of its brief is not there', () => {
    const missing_references = [
      { path: 'docs/design.png', reason: 'no such file' },
      { path: null, reason: null },
    ]
    expect(about({ review_screens: reviewed({}, { missing_references }) })).toEqual([
      'Its brief names docs/design.png, which cannot be shown: no such file.',
      'Its brief names a picture, which cannot be shown: it was not found.',
    ])
  })
})

describe('the pages that one review saw of the work of several tasks', () => {
  const both = { review_screens: reviewed({ before: [start], after: [start, cart] }) }
  const told = ({ screens }: ReturnType<typeof screensOf>) => screens.map(({ looks }) => looks.map(({ about, address }) => `${about} ${address}`))

  it('say of which review they are, and are read where that is', () => {
    expect(told(screensOfGroup('k1', planGroup({ id: 'shop', title: 'The shop' }), both))).toEqual([
      [
        'As it was before the group “The shop”. /api/runs/k1/groups/shop/qa-screens/before/1-start.png?v=1765900320',
        'In the review of the group “The shop”. /api/runs/k1/groups/shop/qa-screens/after/1-start.png?v=1765900320',
      ],
      ['In the review of the group “The shop”. /api/runs/k1/groups/shop/qa-screens/after/3-cart.png?v=1765900320'],
    ])
    expect(told(screensOfReview('k1', 'final-review-1-7', both))[0]).toEqual([
      'As it was before the run. /api/runs/k1/final-reviews/final-review-1-7/qa-screens/before/1-start.png?v=1765900320',
      'In the review of the whole run. /api/runs/k1/final-reviews/final-review-1-7/qa-screens/after/1-start.png?v=1765900320',
    ])
  })

  it('are those of a task whose group has one review for all, once that looked', () => {
    const group = planGroup({ id: 'shop', review: 'group', members: ['cart', 'mail'], screens: there })
    expect(seenWith({ groups: [planGroup(), group] }, { id: 'cart' })).toBe(group)
    expect(seenWith({ groups: [group] }, { id: 'docs' })).toBeUndefined()
    expect(seenWith({ groups: [{ ...group, review: 'task' }] }, { id: 'cart' })).toBeUndefined()
    expect(seenWith({ groups: [{ ...group, screens: undefined }] }, { id: 'cart' })).toBeUndefined()
    expect(seenWith({}, { id: 'cart' })).toBeUndefined()
  })
})

describe('what stands out on the pages', () => {
  const noted = (shown: Shot, ...notes: string[]): Shot => ({ ...shown, notes })
  const covered = 'A click on "Start" does not reach it.'
  const missing = 'A file did not load: /logo.png (404).'
  const words = (screens: ReturnType<typeof screensOf>['screens']) => notesOf(screens).map(({ text, screens, before }) => [text, whereOf(screens), before])

  it('is told once for all of them, first what did not before', () => {
    const { screens } = seen({
      screenshots: merged([noted(start, missing, covered), noted(phone, covered)]),
      review_screens: reviewed({ before: [noted(phone, missing, 'The page is empty.')], after: [noted(start, 'Only its review saw this.')] }),
    })
    expect(words(screens)).toEqual([
      [covered, 'The start page and The start page on a phone', false],
      [missing, 'The start page, 1280 wide, empty', true], // it did on another page
    ])
  })

  it('is of the pages as they are now: not of how one was, nor of what its brief shows', () => {
    const { screens, wanted } = seen({ review_screens: reviewed({ before: [noted(start, covered)] }, { references: [{ file: 'design.png', path: null, note: null }] }) })
    expect(notesOf([...screens, ...wanted])).toEqual([])
    expect(notesOf(seen({ screenshots: merged([start]) }).screens)).toEqual([])
  })

  it('names the pages it is on', () => {
    const page = (name: string, width: number, state: string | null = null) => shot(`${name}-${width}${state ?? ''}.png`, { width, state })
    const where = (...shown: Shot[]) => whereOf(seen({ screenshots: merged(shown) }).screens)
    expect(where(page('index', 1280))).toBe('Start page, 1280 wide')
    expect(where(page('index', 1280), page('index', 390))).toBe('Start page, 1280 and 390 wide')
    expect(where(page('index', 390, 'after pressing "Menu"'))).toBe('Start page, 390 wide, after pressing "Menu"')
    expect(where(page('index', 390), page('index', 390, 'after pressing "Menu"'))).toBe('Start page, 390 wide')
    expect(where(page('cart', 390), page('mail', 390))).toBe('Cart and Mail')
    expect(where(...['cart', 'mail', 'shop', 'team'].map((name) => page(name, 390)))).toBe('Cart, Mail and 2 more')
    expect(where(shot('board.png', { width: null }))).toBe('Board')
  })

  it('is one sentence at the finish line', () => {
    const note = (text: string, before = false) => ({ text, before, screens: [] })
    expect(notesInWords([])).toBeNull()
    expect(notesInWords([note(missing, true)])).toBeNull()
    expect(notesInWords([note(covered), note(missing, true)])).toBe('One thing stands out on its pages: A click on "Start" does not reach it.')
    expect(notesInWords([note(covered), note(missing)])).toBe('2 things stand out on its pages that did not before.')
  })
})

describe('the pages of a run', () => {
  const pictures = (id: string, merged_at: number, over = {}) => task({ id, merged_at, screens: there, ...over })
  const looks = (screens: ReturnType<typeof screensOfRun>) => screens.map(({ name, looks }) => [name, ...looks.map((look) => `${look.name}: ${look.about}`)])

  it('are those of the tasks that are in, in the order of their merges', () => {
    const parts = splitTask([partTask('totals', { status: 'MERGED', merged_at: 3, screens: there })])
    const run = runDetail({
      tasks: [pictures('late', 9), pictures('early', 1), task({ id: 'plain', merged_at: 2 }), pictures('none', 4, { screens: { ...there, images: 0 } }), pictures('open', 5, { status: 'RUNNING' }), parts],
    })
    expect(pictured(run).map(({ id }) => id)).toEqual(['early', 'cart/totals', 'late'])
  })

  const at = (task: string) => `/api/runs/k1/tasks/${task}`

  it('show each page before the first task that has it, and as it is now', () => {
    const run = runDetail({ tasks: [pictures('two', 2), pictures('one', 1)] })
    const details = new Map<string, Pictures>([
      [at('one'), taskDetail({ screenshots: merged([start]), review_screens: reviewed({ before: [start], after: [start] }) })],
      [at('two'), taskDetail({ screenshots: merged([phone, start]), review_screens: reviewed({ before: [start], after: [start, phone] }) })],
    ])
    const screens = screensOfRun(run, details)
    expect(looks(screens)).toEqual([
      ['The start page on a phone', 'Now: With two merged.'],
      ['The start page', 'Before: As it was before one.', 'Now: With two merged.'],
    ])
    expect(screens[1].looks.map(({ address }) => address)).toEqual(['/api/runs/k1/tasks/one/qa-screens/before/1-start.png?v=1765900320', '/api/runs/k1/tasks/two/screenshots/1-start.png?v=1765900440'])
    // What is not read yet is left out.
    details.delete(at('two'))
    expect(looks(screensOfRun(run, details))).toEqual([['The start page', 'Before: As it was before one.', 'Now: With one merged.']])
  })

  it('keep pages apart that only share the name of a file, and take a review where nothing came after the merge', () => {
    const run = runDetail({ tasks: [pictures('one', 1), pictures('two', 2)] })
    const other = shot('1-start.png', { route: '/cart', title: 'The cart' })
    const details = new Map<string, Pictures>([
      [at('one'), taskDetail({ screenshots: merged([start]) })],
      [at('two'), taskDetail({ screenshots: merged([]), review_screens: reviewed({ before: [shot('9-gone.png')], after: [other] }) })],
    ])
    expect(looks(screensOfRun(run, details))).toEqual([
      ['The start page', 'Now: With one merged.'],
      ['The cart', 'Now: In the review of two.'],
    ])
  })

  it("of a part are read where the part's own plan is", () => {
    const parts = splitTask([partTask('totals', { status: 'MERGED', merged_at: 3, screens: there })])
    const [screen] = screensOfRun(runDetail({ tasks: [parts] }), new Map([['/api/runs/cart-parts/tasks/totals', taskDetail({ screenshots: merged([start]) })]]))
    expect(screen.looks[0].address).toBe('/api/runs/cart-parts/tasks/totals/screenshots/1-start.png?v=1765900440')
  })

  it('are those of the reviews of a group and of the whole run too, each in its place among the tasks', () => {
    const run = runDetail({
      tasks: [pictures('one', 1), pictures('two', 6)],
      groups: [
        planGroup({ id: 'look', title: 'The look', review: 'group', members: ['one'], merged: true, screens: { ...there, at: 4 } }),
        planGroup({ id: 'open', review: 'group', members: ['two'], merged: false, screens: { ...there, at: 5 } }),
      ],
      final_reviews: [finalReview({ name: 'final-review-9-1', at: 9, screens: { ...there, at: 9.5 } }), finalReview({ name: 'final-review-7-1', at: 7, screens: { ...there, at: 7.5 } })],
    })
    expect(pictured(run).map(({ is, id, path }) => [is, id, path])).toEqual([
      ['task', 'one', at('one')],
      ['group', 'look', '/api/runs/k1/groups/look'],
      ['task', 'two', at('two')],
      ['run', 'final-review-9-1', '/api/runs/k1/final-reviews/final-review-9-1'],
    ])
    const details = new Map<string, Pictures>([
      [at('one'), taskDetail({ capture_request: askedFor([start]) })],
      ['/api/runs/k1/groups/look', { review_screens: reviewed({ before: [start, phone], after: [phone] }) }],
      [at('two'), taskDetail({ screenshots: merged([start]) })],
      ['/api/runs/k1/final-reviews/final-review-9-1', { review_screens: reviewed({ before: [cart], after: [cart, phone] }) }],
    ])
    const screens = screensOfRun(run, details)
    expect(looks(screens)).toEqual([
      ['The start page', 'Now: With two merged.'],
      ['The cart', 'Before: As it was before the run.', 'Now: In the review of the whole run.'],
      ['The start page on a phone', 'Before: As it was before the group “The look”.', 'Now: In the review of the whole run.'],
    ])
    expect(screens[2].looks.map(({ address }) => address)).toEqual([
      '/api/runs/k1/groups/look/qa-screens/before/2-phone.png?v=1765900320',
      '/api/runs/k1/final-reviews/final-review-9-1/qa-screens/after/2-phone.png?v=1765900320',
    ])
    for (const id of ['/api/runs/k1/groups/look', at('two'), '/api/runs/k1/final-reviews/final-review-9-1']) details.delete(id)
    expect(looks(screensOfRun(run, details))).toEqual([['The start page', 'Now: As the dwarf of one saw it.']])
  })

  it('of a run of one task speak of the run', () => {
    const run = runDetail({ kind: 'solo', tasks: [pictures('solo', 0, { status: 'PASS', merged_at: null })] })
    expect(looks(screensOfRun(run, new Map([[at('solo'), taskDetail({ review_screens: reviewed({ before: [start], after: [start] }) })]])))).toEqual([
      ['The start page', 'Before: As it was before the run.', 'Now: In its review.'],
    ])
  })
})

describe('the pages of several repositories', () => {
  const home = (repo: string) => shot(`${repo}/1-start.png`, { title: 'The start page', repo })
  const looks = (screens: ReturnType<typeof screensOfRun>) => screens.map(({ name, repo, looks }) => [name, repo, ...looks.map(({ address }) => address)])

  it('say in a review of all whose they are, and stay apart where they are called the same', () => {
    const { screens } = screensOfReview('k1', 'final-review-1-7', { review_screens: reviewed({ before: [home('web')], after: [home('web'), home('api')] }) })
    expect(looks(screens)).toEqual([
      ['The start page', 'web', '/api/runs/k1/final-reviews/final-review-1-7/qa-screens/before/web/1-start.png?v=1765900320', '/api/runs/k1/final-reviews/final-review-1-7/qa-screens/after/web/1-start.png?v=1765900320'],
      ['The start page', 'api', '/api/runs/k1/final-reviews/final-review-1-7/qa-screens/after/api/1-start.png?v=1765900320'],
    ])
    expect(screens.map(pageName)).toEqual(['The start page of web', 'The start page of api'])
    // One without a title is called by its own file.
    expect(screensOfReview('k1', 'r', { review_screens: reviewed({ after: [shot('web/2-cart.png', { repo: 'web' })] }) }).screens[0].name).not.toContain('web')
  })

  it('of the whole run are those of its tasks and of its last review, each once', () => {
    const run = runDetail({
      tasks: [task({ id: 'page', merged_at: 1, screens: there, repo: 'web' }), task({ id: 'admin', merged_at: 2, screens: there, repo: 'api' })],
      final_reviews: [finalReview({ screens: { ...there, at: 9 } })],
    })
    const [path] = pictured(run).filter(({ is }) => is === 'run').map(({ path }) => path)
    const details = new Map<string, Pictures>([
      ['/api/runs/k1/tasks/page', taskDetail({ screenshots: merged([start]) })],
      ['/api/runs/k1/tasks/admin', taskDetail({ screenshots: merged([start]) })],
      [path, { review_screens: reviewed({ after: [home('web')] }) }],
    ])
    expect(screensOfRun(run, details).map(({ name, repo, looks }) => [name, repo, looks.at(-1)!.about])).toEqual([
      ['The start page', 'api', 'With admin merged.'],
      ['The start page', 'web', 'In the review of the whole run.'],
    ])
  })

  it('that did not come are said with their repository, and so is where to read more', () => {
    const failed = { ...shots(), status: 'failed', reason: 'the hook exited 2', repo: 'api' }
    const said = (after: Shot[]) => aboutPictures({ review_screens: reviewed({}, { after: { ...failed, images: after } }) }, placesOfReview(finalReview()))
    const more = ".forge/screenshots exited 2. What it printed is in final-review-1765900500-7/repos/api/screens/after.log in the run's folder."
    expect(said([])).toEqual([`No picture of api came for its review: ${more}`])
    expect(said([home('web')])).toEqual([`No picture of api came for its review: ${more}`])
    expect(said([home('api')])).toEqual([`Not all pictures of api came for its review: ${more}`])
    const missing_references = [{ path: 'docs/design.png', reason: 'no such file', repo: 'web' }]
    expect(aboutPictures({ review_screens: reviewed({}, { missing_references }) }, placesOfReview(finalReview()))).toEqual(['Its brief names docs/design.png of web, which cannot be shown: no such file.'])
  })

  it('that nobody saw are told for each, which says for itself how its pages are seen', () => {
    const why = { reason: 'its pages need a server', offer: 'npm run dev' }
    const blind = (id: string, repo: string) => task({ id, repo, status: 'MERGED', merged_at: 1, screens: { images: 0, taking: null, at: 1, unseen: why } })
    expect(unseenIn(runDetail({ tasks: [blind('page', 'web'), blind('admin', 'api'), blind('cart', 'web')] }))).toEqual([
      { ...why, repo: 'web', tasks: ['page', 'cart'] },
      { ...why, repo: 'api', tasks: ['admin'] },
    ])
    expect(unseenOf({ review_screens: { ...reviewed({})!, status: 'unseen', ...why, repo: 'api' } })).toEqual({ ...why, repo: 'api' })
  })
})

describe('the pages of a run that nobody saw', () => {
  const server = { reason: 'its pages need a server', offer: 'npm run dev' }
  const browser = { reason: 'there is no browser', offer: null }
  const unseen = (why: typeof server | typeof browser, at = 1) => ({ images: 0, taking: null, at, unseen: why })
  const blind = (id: string, why: typeof server | typeof browser) => task({ id, status: 'MERGED', merged_at: 1, screens: unseen(why) })

  it('are told by the reason, with the tasks that have it', () => {
    const run = runDetail({
      tasks: [blind('cart', server), blind('mail', browser), blind('shop', server), task({ id: 'plain', status: 'MERGED' }), { ...blind('open', server), status: 'RUNNING' }],
      groups: [planGroup({ id: 'look', review: 'group', members: ['cart', 'team'], merged: true, screens: unseen(server) })],
    })
    expect(unseenIn(run)).toEqual([
      { ...server, tasks: ['cart', 'shop', 'team'] },
      { ...browser, tasks: ['mail'] },
    ])
  })

  it('are none once the review of the whole run had them, and all of them where that had none either', () => {
    const review = finalReview({ screens: { images: 2, taking: null, at: 9 } })
    expect(unseenIn(runDetail({ tasks: [blind('cart', server)], final_reviews: [review] }))).toEqual([])
    const blindReview = { ...review, screens: unseen(server) }
    expect(unseenIn(runDetail({ tasks: [], final_reviews: [blindReview] }))).toEqual([{ ...server, tasks: [] }])
    expect(unseenIn(runDetail({ tasks: [task({ id: 'cart', status: 'MERGED', screens: { images: 1, taking: null, at: 1 } })], final_reviews: [blindReview] }))).toEqual([])
    expect(unseenIn(runDetail({ tasks: [task()] }))).toEqual([])
  })

  it('are said in a sentence, with no more names than one reads', () => {
    expect(unseenInWords(runDetail({ tasks: [blind('cart', server), blind('mail', browser)] }))).toBe('Nobody saw the pages that cart and mail changed.')
    expect(unseenInWords(runDetail({ kind: 'solo', tasks: [], final_reviews: [finalReview({ screens: unseen(server) })] }))).toBe('Nobody saw its pages.')
    expect(unseenInWords(runDetail({ tasks: [task()] }))).toBeNull()
    expect(pagesBy(['a', 'b', 'c', 'd'], false)).toBe('the pages that a, b, c and d change')
    expect(pagesBy(['a', 'b', 'c', 'd', 'e'], true)).toBe('the pages that a, b, c and 2 more changed')
  })
})
