// CI's part of the extensions' end-to-end pass (extensions.mjs runs it): the built-in extension in the real app, with
// the invented repository behind a stand-in gh (fakegh/). A person sees what is broken and why, finds the line in the
// log and makes it the goal of a run; an AI in any harness reads the same and shows them a line. The checks stand on
// forge's runs too. What changes GitHub asks first with its line, and the bell tells once of a run that has ended.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { asker, attachFrom, caller, pageOf, serious, shown, toldInContrast, until, worksIn } from './asks.mjs'
import { keep } from './fakegh/keep.mjs'
import { pressOn, runFacts, tabThrough, tipOver } from './hands.mjs'

const KEY = 'built-in:ci'
const FAILED = 'the arrow keys move over what was found' // the test that fails on feat/search

export async function ci({ page, app, step, fail, shots, bin, env, projectDir, runDirs, ghDir, ghPath, ghCalls, runIn, axe }) {
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `ci-${name}.png`) }))
  const ask = asker({ page, runIn })
  const call = caller({ bin, env, projectDir, extension: 'ci' })
  const goTo = (address) => page.evaluate((hash) => (location.hash = hash), address)
  const pageNow = (title = 'CI') => pageOf(page, 'ci', title, () => !!window.desk?.repo && !window.desk.busy)
  const fromBar = async () => {
    await page.locator('[data-slot=bar-tile][data-app=ci]').click({ timeout: 15_000 })
    return pageNow()
  }
  const called = (line) => until(() => ghCalls().includes(line))

  // The repository is as it was at first, with a run that goes on for some minutes more. The project's folder and one of
  // forge's runs are on the branch whose checks fail.
  const world = join(ghDir, 'gh-world.json')
  rmSync(world, { force: true, maxRetries: 5, retryDelay: 200 })
  const third = runDirs.at(-1)
  const own = ['repo', 'repo.identity'].map((name) => [join(third, name), existsSync(join(third, name)) ? readFileSync(join(third, name), 'utf8') : null])
  worksIn(third, projectDir, 'feat/search')
  for (const args of [['init', '-q', '-b', 'main'], ['commit', '-q', '--allow-empty', '-m', 'The shop'], ['switch', '-q', '-c', 'feat/search']]) {
    const { status, stderr } = spawnSync('git', ['-C', projectDir, '-c', 'user.name=Mira Kask', '-c', 'user.email=mira@example.com', ...args], { env, encoding: 'utf8', timeout: 30_000 })
    if (status !== 0) throw new Error(`git ${args.join(' ')}: ${stderr}`)
  }

  // ---- Its card names the programs it runs. Allowed, it is an app of its own that opens with how things stand.
  const entry = ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((one) => one.key === KEY)
  if (entry?.state !== 'consent' || entry.programs?.gh !== ghPath) return fail(`CI before its card: ${JSON.stringify(entry && { state: entry.state, programs: entry.programs })}`)
  await app('POST', '/app/extensions/allow', { key: entry.key, digest: entry.digest })
  let frame = await fromBar()
  const home = () => frame.locator('.home')
  const stands = await shown(home(), new RegExp(`Prices fails on main .*1 price differs from the shop that is live .*Release 1\\.4\\.0-beta\\.1 .*waits for production.*Bump the build tools .*feat/search .*${FAILED}`))
  if (!stands) fail(`CI's overview: ${await home().innerText()}`)
  else step('CI opens from the bar with what is broken and why, what runs, and what waits for the person')
  await picture('home')
  // A lamp says its state to who rests the pointer on it, in the same tip as a key's (kit/tips.js).
  const [aLamp, aKey] = [await tipOver(page, frame.locator('fd-lamp[title="Failed"]').first()), await tipOver(page, frame.locator('.fd-tool[data-keys="R"]').first())]
  if (aLamp.says !== 'Failed' || !/^Refresh .* R$/.test(aKey.says) || aLamp.wrong || aKey.wrong) fail(`the tip of a red lamp says ${aLamp.says} (${aLamp.wrong}), and that of a key ${aKey.says} (${aKey.wrong})`)
  else step('in an extension’s page a title shows in the same tip as a key’s name, and not in the browser’s')

  // ---- A failed run: why it failed, from its log; there the line, what else has the same words, and its steps folded.
  await home().getByRole('button', { name: /feat\/search/ }).first().click()
  const card = () => frame.locator('.whys .why')
  const why = await shown(card(), new RegExp(`${FAILED} unit \\(ubuntu\\) and unit \\(macos\\) in .*box\\.ts:24`))
  const named = await shown(page.locator('[data-slot=page-header]'), /Tests #\d+/)
  await picture('why')
  await card().getByRole('button', { name: 'Show in the log' }).click()
  const picked = await shown(frame.locator('.log-line[data-picked]'), new RegExp(FAILED))
  await frame.getByRole('searchbox', { name: 'Find in the log' }).fill('src/search/box')
  const found = await shown(frame.locator('.log-count'), /^\d+ of [2-9]$/)
  await page.keyboard.press('Enter')
  const next = await until(async () => {
    const text = await frame.locator('.log-count').innerText()
    return text !== found && text
  })
  await picture('log')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  // Left for the summary and gone back to, the log is where it was.
  const down = () => frame.locator('.log-scroll').evaluate((el) => Math.round(el.scrollTop))
  await frame.locator('.log-scroll').evaluate((el) => el.scrollTo({ top: Math.min(400, el.scrollHeight - el.clientHeight - 40) }))
  await frame.waitForTimeout(200)
  const left = await down()
  await frame.getByRole('tab', { name: 'Summary' }).click()
  await card().waitFor()
  await frame.getByRole('tab', { name: 'Log', exact: true }).click()
  const back = await until(async () => (await down()) === left)
  // Another job, opened by key: its log has the arrows once it was read.
  await frame.getByRole('tab', { name: 'Summary' }).click()
  await frame.getByRole('button', { name: /^lint: / }).press('Enter')
  const keys = await until(() => frame.locator('.log-scroll').evaluate((el) => el === document.activeElement))
  const lines = () => frame.locator('.log-line').count()
  const open = await lines()
  await page.keyboard.press('f')
  const folded = await until(async () => !(await lines()))
  if (!why || !named || !picked || !found || !next || left < 20 || !back || !keys || !open || !folded) fail(`a failed run: why ${why}; in the header ${named}; in its log ${picked}; found ${found}, then ${next}; left at ${left}, back there ${!!back}; the keyboard in the log of another job ${!!keys}; ${open} lines, folded ${folded}: ${await frame.locator('#pane').innerText()}`)
  else step('a failed run says why, and its log shows at the line, is searched, stays where it was left, has the arrows, and folds')

  // ---- An AI in any harness: it reads why and what the log says, shows the person a line, and what would change GitHub
  // waits for the same dialog as theirs.
  const [reason, log] = await Promise.all([call('why', { run: 9010 }), call('log', { job: 90102, find: 'box.ts' })])
  const line = Number(/^(\d+)\s.*box\.ts:\d/m.exec(log.text)?.[1])
  const showing = await call('show', { run: 9010, job: 90102, line })
  const there = await shown(frame.locator('.log-line[data-picked]'), /box\.ts/)
  const job = await frame.locator('.job[aria-current=true]').innerText()
  if (reason.code || !reason.text.includes(FAILED) || log.code || !line || showing.code || !there || !/unit \(macos\)|macos/.test(job)) fail(`an AI: why ${reason.code} ${reason.text.slice(0, 400)}; the log ${log.code} ${log.text.slice(0, 400)}; it shows line ${line}: ${showing.code} ${showing.text}, in the page ${there} of ${job}`)
  else step('an AI reads why a run failed and what its log says, and shows the person a line of it')
  await picture('ai-shows')
  const again = 'gh run rerun 9010 --failed'
  const wants = call('rerun_failed', { run: '9010' })
  const asked = await ask.shown(again)
  await picture('ai-asks')
  await ask.cancel()
  const declined = await wants
  if (!/Your AI|Claude Code/.test(asked) || declined.code !== 4 || ghCalls().includes('run rerun 9010')) fail(`an AI that would run it again: the dialog ${asked}; it got ${declined.code} ${declined.text}`)
  else step('an AI that would run it again waits for the dialog, and is told when the person says no')

  // ---- The failure becomes the goal of a run, unsent, and a failed check goes with a message.
  await frame.getByRole('tab', { name: 'Summary' }).click()
  await pressOn(page, card().getByRole('button', { name: 'Mend it in a run' })) // which leaves this page
  const newRun = page.getByRole('group', { name: 'Start a run' })
  const goalBox = newRun.getByRole('textbox', { name: 'What should this run do?', exact: true })
  const goal = await until(() => goalBox.inputValue({ timeout: 500 }).then((text) => text.includes(FAILED) && text, () => null))
  await picture('start-run')
  const picker = await attachFrom(newRun, 'ci/attach')
  await pressOn(page, picker.getByRole('button', { name: /Prices/ }).first()) // which closes the list
  const goes = await shown(newRun.getByRole('list', { name: 'Goes with the message' }), /Prices/)
  await picture('attach')
  if (!goal?.includes('feat/search') || !goal.includes('src/search/box.ts:24') || !goes) fail(`a failure as the goal of a run: ${JSON.stringify(goal)}; with it ${goes}`)
  else step('a failure becomes the goal of a run with the lines of its log, unsent, and another check goes with the message')
  await newRun.getByRole('button', { name: /^Leave out/ }).click()
  await goalBox.fill('')

  // ---- On forge's runs, in the app's own pages: a lamp on the rows, a section with why, and a tab on the run's page.
  const { runs = [] } = (await app('GET', '/api/runs')).body ?? {}
  const [login, checkout, search] = [runDirs[0], runDirs[1], third].map((dir) => runs.find((run) => resolve(run.path) === resolve(dir)))
  const markOf = (run) => page.locator(`[data-slot=every-run] [data-row="${run.key}"] [data-piece="ci/checks"]`)
  await goTo('#/runs/all/table')
  const marks = [await shown(markOf(login), /checks passed/), await shown(markOf(checkout), /checks passed/), await shown(markOf(search), /checks failed/)]
  await picture('runs')
  await goTo(`#/runs/${encodeURIComponent(search.key)}`)
  const says = await shown(page.locator('button[data-piece="ci/run"]'), /Checks failed/)
  await runFacts(page)
  const section = page.getByRole('region', { name: 'Checks' })
  await section.scrollIntoViewIfNeeded({ timeout: 15_000 })
  const inside = section.frameLocator('iframe')
  const checks = await shown(inside.locator('.checks'), new RegExp(`feat/search 89e6b28 .*Tests .*${FAILED}`))
  await picture('run')
  await goTo(`#/runs/${encodeURIComponent(search.key)}/ci.runs`)
  const tab = await shown(page.frameLocator('iframe[data-extension=ci][title="CI runs, CI"]').locator('#pane'), /feat\/search .*Tests/, 30)
  await picture('run-tab')
  await goTo(`#/runs/${encodeURIComponent(search.key)}`)
  await runFacts(page)
  await section.scrollIntoViewIfNeeded({ timeout: 15_000 })
  await shown(inside.locator('.checks'), new RegExp(FAILED))
  await pressOn(page, inside.getByRole('button', { name: /Tests/ }).first())
  frame = await pageNow()
  const reached = await shown(card(), new RegExp(FAILED))
  if (marks.includes(null) || !says || !checks || !tab || !reached) fail(`the checks of forge's runs: on the rows ${marks}, in the header ${says}, in the section ${checks}, in its tab ${tab}, and from there ${reached}`)
  else step("a run shows how its checks stand on its row, in its header, in a section with why, and in a tab of its page")

  // ---- Run again: Cancel changes nothing; confirmed, the page follows the next attempt.
  const rerun = async () => {
    await frame.getByRole('button', { name: 'Run again' }).click()
    await pressOn(page, page.getByRole('menuitem', { name: 'The jobs that failed', exact: true }))
    return ask.shown(again)
  }
  await rerun()
  await picture('rerun')
  // For some seconds after a press in it, a page can take the keys by itself: the question over it has them again.
  await frame.evaluate(() => (window.focus(), document.querySelector('#left input').focus()))
  await page.waitForTimeout(300)
  const held = await page.evaluate(() => !!document.activeElement?.closest('[role=alertdialog]'))
  await ask.cancel()
  const nothing = !ghCalls().includes('run rerun 9010')
  await rerun()
  await ask.run('the re-run')
  const second = await shown(frame.locator('#pane'), /attempt 2 of 2/)
  if (!held || !nothing || !(await called('run rerun 9010 --failed')) || !second) fail(`run again: the question held the keys ${held}; nothing after Cancel ${nothing}; gh ${ghCalls()}; the page ${await frame.locator('#pane').innerText()}`)
  else step('the failed jobs run again once confirmed, with the exact line first and a question that keeps the keys, and the page shows the next attempt')

  // ---- A run that somebody follows: it ends, and the bell tells it, once.
  await frame.evaluate(() => window.page.open({ kind: 'run', id: '9012' }))
  await frame.getByRole('button', { name: 'Tell me when it ends' }).click()
  await frame.getByRole('button', { name: 'Do not tell me when it ends' }).waitFor()
  const kept = JSON.parse(readFileSync(world, 'utf8'))
  kept.runs.find(({ id }) => id === 9012).at = new Date(Date.now() - 40 * 60_000).toISOString()
  keep(world, JSON.stringify(kept))
  // Another setting has it look at once: as a rule it does every 45 seconds while something goes on.
  await app('POST', '/app/extensions/settings', { key: KEY, values: { tell: 'only those I follow' } })
  const notes = async () => ((await app('GET', '/app/notifications')).body?.notes ?? []).filter(({ extension, title }) => extension === 'ci' && title.startsWith('Tests '))
  const told = await until(async () => (await notes())[0], 30)
  await app('POST', '/app/extensions/settings', { key: KEY, values: { tell: 'all of mine' } })
  await page.waitForTimeout(2500)
  const times = (await notes()).length
  if (told?.title !== 'Tests passed on chore/deps' || times !== 1) fail(`the followed run in the bell, ${times} times: ${JSON.stringify(told)}`)
  else step(`the bell tells once of a run that somebody follows: ${told.title}`)

  // ---- A release that waits is approved from the overview; a workflow starts with what it asks for.
  await page.locator('[data-slot=page-header]').getByRole('button', { name: 'Show the overview' }).click()
  await home().getByRole('button', { name: 'Approve' }).click()
  const approve = 'gh api --hostname github.com --method POST repos/lantern/shop/actions/runs/9013/pending_deployments --input -'
  const answer = await ask.shown(approve)
  await picture('approve')
  await ask.run('the approval')
  const goesOn = await until(async () => !/waits for production/.test(await home().innerText()))
  await frame.getByRole('button', { name: 'Start a workflow' }).click()
  await frame.getByRole('option', { name: /^Release/ }).click()
  await frame.getByRole('textbox', { name: 'The version to put online, such as 1.4.0' }).fill('1.4.0')
  await frame.locator('fd-switch').click()
  await picture('start')
  await frame.getByRole('button', { name: 'Start', exact: true }).click()
  const starting = await ask.shown('gh workflow run 102 --ref main --json')
  await picture('start-asks')
  await ask.run('the start')
  const wrote = await called('workflow run 102 --ref main --json <<< {"version":"1.4.0","channel":"beta","dry_run":"true"}')
  const began = await shown(frame.locator('#pane h1'), /^Release 1\.4\.0$/)
  if (!answer.includes('"state":"approved"') || !goesOn || !starting.includes('"version":"1.4.0"') || !wrote || !began) fail(`approve and start: the dialog ${answer}, it goes on ${goesOn}; the start ${starting}, wrote ${!!wrote}, then ${began}; gh ${ghCalls()}`)
  else step('a release is approved and a workflow started with what it asks for, each shown first and confirmed')

  // ---- For everyone: the Tab key goes through the page and on, and axe reads it in the dark and in the light.
  const passed = await tabThrough(page, await frame.frameElement())
  if (passed.wrong) fail(`Tab through CI's page: ${passed.wrong}`)
  else step(`Tab goes through CI's page and on: from "${passed.before}" into it, out of it to "${passed.after}", and back`)
  const { theme } = (await app('GET', '/app/prefs')).body ?? {}
  const wrong = []
  const at = { overview: [null], branch: [{ kind: 'branch', name: 'feat/checkout' }], run: [{ kind: 'run', id: '9009' }], log: [{ kind: 'run', id: '9009' }, 'log'], workflow: [{ kind: 'flow', id: '101' }], file: [{ kind: 'flow', id: '101' }, 'file'] }
  for (const mode of ['dark', 'light']) {
    await app('PUT', '/app/prefs/theme', mode)
    await frame.waitForFunction((want) => document.documentElement.dataset.theme === want, mode, { timeout: 10_000, polling: 100 })
    for (const [name, [what, tabOf]] of Object.entries(at)) {
      await frame.evaluate(([one, tab]) => (window.page.open(one), tab && window.page.tab(tab)), [what, tabOf])
      await frame.waitForFunction(() => !document.querySelector('#pane .wait, .log-wait'), null, { timeout: 15_000, polling: 100 })
      wrong.push(...(await serious(frame, axe)).map((one) => `${name}, ${mode}: ${one}`))
      if (mode === 'dark') await picture(`${name}-dark`)
    }
  }
  await app(theme ? 'PUT' : 'DELETE', '/app/prefs/theme', theme)
  if (wrong.length) fail(`CI: axe ${wrong.join('; ')}`)
  else step(`CI: axe finds nothing serious in ${Object.keys(at).join(', ')}, dark and light`)

  // ---- High contrast takes every fill away: what is picked or shown is told all the same, and so is how it went.
  await page.emulateMedia({ forcedColors: 'active' })
  await frame.evaluate(() => (window.page.show('runs'), window.page.open({ kind: 'run', id: '9009' })))
  const untold = await toldInContrast(frame, { 'the row that is picked': '.row[aria-selected="true"]', 'the part that is shown': '.tabs > button[aria-selected="true"]' }, { 'a step of a job': '.ran > i' })
  await frame.evaluate(() => window.page.open({ kind: 'flow', id: '101' }))
  untold.push(...(await toldInContrast(frame, {}, { 'a run of a workflow': '.plot [data-went] > i' })))
  await page.emulateMedia({ forcedColors: 'none' })
  if (untold.length) fail(`CI in high contrast: ${untold.join('; ')}`)
  else step('in high contrast the picked row, the shown part, the steps of the jobs and the runs of a workflow are told')

  // ---- What gh cannot do is said over what was read before, with a key that helps.
  const mode = join(ghDir, 'gh-mode')
  const strip = frame.locator('#strip')
  writeFileSync(mode, 'signed-out')
  await frame.getByRole('button', { name: /^Refresh/ }).click()
  const out = await shown(strip, /gh is not signed in\. What you see was read/)
  await picture('signed-out')
  writeFileSync(mode, 'offline')
  await frame.getByRole('button', { name: /^Refresh/ }).click()
  const off = await shown(strip, /GitHub cannot be reached\. What you see was read/)
  await picture('offline')
  // The pointer is on the key first: once GitHub answers, the page may see so by itself, and the key goes.
  await strip.getByRole('button', { name: 'Try again' }).hover()
  rmSync(mode)
  await page.mouse.down()
  await page.mouse.up()
  const well = await until(async () => !(await strip.innerText()).trim())
  if (!out || !off || !well) fail(`what gh cannot do: signed out ${out}, offline ${off}, then well again ${!!well}: ${await strip.innerText()}`)
  else step('signed out or offline, it says so over what was read before, and goes on once it can')

  // The project is a plain folder again, and its third run is where it was.
  await app('POST', '/app/extensions/disable', { key: KEY })
  for (const [path, text] of own) text === null ? rmSync(path) : writeFileSync(path, text)
  rmSync(join(projectDir, '.git'), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
