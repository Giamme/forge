// What a person does to a change that is written, for OpenSpec's part of the pass (openspec.mjs). They mark words in it, with
// the mouse and with the keys alone, and say what should be different. The Writer, which is played (fixtures/openspec/talk.mjs),
// answers each, and the page shows what is different since. Then they change a requirement by hand: in a narrow window, with
// its file over the page as it becomes, and while an agent writes in the same file.
import { writeFileSync } from 'node:fs'
import { pageOf, serious, shown, until } from './asks.mjs'
import { ANSWERS, NAME } from './fixtures/openspec/talk.mjs'
import { pressOn } from './hands.mjs'

const MONEY = 'What one gets back'
const SPEC = `changes/${NAME}/specs/returns/spec.md`
const SEND = 'ControlOrMeta+Enter' // on a Mac, Ctrl Enter is the key of the menu

// placesOf says where some words begin and end in an element, as parts of the width and the height of its page.
function placesOf(el, words) {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const from = node.data.indexOf(words)
    if (from < 0) continue
    const [first, last] = [from, from + words.length - 1].map((i) => {
      const range = document.createRange()
      range.setStart(node, i)
      range.setEnd(node, i + 1)
      return range.getBoundingClientRect()
    })
    return [[first.left + 1, first], [last.right - 1, last]].map(([x, { top, height }]) => [x / innerWidth, (top + height / 2) / innerHeight])
  }
  return null
}

export async function review({ page, frame, chat, at, read, plays, picture, step, fail, axe }) {
  const comments = () => JSON.parse(read(`changes/${NAME}/comments.json`) ?? '{"comments":[]}').comments
  const beside = (title, ready) => pageOf(page, 'openspec', `${title}, OpenSpec`, ready)
  const money = frame.locator(`.req[data-requirement="${MONEY}"]`)
  const marked = () => frame.evaluate(() => String(getSelection()).replace(/\s+/g, ' '))
  // marks has the mouse go over some words with its button down, as often as it takes: a busy browser gives a press that comes
  // right after something moved to the app under the page (pressOn in hands.mjs). The key for a comment goes to the words a
  // moment after that, and it can stand beside others until then.
  const marks = (words) => until(async () => {
    const places = await money.evaluate(placesOf, words)
    const { x, y, width, height } = await (await frame.frameElement()).boundingBox()
    const [from, to] = places.map(([right, down]) => [x + right * width, y + down * height])
    await page.mouse.move(...from)
    await page.mouse.down()
    await page.mouse.move(...to, { steps: 5 })
    await page.mouse.up()
    return (await marked()) === words && until(() => frame.evaluate((words) => window.page.spot?.words === words, words), 10)
  })
  // says writes what is in the card for a comment, and keeps it. It answers what is wrong with the card.
  const says = async (text) => {
    if (!(await until(() => frame.evaluate(() => document.activeElement?.id === 'comment')))) return ['there is no card to write in']
    await page.keyboard.type(text)
    const wrong = await serious(frame, axe)
    await page.keyboard.press(SEND)
    await frame.locator('#comment').waitFor({ state: 'detached' })
    return wrong
  }

  // ---- Two comments: one on words that the mouse went over, and one with the keys alone. The list has them beside the page.
  await money.scrollIntoViewIfNeeded()
  const byMouse = await marks('less their part of a discount')
  await pressOn(page, frame.locator('#comment-key'))
  await picture('comment')
  const wrong = await says('Round it once, at the end.')
  for (const key of ['m', 'ArrowDown', 'Shift+ArrowRight', 'Shift+ArrowRight']) await page.keyboard.press(key)
  const byKeys = await marked()
  await page.keyboard.press('Enter')
  wrong.push(...(await says('Is a code the only discount?')))
  let list = await beside('Comments', () => document.querySelectorAll('.comment').length === 2)
  const both = await shown(list.locator('#said'), /On “less their part of a discount” Round it once, at the end\. .*On “.+” Is a code the only discount\?/)
  const kept = comments().map(({ words, text, sent }) => [words, text, !!sent])
  wrong.push(...(await serious(list, axe)))
  await picture('comments')
  if (!byMouse || !both || JSON.stringify(kept) !== JSON.stringify([['less their part of a discount', 'Round it once, at the end.', false], [byKeys, 'Is a code the only discount?', false]]) || wrong.length) fail(`two comments: marked ${byMouse}, by the keys “${byKeys}”; listed ${both}; kept ${JSON.stringify(kept)}; axe ${wrong.join('; ')}`)
  else step('words are marked with the mouse and with the keys alone, and what should be different is said of them: it is in the change’s folder, and in a list beside the page')

  // ---- The Writer gets both in one go. Its answers come under them while the list stays, and the page shows what is different.
  plays(ANSWERS)
  await pressOn(page, list.getByRole('button', { name: 'Send 2 to the Writer', exact: true }))
  const answered = await until(() => comments().every(({ answers }) => answers?.length === 1), 60)
  list = await beside('Comments', () => document.querySelectorAll('.answer').length === 2)
  const under = await shown(list.locator('#said'), /at the end\. .*Writer .*It is rounded once now, at the end\. .*the only discount\? .*Writer .*It stays as it is/)
  const stays = !(await chat.isVisible())
  const since = await frame.locator('fd-segmented').getByRole('radio', { name: 'Since your comments', checked: true }).count()
  const only = await shown(frame.locator('#reading'), /This is what is different since you sent your comments, .* Cancelling an order Changed as it was .*1 of 2 requirements is different .*Sending back a part New as it was What one gets back/)
  const words = (await money.locator('ins').allInnerTexts()).join(' ')
  const found = [...(await serious(frame, axe)), ...(await serious(list, axe))]
  await picture('since')
  for (const n of [1, 2]) {
    const one = list.locator('.comment', { has: list.locator(`#show-${n}`) })
    await pressOn(page, one.getByRole('button', { name: 'It is done', exact: true }))
    await until(() => comments().find((said) => said.n === n)?.done)
    await one.waitFor({ state: 'detached' }) // the next one moves up into its place a moment after the file says so
  }
  const over = await shown(list.locator('#said'), /^Show the 2 that are done$/)
  if (!answered || !under || !stays || !since || !only || !/and round the sum once, to cents/.test(words) || !over || found.length) fail(`the Writer’s answers: ${answered}, ${under}, the list stays ${stays}; since then ${since} ${only}, new “${words}”; done ${over}; axe ${found.join('; ')}`)
  else step('the Writer gets both and answers each under it, the page shows only what is different since, and the person says what is done')

  // ---- By hand, in a narrow window: one more step with the keys, and its file as it becomes, over the page. An agent writes
  // in the same requirement meanwhile, and both stay.
  const size = page.viewportSize()
  await page.getByRole('button', { name: 'Show the detail pane', pressed: true }).click()
  await page.setViewportSize({ width: 840, height: 900 })
  await frame.locator('fd-segmented').getByRole('radio', { name: 'What changes' }).click()
  const was = read(SPEC)
  await pressOn(page, money.getByRole('button', { name: `Change “${MONEY}” by hand`, exact: true }))
  const value = () => frame.evaluate(() => document.activeElement?.value)
  const begins = await until(async () => (await value()) === MONEY)
  const there = await until(async () => (await value()) === '15.10 is paid back' || void (await page.keyboard.press('Tab')))
  await page.keyboard.press('Enter')
  await page.keyboard.type('the page shows how it comes to that')
  await pressOn(page, frame.locator('#by-hand').getByRole('button', { name: 'The file, beside this', exact: true }))
  const file = await beside('Markdown', () => document.querySelectorAll('ins').length > 0)
  const comes = (await file.locator('ins').allInnerTexts()).join(' | ')
  // The pane is laid over the page, and what it shows over the pane: it is what a press there lands on.
  const isOver = () => page.locator('iframe[title="Markdown, OpenSpec"]').evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect()
    const under = document.querySelector('iframe[data-extension=openspec][title="OpenSpec"]').getBoundingClientRect()
    return width > 200 && under.right > left + width / 2 && document.elementFromPoint(left + width / 2, top + height / 2) === el
  })
  const over_ = await until(isOver)
  const wrongHand = [...(await serious(frame, axe)), ...(await serious(file, axe))]
  await picture('by-hand')
  const untouched = read(SPEC) === was
  writeFileSync(at(SPEC), was.replace('a pair of socks of 4.00', 'a pair of socks of 3.00'))
  const hears = await shown(frame.locator('#by-hand .news'), /changed it too meanwhile\. Saving keeps both\./)
  await page.getByRole('button', { name: 'Show the detail pane', pressed: true }).click()
  await pressOn(page, frame.locator('#by-hand').getByRole('button', { name: 'Save', exact: true }))
  await frame.locator('#by-hand').waitFor({ state: 'detached' })
  const now = read(SPEC)
  const both_ = was.replace('a pair of socks of 4.00', 'a pair of socks of 3.00').replace('- **THEN** 15.10 is paid back\n', '- **THEN** 15.10 is paid back\n- **AND** the page shows how it comes to that\n')
  await page.setViewportSize(size)
  await pressOn(page, frame.getByRole('button', { name: `Undo: Change “${MONEY}”`, exact: true }))
  const back = await until(() => read(SPEC) === was.replace('a pair of socks of 4.00', 'a pair of socks of 3.00'))
  if (!begins || !there || !/the page shows how it comes to that/.test(comes) || !over_ || !untouched || !hears || now !== both_ || !back || wrongHand.length) fail(`by hand: begins ${begins}, to the step ${there}; in the file comes “${comes}”, over the page ${over_}; untouched ${untouched}, hears ${hears}; saved ${now}; taken back ${back}; axe ${wrongHand.join('; ')}`)
  else step('a requirement is changed by hand in a narrow window, its file shows over the page as it becomes, what an agent writes in it meanwhile stays, and one press takes it back')
}
