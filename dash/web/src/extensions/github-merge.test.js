// What stands before a merge on the GitHub page: what the base branch wants, and what gh does when it is asked. gh merges
// at once whatever GitHub would merge now, also with --auto: so a pull request is only told to wait that does wait.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../internal/extensions/kit/controls.js'
import { add, around, bad, good, own as jobsOf, step } from './ci-runs.js'
import { NOW, shopBridge } from './github-world.js'
import { $, $$, app, button, emit, forge, item, last, press, quiet, stage, until, words } from './page-app.js'

vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
vi.mock('../../../internal/extensions/kit/forge-kit.js', async () => ({ forge: (await import('./page-app.js')).forge }))

let shop
let n = 0
// pull opens one of them: rules are what main wants, repo what the repository allows, about what is changed of it, and
// jobs those that ran on it in place of its own.
async function pull(number, { rules, repo, about, jobs, tab = 'talk' } = {}) {
  window.page.how = null
  app.shop = shop = shopBridge('github', { project: { id: `p${++n}`, name: 'shop', root: '/work/shop' } })
  const { data } = shop.world
  Object.assign(data.repo, repo)
  if (rules) data.repo.rules.main = rules
  const one = Object.assign(shop.world.pull(number), about)
  if (jobs) {
    const { sha } = one.commits.at(-1)
    for (const run of data.runs) if (run.sha === sha) run.sha = '0'.repeat(40)
    add(data, { branch: one.head, sha, event: 'pull_request', jobs: jobsOf(...jobs) })
  }
  await emit('project.changed', shop.project)
  await quiet()
  await window.page.open({ kind: 'pr', number }, { tab })
  await quiet()
}
const approved = [{ by: 'june', at: '2026-12-22T10:00:00Z', body: '', state: 'APPROVED', threads: [] }]
const lines = () => $$('#merge li').map((el) => [$('fd-lamp', el).getAttribute('state'), words($('b', el)), words($('div > span', el)) ?? ''])
const line = (title) => lines().find((one) => one[1].startsWith(title))
const own = (name) => $$('#merge > .stand > footer button').find((el) => words(el) === name)
const primary = () => $$('#merge > .stand > footer [data-variant="primary"]').map(words)

beforeAll(async () => {
  stage('github')
  Object.assign(app, { hello: { panel: 'github', settings: { pictures: false, every: 'only when I refresh' } } })
  app.shop = shop = shopBridge('github', { project: null })
  await import('../../../internal/extensions/builtin/github/main.js')
})
beforeEach(() => document.activeElement?.blur())

describe('a pull request', () => {
  it('is not told to wait for a check that its branch does not need: gh would merge it at once', async () => {
    await pull(28, { about: { reviews: approved, asked: [] } })
    expect(line('1 check of 4 still runs')).toEqual(['amber', '1 check of 4 still runs', 'unit (macos). main does not need it.'])
    expect(own('Merge when ready')).toBeUndefined()
    expect([own('Merge').disabled, primary()]).toEqual([false, []])
    press('Merge', $('.head-row')) // which leads here first: something still runs
    await until(() => expect(document.activeElement).toBe($('#merge > .stand')))
    expect(shop.asked).toEqual([])
  })

  it('waits for what its branch needs, and GitHub merges it then', async () => {
    await pull(28, { rules: { approvals: 1, checks: ['lint', 'unit (macos)'] }, about: { reviews: approved, asked: [] } })
    expect(line('1 check of 4 still runs')[2]).toBe('unit (macos). main needs it to pass.')
    expect([own('Merge').disabled, primary()]).toEqual([true, ['Merge when ready']])
    press('Merge when ready')
    await until(() => expect(last()).toMatch(/^gh pr merge 28 --auto --squash --match-head-commit [0-9a-f]{40}$/))
    await until(() => expect(words($('#merge footer'))).toBe('GitHub merges it once nothing holds it back.Do not'))
  })

  it('is merged by the person alone where the repository does not let GitHub do it', async () => {
    await pull(31, { repo: { auto: false } })
    expect(own('Merge when ready')).toBeUndefined()
    expect([own('Merge').disabled, primary()]).toEqual([true, []])
  })

  it('says which of the checks that failed count', async () => {
    await pull(29)
    expect(line('2 checks of 4 failed')).toEqual(['red', '2 checks of 4 failed', 'unit (ubuntu) and unit (macos). main needs unit (ubuntu) to pass.'])
    await pull(29, { rules: {} })
    expect(line('2 checks of 4 failed')[2]).toBe('unit (ubuntu) and unit (macos). main does not need them.')
  })

  it('names all of its checks together where they are in one state', async () => {
    const slow = around(step(7200, ['It is being made.'])) // begun an hour ago
    for (const [jobs, said] of [
      [[['unit', 1, bad('No')], ['lint', 1, bad('No')]], 'Both checks failed'],
      [[['unit', 1, slow]], 'The check still runs'],
      [[['unit', 1, good], ['lint', 1, good], ['types', 1, good]], 'All 3 checks passed'],
    ]) {
      await pull(29, { rules: {}, jobs })
      expect(lines().map(([, title]) => title)).toContain(said)
      window.page.tab('checks')
      await quiet()
      expect(words($('.checks > .sum'))).toBe(said)
    }
    await pull(29, { rules: {}, jobs: [['unit', 1, slow], ['lint', 1, good]], tab: 'checks' })
    expect(words($('.checks > .sum'))).toBe('1 running, 1 passed of 2 checks')
  })

  it('names the checks that its branch needs and that say nothing yet', async () => {
    const rules = { approvals: 1, checks: ['Tests passed', 'lint'] }
    await pull(30, { rules })
    expect(lines()).toEqual([
      ['green', 'june approved', ''],
      ['green', 'All 4 checks passed', ''],
      ['hollow-amber', 'Tests passed has not reported yet', 'main needs it to pass.'],
      ['green', 'No conflicts with main', ''],
    ])
    expect($('.head-row [data-variant="primary"]')).toBeNull()
    press('Merge', $('.head-row'))
    await until(() => expect(document.activeElement).toBe($('#merge > .stand')))
    window.page.tab('checks')
    expect([words($('#tab-checks')), $('#tab-checks fd-lamp').getAttribute('state')]).toEqual(['Checks5', 'hollow-amber'])
    await until(() => expect(words($('.checks > .sum'))).toBe('4 passed, 1 not reported yet of 5 checks'))
    expect(words($('.checks > section'))).toBe('Not reported yet Tests passedmain waits for itrequired')
    // Nothing ran at all, as a moment after the push.
    for (const run of shop.world.data.runs) if (run.sha === shop.world.pull(30).commits.at(-1).sha) run.sha = '0'.repeat(40)
    await window.desk.refresh()
    await quiet()
    expect(words($('.checks > .sum'))).toBe('Neither check has reported yet')
    window.page.tab('talk')
    await until(() => expect(lines()[1]).toEqual(['hollow-amber', '2 checks have not reported yet', 'Tests passed and lint. main needs them to pass.']))
  })

  it('leads to the conversations that have to be resolved first', async () => {
    await pull(31, { rules: { threads: true } })
    expect(line('1 conversation')).toEqual(['hollow-amber', '1 conversation on its lines is still open', 'main needs it to be resolved.'])
    press('Go to the first')
    expect(document.activeElement.closest('.thread').id).toMatch(/^thread-./)
    await pull(31, { rules: {} })
    expect(lines()[0][2]).toBe('1 conversation on its lines is still open')
  })

  it('has to be up to date only where its branch wants that', async () => {
    await pull(30, { about: { behind: true } })
    expect(line('main has moved on')).toEqual(['hollow-amber', 'main has moved on since', 'main needs it to be up to date.'])
    expect([own('Merge').disabled, primary()]).toEqual([true, ['Merge when ready']])
    await pull(30, { rules: { strict: false }, about: { behind: true } })
    expect(line('main has moved on')).toEqual(['hollow-amber', 'main has moved on since', ''])
    expect([own('Merge').disabled, primary()]).toEqual([false, ['Merge']])
  })

  it('says how many have to approve it', async () => {
    await pull(30, { rules: { approvals: 2 } })
    expect(lines()[0]).toEqual(['hollow-amber', 'june approved, and main needs 2 approvals', ''])
    await pull(30, { rules: { approvals: 2 }, about: { asked: ['okan'] } })
    expect(lines()[0][1]).toBe('june approved, and it waits for okan')
    await pull(28, { about: { asked: [] } })
    expect(lines()[0].slice(0, 2)).toEqual(['hollow-amber', 'Needs a review: nobody was asked'])
  })

  it('shows that a rule holds it back which GitHub does not name', async () => {
    await pull(30)
    shop.world.standing = () => 'BLOCKED' // as where commits have to be signed
    await window.desk.refresh()
    await quiet()
    expect(line('A rule of main')).toEqual(['hollow-amber', 'A rule of main holds it back', 'GitHub shows which one.'])
    press('See it on GitHub')
    expect(shop.bridge.ui.openUrl).toHaveBeenCalledWith({ url: 'https://github.com/lantern/shop/pull/30' })
  })

  it('has checks that were all left out', async () => {
    await pull(30, { rules: {} })
    for (const run of shop.world.data.runs) if (run.sha === shop.world.pull(30).commits.at(-1).sha) run.sha = '0'.repeat(40)
    shop.world.pull(30).statuses = [{ context: 'docs', state: 'SKIPPED', url: '', at: '2026-12-22T10:00:00Z' }]
    await window.desk.refresh()
    await quiet()
    expect(line('Its checks')).toEqual(['off', 'Its checks were left out', ''])
  })
})

describe('what GitHub says a moment later', () => {
  const pause = (ms) => new Promise((done) => setTimeout(done, ms))
  const later = (ms) => (shop.world.data.skew += ms)
  const told = () => shop.bridge.ui.toast.mock.calls.map(([{ title, description, lamp }]) => [lamp, title, description].filter(Boolean))
  beforeEach(() => (window.desk.paces = Array(100).fill(3)))

  it('is asked for again: whether it conflicts', async () => {
    await pull(30, { about: { unsure: NOW + 1000 } })
    expect(line('GitHub is still')).toEqual(['amber', 'GitHub is still looking for conflicts', ''])
    expect([own('Merge').disabled, primary()]).toEqual([false, []])
    const before = shop.ran.length
    later(2000)
    await until(() => expect(line('No conflicts with main')).toBeTruthy())
    expect(primary()).toEqual(['Merge'])
    // Only the pull request itself is read again, and no more once it is known.
    const again = shop.ran.slice(before)
    expect(new Set(again.map((one) => /pullRequest\(number: \$number\) \{ (\S+ \S+)/.exec(one)?.[1])).size).toBe(1)
    await pause(30)
    expect(shop.ran.length).toBe(before + again.length)
  })

  it('is not asked for without end', async () => {
    window.desk.paces = [1, 1]
    await pull(30, { about: { unsure: NOW + 1000 } })
    const before = shop.ran.length
    await pause(40)
    expect([shop.ran.length, line('GitHub is still')[0]]).toEqual([before + 2, 'amber'])
  })

  it('is the branch that it brings up to date', async () => {
    await pull(30, { about: { behind: true } })
    const was = shop.world.pull(30).commits.at(-1).sha
    press('Bring it up to date')
    await until(() => expect(last()).toBe(`gh api --hostname github.com --method PUT repos/lantern/shop/pulls/30/update-branch -f expected_head_sha=${was} --jq .message`))
    await until(() => expect(line('GitHub is bringing')).toEqual(['amber', 'GitHub is bringing it up to date with main', '']))
    expect([button('Bring it up to date'), told()]).toEqual([undefined, [['green', 'GitHub brings #30 up to date']]])
    later(1300)
    await until(() => expect(line('GitHub is still looking for conflicts')).toBeTruthy())
    expect(window.desk.item().sha).not.toBe(was)
    later(1600)
    await until(() => expect(line('No conflicts with main')).toBeTruthy())
    expect(words($('.talk'))).toContain("Merge branch 'main' into fix/login")
  })

  it('is read anew for whoever comes back to it meanwhile', async () => {
    window.desk.paces = [60_000]
    await pull(30, { about: { behind: true } })
    press('Bring it up to date')
    await until(() => expect(line('GitHub is bringing')).toBeTruthy())
    window.page.open({ kind: 'issue', number: 24 })
    await until(() => expect(window.desk.item()).toMatchObject({ kind: 'issue', number: 24 }))
    later(1300)
    window.page.open({ kind: 'pr', number: 30 })
    await until(() => expect(line('GitHub is still looking for conflicts')).toBeTruthy())
  })

  it('gives the key back where nothing came of it', async () => {
    await pull(30, { about: { behind: true } })
    shop.world.later = () => {}
    window.desk.paces = [5, 5]
    press('Bring it up to date')
    await until(() => expect(line('GitHub is bringing')).toBeTruthy())
    await until(() => expect(button('Bring it up to date')).toBeTruthy())
  })

  it('and says why it does not, where somebody pushed meanwhile', async () => {
    await pull(30, { about: { behind: true } })
    const { commits } = shop.world.pull(30)
    commits.push({ ...commits.at(-1), sha: 'f'.repeat(40) })
    press('Bring it up to date')
    await until(() => expect(told()).toEqual([['red', 'It did not work', 'expected head sha didn’t match current head ref. (HTTP 422)']]))
    await until(() => expect(window.desk.item().sha).toBe('f'.repeat(40)))
    expect(line('main has moved on since')).toBeTruthy()
  })
})

describe('a merge', () => {
  it('goes a way that the branch takes, whatever the repository begins with', async () => {
    await pull(30, { rules: { ways: ['merge'] } })
    const ways = $('#merge footer [aria-haspopup]')
    expect(words(ways)).toBe('Merge commit')
    press(ways)
    expect(item('Squash and merge')).toMatchObject({ title: 'Squash and merge: not into main', disabled: true })
    expect(item('Merge commit: ').checked).toBe(true)
    press('Merge', $('.head-row'))
    await until(() => expect(last()).toMatch(/^gh pr merge 30 --merge /))
  })

  it('leaves the branch of this computer as it was, which the page says until that one has it too', async () => {
    window.page.behind.again = 10
    await pull(30)
    press('Merge', $('.head-row'))
    await until(() => expect(words($('#merged li'))).toBe('Your own main does not have it yetA run that starts now would not see it.Bring it up to date'))
    press('Bring it up to date', $('#merged'))
    expect(forge.terminal.open).toHaveBeenLastCalledWith({ line: 'git pull', title: 'Bring main up to date' })
    shop.world.pulls() // what the line does, once the person pressed Enter
    await until(() => expect($('#merged li')).toBeNull())
    expect(words($('#merged'))).toContain('Its branch fix/login is still on GitHub.')
  })

  it('says nothing of a branch that has it, or that is not on this computer', async () => {
    await pull(23)
    expect([words($('.pill')), $('#merged li')]).toEqual(['Merged', null])
    await pull(30, { about: { base: 'release' } })
    shop.world.data.branches.push({ name: 'release', sha: 'e'.repeat(40) })
    shop.world.merge(shop.world.pull(30))
    await window.desk.load({ kind: 'pr', number: 30 }, { again: true })
    await until(() => expect(words($('.pill'))).toBe('Merged'))
    await quiet()
    expect($('#merged li')).toBeNull()
  })

  it('goes into the queue of a branch that has one, which merges it in its own way', async () => {
    await pull(28, { repo: { queue: true }, about: { reviews: approved, asked: [] } })
    expect(words($('#merge footer'))).toBe('The queue of main says how it is merged. Put it in the queue')
    press('Put it in the queue')
    await until(() => expect(shop.bridge.ui.toast).toHaveBeenLastCalledWith({ title: '#28 goes into the queue', lamp: 'green' }))
    await until(() => expect(words($('#merge footer'))).toBe('It is in the queue. GitHub merges it when its turn comes.'))
    press('Merge', $('.head-row'))
    await until(() => expect(document.activeElement).toBe($('#merge > .stand')))
    expect(shop.asked).toHaveLength(1)
  })
})
