// GitHub in the app's own pages: the section on a run, and what goes with a message.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { lineOf, shopBridge } from './github-world.js'

let shop
let hello
let heard
const picked = vi.fn(async () => {})
const typed = vi.fn(async () => {})
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => {
  const pass = (area) => new Proxy({}, { get: (_all, name) => (...args) => shop.bridge[area][name](...args) })
  // What changes something is told to every page of the extension once it ran, before the page has its answer.
  const act = async (action, fields) => {
    const answer = await shop.bridge.act(action, fields)
    if (lineOf(shop.manifest, action, fields).changes) heard['action.ended']?.({ action, fields, project: shop.project.root, code: answer.code })
    return answer
  }
  return {
    get forge() {
      return { hello: Promise.resolve(hello), on: (event, does) => (heard[event] = does), act, store: pass('store'), project: pass('project'), runs: pass('runs'), ui: pass('ui'), pieces: { pick: picked, changed: async () => {} }, terminal: { open: typed } }
    },
  }
})

const $ = (selector) => document.querySelector(selector)
const $$ = (selector) => [...document.querySelectorAll(selector)]
const words = (el) => el?.textContent.replace(/\s+/g, ' ').trim()
const button = (name) => $$('button').find((el) => (el.getAttribute('aria-label') ?? words(el)).startsWith(name))
const until = (does) => vi.waitFor(does, { timeout: 3000, interval: 5 })
const begin = async (piece, context = {}, options = {}) => {
  shop = shopBridge('github', options)
  heard = {}
  hello = { piece, context, read_only: false, settings: {} }
  document.body.innerHTML = '<div id="app"></div>'
  vi.resetModules()
  await import('../../../internal/extensions/builtin/github/view/pieces.js')
}
afterEach(() => vi.clearAllTimers())

describe('on a run', () => {
  const section = { slot: 'run.sections', kind: 'section' }
  it('is its pull request, what that waits for, and a key that merges it once it can be', async () => {
    await begin(section, { run: 'a', branch: 'forge/a-integration', base: 'fix/login' })
    expect(words($('header'))).toBe('Keep the page asked for after a login#30')
    expect(words($('p'))).toContain('approved, and nothing holds it back')
    button('Merge').click()
    await until(() => expect(shop.asked.at(-1)).toMatch(/^gh pr merge 30 --squash --match-head-commit [0-9a-f]{40}$/))
    await until(() => expect(words($('.pill'))).toBe('Merged'))
    expect(button('Merge')).toBeUndefined()
    // It is on GitHub alone, and the next run would start without it.
    await until(() => expect(words($('li:last-child'))).toBe('Your own main does not have it yet'))
    button('Bring main up to date').click()
    expect(typed).toHaveBeenLastCalledWith({ line: 'git pull', title: 'Bring main up to date' })
  })

  it('says in words why GitHub did not merge it, and shows it as it is now', async () => {
    await begin(section, { run: 'a', branch: 'forge/a-integration', base: 'fix/login' })
    shop.world.data.repo.rules = {} // which wants no checks of the commit that nobody ran any on
    const one = shop.world.pull(30)
    one.commits.push({ ...one.commits.at(-1), sha: 'f'.repeat(40), title: 'One more' })
    button('Merge').click()
    await until(() => expect(shop.bridge.ui.toast).toHaveBeenCalledWith({ title: 'It was not merged', description: 'Head branch was modified. Review and try the merge again. (mergePullRequest)', lamp: 'red' }))
    await until(() => button('Merge').click()) // the commit that is there now
    await until(() => expect(shop.asked.at(-1)).toContain('f'.repeat(40)))
  })

  it('does not offer a merge that GitHub holds back, and merges in a way that the branch takes', async () => {
    await begin(section, { run: 'a', branch: 'forge/a-integration', base: 'fix/login' })
    const wants = async (rules) => {
      shop.world.data.repo.rules.main = rules
      await heard['action.ended']({ action: 'pr-comment', code: 0 })
    }
    await wants({ checks: ['Tests passed'] })
    await until(() => expect(words($('p'))).toContain('Tests passed has not reported yet'))
    expect(button('Merge')).toBeUndefined()
    await wants({ ways: ['merge'] })
    await until(() => button('Merge').click())
    await until(() => expect(shop.asked.at(-1)).toMatch(/^gh pr merge 30 --merge /))
  })

  it('names the checks that failed, and follows the run that is picked', async () => {
    await begin(section, { run: 'a', branch: 'forge/a-integration', base: 'feat/search' })
    expect($$('li').map(words)).toEqual(['unit (ubuntu)failed', 'unit (macos)failed', '2 more passed'])
    expect(button('Merge')).toBeUndefined()
    $$('li button')[0].click()
    expect(shop.bridge.ui.open).toHaveBeenCalledWith({ panel: 'github', context: { pr: 29, tab: 'checks' } })
    await heard['context.changed']({ context: { run: 'b', branch: 'forge/b-integration', base: 'feat/checkout' } })
    expect(words($('header'))).toContain('#31')
  })

  it('keeps to the run that is picked, also when the answer about the one before comes later', async () => {
    await begin(section, { run: 'a', branch: 'forge/a-integration', base: 'feat/search' })
    const act = shop.bridge.act.getMockImplementation()
    let go
    const later = new Promise((done) => (go = done))
    shop.bridge.act.mockImplementation(async (...args) => {
      const answer = await act(...args)
      if (args[0] === 'pr' && args[1].number === '30') await later
      return answer
    })
    const before = heard['context.changed']({ context: { run: 'c', branch: 'forge/c-integration', base: 'fix/login' } })
    await until(() => expect(shop.bridge.act.mock.calls.some(([name, fields]) => name === 'pr' && fields.number === '30')).toBe(true))
    await heard['context.changed']({ context: { run: 'b', branch: 'forge/b-integration', base: 'feat/checkout' } })
    expect(words($('header'))).toContain('#31')
    go()
    await before
    expect(words($('header'))).toContain('#31')
  })
})

describe('over a message', () => {
  const provider = { slot: 'composer', kind: 'provider' }
  it('is a list of the issues, the person’s own first, and a press attaches one with what was said', async () => {
    await begin(provider)
    expect($$('h2').map(words)).toEqual(['Yours', 'All others'])
    button('The login page forgets where you came from').click()
    await until(() => expect(picked).toHaveBeenCalled())
    const { items } = picked.mock.calls.at(-1)[0]
    expect(items).toMatchObject([{ id: '24', title: '#24 The login page forgets where you came from', icon: 'circle-dot' }])
    expect(items[0].text).toMatch(/^GitHub issue #24: The login page forgets where you came from\n\nBy june, open\./)
  })

  it('attaches several that share the room, and walks with the arrows', async () => {
    await begin(provider)
    const field = $('fd-search input')
    field.focus()
    const key = (name) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
    key('ArrowDown')
    key(' ')
    key('ArrowDown')
    key(' ')
    expect(words($('footer'))).toBe('ClearAttach 2')
    picked.mockClear()
    button('Attach 2').click()
    await until(() => expect(picked).toHaveBeenCalled())
    const { items } = picked.mock.calls[0][0]
    expect(items).toHaveLength(2)
    expect(items.reduce((n, { text }) => n + text.length, 0)).toBeLessThanOrEqual(7600)
  })

  it('says in a notice that the app takes why something could not be attached', async () => {
    await begin(provider)
    const does = shop.bridge.act.getMockImplementation()
    shop.bridge.act.mockImplementation(async (action, fields) => (/^(pr|issue)$/.test(action) ? { code: 1, stdout: '', stderr: `gh: ${'why '.repeat(200)}`, truncated: false } : does(action, fields)))
    $('.face').click()
    await until(() => expect(shop.bridge.ui.toast).toHaveBeenCalled())
    const [{ title }] = shop.bridge.ui.toast.mock.calls[0]
    expect([title, title.length <= 200]).toEqual([expect.stringMatching(/^why why .*…$/), true])
  })

  it('takes a number or an address, whatever it is, and nothing of another repository', async () => {
    await begin(provider)
    const search = $('fd-search')
    const ask = (value) => ['input', 'change'].forEach((name) => search.dispatchEvent(new CustomEvent(name, { detail: { value } })))
    for (const text of ['31', 'https://github.com/lantern/shop/pull/31']) {
      ask(text)
      await until(() => expect($$('.pick b').map(words)).toEqual(['Keep the cart when a payment fails']))
      ask('')
    }
    ask('https://github.com/lantern/lamps/pull/31')
    await until(() => expect([$$('.pick').length, $('fd-empty')?.getAttribute('description'), $('.more')]).toEqual([0, 'The address is about lantern/lamps.', null]))
  })

  it('finds by a word and asks GitHub’s own search for more; without a repository it says why', async () => {
    await begin(provider)
    const search = $('fd-search')
    search.dispatchEvent(new CustomEvent('input', { detail: { value: 'zebra' } }))
    expect(words($('.more'))).toContain('Ask GitHub’s own search')
    search.dispatchEvent(new CustomEvent('input', { detail: { value: 'label:docs' } }))
    expect($$('.pick b').map(words)).toEqual(['Write down how the shop is put online'])
    search.dispatchEvent(new CustomEvent('change', { detail: { value: 'label:docs' } }))
    await until(() => expect(shop.ran.at(-1)).toContain('repo:lantern/shop'))
    await begin(provider, {}, { mode: 'signed-out' })
    expect($('fd-empty').getAttribute('heading')).toMatch(/signed in/)
    shop.world.data.mode = ''
    button('Try again').click()
    await until(() => expect($$('.pick').length).toBeGreaterThan(3))
  })
})
