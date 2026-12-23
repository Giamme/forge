// What a person wrote on the GitHub page and did not send yet: a review, comments on lines, a text they change, a form.
// None of it goes before they send it or take it back, whatever happens meanwhile to what it is about.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../internal/extensions/kit/controls.js'
import { NOW, shopBridge } from './github-world.js'
import { $, $$, app, button, drawn, emit, item, key, last, press, quiet, slowly, stage, type, until, words } from './page-app.js'

vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
vi.mock('../../../internal/extensions/kit/forge-kit.js', async () => ({ forge: (await import('./page-app.js')).forge }))

let shop
let n = 0
async function open(repo = {}) {
  window.page.how = null
  app.shop = shop = shopBridge('github', { project: { id: `p${++n}`, name: 'shop', root: '/work/shop' } })
  Object.assign(shop.world.data.repo, repo)
  await emit('project.changed', shop.project)
  await quiet()
}
const show = async (kind, number, tab = 'talk') => {
  await window.page.open({ kind, number }, { tab })
  await quiet()
}
const pull = (number, tab) => show('pr', number, tab)

beforeAll(async () => {
  stage('github')
  Object.assign(app, { hello: { panel: 'github', settings: { pictures: false, every: 'only when I refresh' } } })
  app.shop = shop = shopBridge('github', { project: null })
  await import('../../../internal/extensions/builtin/github/main.js')
})
beforeEach(() => document.activeElement?.blur())

const PAY = 'src/checkout/pay.ts'
const file = (path) => document.getElementById(`file-${path}`)
const line = (path, number, side = 'new') => $$(`.no > button[data-side="${side}"]`, file(path)).find((el) => el.textContent === String(number))
const row = (path, number) => line(path, number).closest('.line')
// writeOn is a comment on a line, typed and not added yet.
async function writeOn(path, number, text) {
  press(line(path, number))
  await until(() => expect(document.activeElement.id).toBe('line'))
  await type($('#line'), text)
}
async function waitOn(path, number, text) {
  await writeOn(path, number, text)
  press('Add to your review')
  await until(() => expect($('#line')).toBeNull())
}
const waiting = (from) => $$('[data-waits]', from).map((el) => `${words($('header > span', el))}: ${$('fd-markdown', el).text}`)
const verdict = (value) => $('#review-panel fd-segmented').dispatchEvent(new CustomEvent('change', { detail: { value } }))
const sent = () => {
  const [command, text] = last().split(' <<< ')
  return { command, ...JSON.parse(text) }
}

// pushed is what the author pushes while somebody reads: two lines more in the middle of a file, one line less at its
// end, and the notes are out of it again.
function pushed(number = 31) {
  const one = shop.world.pull(number)
  one.commits.push({ ...one.commits.at(-1), sha: 'f'.repeat(40), title: 'More that a bank can say' })
  one.diff = one.diff
    .replace("+  expired_card: 'This card has expired',\n", (own) => `${own}+  lost_card: 'This card was lost',\n+  no_money: 'There is not enough on it',\n`)
    .replace(/^\+ +if \(error instanceof Offline\).*\n/m, '')
    .replace('@@ -1,25 +1,32 @@', '@@ -1,25 +1,33 @@')
    .replace(/^diff --git a\/docs\/checkout\.md[\s\S]*?(?=^diff --git )/m, '')
}

describe('a review', () => {
  it('can approve without a word, and is about the commit that was read', async () => {
    await open()
    await pull(31)
    const { sha } = window.desk.item()
    press('Review')
    await until(() => expect($('#review')).not.toBeNull())
    expect(button('Send the review').disabled).toBe(true)
    verdict('APPROVE')
    await until(() => expect(button('Send the review').disabled).toBe(false))
    expect($('#review-panel fd-segmented').value).toBe('APPROVE')
    pushed()
    press('Send the review')
    await until(() => expect(shop.asked).toEqual([`gh api --hostname github.com --method POST repos/lantern/shop/pulls/31/reviews -f commit_id=${sha} -f event=APPROVE -F body=@- --jq .html_url`]))
    await until(() => expect(window.desk.hasDraft({ kind: 'pr', number: 31 })).toBe(false))
    expect(shop.world.pull(31).reviews.at(-1)).toMatchObject({ state: 'APPROVED', sha, body: '' })
  })

  it('stays as it is when a comment is sent beside it', async () => {
    await open()
    await pull(31, 'changes')
    await waitOn(PAY, 19, 'With a 502?')
    press('Review')
    await until(() => expect($('#review')).not.toBeNull())
    await type($('#review'), 'One thing before it goes in.')
    window.page.closeReview()
    window.page.tab('talk')
    await until(() => expect($('#comment')).not.toBeNull())
    await type($('#comment'), 'Thank you for this')
    press('Comment')
    await until(() => expect(shop.asked).toHaveLength(1))
    await until(() => expect($('#comment').value).toBe(''))
    expect(window.desk.draftOf()).toMatchObject({ review: { text: 'One thing before it goes in.' }, lines: [{ path: PAY, line: 19, body: 'With a 502?' }] })
  })

  it('that GitHub does not take is told with its reason, and stays', async () => {
    await open()
    await pull(31)
    shop.world.pull(31).pending = true // one that was begun on GitHub's own page
    press('Review')
    await until(() => expect($('#review')).not.toBeNull())
    verdict('APPROVE')
    await until(() => expect(button('Send the review').disabled).toBe(false))
    press('Send the review')
    await until(() => expect(shop.bridge.ui.toast).toHaveBeenCalledWith({ title: 'It did not work', description: 'User can only have one pending review per pull request (HTTP 422)', lamp: 'red' }))
    expect(window.desk.draftOf().review.verdict).toBe('APPROVE')
    window.page.closeReview()
  })
})

describe('a comment on a line', () => {
  it('goes along with its line when the author pushes, and into the words when the line is gone', async () => {
    await open()
    await pull(31, 'changes')
    await waitOn(PAY, 10, 'Freeze it?')
    await waitOn(PAY, 19, 'With a 502?')
    await waitOn(PAY, 24, 'Try it again here.')
    await waitOn('docs/checkout.md', 3, 'Say why.')
    pushed()
    await window.desk.refresh()
    await quiet()
    await until(() => expect(line(PAY, 33)).toBeDefined())
    expect(waiting(row(PAY, 12).nextElementSibling)).toEqual(['line 12: Freeze it?'])
    expect(waiting(row(PAY, 21).nextElementSibling)).toEqual(['line 21: With a 502?'])
    expect(waiting($('.loose', file(PAY)))).toEqual(['line 24: Try it again here.'])
    expect(waiting($('.files > .loose'))).toEqual(['docs/checkout.md, line 3: Say why.'])
    expect(words($('.files > .loose'))).toContain('not in the changes any more')
    press('Review')
    await until(() => expect(words($('#review-panel'))).toContain('2 comments are on lines that are not in the changes any more'))
    expect(words($('#review-panel'))).toContain('With 2 comments on its lines') // the other two
    press('Send the review')
    await until(() => expect(shop.asked).toHaveLength(1))
    expect(sent()).toMatchObject({
      commit_id: 'f'.repeat(40),
      event: 'COMMENT',
      body: 'On line 24 of `src/checkout/pay.ts`, changed since:\n\nTry it again here.\n\nOn line 3 of `docs/checkout.md`, changed since:\n\nSay why.',
      comments: [{ path: PAY, line: 12, side: 'RIGHT', body: 'Freeze it?' }, { path: PAY, line: 21, side: 'RIGHT', body: 'With a 502?' }],
    })
    await until(() => expect(window.desk.hasDraft({ kind: 'pr', number: 31 })).toBe(false))
  })

  it('stays when its change is given up, and takes the new words in its place', async () => {
    await open()
    await pull(31, 'changes')
    await waitOn(PAY, 19, 'With a 502?')
    await waitOn(PAY, 21, 'Is that all of it?')
    press('Edit', $('[data-waits]'))
    await until(() => expect(document.activeElement.id).toBe('line'))
    expect($$('[data-waits]')).toHaveLength(1) // the other one: this one is being written
    await type($('#line'), 'With a 503?')
    press('Cancel', $('[data-writes]'))
    await until(() => expect(waiting(file(PAY))).toEqual(['line 19: With a 502?', 'line 21: Is that all of it?']))
    press('Edit', $('[data-waits]'))
    await until(() => expect($('#line')?.value).toBe('With a 502?'))
    await type($('#line'), 'With a 504?')
    press('Add to your review')
    await until(() => expect(waiting(file(PAY))).toEqual(['line 19: With a 504?', 'line 21: Is that all of it?']))
  })

  it('that is being typed is there again after something else was read', async () => {
    await open()
    await pull(31, 'changes')
    await writeOn(PAY, 19, 'A long thought about this line')
    await pull(30, 'changes')
    expect($('#line')).toBeNull()
    await pull(31, 'changes')
    expect($('#line').value).toBe('A long thought about this line')
    // Escape beside the field does not throw it away either.
    await key(document.body, 'Escape')
    expect($('#line').value).toBe('A long thought about this line')
    // The page of another window has it too, and so does this one after it was loaded again.
    await until(async () => expect((await shop.bridge.store.get({ key: 'drafts', scope: 'project' })).value?.[31]?.writing?.text).toBe('A long thought about this line'))
    // Given up, nothing of it is left.
    press('Cancel', $('[data-writes]'))
    await until(() => expect(window.desk.hasDraft({ kind: 'pr', number: 31 })).toBe(false))
  })

  it('goes into the review when the person writes on another line', async () => {
    await open()
    await pull(31, 'changes')
    await writeOn(PAY, 19, 'With a 502?')
    press(line(PAY, 21))
    await until(() => expect($('#line')?.value).toBe(''))
    expect(waiting(file(PAY))).toEqual(['line 19: With a 502?'])
    press(line(PAY, 24)) // nothing was typed on line 21
    await until(() => expect(words($('[data-writes] .fd-caption'))).toBe('line 24'))
    expect(waiting(file(PAY))).toEqual(['line 19: With a 502?'])
    window.page.write(null)
  })

  it('takes in more lines with Shift, and keeps what was typed', async () => {
    await open()
    await pull(31, 'changes')
    await writeOn(PAY, 19, 'All of this?')
    const about = () => words($('[data-writes] .fd-caption'))
    const take = (number) => line(PAY, number).dispatchEvent(new MouseEvent('pointerdown', { button: 0, shiftKey: true, bubbles: true, cancelable: true }))
    for (const [number, says] of [[21, 'lines 19 to 21'], [20, 'lines 19 to 20'], [17, 'lines 17 to 20']]) {
      take(number)
      await until(() => expect(about()).toBe(says))
      expect([$('#line').value, document.activeElement.id]).toEqual(['All of this?', 'line'])
    }
    press('Add to your review')
    await until(() => expect(waiting(file(PAY))).toEqual(['lines 17 to 20: All of this?']))
  })

  it('is told by the review when it is not in it yet', async () => {
    await open()
    await pull(31, 'changes')
    await writeOn(PAY, 19, 'With a 502?')
    press('Review')
    await until(() => expect(words($('#review-panel'))).toContain('What you typed on line 19 of pay.ts is not in it yet.'))
    press('Add it')
    await until(() => expect(words($('#review-panel'))).toContain('With 1 comment on its lines'))
    window.page.closeReview()
  })

  it('has the keyboard while the changes are read again, also when its line moves', async () => {
    await open()
    await pull(31, 'changes')
    await writeOn(PAY, 19, 'With a 502')
    $('#line').setSelectionRange(4, 6)
    pushed()
    const arrive = slowly('diff')
    const again = window.desk.refresh()
    await until(() => expect(window.desk.item().sha).toBe('f'.repeat(40)))
    await drawn()
    expect(document.activeElement.id).toBe('line') // what is typed meanwhile must not press the keys of one letter
    await arrive()
    await again
    await until(() => expect(row(PAY, 21).nextElementSibling?.querySelector('#line')).toBeTruthy())
    expect(document.activeElement).toBe($('#line'))
    expect([$('#line').value, $('#line').selectionStart, $('#line').selectionEnd]).toEqual(['With a 502', 4, 6])
    window.page.write(null)
  })

  it('goes on no further than the piece of the changes that it is in', async () => {
    const path = 'src/checkout/cart.ts'
    await open()
    await pull(31, 'changes')
    const numbers = $$('.no > button[data-side="new"]', file(path)).map((el) => Number(el.textContent))
    const end = numbers.findIndex((number, i) => numbers[i + 1] > number + 1)
    line(path, numbers[end - 1]).focus()
    for (let i = 0; i < 4; i++) await key(document.activeElement, 'ArrowDown', { shiftKey: true })
    expect(document.activeElement).toBe(line(path, numbers[end]))
    expect($$('[data-picked]')).toHaveLength(2)
    press(document.activeElement)
    await until(() => expect(words($('[data-writes] .fd-caption'))).toBe(`lines ${numbers[end - 1]} to ${numbers[end]}`))
    window.page.write(null)
  })
})

describe('a text that is changed', () => {
  it('is there again after something else was read, and says so when somebody was faster', async () => {
    await open()
    await pull(31)
    const opening = () => $('.opening')
    press('More', opening())
    item('Edit the description').run()
    await until(() => expect(document.activeElement.tagName).toBe('TEXTAREA'))
    const field = () => $('textarea', opening())
    const was = field().value
    await type(field(), `${was}\n\nAnd one more thing.`)
    await pull(30)
    await pull(31)
    expect(field().value).toBe(`${was}\n\nAnd one more thing.`)
    expect(words(opening())).not.toContain('since you began')
    shop.world.pull(31).body = 'Written anew.'
    await window.desk.refresh()
    await quiet()
    await until(() => expect(words(opening())).toContain('Somebody changed it since you began. Yours takes its place.'))
    press('Cancel', opening())
    await until(() => expect($('fd-markdown', opening())?.text).toBe('Written anew.'))
    expect(window.desk.hasDraft({ kind: 'pr', number: 31 })).toBe(false)
  })

  it('does not put away another one that is changed too', async () => {
    await open()
    await show('issue', 27)
    const own = () => $$('.say[id^="say-"]')
    for (const i of [0, 1]) {
      press('More', own()[i])
      item('Edit').run()
      await until(() => expect($$('.say textarea').filter((el) => el.id !== 'comment')).toHaveLength(i + 1))
      await type($('textarea', own()[i]), `Changed ${i}`)
    }
    expect(own().slice(0, 2).map((el) => $('textarea', el).value)).toEqual(['Changed 0', 'Changed 1'])
    press('Cancel', own()[0])
    await until(() => expect($('textarea', own()[0])).toBeNull())
    expect($('textarea', own()[1]).value).toBe('Changed 1')
    press('Cancel', own()[1])
  })
})

describe('a form', () => {
  it('keeps what is picked before a word is typed', async () => {
    await open()
    window.page.open({ form: 'issue' })
    await until(() => expect($('#pick-labels')).not.toBeNull())
    window.desk.drafts.set('issue', { labels: ['bug'] })
    window.page.draw()
    await until(() => expect(words($('#pick-labels'))).toBe('bug'))
    expect(button('Discard').disabled).toBe(false)
    window.page.open({ form: 'pull' })
    await until(() => expect($('.tickbox input')).not.toBeNull())
    $('.tickbox input').click()
    await drawn()
    expect(window.desk.drafts.get('pull').asDraft).toBe(true)
    window.page.open({ form: 'milestone' })
    await until(() => expect($('#day')).not.toBeNull())
    $('#day').value = '2027-01-31'
    $('#day').dispatchEvent(new Event('change'))
    await drawn()
    await drawn()
    expect($('#day').value).toBe('2027-01-31')
  })
})

describe('the words of a commit', () => {
  it('are kept, and go along when GitHub merges later', async () => {
    await open({ methods: ['squash', 'rebase'] })
    await pull(31)
    press('Squash and merge', $('#merge'))
    item('Write the commit yourself').run()
    await until(() => expect(document.activeElement.id).toBe('reword'))
    await type($('#reword'), 'Say what the bank said')
    await pull(30)
    expect($('#reword')).toBeNull()
    await pull(31)
    expect($('#reword').value).toBe('Say what the bank said')
    // A rebase makes no commit to write for: the fields are away, and what is typed stays.
    window.page.choose({ how: 'rebase' })
    await until(() => expect($('#reword')).toBeNull())
    window.page.choose({ how: 'squash' })
    await until(() => expect($('#reword').value).toBe('Say what the bank said'))
    press('Merge when ready')
    await until(() => expect(shop.asked).toHaveLength(1))
    expect(last()).toMatch(`gh pr merge 31 --auto --squash --match-head-commit ${shop.world.pull(31).commits.at(-1).sha} --subject Say what the bank said --body-file -`)
    await until(() => expect(window.desk.hasDraft({ kind: 'pr', number: 31 })).toBe(false))
  })
})

describe('a merge', () => {
  it('waits for a title when the person writes the commit themselves', async () => {
    await open()
    await pull(30)
    press('Squash and merge', $('#merge'))
    item('Write the commit yourself').run()
    await until(() => expect(document.activeElement.id).toBe('reword'))
    await type($('#reword'), ' ')
    press('Merge', $('.head-row'))
    await drawn()
    expect(shop.asked).toEqual([])
    await type($('#reword'), 'Come back to the page')
    press('Merge', $('.head-row'))
    await until(() => expect(last()).toMatch(/^gh pr merge 30 --squash .*--subject Come back to the page --body-file -/))
  })
})

describe('what GitHub refuses', () => {
  it('has what is open read again: it is not as the page shows it', async () => {
    await open()
    await pull(30)
    pushed(30)
    const read = shop.ran.length
    await window.page.act('pr-merge', { number: '30', how: 'squash', sha: window.desk.item().sha }, 'It is merged')
    expect(shop.bridge.ui.toast).toHaveBeenLastCalledWith({ title: 'It did not work', description: 'Head branch was modified. Review and try the merge again. (mergePullRequest)', lamp: 'red' })
    await until(() => expect(window.desk.item().sha).toBe('f'.repeat(40)))
    expect(shop.ran.length).toBeGreaterThan(read + 1)
  })
})
