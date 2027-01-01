// OpenSpec's part of the extensions' end-to-end pass (extensions.mjs runs it): the extension as the index has it, added to
// the running app, over a made-up shop whose changes stand at every step of their way (fixtures/openspec). A stand-in
// answers for openspec itself, and nothing calls a model. A person reads a change, has its goal written into New run, sees
// what a run did of another one, and archives a third after the app asked; an agent writes a change as files and asks what no
// file says. Then the extension in the app's own pages, for a keyboard and a screen reader, and where the app may only look.
import { chmodSync, cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { asker, attachFrom, caller, openIn, pageOf, projectAt, remove, sectionOf, serious, shown, toldInContrast, until } from './asks.mjs'
import { layOut } from './fixtures/openspec/lay-out.mjs'
import { pressOn, runFacts, tabThrough } from './hands.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const SOURCE = resolve(here, '../../extensions/openspec')
const KEY = 'user:openspec'
const PANEL = 'iframe[data-extension=openspec][title="OpenSpec"]'
const CART = 'keep-cart-on-failed-payment' // its work is in main
const shopAt = (projectDir) => join(dirname(projectDir), 'openspec-shop')
const runsAt = (projectDir) => join(dirname(projectDir), 'openspec-runs')
const listOf = (config) => join(config, 'forge', 'runs', 'openspec.txt')
// enlist puts the shop's runs into the list that forge keeps of its runs.
const enlist = (config, projectDir) => writeFileSync(listOf(config), readdirSync(runsAt(projectDir)).map((name) => `${join(runsAt(projectDir), name)}\n`).join(''))
// The tab on a run's page has the same title, and goes a moment after the page is there: window.page is the page's alone. And
// the project that is picked comes to a page a moment later than to the app: the one before has no changes.
const ready = () => !!window.page && window.desk.ready && window.desk.changes.size > 0 && !document.querySelector('#pane .wait')

// standIn puts a program openspec on PATH, which answers as the real one does.
function standIn(dir) {
  const words = `"${process.execPath}" "${join(here, 'fixtures', 'openspec', 'openspec.mjs')}" "${dir}"`
  if (process.platform === 'win32') writeFileSync(join(dir, 'openspec.cmd'), `@set NODE_NO_WARNINGS=1\r\n@${words} %*\r\n`)
  else {
    writeFileSync(join(dir, 'openspec'), `#!/bin/sh\nNODE_NO_WARNINGS=1 exec ${words} "$@"\n`)
    chmodSync(join(dir, 'openspec'), 0o755)
  }
}

export async function openspec({ page, app, step, fail, shots, bin, env, projectDir, config, programs, runIn, install, openFromPalette, manageExtension, axeIn, axe }) {
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `openspec-${name}.png`) }))
  const goTo = (address) => page.evaluate((hash) => (location.hash = hash), address)
  const dir = shopAt(projectDir)
  const at = (path) => join(dir, 'openspec', ...path.split('/'))
  const read = (path) => (existsSync(at(path)) ? readFileSync(at(path), 'utf8') : null)
  const calls = () => (existsSync(join(programs, 'openspec-calls.log')) ? readFileSync(join(programs, 'openspec-calls.log'), 'utf8') : '')
  const ask = asker({ page, runIn })
  const call = caller({ bin, env, projectDir: dir, extension: 'openspec' })
  const pageNow = () => pageOf(page, 'openspec', 'OpenSpec', ready)
  standIn(programs)
  const { runs: folders } = layOut(dir, runsAt(projectDir), { env })
  enlist(config, projectDir)
  const project = await until(() => projectAt(app, dir), 20)
  if (!project) throw new Error('the shop that uses OpenSpec is not listed')
  await app('PUT', '/app/prefs/projects.picked', project.id)
  const keyOf = async (change) => (await app('GET', '/api/runs')).body?.runs?.find((one) => resolve(one.path) === resolve(folders[change]))?.key
  const [taxRun, searchRun] = [await keyOf('show-prices-with-tax'), await keyOf('search-while-typing')]

  // ---- Its card says what it runs and where it writes. Allowed, its page has the changes by what waits for whom.
  install(SOURCE, 'openspec')
  const about = async () => (await app('GET', '/app/extensions')).body?.extensions?.find((one) => one.key === KEY)
  if (!(await until(async () => (await about())?.state === 'consent'))) throw new Error(`OpenSpec did not show: ${JSON.stringify(await about())}`)
  await manageExtension('OpenSpec')
  const card = page.locator('[data-slot=extension-page]').getByRole('region', { name: 'OpenSpec asks to' })
  const says = await shown(card, /openspec/)
  await picture('card')
  const wrongCard = await axeIn('[data-slot=extension-page]')
  if (!/git/.test(says) || !/terminal/i.test(says) || wrongCard.length) fail(`OpenSpec's card: ${says}; axe ${wrongCard.join('; ')}`)
  await pressOn(page, card.getByRole('button', { name: 'Allow and turn on' }))
  await openFromPalette('Open OpenSpec', page.locator(PANEL))
  let frame = await pageNow()
  const open = (one, how) => frame.evaluate(([what, more]) => window.page.open(what, more), [one, how])
  const heading = () => frame.locator('#pane h1')
  const list = await shown(frame.locator('#rows'), /Waits for you 2 .*Show prices with tax to take in .*Keep cart on failed payment to archive .*Being built 1 .*Search while typing .*Ready to build 2 .*Add discount codes .*Being written 1 .*Add gift cards no tasks yet/)
  await picture('changes')
  if (!list) fail(`the changes: ${await frame.locator('#rows').innerText()}`)
  else step('OpenSpec’s page has the changes of a project by what waits for whom, from its files, forge’s runs and git')

  // ---- A change, found by a scenario in it: what is new, how it will read, and its goal in New run, unsent.
  const find = frame.getByRole('searchbox', { name: 'Find a change or a requirement' })
  await find.fill('order with a code')
  await shown(frame.locator('#rows'), /^Ready to build 1 Add discount codes Order total: Order with a code/)
  await find.press('ArrowDown')
  const came = await shown(heading(), /^Add discount codes$/)
  const total = frame.locator('.req[data-requirement="Order total"]')
  const marked = await total.locator('ins').allInnerTexts()
  await picture('change')
  await frame.locator('fd-segmented').getByRole('radio', { name: 'As it will read' }).click()
  const plain = await until(async () => !(await total.locator('ins').count()) && /less the percentage of its discount code/.test(await total.innerText()))
  await frame.locator('fd-segmented').getByRole('radio', { name: 'What changes' }).click()
  await find.fill('')
  await frame.getByRole('button', { name: 'Build it', exact: true }).click()
  const goalBox = page.getByRole('group', { name: 'Start a run' }).getByRole('textbox', { name: 'What should this run do?', exact: true })
  const goal = await until(() => goalBox.inputValue({ timeout: 500 }).then((text) => text.startsWith('Add discount codes') && text, () => null))
  await picture('build')
  if (!came || !/less the percentage/.test(marked.join(' ')) || !plain || !/openspec\/changes\/add-discount-codes/.test(goal) || !/scenario’s name/.test(goal)) fail(`a change: found ${came}, new in it ${marked}, as it will read ${!!plain}, its goal ${goal}`)
  else step('a change is found by a scenario, shows what is new in it and how it will read, and its goal stands in New run, unsent')

  // ---- On the way to a run, something more goes with the message.
  const newRun = page.getByRole('group', { name: 'Start a run' })
  const picker = await attachFrom(newRun, 'openspec/attach')
  await picker.getByRole('searchbox').fill('cancelling')
  await pressOn(page, picker.getByRole('button', { name: /^Cancelling an order/ }).first()) // which closes the list
  const goes = await shown(newRun.getByRole('list', { name: 'Goes with the message' }), /Cancelling an order/)
  await picture('attach')
  if (!goes) fail(`a requirement over a message: ${(await newRun.innerText()).replace(/\s+/g, ' ').slice(0, 300)}`)
  else step('a requirement that is picked over a message goes with it')
  await newRun.getByRole('button', { name: /^Leave out/ }).click()
  await goalBox.fill('')

  // ---- What a run did of its change, on the run's page: in a tab, in a section, and by a key to the change.
  await goTo(`#/runs/${encodeURIComponent(taxRun)}/openspec.of-run`)
  const tab = await pageOf(page, 'openspec', 'OpenSpec', () => document.querySelectorAll('.figure').length === 3)
  const proof = await shown(tab.locator('#reading'), /3 of 3 scenarios with a test .*8 of 8 tasks ticked .*Passed the run’s own checks .*No address yet tests\/tax\.test\.ts:\d+/)
  await picture('run-tab')
  const wrongTab = await serious(tab, axe)
  await goTo(`#/runs/${encodeURIComponent(searchRun)}`)
  await runFacts(page)
  const section = await sectionOf(page, 'openspec/run-section', () => document.querySelectorAll('.about p').length === 2)
  const inside = await shown(section.locator('.about'), /Search while typing Being built .*2 of 3 scenarios have a test .*5 of 9 tasks ticked/)
  const wrongSection = await serious(section, axe)
  await picture('run')
  await pressOn(page, page.locator('button[data-piece="openspec/of-run"]'))
  frame = await pageNow()
  const reached = await shown(heading(), /^Search while typing$/)
  if (!proof || !inside || !reached || wrongTab.length || wrongSection.length) fail(`a run and its change: its tab ${proof}, its section ${inside}, from there ${reached}; axe ${[...wrongTab, ...wrongSection].join('; ')}`)
  else step('a run’s page says which scenario has a test and which task is ticked, in a tab and in a section, and leads to the change')

  // ---- The bell has told that one can be archived. The app asks with the exact line: Cancel changes nothing, and after Run
  // the specs say what the change said.
  const notes = async () => ((await app('GET', '/app/notifications')).body?.notes ?? []).filter(({ extension }) => extension === 'openspec')
  const told = await until(async () => (await notes())[0], 20)
  await open({ kind: 'change', name: CART })
  const writes = await shown(frame.locator('.archiving'), /specs\/cart\/spec\.md .*specs\/payments\/spec\.md .*its folder moves/)
  await frame.getByRole('button', { name: 'Archive it', exact: true }).click()
  const line = `openspec archive ${CART} --yes`
  const asked = await ask.shown(line)
  await picture('archive-asks')
  await ask.cancel()
  const nothing = !calls().includes('archive ') && read(`changes/${CART}/proposal.md`) !== null
  await until(() => frame.getByRole('button', { name: 'Archive it', exact: true }).isEnabled())
  await frame.getByRole('button', { name: 'Archive it', exact: true }).click()
  await ask.shown(line)
  await ask.run('the archive')
  const archived = await shown(frame.locator('#reading .notice'), /Archived, and not committed yet: 7 files in openspec\//)
  await picture('archived')
  const spec = read('specs/payments/spec.md') ?? ''
  const times = (await notes()).filter(({ title }) => title.startsWith('Keep cart')).length
  if (told?.title !== 'Keep cart on failed payment can be archived' || times !== 1 || !writes || !asked || !nothing || !archived || !/### Requirement: A failed payment/.test(spec) || read(`changes/${CART}/proposal.md`) !== null) fail(`the archive: the bell ${JSON.stringify(told)}, ${times} times; it would write ${writes}; asked ${asked}; nothing after Cancel ${nothing}; then ${archived}; the spec ${spec.slice(0, 300)}`)
  else step('the bell tells once that a change can be archived; the app asks with the exact line, Cancel changes nothing, and then the specs say it')

  // ---- An agent writes a change as files, and the page shows it. It asks what no file says, and brings a requirement before
  // the person. None of its tools changes anything.
  const before = calls()
  cpSync(at('changes/add-discount-codes'), at('changes/send-a-receipt'), { recursive: true })
  writeFileSync(at('changes/send-a-receipt/proposal.md'), '# Change: Send a receipt by mail\n\n## Why\nPeople ask for it.\n')
  await frame.evaluate(() => window.page.show('changes'))
  const wrote = await shown(frame.locator('#rows'), /Send a receipt by mail/)
  const [changes, one, shows] = [await call('changes', {}), await call('change', { change: 'search-while-typing' }), await call('show', { spec: 'orders', requirement: 'Order number' })]
  const there = await shown(heading(), /^orders$/)
  const sees = await call('selection', {})
  await picture('spec')
  const wrongTools = [/7 open changes|6 open changes/.test(changes.text) && /- show-prices-with-tax: Built, to take in\. 8 of 8 tasks done/.test(changes.text), /A typing mistake: NO TEST HAS THIS NAME/.test(one.text), /before the person now/.test(shows.text), !!there, /Before the person is the spec orders/.test(sees.text), calls() === before]
  if (!wrote || wrongTools.includes(false)) fail(`an agent: its change shows ${wrote}; ${wrongTools}: ${[changes, one, shows, sees].map(({ code, text }) => `${code} ${text.slice(0, 500)}`).join(' | ')}`)
  else step('an agent writes a change as files and the page shows it; it is told where each stands, what a run did, and what the person has before them')
  remove(at('changes/send-a-receipt'))

  // ---- For everyone: the Tab key goes through the page and on, axe reads it in the dark and in the light, and in high
  // contrast it is told what is picked.
  await shown(frame.locator('#rows'), /^(?!.*Send a receipt)/)
  const passed = await tabThrough(page, await frame.frameElement())
  if (passed.wrong) fail(`Tab through OpenSpec's page: ${passed.wrong}`)
  const { theme } = (await app('GET', '/app/prefs')).body ?? {}
  const wrong = []
  const places = { change: [{ kind: 'change', name: 'add-discount-codes' }], proposal: [{ kind: 'change', name: 'add-discount-codes' }, { tab: 'proposal.md' }], tests: [{ kind: 'change', name: 'search-while-typing' }, { tab: 'tests' }], tasks: [{ kind: 'change', name: 'search-while-typing' }, { tab: 'tasks' }], spec: [{ kind: 'spec', id: 'orders' }], past: [{ kind: 'spec', id: 'orders' }, { tab: 'past' }], keys: [null] }
  for (const mode of ['dark', 'light']) {
    await app('PUT', '/app/prefs/theme', mode)
    await frame.waitForFunction((want) => document.documentElement.dataset.theme === want, mode, { timeout: 10_000, polling: 100 })
    for (const [name, [what, how]] of Object.entries(places)) {
      if (what) await open(what, how)
      else await frame.evaluate(() => window.page.help())
      await frame.waitForFunction(ready, null, { timeout: 15_000, polling: 100 })
      wrong.push(...(await serious(frame, axe)).map((found) => `${name}, ${mode}: ${found}`))
      await picture(`${name}-${mode}`)
    }
    await page.keyboard.press('Escape')
    await frame.evaluate(() => document.querySelector('dialog')?.close())
  }
  await app(theme ? 'PUT' : 'DELETE', '/app/prefs/theme', theme)
  await page.emulateMedia({ forcedColors: 'active' })
  await open({ kind: 'change', name: 'search-while-typing' })
  await frame.evaluate(() => window.page.show('changes'))
  const untold = await toldInContrast(frame, { 'the row that is picked': '.row[aria-selected="true"]', 'the part that is shown': '.tabs > button[aria-selected="true"]' }, { 'a task that is ticked': '.blocks > i[data-is="done"]' })
  await page.emulateMedia({ forcedColors: 'none' })
  if (wrong.length || untold.length) fail(`OpenSpec: axe ${wrong.join('; ')}; in high contrast ${untold.join('; ')}`)
  else if (!passed.wrong) step(`OpenSpec: axe finds nothing serious in ${Object.keys(places).join(', ')}, dark and light, high contrast tells what is picked, and Tab goes through (to "${passed.after}")`)

  // ---- A project's page has its changes.
  await goTo(`#/projects/${encodeURIComponent(project.id)}`)
  const ofProject = await sectionOf(page, 'openspec/project-section', () => document.querySelectorAll('.change-row').length > 0)
  const five = await shown(ofProject.locator('.about'), /Show prices with tax Built, to take in .*6 specs, 3 archived/)
  const wrongProject = await serious(ofProject, axe)
  await picture('project')
  await pressOn(page, ofProject.getByRole('button', { name: /^Show prices with tax/ }))
  frame = await pageNow()
  const its = await shown(heading(), /^Show prices with tax$/)
  if (!five || !its || wrongProject.length) fail(`a project's changes: ${five}, opened ${its}; axe ${wrongProject.join('; ')}`)
  else step('a project’s page has its open changes, and a press opens one')

  // The steps after these count runs: the shop's go from the list again. The extension stays on, as in the app of a person.
  remove(listOf(config))
  await until(async () => !(await keyOf('show-prices-with-tax')), 20)
  await app('PUT', '/app/prefs/projects.picked', (await projectAt(app, projectDir)).id)
}

// openspecLocked is for an app that was started to look only: everything is there to read, and nothing starts, archives or
// types a line.
export async function openspecLocked({ page, step, fail, bin, env, projectDir, config }) {
  const dir = shopAt(projectDir)
  enlist(config, projectDir)
  const frame = await openIn({ page, bin, env, dir, key: KEY, panel: 'openspec', title: 'OpenSpec', ready }, '--read-only')
  // mainKey opens a change and says whether its one key has these words, and can be pressed.
  const mainKey = async (change, words) => {
    await frame.evaluate((name) => window.page.open({ kind: 'change', name }), change)
    const key = frame.locator('#main-key')
    return { words: await shown(key, words), on: await key.isEnabled() }
  }
  const [build, take] = [await mainKey('add-discount-codes', /^Build it$/), await mainKey('show-prices-with-tax', /^Take it in$/)]
  const writes = await frame.locator('.list-foot').count() // a line for a terminal, to write a new one
  const { code, text } = await caller({ bin, env, projectDir: dir, extension: 'openspec' })('changes', {})
  if (!build.words || build.on || !take.words || !take.on || writes || code !== 0 || !/open changes/.test(text)) fail(`to look only: ${JSON.stringify([build, take, writes])}; an agent ${code} ${text.slice(0, 300)}`)
  else step('started to look only, a change is there to read, its run opens, and nothing starts or is archived')
}
