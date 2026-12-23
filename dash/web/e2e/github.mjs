// GitHub's part of the extensions' end-to-end pass (extensions.mjs runs it): the built-in extension in the real app,
// with an invented repository behind a stand-in gh (fakegh/). A person reads a pull request, answers it and reviews
// it; an AI writes a draft that waits for them; a run's work is pushed and becomes a pull request, a finding an
// issue, an issue a run. Each change asks first with its line, and what gh cannot do is said in words.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { asker, caller, pageOf, serious, shown, toldInContrast, until } from './asks.mjs'
import { pressOn, tabThrough } from './hands.mjs'

const KEY = 'built-in:github'

export async function github({ page, app, step, fail, shots, bin, env, projectDir, shop, runDirs, ghDir, ghPath, ghCalls, runIn, axe }) {
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `github-${name}.png`) }))
  const ask = asker({ page, runIn })
  const goTo = (address) => page.evaluate((hash) => (location.hash = hash), address)
  const pageNow = (title = 'GitHub') => pageOf(page, 'github', title, () => !!window.desk?.repo && !window.desk.busy)
  const called = (line) => until(() => ghCalls().includes(line))

  // The project is a git repository here, with a folder beside the stand-in gh as its GitHub: a push goes there, and
  // gh knows of it. One run's work is on a branch of this computer alone, as forge leaves it.
  const git = (...args) => {
    const { status, stderr } = spawnSync('git', ['-C', projectDir, '-c', 'user.name=Mira Kask', '-c', 'user.email=mira@example.com', '-c', 'core.autocrlf=false', ...args], { env, encoding: 'utf8', timeout: 30_000 })
    if (status !== 0) throw new Error(`git ${args.join(' ')}: ${stderr}`)
  }
  const origin = join(ghDir, 'gh-origin.git')
  const lone = runDirs.at(-1)
  const own = ['repo', 'repo.identity'].map((name) => [join(lone, name), existsSync(join(lone, name)) ? readFileSync(join(lone, name), 'utf8') : null])
  const work = `forge/${readFileSync(join(lone, 'run_id'), 'utf8').trim()}-integration`
  writeFileSync(join(lone, 'repo'), `${projectDir}\n`)
  writeFileSync(join(lone, 'repo.identity'), JSON.stringify({ root: projectDir, branch: 'main' }))
  mkdirSync(join(projectDir, 'src'), { recursive: true })
  writeFileSync(join(projectDir, 'src', 'boost.ts'), 'export const boost = (days: number) => 1\n')
  git('init', '-q', '-b', 'main')
  git('init', '-q', '--bare', '-b', 'main', origin)
  git('add', 'src')
  git('commit', '-q', '-m', 'The shop')
  git('remote', 'add', 'origin', origin)
  git('push', '-q', '--set-upstream', 'origin', 'main')
  git('switch', '-q', '-c', work)
  writeFileSync(join(projectDir, 'src', 'boost.ts'), 'export const boost = (days: number) => Math.max(1, 2 - days / 30)\n')
  git('commit', '-q', '-a', '-m', 'Newer lamps come first')
  git('switch', '-q', 'main')

  // ---- Its card names the programs it runs. Allowed, it is an app of its own: a press on its tile in the bar.
  const entry = ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((one) => one.key === KEY)
  if (entry?.state !== 'consent' || entry.programs?.gh !== ghPath) return fail(`GitHub before its card: ${JSON.stringify(entry && { state: entry.state, programs: entry.programs })}`)
  await app('POST', '/app/extensions/allow', { key: entry.key, digest: entry.digest })
  // The pictures in the texts are on GitHub's servers, which the pass never asks.
  await app('POST', '/app/extensions/settings', { key: KEY, values: { pictures: false } })
  await page.locator('[data-slot=bar-tile][data-app=github]').click({ timeout: 15_000 })
  let frame = await pageNow()
  const waits = await shown(frame.locator('.home section').first(), /What waits for you ?3 .*#31 .* asked for a review.*#30 .* nothing holds it back.*#29 .* a check failed/)
  if (!waits) fail(`GitHub's overview: ${await frame.locator('#pane').innerText()}`)
  else step('GitHub opens from the bar with what waits for the person')
  await picture('home')

  // ---- A pull request, picked in the list: its text as GitHub shows it, its name in the app's own header.
  await frame.locator('#row-pr-31').click()
  const read = await shown(frame.locator('.opening fd-markdown'), /What happened/)
  const drawn = await frame.locator('.opening fd-markdown').evaluate((el) => ['table', 'input[type=checkbox]', 'li li'].map((what) => el.querySelectorAll(what).length))
  const named = await shown(page.locator('[data-slot=page-header]'), /#31 Keep the cart when a payment fails/)
  if (!read || drawn.includes(0) || !named) fail(`#31: its text ${JSON.stringify(read)}, tables, boxes and lists in lists ${drawn}, the header ${JSON.stringify(named)}`)
  else step('picked in the list, a pull request shows with its tables, boxes and lists, and its name is in the header')
  await picture('conversation')

  // ---- An answer, sent with the keyboard: the dialog has the exact line and the text that goes on its input.
  await frame.getByRole('textbox', { name: 'A comment on #31' }).fill('Thanks, I look at it **today**.')
  await page.keyboard.press('Control+Enter')
  const first = await ask.shown('gh pr comment 31 --body-file -')
  await picture('comment')
  await ask.run('the comment')
  const said = await shown(frame.locator('.say').filter({ hasText: 'Thanks, I look at it today.' }), /mira .*Thanks, I look at it today\./)
  if (!first.includes('Thanks, I look at it **today**.') || !(await called('pr comment 31 --body-file - <<< Thanks, I look at it **today**.')) || !said) fail(`the comment: the dialog ${first}; gh ${ghCalls()}; the page ${said}`)
  else step('a comment asks first with its line and its text, and stands in the conversation once it ran')

  // ---- A review: a comment on a line, pressed at its number, waits until the review goes. Cancelled, nothing is lost.
  await frame.getByRole('tab', { name: 'Changes' }).click()
  const number = frame.locator('[id="file-src/checkout/pay.ts"]').getByRole('button', { name: 'Write on line 19', exact: true })
  await number.scrollIntoViewIfNeeded()
  await number.click()
  await frame.getByRole('textbox', { name: 'A comment on line 19' }).fill('What if the bank never answers?')
  await page.keyboard.press('Control+Enter')
  await picture('changes')
  await frame.getByRole('button', { name: 'Review 1' }).click()
  await frame.getByRole('radio', { name: 'Ask for changes' }).click()
  await frame.getByRole('textbox', { name: 'What you want to say about all of it' }).fill('One question before it goes in.')
  const send = frame.getByRole('button', { name: 'Send the review' })
  await send.click()
  const line = 'gh api --hostname github.com --method POST repos/lantern/shop/pulls/31/reviews --input - --jq .html_url'
  const review = await ask.shown(line)
  await picture('review')
  await ask.cancel()
  const kept = await shown(frame.locator('.thread[data-waits]'), /What if the bank never answers\?/)
  await send.click()
  await ask.shown(line)
  await ask.run('the review')
  const sent = JSON.parse(ghCalls().split('\n').find((one) => one.includes('pulls/31/reviews'))?.split(' <<< ')[1].replaceAll('\\n', '\n') ?? '{}')
  const there = await shown(frame.locator('.thread').filter({ hasText: 'What if the bank never answers?' }), /^(?!.*not sent yet).*mira/)
  if (!review.includes('REQUEST_CHANGES') || !kept || sent.event !== 'REQUEST_CHANGES' || sent.comments?.[0]?.line !== 19 || sent.comments[0].path !== 'src/checkout/pay.ts' || !there) fail(`the review: the dialog ${review}; kept after Cancel ${kept}; sent ${JSON.stringify(sent)}; on the line ${there}`)
  else step('a review with a comment on a line waits in the page through a Cancel, and goes as one once confirmed')

  // ---- An approval needs no words, and is for the commit that was read. The way back leads to what was read before.
  await frame.locator('#row-pr-28').click()
  await frame.getByRole('button', { name: 'Review', exact: true }).click()
  await frame.getByRole('radio', { name: 'Approve' }).click()
  await send.click()
  await ask.shown('gh api --hostname github.com --method POST repos/lantern/shop/pulls/28/reviews -f commit_id=1e08ff70f8710325d7f49e68e4441df3ab3e7415 -f event=APPROVE -F body=@- --jq .html_url')
  await ask.run('the approval')
  const approved = await shown(frame.locator('.reading'), /mira approved the changes/)
  await frame.getByRole('button', { name: 'Back', exact: true }).click()
  const returned = await shown(frame.locator('.top h1'), /^Keep the cart when a payment fails/)
  if (!approved || !returned) fail(`an approval without words: in the conversation ${approved}; Back leads to ${returned}`)
  else step('an approval without words goes for the commit that was read, and Back leads to the one before')

  // ---- An AI in any harness: it reads, it knows what the person has open, its draft waits in the page for them, and
  // what would change GitHub waits for the same dialog.
  const call = caller({ bin, env, projectDir, extension: 'github' })
  const [checks, before] = await Promise.all([call('checks', { number: 29 }), call('selection', {})])
  await frame.getByRole('tab', { name: 'Conversation' }).click()
  const draft = await call('draft_comment', { number: 31, text: 'It answers after 20 seconds, see `src/checkout/pay.ts`.' })
  const waiting = await shown(frame.locator('#answer'), /Written by Claude Code\. Read it before you send it\./)
  const typed = await frame.getByRole('textbox', { name: 'A comment on #31' }).inputValue()
  if (checks.code || !/unit \(ubuntu\)/.test(checks.text) || before.code || !before.text.includes('#31') || draft.code || !waiting || !typed.startsWith('It answers after 20 seconds')) fail(`an AI: checks ${checks.code} ${checks.text.slice(0, 300)}; before the person ${before.text}; its draft ${draft.code} ${draft.text}, in the page ${waiting} ${typed}`)
  else step('an AI reads the checks and what the person has open, and its draft of an answer waits in the page')
  await picture('draft')
  const closing = call('close_pull_request', { number: '31', comment: '' })
  const asked = await ask.shown('gh pr close 31')
  await picture('ai-asks')
  await ask.cancel()
  const declined = await closing
  if (!/Your AI|Claude Code/.test(asked) || declined.code !== 4 || ghCalls().includes('pr close 31')) fail(`an AI that would close it: the dialog ${asked}; it got ${declined.code} ${declined.text}`)
  else step('an AI that would close it waits for the same dialog, and is told when the person says no')

  // ---- On forge's runs, in the app's own pages: a run's pull request on its row, in its header and in a section of
  // its page, from where it can be merged.
  const { runs = [] } = (await app('GET', '/api/runs')).body ?? {}
  const [login, checkout, alone] = [runDirs[0], runDirs[1], lone].map((dir) => runs.find((run) => resolve(run.path) === resolve(dir)))
  const markOf = (run) => page.locator(`[data-slot=every-run] [data-row="${run.key}"] [data-piece="github/pull"]`)
  await goTo('#/runs/all/table')
  const marks = [await shown(markOf(login), /#30$/), await shown(markOf(checkout), /#31$/)]
  await picture('runs')
  await goTo(`#/runs/${encodeURIComponent(login.key)}`)
  const key = page.locator('button[data-piece="github/run"]')
  const says30 = await shown(key, /#30/)
  await page.getByRole('tab', { name: 'Run', exact: true }).click()
  const section = page.getByRole('region', { name: 'Pull request' })
  await section.scrollIntoViewIfNeeded({ timeout: 15_000 })
  const inside = section.frameLocator('iframe')
  const stands = await shown(inside.locator('.pull'), /Keep the page asked for after a login #30 .*approved, and nothing holds it back/)
  await picture('run')
  await pressOn(page, inside.getByRole('button', { name: 'Merge', exact: true }))
  await ask.shown('gh pr merge 30 --squash --match-head-commit 1ef6bba71016c2523a16193484b9d7e0dba5fa60')
  await ask.run('the merge')
  const merged = await shown(inside.locator('.pull'), /Merged/)
  const follows = await shown(key, /#30 merged/)
  if (marks.includes(null) || !says30 || !stands || !merged || !follows) fail(`a run's pull request: on the rows ${marks}, in its header ${says30}, in its section ${stands}; merged there: ${merged}, the header then ${follows}`)
  else step("a run shows its pull request on its row, in its header and in a section of its page, and is merged from there")

  // ---- A run whose work is only on this computer: from its header to a pull request, the push first.
  await goTo(`#/runs/${encodeURIComponent(alone.key)}`)
  if (!(await shown(key, /Open a pull request/))) return fail(`a run without a pull request offers none: ${await key.allInnerTexts()}`)
  await key.click()
  frame = await pageNow()
  const push = frame.getByRole('button', { name: 'Push', exact: true })
  await push.waitFor({ timeout: 15_000 })
  const form = await shown(frame.locator('.form'), /is only on this computer.*1 commit, 1 file/)
  await picture('new-pull')
  await push.click()
  await ask.shown(`git push --set-upstream origin ${work}`)
  await ask.run('the push')
  await push.waitFor({ state: 'detached', timeout: 15_000 })
  await frame.getByRole('button', { name: 'Open the pull request' }).click()
  const goal = alone.goal.split('\n')[0]
  await ask.shown(`gh pr create --head ${work} --base main --title '${goal}' --body-file - --draft=false`)
  await ask.run('the pull request')
  const opened = await shown(frame.locator('#pane .top'), /mira wants to put 1 commit into main from forge\//)
  await goTo('#/runs/all/table')
  const marked = await shown(markOf(alone), /#32$/)
  if (!form || !opened?.startsWith(goal) || !marked) fail(`a run's work as a pull request: the form ${form}; opened ${opened}; its mark ${marked}`)
  else step('the work of a run is pushed, opened as a pull request with its goal, and the run has its mark')

  // ---- A finding of forge's reviews becomes an issue that forge will know again; its row says which.
  await goTo(`#/projects/${encodeURIComponent(shop.id)}/findings`)
  const row = page.locator('[data-slot=findings] [data-row]').first()
  await row.waitFor({ timeout: 15_000 })
  const file = row.locator('button[data-piece="github/file"]')
  // A row has its keys while the pointer is on it. A list drawn anew under a pointer that rests forgets it: point again.
  const pointed = await until(async () => {
    await row.hover({ timeout: 500 }).catch(() => {})
    return file.isVisible()
  }, 20)
  if (!pointed) throw new Error('a finding has no key to file it')
  await picture('findings')
  await file.click()
  frame = await pageNow()
  const send33 = frame.getByRole('button', { name: 'Open the issue' })
  await send33.waitFor({ timeout: 15_000 })
  await picture('new-issue')
  const title = await frame.getByRole('textbox', { name: 'Title' }).inputValue()
  await send33.click()
  const filing = await ask.shown('gh issue create --title')
  await ask.run('the issue')
  const filed = await shown(frame.locator('#pane .top'), /Open mira opened it/)
  await goTo(`#/projects/${encodeURIComponent(shop.id)}/findings`)
  const issue = await shown(page.locator('[data-piece="github/issue"]'), /#33$/)
  if (!title || !/<!-- forge:finding fp=[0-9a-f]{12} source=forge:dashboard -->/.test(filing) || !filed || !issue) fail(`a finding as an issue: ${title}; the dialog ${filing}; opened ${filed}; on its row ${issue}`)
  else step('a finding is filed as an issue that forge knows again, and its row says which')

  // ---- An issue starts a run, from the tab on the project's page: its text is the goal, and nothing is sent. Another
  // issue goes with the message.
  await goTo(`#/projects/${encodeURIComponent(shop.id)}/runs`)
  const tabs = page.locator('[data-slot=page-tabs] [role=tab]')
  await tabs.filter({ hasText: 'Issues' }).first().click({ timeout: 15_000 })
  frame = await pageNow('Issues, GitHub')
  const names = (await tabs.allInnerTexts()).map((text) => text.replace(/\s+\d+$/, '').trim()) // Findings carries its count
  const address = await page.evaluate(() => location.hash)
  // The list of last time shows first. The one that was just filed is in the new list, and has moved the others by then.
  await frame.locator('#row-issue-33').waitFor({ timeout: 15_000 })
  await frame.locator('#row-issue-16').click()
  // Where it stops, the frame tells why: the log has only the app's own words. First how long that page has been there, in
  // ms, and how many projects it had.
  const stuck = async (what) => {
    const now = await frame.evaluate(() => [performance.now(), window.desk.turn, window.desk.shown, window.desk.trouble, ...['#strip', '#pane'].map((part) => document.querySelector(part)?.innerText.slice(0, 400))])
    throw new Error(`${what}: ${JSON.stringify(now)}`)
  }
  await frame.getByRole('button', { name: 'Start a run', exact: true }).click().catch((error) => stuck(`#16 did not open (${error.message.split('\n')[0]})`))
  const newRun = page.getByRole('group', { name: 'Start a run' })
  const goalBox = newRun.getByRole('textbox', { name: 'What should this run do?', exact: true })
  const written = await until(() => goalBox.inputValue({ timeout: 500 }).then((text) => text.includes('(#16)') && text, () => null))
  if (!written) await stuck('Start a run did not open New run with #16 as its goal')
  // The chip's title is the project's folder as forge keeps it: on Windows perhaps in its short form.
  const folders = await page.locator('[title]').evaluateAll((all) => all.map((el) => el.getAttribute('title')))
  const inShop = folders.some((folder) => existsSync(folder) && realpathSync.native(folder).toLowerCase() === projectDir.toLowerCase())
  await newRun.locator('[data-piece="github/attach"]').click()
  const picker = page.frameLocator('iframe[data-piece="github/attach"]')
  await picker.getByRole('searchbox').fill('mails')
  await picture('attach')
  await pressOn(page, picker.getByRole('button', { name: /Order mails arrive twice/ }).first()) // which closes the list
  const goes = await shown(newRun.getByRole('list', { name: 'Goes with the message' }), /#20 Order mails arrive twice/)
  await picture('start-run')
  if (names.slice(0, 4).join() !== 'Runs,Findings,Memory,Worktrees' || !names.includes('Pull requests') || address !== `#/projects/${encodeURIComponent(shop.id)}/github.issues`) fail(`the project's tabs: ${names}, at ${address}`)
  else if (!/^The size picker cannot be reached with the Tab key \(#16\)\n[^]*They need to be radio buttons\./.test(written) || !inShop || !goes) fail(`an issue as a run: the goal ${JSON.stringify(written)}, in the shop ${inShop}, with it ${goes}`)
  else step("from the project's tab an issue becomes the goal of a run in its project, unsent, and another goes with the message")
  await newRun.getByRole('button', { name: /^Leave out #20/ }).click()
  await goalBox.fill('')

  // ---- For everyone: the Tab key goes through the page and on, and axe reads it in the dark and in the light.
  await page.locator('[data-slot=bar-tile][data-app=github]').click()
  frame = await pageNow()
  const passed = await tabThrough(page, await frame.frameElement())
  if (passed.wrong) fail(`Tab through GitHub's page: ${passed.wrong}`)
  else step(`Tab goes through GitHub's page and on: from "${passed.before}" into it, out of it to "${passed.after}", and back`)
  const { theme } = (await app('GET', '/app/prefs')).body ?? {}
  const wrong = []
  const at = { overview: null, conversation: [31, 'talk'], changes: [31, 'changes'], checks: [29, 'checks'], commits: [31, 'commits'] }
  for (const mode of ['dark', 'light']) {
    await app('PUT', '/app/prefs/theme', mode)
    await frame.waitForFunction((want) => document.documentElement.dataset.theme === want, mode, { timeout: 10_000, polling: 100 })
    for (const [name, where] of Object.entries(at)) {
      await frame.evaluate((to) => window.page.open(to && { kind: 'pr', number: to[0] }, { tab: to?.[1] }), where)
      await frame.waitForFunction(() => !document.querySelector('.wait'), null, { timeout: 15_000, polling: 100 })
      wrong.push(...(await serious(frame, axe)).map((found) => `${name}, ${mode}: ${found}`))
      if (mode === 'dark') await picture(`${name}-dark`)
    }
  }
  await app(theme ? 'PUT' : 'DELETE', '/app/prefs/theme', theme)
  if (wrong.length) fail(`GitHub: axe ${wrong.join('; ')}`)
  else step(`GitHub: axe finds nothing serious in ${Object.keys(at).join(', ')}, dark and light`)

  // ---- High contrast takes every fill away: what is picked, shown or changed is told all the same.
  await page.emulateMedia({ forcedColors: 'active' })
  await frame.evaluate(() => window.page.open({ kind: 'pr', number: 31 }, { tab: 'changes' }))
  const untold = await toldInContrast(frame, { 'the row that is picked': '.row[aria-selected="true"]', 'the part that is shown': '.tabs > button[aria-selected="true"]' }, { "a label's dot": '.row-labels i', 'the words that changed': 'code[role="cell"] mark' })
  await page.emulateMedia({ forcedColors: 'none' })
  if (untold.length) fail(`GitHub in high contrast: ${untold.join('; ')}`)
  else step('in high contrast the picked row, the shown part, the words that changed and the colours of labels are told')

  // ---- What gh cannot do is said over what was read before, with a key that helps.
  const mode = join(ghDir, 'gh-mode')
  writeFileSync(mode, 'signed-out')
  await frame.getByRole('button', { name: /^Refresh/ }).click()
  const out = await shown(frame.locator('#strip'), /gh is not signed in\. What you see was read/)
  await picture('signed-out')
  await frame.getByRole('button', { name: 'Sign in in a terminal' }).click()
  const terminal = await until(async () => ((await app('GET', '/app/terminals')).body?.sessions ?? []).find((one) => one.title.startsWith('Sign in to GitHub')))
  if (terminal) await app('DELETE', `/app/terminals/${terminal.id}`)
  // Another project, whose folder is gone; then the shop as one that is not on GitHub.
  const lost = ((await app('GET', '/api/projects')).body?.projects ?? []).find((one) => !one.exists)
  await app('PUT', '/app/prefs/projects.picked', lost.id)
  await page.locator('[data-slot=bar-tile][data-app=github]').click()
  frame = await pageOf(page, 'github', 'GitHub', () => true)
  const gone = await shown(frame.locator('.void'), /The project’s folder is gone/)
  writeFileSync(mode, 'no-repo')
  await app('PUT', '/app/prefs/projects.picked', shop.id)
  const strip = frame.locator('#strip')
  const lacks = await shown(strip, /This project is not on GitHub.*Put it on GitHub/)
  await picture('no-repo')
  rmSync(mode)
  await strip.getByRole('button', { name: 'Try again' }).click()
  const again = await until(async () => !(await strip.innerText()).trim() && (await frame.locator('#rows').innerText()).includes('Keep the cart when a payment fails'))
  if (!out || !terminal || !gone || !lacks || !again) fail(`what gh cannot do: signed out ${out}, a terminal ${JSON.stringify(terminal?.title)}, a folder that is gone ${gone}, no repository ${lacks}, then well again ${!!again}: ${await strip.innerText()} ${await frame.locator('#left').innerText()}`)
  else step('signed out, with a folder that is gone or a project that is not on GitHub, it says so, offers what helps, and goes on once it can')

  // The project is a plain folder again, and its third run is where it was.
  await app('POST', '/app/extensions/disable', { key: KEY })
  for (const [path, text] of own) text === null ? rmSync(path) : writeFileSync(path, text)
  for (const name of ['.git', 'src']) rmSync(join(projectDir, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  rmSync(origin, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
