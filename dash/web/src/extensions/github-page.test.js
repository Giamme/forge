// The page of the GitHub extension from its own main.js, on the invented repository: what it shows, what a person
// does on it, and the commands it asks the app to run.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../internal/extensions/kit/controls.js'
import { NOW, ownFile, shopBridge } from './github-world.js'

vi.useFakeTimers({ now: NOW, toFake: ['Date'] })

// ---- the app around it

let shop
const heard = {} // an event of the bridge -> what the page does on it
const app = { menu: null, title: null, actions: [], chat: [], state: null }
const emit = async (event, detail) => Promise.all((heard[event] ?? []).map((does) => does(detail)))
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => {
  const pass = (area) => new Proxy({}, { get: (_all, name) => (...args) => shop.bridge[area][name](...args) })
  return {
    forge: {
      hello: Promise.resolve({ read_only: false, panel: 'github', context: null, settings: { pictures: false, every: 'only when I refresh' } }),
      on: (event, does) => (heard[event] ??= []).push(does),
      act: (...args) => shop.bridge.act(...args),
      store: pass('store'),
      project: pass('project'),
      runs: pass('runs'),
      bus: pass('bus'),
      pieces: pass('pieces'),
      ui: new Proxy({}, { get: (_all, name) => (name === 'openers' ? async () => ({ openers: [{ extension: 'ci' }] }) : (...args) => shop.bridge.ui[name](...args)) }),
      state: { get: async () => ({ state: null }), set: async ({ state }) => (app.state = state) },
      panel: { set: async ({ title }) => (app.title = title), actions: async ({ actions }) => (app.actions = actions) },
      commands: { set: async () => {} },
      chat: { context: async ({ items }) => (app.chat = items), open: vi.fn(async () => {}) },
      terminal: { open: vi.fn(async () => {}) },
      selection: { pick: vi.fn(async () => {}) },
      net: { fetch: async () => ({}) },
      menu: (_at, items) => (app.menu = items),
    },
  }
})

const $ = (selector, from = document) => from.querySelector(selector)
const $$ = (selector, from = document) => [...from.querySelectorAll(selector)]
const words = (el) => el?.textContent.replace(/\s+/g, ' ').trim()
const button = (name, from = document) => $$('button', from).find((el) => (el.getAttribute('aria-label') ?? words(el)).startsWith(name))
const press = (name, from) => {
  const el = typeof name === 'string' ? button(name, from) : name
  if (!el) throw new Error(`no button ${name}`)
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }))
}
const drawn = () => new Promise((done) => setTimeout(done))
const type = (el, text) => {
  el.value = text
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return drawn()
}
const key = (el, name, more = {}) => {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more }))
  return drawn()
}
const until = (does) => vi.waitFor(does, { timeout: 3000, interval: 5 })
const item = (title) => app.menu.flatMap((one) => (one?.items ? [one, ...one.items] : [one])).find((one) => one && one.title.startsWith(title))
const quiet = () => until(() => {
  if (!window.desk || window.desk.busy || $('[data-wait]') || $('.wait')) throw new Error('still reading')
})
const last = () => shop.asked.at(-1)

// slowly has the next answer to an action come late: only once the function it gives is called.
function slowly(action) {
  const act = shop.bridge.act.getMockImplementation()
  let go
  const later = new Promise((done) => (go = done))
  shop.bridge.act.mockImplementation(async (...args) => {
    if (args[0] !== action) return act(...args)
    shop.bridge.act.mockImplementation(act)
    const answer = await act(...args)
    await later
    return answer
  })
  return async () => {
    go()
    await drawn()
    await drawn()
  }
}

let n = 0
// open is the page of another project, with the context it was opened with.
async function open(options = {}, context = null) {
  window.page.kept.folded = {}
  // The page keeps its place from project to project: each test begins at the pull requests, in their usual order.
  if (window.desk) window.desk.section = 'pr'
  for (const [kind, list] of Object.entries(window.desk?.lists ?? {})) Object.assign(list, { sort: 'updated', group: kind === 'pr' ? 'next' : 'none' })
  shop = shopBridge('github', { project: { id: `p${++n}`, name: 'shop', root: '/work/shop' }, ...options })
  await options.before?.(shop)
  if (context) await emit('opened', { context, from: null })
  else await emit('project.changed', shop.project)
  await quiet()
}
const pull = async (number, tab = 'talk') => {
  await window.page.open({ kind: 'pr', number }, { tab })
  await quiet()
}

beforeAll(async () => {
  document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(ownFile('github', 'index.html'))[1]
  // What jsdom has not: a layout, popovers, dialogs, the old way to type into a field.
  Element.prototype.scrollIntoView = () => {}
  document.execCommand = () => false
  const shows = (el, on) => {
    el.dataset.opened = on
    el.dispatchEvent(Object.assign(new Event('toggle'), { newState: on ? 'open' : 'closed' }))
  }
  HTMLElement.prototype.showPopover = function () { shows(this, true) }
  HTMLElement.prototype.hidePopover = function () { shows(this, false) }
  Object.defineProperty(customElements.get('fd-popover').prototype, 'opened', { get() { return this.dataset.opened === 'true' } })
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')) }
  shop = shopBridge('github', { project: null })
  await import('../../../internal/extensions/builtin/github/main.js')
})
beforeEach(() => {
  app.menu = null
  document.activeElement?.blur()
})

// ---- what it shows

describe('the overview', () => {
  it('begins with what waits for the person, and opens it', async () => {
    await open()
    const [yours] = $$('.home section')
    expect(words($('h2', yours))).toBe('What waits for you3')
    expect($$('.todo b', yours).map(words)).toEqual(['Keep the cart when a payment fails', 'Keep the page asked for after a login', 'Search as the person types'])
    press($('.todo', yours))
    await quiet()
    expect(words($('.top h1'))).toBe('Keep the cart when a payment fails')
    await until(() => expect(app.title).toBe('#31 Keep the cart when a payment fails'))
    expect(app.actions.map(({ id }) => id)).toEqual(['home', 'chat', 'new'])
    expect(app.chat.map(({ title }) => title)).toEqual(['lantern/shop', '#31'])
    expect(shop.asked).toEqual([])
  })

  it('offers a pull request for a run that finished without one', async () => {
    const run = { key: 'r7', run_id: 'r7', repo_root: '/work/shop', repo_branch: 'main', goal: 'Speak French\nand Italian', updated: NOW / 1000 - 600, task_count: 2, counts: { MERGED: 2 } }
    await open({ runs: [run], before: ({ world }) => world.data.local.push({ ...world.data.local[0], here: false, name: 'forge/r7-integration' }) })
    await until(() => expect(words($('.home'))).toContain('Runs without a pull request1Speak French'))
    press('Open one')
    await quiet()
    expect($('#title').value).toBe('Speak French')
    await until(() => expect(words($('.form'))).toContain('forge/r7-integration is only on this computer. Put it on GitHub first.'))
  })
})

describe('the list', () => {
  it('groups the pull requests by what they wait for, and finds as GitHub would', async () => {
    await open()
    expect($$('.group b').map(words)).toEqual(['Waits for your review', 'Ready to merge', 'Needs work', 'Checks are running', 'Drafts'])
    window.page.type('author:june -is:draft')
    await until(() => expect($$('.row-title b').map(words)).toEqual(['Show prices with the tax of the country']))
    expect($$('.chip').map((el) => el.getAttribute('aria-label'))).toEqual(['Without author:june', 'Without -is:draft'])
    press('Without -is:draft')
    await until(() => expect($$('.row')).toHaveLength(2))
  })

  it('goes from one to the next with the arrows, and folds a group', async () => {
    await open()
    const rows = $('#rows')
    await key(rows, 'ArrowDown')
    await key(rows, 'ArrowDown')
    await quiet()
    expect(window.desk.shown).toEqual({ kind: 'pr', number: 30 })
    expect(rows.getAttribute('aria-activedescendant')).toBe('row-pr-30')
    await key(rows, 'ArrowLeft')
    await until(() => expect($('#row-pr-30')).toBeNull())
    expect($('#rows').hasAttribute('aria-activedescendant')).toBe(false)
  })

  it('is reached from the field over it, which Escape empties first and then leaves', async () => {
    await open()
    const field = $('#find input')
    field.focus()
    await type(field, 'cart')
    await key(field, 'ArrowDown')
    await quiet()
    expect([document.activeElement.id, window.desk.shown.number]).toEqual(['rows', 31])
    field.focus()
    await key(field, 'Escape')
    expect([document.activeElement, field.value]).toEqual([field, ''])
    await key(field, 'Escape')
    expect(document.activeElement.id).toBe('rows')
    await key($('#rows'), 'Enter')
    expect(document.activeElement.id).toBe('reading')
  })

  it('shows issues and milestones by their keys, and says when nothing fits', async () => {
    await open()
    await key(document.body, '2')
    await until(() => expect($$('.row')).toHaveLength(10))
    await key(document.body, '3')
    await until(() => expect($$('.row-title b').map(words)).toEqual(['1.4 Checkout', '1.5 Search', '2.0']))
    await key(document.body, '1')
    window.page.type('zebra')
    await until(() => expect(words($('#left'))).toContain('Ask GitHub’s own search'))
    expect($('.none fd-empty').getAttribute('heading')).toBe('Nothing here fits')
  })

  it('has GitHub search the texts too, when nothing here fits', async () => {
    await open()
    await key(document.body, '2')
    window.page.type('radio')
    await until(() => expect(words($('#left'))).toContain('Ask GitHub’s own search'))
    press('Ask GitHub’s own search')
    await until(() => expect($$('.row-title b').map(words)).toEqual(['The size picker cannot be reached with the Tab key']))
    window.page.type('radio waves')
    await until(() => press('Ask GitHub’s own search'))
    await until(() => expect($('.none fd-empty').getAttribute('description')).toBe('GitHub found nothing either.'))
  })

  it('reads the closed ones when they are asked for, and more once it ends', async () => {
    const many = ({ world }) => {
      const [first] = world.data.issues
      for (let i = 0; i < 60; i++) world.data.issues.push({ ...first, number: 200 + i, title: `Another ${i}`, pinned: false })
    }
    await open({ before: many })
    window.page.state('closed')
    await until(() => expect($$('.row-title b').map(words)).toContain('Order mails say when the lamp arrives'))
    window.page.state('open')
    await key(document.body, '2')
    await until(() => expect($$('.row')).toHaveLength(50))
    press('Show more')
    await until(() => expect($$('.row')).toHaveLength(70))
  })
})

describe('a pull request', () => {
  it('is read as one conversation, with where it stands at its end', async () => {
    await open()
    await pull(31)
    expect(words($('.top-line'))).toContain('tobias wants to put 3 commits into main from feat/checkout')
    expect($$('.say header b').map(words).slice(0, 1)).toEqual(['tobias'])
    expect($$('fd-markdown').some((el) => el.text.includes('| What happened |'))).toBe(true)
    expect($$('.stand li b').map(words)).toEqual(['Waits for mira', 'All 5 checks passed', 'No conflicts with main'])
  })

  it('takes an answer, through the app and with the exact command', async () => {
    await open()
    await pull(31)
    await type($('#comment'), 'Looks **good** to me.')
    await key($('#comment'), 'Enter', { ctrlKey: true })
    await until(() => expect(last()).toBe('gh pr comment 31 --body-file - <<< Looks **good** to me.'))
    await quiet()
    expect($$('fd-markdown').at(-1).text).toBe('Looks **good** to me.')
    expect($('#comment').value).toBe('')
  })

  it('keeps an answer that was not sent, also when the person says no', async () => {
    await open()
    await pull(31)
    await type($('#comment'), 'Wait')
    shop.refuse = true
    press('Comment', $('.say:last-child'))
    await until(() => expect(shop.bridge.act).toHaveBeenLastCalledWith('comment', { noun: 'pr', number: '31', body: 'Wait' }))
    expect([shop.asked, $('#comment').value]).toEqual([[], 'Wait'])
    await pull(30)
    expect($('#comment').value).toBe('')
    await pull(31)
    expect($('#comment').value).toBe('Wait')
  })

  it('is merged once nothing stands between, and shows what does until then', async () => {
    await open()
    await pull(26)
    expect($$('.stand li b').map(words)).toContain('It conflicts with main')
    press('Merge', $('.head-row'))
    expect(shop.asked).toEqual([])
    await pull(30)
    press('Merge', $('.head-row'))
    await until(() => expect(last()).toMatch(/^gh pr merge 30 --squash --match-head-commit [0-9a-f]{40}$/))
    await quiet()
    await until(() => expect(words($('.pill'))).toBe('Merged'))
    expect(words($('.stand'))).toContain('Its branch fix/login is still on GitHub.')
  })

  it('offers what can be done in its menu, and nothing that cannot', async () => {
    await open()
    await pull(31)
    press('More', $('.head-row'))
    expect(app.menu.filter(Boolean).map(({ title }) => title)).toEqual(expect.arrayContaining(['Open on GitHub', 'Copy the branch feat/checkout', 'Check it out in a terminal', 'Make it a draft', 'Close']))
    item('Make it a draft').run()
    await until(() => expect(last()).toBe('gh pr ready 31 --undo'))
    await until(() => expect(words($('.pill'))).toBe('Draft'))
  })

  it('leads to the architecture map with what it changes, while it is open', async () => {
    await open()
    await pull(31)
    const { sha } = window.desk.item()
    expect(sha).toMatch(/^[0-9a-f]{40}$/)
    press('What it does to the architecture', $('.head-row'))
    expect(shop.bridge.ui.open).toHaveBeenLastCalledWith({ extension: 'architecture', panel: 'map', context: { branch: 'feat/checkout', base: 'main', commit: sha, pull: 31, title: 'Keep the cart when a payment fails' } })
    press('More', $('.head-row'))
    expect(item('What it does to the architecture')).toBeTruthy()
    await pull(23)
    press('More', $('.head-row'))
    expect([button('What it does to the architecture'), item('What it does to the architecture')]).toEqual([undefined, undefined])
  })
})

describe('the changes', () => {
  const file = (path) => document.getElementById(`file-${path}`)
  const line = (path, number, side = 'new') => $$(`.no > button[data-side=${side}]`, file(path)).find((el) => el.textContent === String(number))

  it('are files with their lines, and take a comment from the keyboard', async () => {
    await open()
    await pull(31, 'changes')
    expect($$('.file').map((el) => el.id.slice(5))).toContain('src/checkout/pay.ts')
    // Tab stops once in a file: at its first line. The arrows go on.
    expect($$('.no > button[tabindex="0"]', file('src/checkout/pay.ts'))).toHaveLength(1)
    line('src/checkout/pay.ts', 17).focus()
    await key(document.activeElement, 'ArrowDown')
    expect(document.activeElement.textContent).toBe('18')
    await key(document.activeElement, 'ArrowDown', { shiftKey: true })
    await until(() => expect(document.activeElement.textContent).toBe('19'))
    expect($$('[data-picked]')).toHaveLength(2)
    press(document.activeElement)
    await until(() => expect(document.activeElement.id).toBe('line'))
    await type($('#line'), 'With a 502?')
    await key($('#line'), 'Enter', { ctrlKey: true })
    await until(() => expect(words($('[data-waits]'))).toContain('Your commentlines 18 to 19not sent yet'))
    expect(document.activeElement.textContent).toBe('19')
    expect(words($('#review-key'))).toBe('Review1')
  })

  it('take other lines for some as a suggestion, which reads as a change', async () => {
    const own = (el) => $$('.suggested .line', el).map((row) => `${words($('.sign', row))}${$('code', row).textContent}`)
    const rank = '// rank puts what begins with the words first, then what holds them, each by how often it is sold.'
    await open()
    await pull(29, 'changes')
    const [asked] = $$('.thread', file('src/search/rank.ts'))
    expect(own(asked)).toEqual(['−  return [...products].sort((a, b) => place(a) - place(b) || b.sold - a.sold)', '+  return products.toSorted((a, b) => place(a) - place(b) || b.sold - a.sold)'])
    window.page.write({ path: 'src/search/rank.ts', side: 'new', from: 2, line: 3, text: 'As I would say it.' })
    await until(() => expect($('#line')).not.toBeNull())
    $('#line').setSelectionRange(3, 3)
    press('Suggest a change')
    const { value, selectionStart, selectionEnd } = $('#line')
    expect(value).toBe(`As \n\`\`\`suggestion\n\n${rank}\n\`\`\`\nI would say it.`)
    expect(value.slice(selectionStart, selectionEnd)).toBe(`\n${rank}`)
    await type($('#line'), '```suggestion\n\n// What begins with the words comes first.\n```')
    window.page.flag('look line', true)
    await until(() => expect(own($('[data-writes]'))).toEqual(['', `−${rank}`, '+// What begins with the words comes first.']))
    // GitHub takes none for a line that goes.
    window.page.flag('look line', false)
    window.page.write({ path: 'src/search/box.ts', side: 'old', line: 14, text: '' })
    await until(() => expect($('#line')).not.toBeNull())
    expect(button('Suggest a change')).toBeUndefined()
    window.page.write(null)
  })

  it('go out as one review, with its verdict and its comments', async () => {
    await open()
    await pull(31, 'changes')
    window.desk.drafts.set('31', { lines: [{ path: 'src/checkout/pay.ts', side: 'new', line: 19, body: 'With a 502?' }] })
    press('Review')
    await until(() => expect($('#review')).not.toBeNull())
    await type($('#review'), 'One thing before it goes in.')
    $('#review-panel fd-segmented').dispatchEvent(new CustomEvent('change', { detail: { value: 'REQUEST_CHANGES' } }))
    await until(() => expect(window.desk.draftOf().review.verdict).toBe('REQUEST_CHANGES'))
    press('Send the review')
    await until(() => expect(shop.asked).toHaveLength(1))
    const [line_, body] = last().split(' <<< ')
    expect(line_).toBe('gh api --hostname github.com --method POST repos/lantern/shop/pulls/31/reviews --input -')
    expect(JSON.parse(body)).toMatchObject({ event: 'REQUEST_CHANGES', body: 'One thing before it goes in.', comments: [{ path: 'src/checkout/pay.ts', line: 19, side: 'RIGHT', body: 'With a 502?' }] })
    await until(() => expect(window.desk.hasDraft({ kind: 'pr', number: 31 })).toBe(false))
    expect($('#review-panel').opened).toBe(false)
  })

  it('show a picture before and after, and remember what was seen', async () => {
    await open()
    await pull(31, 'changes')
    const shots = () => $$('.shots img', file('public/empty-cart.png'))
    await until(() => expect(shots()).toHaveLength(2))
    expect(shots().map((el) => el.alt)).toEqual(['public/empty-cart.png, before the change', 'public/empty-cart.png, after the change'])
    expect(shots().every((el) => el.src.startsWith('data:image/png;base64,iVBOR'))).toBe(true)
    const seen = $('.seen input', file('docs/checkout.md'))
    seen.checked = true
    seen.dispatchEvent(new Event('change', { bubbles: true }))
    await until(() => expect(words($('.tools'))).toContain('1 of 6 seen'))
    expect(file('docs/checkout.md').hasAttribute('data-open')).toBe(false)
  })

  it('show the lines a diff leaves out, and what one commit did', async () => {
    await open()
    await pull(31, 'changes')
    const before = $$('.line', file('docs/checkout.md')).length
    press('Show 20 lines after this', file('docs/checkout.md'))
    await until(() => expect($$('.line', file('docs/checkout.md')).length).toBeGreaterThan(before))
    press('All commits')
    app.menu[2].run()
    await until(() => expect($$('.file').length).toBeLessThan(6))
    expect(words($('.tools'))).not.toContain('seen')
  })
})

describe('checks', () => {
  it('that failed show the end of their log, and go to the maintainer or to a run', async () => {
    await open()
    await pull(29, 'checks')
    await until(() => expect(words($('.checks'))).toContain("Cannot read properties of undefined (reading 'length')"))
    press('Start a run that mends it')
    await until(() => expect(shop.bridge.ui.startRun).toHaveBeenCalled())
    const { goal } = shop.bridge.ui.startRun.mock.calls[0][0]
    expect(goal).toMatch(/^Mend the check "unit \(ubuntu\)" of pull request #29 \(Search as the person types\)\n\nIt is on the branch feat\/search\. It failed in "Run npm test":/)
  })
})

// ---- what is new

describe('an issue', () => {
  it('becomes the goal of a run with all of its text, though only its row was read', async () => {
    await open()
    const row = window.desk.item({ kind: 'issue', number: 16 }) ?? window.desk.lists.issue.open.items.find(({ number }) => number === 16)
    expect(row.body).toBeUndefined()
    window.page.startRun(row)
    await until(() => expect(shop.bridge.ui.startRun).toHaveBeenCalled())
    const { goal } = shop.bridge.ui.startRun.mock.calls[0][0]
    expect(goal).toMatch(/^The size picker cannot be reached with the Tab key \(#16\)\n\n[^]*They need to be radio buttons\.[^]*\n\nThe GitHub issue: https:\/\/github\.com\/lantern\/shop\/issues\/16$/)
  })

  it('that cannot be read starts nothing, and says why', async () => {
    await open()
    shop.world.data.mode = 'offline'
    window.page.startRun(window.desk.lists.issue.open.items[0])
    await until(() => expect(shop.bridge.ui.toast).toHaveBeenCalledWith({ title: expect.any(String), description: expect.any(String), lamp: 'red' }))
    expect(shop.bridge.ui.startRun).not.toHaveBeenCalled()
  })
})

describe('a new issue', () => {
  it('names one that may be the same, and opens once it is made', async () => {
    await open()
    window.page.open({ form: 'issue' })
    await until(() => expect($('#title')).not.toBeNull())
    await type($('#title'), 'The cart is empty when the card is declined')
    await until(() => expect(words($('.alike'))).toContain('#27 The checkout empties the cart when the card is declined'))
    await type($('#body'), 'Seen on a phone.')
    press('Open the issue')
    await until(() => expect(last()).toBe('gh issue create --title The cart is empty when the card is declined --body-file - <<< Seen on a phone.'))
    await until(() => expect(window.desk.shown).toEqual({ kind: 'issue', number: 32 }))
    await quiet()
    expect(words($('.top h1'))).toBe('The cart is empty when the card is declined')
    expect(window.desk.drafts.get('issue')).toEqual({})
  })

  it('from a finding of forge is filed once, and is known again', async () => {
    const finding = { finding: '0a1b2c3d4e5f', title: 'the cart is cleared too early.', severity: 'P1', file: 'src/checkout/pay.ts:14', status: 'open' }
    await open({}, finding)
    expect($('#title').value).toBe('The cart is cleared too early')
    press('Open the issue')
    await until(() => expect(last()).toContain('<!-- forge:finding fp=0a1b2c3d4e5f source=forge:dashboard -->'))
    expect(last()).toContain('Where: [`src/checkout/pay.ts:14`](https://github.com/lantern/shop/blob/main/src/checkout/pay.ts#L14)')
    await until(() => expect(shop.bridge.pieces.changed).toHaveBeenCalled())
    await quiet()
    await emit('opened', { context: finding, from: null })
    await until(() => expect(window.desk.shown).toEqual({ kind: 'issue', number: 32 }))
  })

  it('asks before it writes over what the person began', async () => {
    await open()
    window.desk.drafts.set('issue', { title: 'Mine' })
    shop.bridge.ui.confirm.mockResolvedValueOnce({ confirmed: false })
    await emit('opened', { context: { newIssue: { title: 'Theirs', body: 'x', evil: 'y' } }, from: null })
    await until(() => expect($('#title')?.value).toBe('Mine'))
    await emit('opened', { context: { newIssue: { title: 'Theirs', body: 'x', evil: 'y' } }, from: null })
    await until(() => expect($('#title').value).toBe('Theirs'))
    expect(window.desk.drafts.get('issue')).not.toHaveProperty('evil')
  })
})

describe('a new pull request', () => {
  it('pushes its branch first, then opens', async () => {
    await open({}, { newPull: { branch: 'fix/size-picker', title: 'Reach the size picker by keyboard' } })
    await until(() => expect(words($('.between summary'))).toMatch(/^2 commits, 2 files/))
    expect(button('Open the pull request').disabled).toBe(true)
    press('Push')
    await until(() => expect(last()).toBe('git push --set-upstream origin fix/size-picker'))
    await until(() => expect(button('Open the pull request').disabled).toBe(false))
    press('Open the pull request')
    await until(() => expect(last()).toMatch(/^gh pr create --head fix\/size-picker --base main --title Reach the size picker by keyboard --body-file - --draft=false/))
    await until(() => expect(window.desk.shown).toEqual({ kind: 'pr', number: 32 }))
  })

  it('is begun for the branch that another extension names, unless it has one', async () => {
    await open({}, { branch: 'feat/checkout', base: 'main', goal: 'Not this' })
    expect(window.desk.shown).toEqual({ kind: 'pr', number: 31 })
    await emit('opened', { context: { branch: 'fix/size-picker', base: 'main', goal: 'Reach the size picker by keyboard\nIt cannot be now.' }, from: { extension: 'architecture' } })
    await until(() => expect($('#title')?.value).toBe('Reach the size picker by keyboard'))
    expect(window.desk.drafts.get('pull')).toMatchObject({ branch: 'fix/size-picker', base: 'main' })
  })
})

// ---- when something is missing

describe('with nothing to show it says why, and what helps', () => {
  const says = async (options) => {
    await open(options)
    return [$('#app').hidden, words($('#nothing h1')), $$('#nothing .keys button').map(words)]
  }
  it('no project, its folder gone, gh signed out, no repository, no network', async () => {
    expect(await says({ project: null })).toEqual([true, 'No project is picked', []])
    expect(await says({ project: { id: 'gone', name: 'x', root: '/gone', missing: true } })).toEqual([true, 'The project’s folder is gone', ['Try again']])
    expect(await says({ mode: 'signed-out' })).toEqual([true, expect.stringContaining('signed in'), ['Sign in in a terminal', 'Try again']])
    expect(await says({ mode: 'no-repo' })).toEqual([true, expect.any(String), ['Put it on GitHub', 'Try again']])
    expect(await says({ mode: 'no-git' })).toEqual([true, expect.any(String), ['Run git init', 'Try again']])
    expect(await says({ mode: 'offline' })).toEqual([true, expect.any(String), ['Try again']])
  })

  it('and goes on showing what it read last time while there is no network', async () => {
    await open()
    shop.world.data.mode = 'offline'
    press('Refresh')
    await until(() => expect(words($('#strip'))).toMatch(/What you see was read just now\./))
    expect([$('#app').hidden, $$('.row').length]).toEqual([false, 6])
    shop.world.data.mode = ''
    press('Try again', $('#strip'))
    await until(() => expect(words($('#strip'))).toBe(''))
  })
})

describe('an AI at work', () => {
  it('learns what the person has before them, and shows them what it wrote', async () => {
    await open()
    await pull(31)
    await emit('bus.message', { topic: 'where', data: { ask: 1, project: shop.project.id } })
    expect(shop.bridge.bus.send).toHaveBeenLastCalledWith({ topic: 'here', data: { ask: 1, words: expect.stringContaining('Before the person: the pull request #31, "Keep the cart when a payment fails", by tobias. It is open.') } })
    await emit('bus.message', { topic: 'show', data: { ask: 2, project: shop.project.id, issue: 27 } })
    expect(shop.bridge.bus.send).toHaveBeenLastCalledWith({ topic: 'here', data: { ask: 2, shown: true } })
    expect(window.desk.shown).toEqual({ kind: 'issue', number: 27 })
    await emit('bus.message', { topic: 'where', data: { ask: 3, project: 'another' } })
    expect(shop.bridge.bus.send).toHaveBeenCalledTimes(2)
  })

  it('does not move the page while the person types in it', async () => {
    await open()
    await pull(31)
    $('#comment').focus()
    await emit('bus.message', { topic: 'show', data: { ask: 4, project: shop.project.id, issue: 27 } })
    expect(shop.bridge.bus.send).toHaveBeenLastCalledWith({ topic: 'here', data: { ask: 4, shown: false } })
    expect(window.desk.shown).toEqual({ kind: 'pr', number: 31 })
  })
})

describe('a change', () => {
  it('is told to the other pages of GitHub, and one made there shows here', async () => {
    await open()
    await pull(31)
    await type($('#comment'), 'Looks right.')
    await key($('#comment'), 'Enter', { ctrlKey: true })
    await until(() => expect(shop.bridge.bus.send).toHaveBeenCalledWith({ topic: 'changed', data: { project: shop.project.id } }))
    await quiet()
    shop.world.run('gh', ['pr', 'close', '31', '--comment', ''])
    await emit('bus.message', { topic: 'changed', data: { project: 'another' } })
    await quiet()
    expect(words($('.top .pill'))).toBe('Open')
    await emit('bus.message', { topic: 'changed', data: { project: shop.project.id } })
    await until(() => expect(words($('.top .pill'))).toBe('Closed'))
  })

  it('made while nobody looks at the page shows once they do', async () => {
    await open()
    await pull(31)
    await emit('visible.changed', { visible: false })
    shop.world.run('gh', ['pr', 'close', '31', '--comment', ''])
    await emit('bus.message', { topic: 'changed', data: { project: shop.project.id } })
    const before = shop.ran.length
    await quiet()
    expect(shop.ran.length).toBe(before)
    await emit('visible.changed', { visible: true })
    await until(() => expect(words($('.top .pill'))).toBe('Closed'))
  })
})

describe('what was asked before', () => {
  it('a merge does not bring back the state before it', async () => {
    await open()
    await pull(30)
    const late = slowly('pr')
    window.desk.load({ kind: 'pr', number: 30 }, { again: true })
    press('Merge', $('.head-row'))
    await until(() => expect(words($('.pill'))).toBe('Merged'))
    await late()
    await quiet()
    expect(words($('.pill'))).toBe('Merged')
    expect(window.desk.lists.pr.open.items.map(({ number }) => number)).not.toContain(30)
  })

  it('gh was signed in does not say that it is not', async () => {
    await open()
    shop.world.data.mode = 'signed-out'
    const late = slowly('repo')
    const asked = () => shop.ran.filter((line) => line.startsWith('gh repo view')).length
    expect(asked()).toBe(1)
    press('Refresh')
    await until(() => expect(asked()).toBe(2))
    shop.world.data.mode = ''
    window.desk.refresh()
    await until(() => expect(window.desk.busy).toBe(false))
    await late()
    expect([words($('#strip')), window.desk.trouble]).toEqual(['', null])
  })
})

describe('another project', () => {
  it('leaves nothing of the one before', async () => {
    await open()
    await pull(31)
    const slow = shop
    let go
    const act = slow.bridge.act.getMockImplementation()
    slow.bridge.act.mockImplementation(async (...args) => {
      const answer = await act(...args)
      await new Promise((done) => (go = done))
      return answer
    })
    window.desk.refresh()
    await open({ project: { id: 'other', name: 'other', root: '/work/other' }, before: ({ world }) => Object.assign(world.data.repo, { name: 'other' }) })
    go()
    await quiet()
    expect([window.desk.repo.slug, window.desk.shown]).toEqual(['lantern/other', null])
  })

  it('shows the list that was before the person, in the order they chose', async () => {
    await open()
    await key(document.body, '2')
    const titles = () => $$('.row-title b').map(words)
    const usual = titles()
    press('Order and groups')
    item('Newest').run()
    await drawn()
    const newest = titles()
    expect(newest).not.toEqual(usual)
    shop = shopBridge('github', { project: { id: 'next', name: 'next', root: '/work/next' } })
    await emit('project.changed', shop.project)
    await quiet()
    expect(titles()).toEqual(newest)
  })

  it('or none any more, while the page still reads, stops nothing', async () => {
    await open()
    window.desk.drafts.set('31', { text: 'half a sentence' })
    shop.project = null
    await emit('store.changed', { key: 'drafts' })
    await emit('project.changed', { id: 'late', name: 'late', root: '/work/late' })
    await quiet()
    expect(words($('#nothing'))).toContain('No project is picked')
  })
})
