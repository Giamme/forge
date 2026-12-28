import { describe, expect, it } from 'vitest'
import type { Shot, TaskDetail } from '@/lib/forge'
import { askedFor, merged, partTask, reviewed, runDetail, shot, shots, splitTask, task, taskDetail } from '@/test/runs'
import { aboutPictures, pictured, screensOf, screensOfRun } from './looks'

const place = { run: 'k1', task: 'cart' }
const start = shot('1-start.png', { title: 'The start page', state: 'empty' })
const phone = shot('2-phone.png', { width: 390, title: 'The start page on a phone' })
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
  })

  it('are read at addresses that change with each new capture', () => {
    const at = (ended: number) =>
      screensOf({ run: 'k 1', task: 'cart/a' }, taskDetail({ screenshots: merged([shot('1 a&b.png')], { ended }), review_screens: reviewed({ before: [shot('1 a&b.png')] }, { ended }) })).screens[0].looks.map(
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
  const about = (over: Partial<TaskDetail>, own: Parameters<typeof aboutPictures>[0] = { id: 'cart' }) => aboutPictures(own, taskDetail(over))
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

  it('show each page before the first task that has it, and as it is now', () => {
    const run = runDetail({ tasks: [pictures('two', 2), pictures('one', 1)] })
    const details = new Map([
      ['one', taskDetail({ screenshots: merged([start]), review_screens: reviewed({ before: [start], after: [start] }) })],
      ['two', taskDetail({ screenshots: merged([phone, start]), review_screens: reviewed({ before: [start], after: [start, phone] }) })],
    ])
    const screens = screensOfRun(run, details)
    expect(looks(screens)).toEqual([
      ['The start page on a phone', 'Now: With two merged.'],
      ['The start page', 'Before: As it was before one.', 'Now: With two merged.'],
    ])
    expect(screens[1].looks.map(({ address }) => address)).toEqual(['/api/runs/k1/tasks/one/qa-screens/before/1-start.png?v=1765900320', '/api/runs/k1/tasks/two/screenshots/1-start.png?v=1765900440'])
    // What is not read yet is left out.
    details.delete('two')
    expect(looks(screensOfRun(run, details))).toEqual([['The start page', 'Before: As it was before one.', 'Now: With one merged.']])
  })

  it('keep pages apart that only share the name of a file, and take a review where nothing came after the merge', () => {
    const run = runDetail({ tasks: [pictures('one', 1), pictures('two', 2)] })
    const other = shot('1-start.png', { route: '/cart', title: 'The cart' })
    const details = new Map([
      ['one', taskDetail({ screenshots: merged([start]) })],
      ['two', taskDetail({ screenshots: merged([]), review_screens: reviewed({ before: [shot('9-gone.png')], after: [other] }) })],
    ])
    expect(looks(screensOfRun(run, details))).toEqual([
      ['The start page', 'Now: With one merged.'],
      ['The cart', 'Now: In the review of two.'],
    ])
  })

  it("of a part are read where the part's own plan is", () => {
    const parts = splitTask([partTask('totals', { status: 'MERGED', merged_at: 3, screens: there })])
    const [screen] = screensOfRun(runDetail({ tasks: [parts] }), new Map([['cart/totals', taskDetail({ screenshots: merged([start]) })]]))
    expect(screen.looks[0].address).toBe('/api/runs/cart-parts/tasks/totals/screenshots/1-start.png?v=1765900440')
  })
})
