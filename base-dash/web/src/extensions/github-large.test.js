// The GitHub extension's page on a repository that is large, slow or odd: what stands far down its lists, answers that
// are more than the app takes, and texts nobody thought of. The page itself is tested in github-page.test.js.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Readers } from '../../../internal/extensions/builtin/github/ai/reader.js'
import { Screen } from '../../../internal/extensions/builtin/github/ai/screen.js'
import { toolsOf } from '../../../internal/extensions/builtin/github/ai/tools.js'
import '../../../internal/extensions/kit/controls.js'
import { NOW, shopBridge } from './github-world.js'
import { $, $$, app, button, drawn, emit, forge, item, key, press, quiet, slowly, stage, type, until, words } from './page-app.js'

vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
vi.mock('../../../internal/extensions/kit/forge-kit.js', async () => ({ forge: (await import('./page-app.js')).forge }))

let shop
let n = 0
const ago = (days) => new Date(NOW - days * 86_400_000).toISOString()

async function open(before = () => {}, options = {}) {
  window.page.kept.folded = {}
  if (window.desk) window.desk.section = 'pr'
  for (const [kind, list] of Object.entries(window.desk?.lists ?? {})) Object.assign(list, { sort: 'updated', group: kind === 'pr' ? 'next' : 'none' })
  app.shop = shop = shopBridge('github', { project: { id: `large${++n}`, name: 'shop', root: '/work/shop' }, ...options })
  before(shop.world.data, shop)
  await emit('project.changed', shop.project)
  await quiet()
}
const pull = async (number, tab = 'talk') => {
  await window.page.open({ kind: 'pr', number }, { tab })
  await quiet()
}

// crowd puts so many pull requests of others before all that is there.
function crowd(data, count = 60, more = () => ({})) {
  const [first] = data.pulls
  data.pulls.unshift(...Array.from({ length: count }, (_, i) => ({ ...first, number: 500 + i, title: `One of many ${i}`, head: `many/${i}`, by: 'june', asked: ['okan'], people: [], closes: [], reviews: [], comments: [], at: ago(0.0001 * i), ...more(i) })))
}
// farDown has nothing wait for the person but one pull request, which stands behind a crowd.
function farDown(data) {
  Object.assign(data, { pulls: [{ ...data.pulls.find(({ number }) => number === 31), closes: [], at: ago(50) }], issues: [] })
  crowd(data)
}
// limit has an action answered only for so many things at once: wrong is what is said otherwise.
function limit(action, most, wrong) {
  const { act } = shop.bridge
  const does = act.getMockImplementation()
  act.mockImplementation(async (name, fields) => {
    if (name === action && Number(fields.size) > most) {
      shop.ran.push(`${action} of ${fields.size}`)
      return wrong()
    }
    return does(name, fields)
  })
}
const tooLarge = () => {
  throw Object.assign(new Error('the answer is larger than 4 MB'), { kind: 'too_large' })
}
const tooSlow = () => ({ code: 1, stdout: '', stderr: 'gh: We couldn’t respond to your request in time. (HTTP 502)', truncated: false })

beforeAll(async () => {
  stage('github')
  Object.assign(app, { hello: { panel: 'github', settings: { pictures: false, every: 'only when I refresh' } }, openers: [] })
  app.shop = shop = shopBridge('github', { project: null })
  await import('../../../internal/extensions/builtin/github/main.js')
})
beforeEach(() => {
  app.menu = null
  document.activeElement?.blur()
})

describe('what waits for a person', () => {
  it('is found far down the list too, and where a team of theirs was asked', async () => {
    await open((data) => {
      crowd(data)
      data.pulls.push({ ...data.pulls[0], number: 90, title: 'Draw the lamps anew', asked: ['@design'], at: ago(50) }, { ...data.pulls[0], number: 91, title: 'Not for a team of mine', asked: ['@payments'], at: ago(51) })
      data.issues.push({ ...data.issues[0], number: 92, title: 'An old thing to do', people: ['mira'], pinned: false, at: ago(52) })
      data.issues.unshift(...Array.from({ length: 60 }, (_, i) => ({ ...data.issues[0], number: 700 + i, title: `Another ${i}`, people: [], pinned: false, at: ago(0.0001 * i) })))
    })
    const yours = () => $$('.home section:first-child .todo .words').map((el) => words(el))
    expect(yours()).toEqual(expect.arrayContaining([expect.stringMatching(/^Keep the cart.*you were asked for a review/), expect.stringMatching(/^Draw the lamps anew#90 · june · your team was asked for a review/)]))
    expect(yours().join()).toContain('An old thing to do#92')
    expect(yours().join()).not.toContain('Not for a team of mine')
    // The counts say that of the others there are more.
    expect($$('.group').map(words)).toEqual([expect.stringMatching(/^Waits for your review2$/), ...Array.from({ length: $$('.group').length - 1 }, () => expect.stringMatching(/\d\+$/))])
    await pull(90)
    expect(words($('#review-key'))).toBe('Review')
    expect($('#review-key').dataset.variant).toBe('primary') // it is theirs to do, for the team
  })

  it('is not said to be nothing before GitHub has looked further down, nor when it cannot', async () => {
    const part = () => words($('.home section:first-child'))
    let act
    await open((data, own) => {
      farDown(data)
      act = own.bridge.act.getMockImplementation()
      limit('waits', 0, tooSlow)
    })
    await until(() => expect(part()).toMatch(/^What waits for you(?!.*Nothing waits).*Try again$/))
    shop.bridge.act.mockImplementation(act)
    const go = slowly('waits')
    press('Try again', $('.home'))
    await until(() => expect(part()).toBe('What waits for you'))
    await go()
    await until(() => expect(part()).toMatch(/^What waits for you1Keep the cart/))
  })

  it('is not said to be nothing while the issues are still being read', async () => {
    let go
    const begun = open((data) => {
      Object.assign(data, { pulls: [], issues: [{ ...data.issues.find(({ number }) => number === 24), events: [] }] })
      limit('waits', 0, tooSlow)
      go = slowly('issues')
    })
    const part = () => words($('.home section:first-child'))
    await until(() => expect(window.desk.lists.pr.open).toBeTruthy())
    await drawn()
    expect(part()).toBe('What waits for you')
    await go()
    await begun
    await until(() => expect(part()).toMatch(/^What waits for you1The login page forgets/))
  })
})

describe('an answer that is too much', () => {
  it('is asked for in smaller parts, and nothing of the conversation is lost', async () => {
    await open((data) => {
      const one = data.pulls.find(({ number }) => number === 31)
      one.comments = Array.from({ length: 130 }, (_, i) => ({ by: 'okan', at: ago(30 - i * 0.1), body: `Comment ${i + 1}` }))
    })
    limit('pr', 25, tooLarge)
    limit('earlier', 5, tooSlow)
    await pull(31)
    expect(shop.ran.filter((line) => /^pr of/.test(line))).toEqual(['pr of 100'])
    const said = () => $$('.talk fd-markdown').map(({ text }) => text).filter((text) => /^Comment \d+$/.test(text))
    expect(said()[0]).toBe('Comment 106')
    // What was said before is a key's press away, as much of it as an answer holds.
    press('Show earlier comments', $('.talk'))
    await until(() => expect(said()[0]).toBe('Comment 101'))
    expect(shop.ran.filter((line) => /^earlier of/.test(line))).toEqual(['earlier of 100', 'earlier of 25'])
  })

  it('has fewer rows where GitHub is not in time, and more at a press', async () => {
    await open((data, own) => {
      crowd(data)
      own.world.data.mode = 'too much'
    })
    expect(window.desk.trouble).toBeNull()
    expect(window.desk.lists.pr.open.items).toHaveLength(10)
    press('Show more')
    await until(() => expect(window.desk.lists.pr.open.items).toHaveLength(20))
  })

  it('shows every thread and every check, however many', async () => {
    await open((data) => {
      const one = data.pulls.find(({ number }) => number === 31)
      const [review] = one.reviews.filter(({ threads }) => threads?.length)
      review.threads = Array.from({ length: 130 }, (_, i) => ({ ...review.threads[0], id: `T${i}`, resolved: false, comments: [{ by: 'mira', at: ago(1), body: `Thread ${i + 1}` }] }))
      one.statuses = Array.from({ length: 130 }, (_, i) => ({ context: `lint ${i + 1}`, state: 'SUCCESS', url: null, at: ago(1) }))
    })
    await pull(31)
    const item31 = window.desk.item()
    expect([item31.threads.length, item31.checks.filter(({ name }) => /^lint \d/.test(name)).length]).toEqual([130, 130])
  })
})

describe('changes', () => {
  const answered = (name, answer) => {
    const { act } = shop.bridge
    const does = act.getMockImplementation()
    act.mockImplementation(async (action, fields) => {
      if (action !== name) return does(action, fields)
      shop.ran.push(`${name} ${fields.page ?? ''}`.trim())
      return answer(fields)
    })
  }
  const file = (i, more = {}) => ({ filename: `src/file-${i}.ts`, status: 'modified', additions: 1, deletions: 1, patch: `@@ -1 +1 @@\n-old ${i}\n+new ${i}`, ...more })
  const page = (all) => ({ code: 0, stdout: JSON.stringify(all), stderr: '', truncated: false })

  it('that cannot be read are asked for once, and again at a press', async () => {
    await open()
    answered('diff', () => ({ code: 1, stdout: '', stderr: 'gh: Not Found (HTTP 404)', truncated: false }))
    await pull(31, 'changes')
    await until(() => expect(words($('.trouble'))).toContain('The changes could not be read'))
    for (let i = 0; i < 5; i++) {
      window.page.draw()
      await drawn()
    }
    expect(shop.ran.filter((line) => line === 'diff')).toHaveLength(1)
    press('Try again', $('.trouble'))
    await until(() => expect(shop.ran.filter((line) => line === 'diff')).toHaveLength(2))
  })

  it('of more files than GitHub’s diff takes come from its list of files, in order', async () => {
    await open()
    answered('diff', () => ({ code: 1, stdout: '', stderr: 'could not find pull request diff: HTTP 406: Sorry, the diff exceeded the maximum number of files (300).', truncated: false }))
    answered('files', ({ page: at, size }) => page(Array.from({ length: at === '3' ? 40 : Number(size) }, (_, i) => file((Number(at) - 1) * 100 + i + 1))))
    await pull(31, 'changes')
    await until(() => expect(words($('.sum'))).toMatch(/^240 files/))
    expect(window.desk.changes(window.desk.item()).files.map(({ path }) => path).slice(98, 102)).toEqual(['src/file-99.ts', 'src/file-100.ts', 'src/file-101.ts', 'src/file-102.ts'])
    expect(shop.ran.filter((line) => /^files/.test(line))).toEqual(['files 1', 'files 2', 'files 3'])
    expect($$('.file')).toHaveLength(240)
  })

  it('with one file that is too much by itself show all the others, and say so', async () => {
    await open()
    answered('diff', tooLarge)
    answered('files', ({ page: at, size }) => {
      const from = (Number(at) - 1) * Number(size)
      if (from <= 2 && 2 < from + Number(size)) return tooLarge() // the third
      return page(Array.from({ length: 7 }, (_, i) => file(i + 1)).slice(from, from + Number(size)))
    })
    await pull(31, 'changes')
    await until(() => expect($$('.file .path b').map(words)).toEqual(['file-1.ts', 'file-2.ts', 'file-4.ts', 'file-5.ts', 'file-6.ts', 'file-7.ts']))
    expect(words($('.notice'))).toContain('This is more than GitHub gives at once.')
  })

  it('of odd files say what they are: a line without end, a picture, a file without lines', async () => {
    await open()
    answered('diff', tooLarge)
    const long = 'x'.repeat(400_000)
    answered('files', () => page([
      file(1, { filename: 'dist/app.min.js.txt', patch: `@@ -1 +1 @@\n-${long}\n+${long}y` }),
      { filename: 'public/logo.png', status: 'added', additions: 0, deletions: 0 },
      { filename: 'fonts/lamp.woff2', status: 'added', additions: 0, deletions: 0 },
      { filename: 'src/index.ts', status: 'added', additions: 0, deletions: 0 },
      { filename: 'run.sh', status: 'renamed', previous_filename: 'go.sh', additions: 0, deletions: 0 },
    ]))
    await pull(31, 'changes')
    await until(() => expect($$('.file')).toHaveLength(5))
    const [line, logo, font, empty, moved] = $$('.file').map(words)
    expect(line).toContain('and 398,000 more letters')
    expect(line.length).toBeLessThan(5000)
    expect(logo).toContain('After')
    expect(font).toContain('Not a text: there are no lines to show.')
    expect(empty).toContain('It has no lines: it is empty, or not a text.')
    expect(moved).toContain('Only its name changed.')
  })

  it('of one commit among more than a hundred are found by its words, and of all of them again', async () => {
    await open((data) => {
      const one = data.pulls.find(({ number }) => number === 31)
      one.commits = Array.from({ length: 130 }, (_, i) => ({ ...one.commits[0], sha: i.toString(16).padStart(40, '0'), title: `Step ${i + 1}`, at: ago(20 - i * 0.1) }))
    })
    await pull(31, 'changes')
    press($('.which'))
    const options = () => $$('#picker [role=option]').map(words)
    await until(() => expect(options().length).toBeGreaterThan(50))
    expect(options().slice(0, 2)).toEqual([expect.stringMatching(/^All commits together/), expect.stringMatching(/Step 130/)]) // the newest is the first, as on their own tab
    await type($('#picker input'), 'step 77')
    expect(options()).toEqual([expect.stringMatching(/Step 77/)])
    press($('#picker [role=option]'))
    await until(() => expect(words($('.which'))).toMatch(/Step 77$/))
    await quiet()
    press($('.which'))
    press($$('#picker [role=option]').find((el) => words(el).startsWith('All commits together')))
    await until(() => expect(words($('.which'))).toBe('All commits'))
  })

  it('of thousands of lines stand as empty room until somebody comes near', async () => {
    const seen = []
    vi.stubGlobal('IntersectionObserver', class {
      constructor(told) {
        Object.assign(this, { told, all: new Set() })
        seen.push(this)
      }
      observe = (el) => this.all.add(el)
      unobserve = (el) => this.all.delete(el)
      disconnect = () => this.all.clear()
    })
    await open()
    answered('diff', tooLarge)
    const patch = `@@ -0,0 +1,300 @@\n${Array.from({ length: 300 }, (_, i) => `+line ${i}`).join('\n')}`
    answered('files', () => page(Array.from({ length: 12 }, (_, i) => file(i + 1, { patch, additions: 300, deletions: 0 }))))
    await pull(31, 'changes')
    await until(() => expect($$('.far')).toHaveLength(12))
    expect($('.far').style.height).toBe('6000px')
    const [watcher] = seen.slice(-1)
    expect(watcher.all.size).toBe(12)
    const [first, second] = $$('.file')
    watcher.told([{ target: first, isIntersecting: true, boundingClientRect: { height: 6038 } }])
    await until(() => expect($$('.far')).toHaveLength(11))
    expect(words(first)).toContain('line 299')
    // It leaves as much room as it took, and one that somebody is sent to is there at once.
    watcher.told([{ target: first, isIntersecting: false, boundingClientRect: { height: 7000 } }])
    await until(() => expect($('.far', first).style.height).toBe('6962px'))
    window.page.toFile('src/file-2.ts')
    await until(() => expect($('.far', second)).toBeNull())
    vi.unstubAllGlobals()
  })
})

describe('finding', () => {
  const crowded = (data) => {
    crowd(data)
    data.pulls.push({ ...data.pulls[0], number: 95, title: 'Buried under all others', labels: ['far away'], by: 'zoe', at: ago(60) })
    data.labels.push(...Array.from({ length: 140 }, (_, i) => ({ name: `area ${String(i).padStart(3, '0')}`, color: 'cccccc', about: '' })), { name: 'zz far away', color: '000000', about: 'Beyond the first hundred' })
    data.people.push(...Array.from({ length: 120 }, (_, i) => ({ login: `person-${i}`, name: `Person ${i}` })), { login: 'zoe', name: 'Zoe Last' })
  }
  const rows = () => $$('.row-title b').map(words)
  const field = () => $('#find input')

  it('asks GitHub by itself where the list was read in part, once the person pauses', async () => {
    await open(crowded)
    await type(field(), 'buried')
    expect(rows()).toEqual([])
    await until(() => expect(rows()).toEqual(['Buried under all others']))
    expect(words($('.foot'))).toBe('All that GitHub’s search found')
  })

  it('takes a number, also of one that nobody read', async () => {
    await open(crowded)
    await type(field(), '95')
    await key(field(), 'Enter')
    await until(() => expect(words($('.top h1'))).toBe('Buried under all others'))
  })

  it('takes an address, on the tab it names, and says where it is about another repository', async () => {
    await open(crowded)
    await type(field(), 'https://github.com/Lantern/shop/pull/31/files#diff-0a1b')
    expect($$('#rows .row').map((el) => el.id)).toEqual(['row-pr-31'])
    await key(field(), 'Enter')
    await until(() => expect(words($('.top h1'))).toBe('Keep the cart when a payment fails'))
    expect(window.desk.tab).toBe('changes')
    await type(field(), 'lantern/shop#27')
    expect(words($('.none'))).toContain('Open #27')
    press('Open #27')
    await until(() => expect(window.desk.shown).toMatchObject({ kind: 'issue', number: 27 }))
    window.desk.section = 'pr'
    await type(field(), 'https://github.com/lantern/lamps/pull/31')
    expect(['heading', 'description'].map((name) => $('.none fd-empty').getAttribute(name))).toEqual(['That is another repository', 'The address is about lantern/lamps.'])
    const before = shop.ran.length
    await key(field(), 'Enter')
    await quiet()
    expect(shop.ran).toHaveLength(before)
    press('Show all again')
    await until(() => expect($$('#rows .row').length).toBeGreaterThan(5))
  })

  it('narrows by the beginning of a name while it is typed, and offers whole ones', async () => {
    await open(crowded)
    await type(field(), 'author:')
    expect(rows().length).toBeGreaterThan(50) // nothing is asked for yet
    await type(field(), 'author:tob')
    expect(rows()).toEqual(['Keep the cart when a payment fails'])
    expect($('#names').hidden).toBe(false)
    expect($$('#names [role=option]').map(words)).toEqual([expect.stringContaining('tobias')])
    await key(field(), 'Enter')
    await until(() => expect(field().value).toBe('author:tobias '))
    expect($('#names').hidden).toBe(true)
    // One beyond the first hundred: GitHub knows them by a part of their name.
    await type(field(), 'author:zo')
    await until(() => expect($$('#names [role=option]').map(words)).toEqual([expect.stringContaining('zoe')]))
  })

  it('by labels applies each pick at once, finds those further down, and lets no label stand alone', async () => {
    await open(crowded)
    press('Narrow the list')
    item('Label').run()
    await until(() => expect($$('#picker [role=option]').length).toBeGreaterThan(50))
    expect(words($('#picker'))).toMatch(/And \d+ more: type to find them/)
    const pick = (name) => press($$('#picker [role=option]').find((el) => words(el).includes(name)))
    await type($('#picker input'), 'bug')
    await until(() => pick('bug'))
    expect(window.desk.lists.pr.text).toBe('label:bug')
    await type($('#picker input'), 'zz')
    await until(() => pick('zz far away'))
    expect(window.desk.lists.pr.text).toBe('label:bug label:"zz far away"')
    await type($('#picker input'), '')
    pick('No label')
    expect(window.desk.lists.pr.text).toBe('no:label')
    await type($('#picker input'), 'bug')
    pick('bug')
    expect(window.desk.lists.pr.text).toBe('label:bug')
    expect(button('Apply', $('#picker'))).toBeUndefined()
    press('Narrow the list')
    expect(item('Label: bug').checked).toBe(true)
  })

  it('and says when GitHub could not be asked for more', async () => {
    await open(crowded)
    press('Narrow the list')
    item('Label').run()
    await until(() => expect($$('#picker [role=option]').length).toBeGreaterThan(50))
    shop.world.data.mode = 'offline'
    await type($('#picker input'), 'zz')
    await until(() => expect(words($('#picker'))).toContain('GitHub could not be asked for more'))
    expect(words($('#picker'))).not.toContain('Nothing has these words')
    shop.world.data.mode = ''
    await type($('#picker input'), 'zz f')
    await until(() => expect(words($('#picker [role=option]'))).toContain('zz far away'))
    expect(words($('#picker'))).not.toContain('could not be asked')
    $('#picker').close()
  })

  it('and asks for nothing more once the list is closed while somebody types', async () => {
    await open(crowded)
    press('Narrow the list')
    item('Label').run()
    await until(() => expect($$('#picker [role=option]').length).toBeGreaterThan(50))
    const look = vi.spyOn(window.page.picker, 'look').mockResolvedValue()
    await type($('#picker input'), 'zz')
    $('#picker').close()
    await new Promise((done) => setTimeout(done, 300)) // longer than it waits for the next letter
    expect(look).not.toHaveBeenCalled()
    look.mockRestore()
  })

  it('and says when nothing of it could be read, not that it still reads', async () => {
    await open()
    await pull(31)
    shop.world.data.mode = 'offline'
    window.page.change('labels')
    await until(() => expect(words($('#picker'))).toContain('could not be read'))
    expect(words($('#picker'))).not.toContain('Reading')
    shop.world.data.mode = ''
    $('#picker').close()
    window.page.change('labels')
    await until(() => expect($$('#picker [role=option]').length).toBeGreaterThan(5))
    $('#picker').close()
  })

  it('a branch beyond the first hundred works for a new pull request', async () => {
    await open((data) => {
      const [, one] = data.branches
      for (let i = 0; i < 130; i++) data.branches.push({ ...one, name: `topic/${String(i).padStart(3, '0')}`, sha: String(i).padStart(40, '0') })
      data.branches.push({ ...one, name: 'zebra/stripes', sha: 'f'.repeat(40), title: 'Stripes' })
    })
    window.page.open({ form: 'pull' })
    await quiet()
    // Somebody is faster than GitHub: what they type in the picker is looked for once the branches are there.
    press($$('.form button').find((el) => /Pick a branch/.test(words(el))))
    await type($('#picker input'), 'zebra')
    await until(() => expect($$('#picker [role=option]').map(words)).toEqual([expect.stringContaining('zebra/stripes')]))
    press($('#picker [role=option]'))
    await until(() => expect(words($('.between'))).toMatch(/^1 commit, /))
    expect($('#title').value).toBe('Stripes')
  })

  it('nor is a branch of this computer called unknown to GitHub, which has more than it gave', async () => {
    await open((data) => {
      const [, one] = data.branches
      for (let i = 0; i < 130; i++) data.branches.push({ ...one, name: `area/${String(i).padStart(3, '0')}`, sha: String(i).padStart(40, '0') })
      data.branches.push({ ...one, name: 'zebra/stripes', sha: 'f'.repeat(40), title: 'Stripes' })
      data.local.push({ ...one, name: 'zebra/stripes', sha: 'f'.repeat(40), title: 'Stripes', upstream: 'origin/zebra/stripes' }, { ...one, name: 'zebra/new', sha: 'e'.repeat(40), title: 'New', upstream: null })
    })
    window.page.open({ form: 'pull' })
    await quiet()
    window.desk.drafts.set('pull', { branch: 'zebra/stripes', title: 'Stripes' })
    window.page.draw()
    await until(() => expect(words($('.between'))).toMatch(/^1 commit, /))
    expect($$('.form .notice').map(words)).toEqual([])
    window.desk.drafts.set('pull', { branch: 'zebra/new' })
    window.page.draw()
    await until(() => expect($$('.form .notice').map(words)).toEqual(['zebra/new is only on this computer. Put it on GitHub first.Push']))
    window.desk.drafts.set('pull', { branch: 'zebra/gone' })
    window.page.draw()
    await until(() => expect($$('.form .notice').map(words)).toEqual(['Neither GitHub nor this computer has a branch zebra/gone.']))
    // One that has a pull request leads to it.
    window.desk.drafts.set('pull', { branch: window.desk.item({ kind: 'pr', number: 31 }).head })
    window.page.draw()
    await until(() => expect(words($('.form .notice'))).toContain('has a pull request already.'))
    press('Open #31', $('.form .notice'))
    await until(() => expect(window.desk.shown).toMatchObject({ kind: 'pr', number: 31 }))
  })
})

describe('what an AI reads of it', () => {
  const call = (name, input = {}) => toolsOf(new Readers(), new Screen({ on: () => {}, bus: { send: async () => {} } }))[name](input, { ...shop.bridge, by: 'Codex' })
  const files = (count, more = () => '') => Array.from({ length: count }, (_, i) => `diff --git a/src/part${i % 60}/file${i}.ts b/src/part${i % 60}/file${i}.ts\n--- a/src/part${i % 60}/file${i}.ts\n+++ b/src/part${i % 60}/file${i}.ts\n@@ -1,1 +1,${more(i) ? 2 : 1} @@\n-old ${i}\n+new ${i}${more(i)}\n`).join('')

  it('is the first of what waits and of each stage, and how to find the others', async () => {
    await open((data) => crowd(data, 60, (i) => ({ asked: i < 30 ? ['mira'] : ['okan'] })))
    const text = await call('overview')
    const part = (title) => text.split('\n## ').find((one) => one.startsWith(title))
    expect(part('What waits for mira').match(/^- #/gm)).toHaveLength(20)
    expect(part('What waits for mira')).toMatch(/And \d+ more\. list finds them, with review-requested:@me, assignee:@me or author:@me, and everywhere\./)
    expect(part('Pull requests: waits for a review').match(/^- #/gm)).toHaveLength(10)
    expect(part('Pull requests: waits for a review')).toMatch(/And \d+ more\./)
  })

  it('is not that nothing waits when GitHub could not be asked for what stands further down', async () => {
    await open((data) => {
      farDown(data)
      limit('waits', 0, tooSlow)
    })
    expect(await call('overview')).toContain('## What waits for mira\n\nNothing among those that changed last. GitHub could not be asked for what stands further down.')
  })

  it('is every file of a change, with as many lines as fit', async () => {
    await open((data) => (data.pulls.find(({ number }) => number === 31).diff = files(280, (i) => `\n+${'word '.repeat(i)}`)))
    const text = await call('changes', { number: 31 })
    expect(text.length).toBeLessThan(64_000)
    expect(text.match(/^- src\/part\d+\/file\d+\.ts, \+2 −1$/gm)).toHaveLength(280)
    expect(text).toContain('### src/part5/file5.ts, +2 −1')
    expect(text).toMatch(/The lines of \d+ files are not shown here\. Ask for one with file\.$/m)
    expect(text).not.toContain('### src/part39/file279.ts')
    expect(await call('changes', { number: 31, file: 'file279.ts' })).toContain('new 279')
  })

  it('has the files of a change of thousands by their folders, from the three hundredth on', async () => {
    await open((data) => (data.pulls.find(({ number }) => number === 31).diff = files(1200)))
    const text = await call('changes', { number: 31 })
    expect(text).toContain('1,200 files, +1200 −1200.')
    expect(text.match(/^- src\/part\d+\/file\d+\.ts, /gm)).toHaveLength(300)
    expect(text).toMatch(/And 900 more, by their folders:\n\n- src\/part0\/: 15 files, \+15 −15\n/)
    expect(text).toMatch(/\n\nAnd 20 more\.\n/)
    expect(text.length).toBeLessThan(64_000)
  })

  it('names the files that are nearly called so, or all that are', async () => {
    await open((data) => (data.pulls.find(({ number }) => number === 31).diff = files(70)))
    await expect(call('changes', { number: 31, file: 'src/file7.js' })).rejects.toThrow('#31 does not change src/file7.js. It changes, among others:\n- src/part7/file7.ts, +1 −1')
    shop.world.data.pulls.find(({ number }) => number === 31).diff = files(70).replaceAll(/file\d+\.ts/g, 'index.ts')
    await expect(call('changes', { number: 31, file: 'index.ts' })).rejects.toThrow('#31 changes 70 files called index.ts. Say which:\n- src/part0/index.ts, +1 −1')
  })
})

// The app refuses what is longer than it takes, and shows nothing at all then: page-app.js fails a test in which it does.
describe('names as long as GitHub lets them be', () => {
  const [title, stone, label] = ['T'.repeat(250), 'M'.repeat(250), 'L'.repeat(50)]
  const [head, base] = ['feat', 'base'].map((name) => `${name}/${'long-'.repeat(48)}end`)
  const file = `src/${'f'.repeat(240)}.ts`
  const long = (data) => {
    const one = data.pulls.find(({ number }) => number === 31)
    Object.assign(one, { title, head, labels: [label], milestone: 9, diff: one.diff.replaceAll('src/checkout/pay.ts', file) })
    one.comments.push({ by: 'okan', at: ago(0.01), body: 'word '.repeat(12_000) })
    data.labels.push({ name: label, color: 'cccccc', about: '' })
    data.milestones.push({ number: 9, title: stone, about: '', state: 'open', due: null, at: ago(1) })
    data.branches.push({ ...data.branches[0], name: base })
    data.local.push({ ...data.local.find(({ name }) => name === 'fix/size-picker'), name: `fix/${'long-'.repeat(48)}end` })
  }

  it('fit the tab, each menu, and what the chat is told', async () => {
    await open(long)
    await pull(31)
    await until(() => expect(app.title).toMatch(/^#31 T{100,}…$/))
    press('More', $('.head-row'))
    expect(['Copy "#31', 'Copy the branch'].map((name) => item(name).title)).toEqual([expect.stringMatching(/^Copy "#31 T+…"$/), expect.stringMatching(/^Copy the branch feat\/long-.*…$/)])
    press('Squash and merge', $('#merge'))
    $$('.talk button[aria-label="More"]').forEach((el) => press(el))
    // Of sixty thousand letters somebody asks about the first, and the maintainer reads on by himself.
    press('More', $$('.say').find((el) => $('fd-markdown', el)?.text.startsWith('word word')))
    item('Ask the maintainer about it').run()
    const { text } = forge.chat.open.mock.calls.at(-1)[0]
    expect(text).toMatch(/^About what okan wrote on #31:\n\n> word word [^]*cut here: the rest is on GitHub/)
    expect(text.length).toBeLessThan(5000)

    window.page.tab('changes')
    await quiet()
    window.page.toFile(file)
    await until(() => expect(app.chat.find(({ id }) => id === 'file')?.title).toMatch(/^f{100,}…$/))
    $$('.file button[aria-label="More"]').forEach((el) => press(el))
    window.page.type(`label:${label} milestone:"${stone}"`)
    await drawn()
    press('Narrow the list')
    expect(item('Milestone: M').title).toMatch(/…$/)
    press('Order and groups')
    await window.page.open({ kind: 'milestone', number: 9 })
    await quiet()
    await until(() => expect(app.chat.find(({ id }) => id === 'item')?.title).toMatch(/^M{100,}…$/))
    press('More', $('.head-row'))
  })

  it('fit each notice, and so does a trouble without end', async () => {
    const told = (words, lamp = 'green') => until(() => expect(shop.bridge.ui.toast).toHaveBeenLastCalledWith({ title: expect.stringMatching(words), lamp }))
    await open(long)
    await pull(31)
    press('More', $('.head-row'))
    item('Change the branch it goes into').run()
    const option = () => $$('#picker [role=option]').find((el) => words(el) === base)
    await until(() => expect(option()).toBeTruthy())
    press(option())
    await told(/^#31 goes into base\/long-.*…$/)
    await window.page.open({ kind: 'milestone', number: 9 })
    await quiet()
    press('Close', $('.head-row'))
    await told(/^M{100,}…$/)
    window.page.begin('pull', { branch: `fix/${'long-'.repeat(48)}end` })
    await until(() => expect(button('Push')).toBeTruthy())
    press('Push')
    await told(/^fix\/long-.*…$/)
    window.desk.fail(new Error('x'.repeat(5000)))
    await until(() => expect(shop.bridge.ui.toast).toHaveBeenLastCalledWith({ title: 'It did not work', description: expect.stringMatching(/^x{300,}…$/), lamp: 'red' }))
  })
})

describe('odd things', () => {
  it('a part that cannot be drawn says so in its place, and the rest goes on', async () => {
    await open()
    const told = vi.spyOn(globalThis, 'reportError').mockImplementation(() => {})
    await pull(31)
    window.desk.item().verdicts = null
    window.page.draw()
    await until(() => expect(words($('#pane'))).toContain('This could not be shown'))
    expect(told).toHaveBeenCalled()
    expect($$('.row').length).toBeGreaterThan(3)
    press('Back to the overview')
    await until(() => expect(words($('#pane'))).toContain('What waits for you'))
    told.mockRestore()
  })

  it('titles run the way their letters do, and one of blanks says so', async () => {
    await open((data) => {
      data.pulls[0].title = 'إصلاح سلة التسوق'
      data.pulls[1].title = ' '
    })
    expect($$('.row-title b').map((el) => el.dir)).toEqual(Array.from($$('.row-title b'), () => 'auto'))
    expect($$('.row-title b').map(words)).toEqual(expect.arrayContaining(['إصلاح سلة التسوق', 'No title']))
  })

  it('an old gh reads all of it, and changes all of it', async () => {
    await open()
    shop.world.data.mode = 'old'
    window.desk.refresh()
    await quiet()
    await pull(29)
    expect([window.desk.trouble, window.desk.stateOf().trouble]).toEqual([null, null])
    const [one, all, sha] = [{ number: '29' }, { host: 'github.com', repo: 'lantern/shop' }, window.desk.item().sha]
    shop.world.pull(29).behind = true
    const changes = {
      title: { ...one, title: 'Search at each letter' },
      body: { ...one, body: 'Finds while one types.' },
      labels: { ...one, add: 'urgent', remove: 'search' },
      assignees: { ...one, add: 'okan', remove: '' },
      'milestone-set': { ...one, milestone: '1.4 Checkout' },
      'milestone-none': one,
      'pr-base': { ...all, ...one, base: 'chore/deps' },
      'pr-reviewers': { ...all, ...one, method: 'POST', people: '{"reviewers":["june"]}' },
      'pr-draft': one,
      'pr-ready': one,
      'pr-update': { ...all, ...one, sha },
      'pr-close': { ...one, comment: 'Later' },
      reopen: { ...one, noun: 'pr' },
      comment: { ...one, noun: 'pr', body: 'It is back' },
    }
    for (const [action, fields] of Object.entries(changes)) await window.page.act(action, fields, action)
    expect(shop.bridge.ui.toast.mock.calls.map(([{ title, description, lamp }]) => [title, lamp, description])).toEqual(Object.keys(changes).map((name) => [name, 'green', undefined]))
    expect(shop.world.pull(29)).toMatchObject({ title: 'Search at each letter', base: 'chore/deps', asked: ['june'], milestone: null, body: 'Finds while one types.' })
    // Nobody is asked to update gh for a command that another one does as well.
    expect(shop.asked.join('\n')).not.toMatch(/gh pr (edit|update-branch)/)
  })

  it('an organization that asks who they are gets a key that leads there', async () => {
    await open(() => {}, { mode: 'sso' })
    expect([words($('#nothing h1')), $$('#nothing .keys button').map(words)]).toEqual(['The organization wants to know who you are', ['Sign in there', 'Try again']])
    press('Sign in there')
    expect(shop.bridge.ui.openUrl).toHaveBeenLastCalledWith({ url: 'https://github.com/orgs/lantern/sso?authorization_request=A1B2' })
    await open(() => {}, { mode: 'hidden' })
    expect([words($('#nothing h1')), words($('#nothing code'))]).toEqual(['GitHub does not show this repository', "Could not resolve to a Repository with the name 'lantern/shop'."])
  })
})
