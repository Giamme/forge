// Boards of Design in tabs of their own, for the extensions' end-to-end pass (extensions.mjs runs it after
// design-hands.mjs). Two are open side by side, an AI shows something on one of them, both are there again when the page
// loads anew, and one whose folder goes is put back.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { caller, pageOf, projectAt, remove, sectionOf } from './asks.mjs'
import { pressOn, still, until } from './hands.mjs'
import { pageTabs } from './page-tabs.mjs'

export async function designTabs({ page, app, step, fail, shots, bin, env, projectDir }) {
  const { tab, shows, check, inHand, close, gone, wrong } = pageTabs(page)
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
  const call = caller({ bin, env, projectDir, extension: 'design' })
  const COFFEE = { name: 'coffee-bar', title: 'Coffee bar' }
  const TEA = { name: 'tea-house', title: 'Tea house' }
  const folder = ({ name }) => join(projectDir, 'design', 'boards', name)
  for (const { title } of [COFFEE, TEA]) {
    const made = spawnSync(bin, ['board', 'new', title], { env, cwd: projectDir, encoding: 'utf8', timeout: 60_000 })
    if (made.status !== 0) return fail(`board new ${title}: ${made.status} ${made.stdout} ${made.stderr}`)
  }
  const { key, digest } = (await app('GET', '/app/extensions')).body.extensions.find((one) => one.key === 'built-in:design')
  await app('POST', '/app/extensions/allow', { key, digest })
  const goTo = (hash) => page.evaluate((to) => (location.hash = to), hash)
  const all = () => pageOf(page, 'design', 'Design', () => !!window.studio?.boards)
  const its = ({ title }) => pageOf(page, 'design', `${title}, Design`, () => !!window.studio?.board)
  const open = (frame) => frame.evaluate(() => window.studio.board?.name ?? null)

  // From its card on the page of all boards: with the middle button, or as a link with Ctrl.
  await goTo('#/extensions/design/design')
  const home = await all()
  const before = await open(home)
  await home.evaluate(() => window.studio.close())
  const card = ({ title }) => home.getByRole('button', { name: `Open ${title}`, exact: true })
  await pressOn(page, card(COFFEE), 1, null, 'middle')
  await its(COFFEE)
  await shows('the middle button', 'Design,Coffee bar*')
  await tab('Design').click()
  await card(TEA).click({ modifiers: ['ControlOrMeta'] })
  await its(TEA)
  await shows('Ctrl and a press', 'Design,Coffee bar,Tea house*')

  // Side by side. An AI hears of the one that the person pressed something in last, and the chat is about that.
  await tab('Coffee bar').click({ modifiers: ['ControlOrMeta'] })
  await shows('beside', 'Design,Tea house*')
  let [coffee, tea] = [await its(COFFEE), await its(TEA)]
  await Promise.all([still(coffee), still(tea)])
  await picture('design-tabs-beside')
  const about = page.locator('[data-slot=extension-chat]').getByRole('list', { name: 'Goes with the message' })
  for (const [frame, { name, title }] of [[coffee, COFFEE], [tea, TEA], [coffee, COFFEE]]) {
    await pressOn(page, frame.locator('#canvas'))
    check(`what an AI finds open after a press in ${title}`, !!(await until(async () => (await call('read', {})).text.includes(`(design/boards/${name}), which the user has open`))), true)
    check('what the chat is about then', !!(await until(async () => (await about.innerText()).startsWith(title))), true)
  }
  // The board that they left may write down once more what is picked on it, a moment after they pressed in this one.
  const written = { key: 'picked', scope: 'project' }
  await tea.evaluate((late) => window.studio.own.store.set(late), { ...written, value: { board: TEA.name, items: [] } })
  const says = () => coffee.evaluate(async (of) => (await window.studio.own.store.get(of)).value.board, written)
  check('the board they are at has the last word', !!(await until(async () => (await says()) === COFFEE.name)), true)

  // Half of a small window has no room for the keys of the page: the title stays, and the others are in the panel's menu.
  const whole = page.viewportSize()
  await page.setViewportSize({ width: 1000, height: whole.height })
  const head = page.locator('.dv-tabs-and-actions-container', { hasText: COFFEE.title })
  const room = () => head.locator('.dv-tabs-container').evaluate((one) => one.clientWidth - one.scrollWidth)
  check('its title has room', !!(await until(async () => (await room()) >= 0)), true)
  await pressOn(page, head.getByRole('button', { name: `More actions for ${COFFEE.title}` }))
  const play = page.getByRole('menuitemcheckbox', { name: 'Play the prototype' })
  await play.waitFor()
  await picture('design-tabs-narrow')
  await play.click()
  const plays = () => coffee.evaluate(() => document.querySelector('#play').hasAttribute('data-open'))
  check('a key in the menu', !!(await until(plays)), true)
  await inHand('after it', coffee)
  await page.keyboard.press('Escape')
  check('Escape after it', !!(await until(async () => !(await plays()))), true)
  await page.setViewportSize(whole)

  // What an AI shows comes up where it is open, in the pages that are in sight. From another page of the app the person gets
  // a key that leads to the board's tab.
  const picked = (frame) => frame.evaluate(() => window.studio.picked.map((one) => one.frame).join())
  await tea.evaluate(() => window.studio.pick([]))
  const shown = await call('show', { board: TEA.name, frame: 'home' })
  check('the answer to an AI that shows a frame', /^The user has .* before them now\./.test(shown.text) || shown.text, true)
  check('the frame that it shows', await until(() => picked(tea)), 'home')
  await goTo('#/home')
  await page.locator('[data-slot=extension-frame]').first().waitFor({ state: 'detached' })
  const offered = await call('show', { board: COFFEE.name })
  check('the answer with no page in sight', /^The user has a key/.test(offered.text) || offered.text, true)
  await pressOn(page, page.locator('[data-slot=toast]', { hasText: 'Design has something to show' }).getByRole('button', { name: 'Show', exact: true }))
  coffee = await its(COFFEE)
  check('what the key leads to', !!(await until(() => page.evaluate(() => document.activeElement?.title === 'Coffee bar, Design'))), true)
  await shows('what else is in front there', 'Design,Tea house*')

  // So does its picture on the page of its project.
  await goTo(`#/projects/${encodeURIComponent((await projectAt(app, projectDir)).id)}/runs`)
  const boards = await sectionOf(page, 'design/boards', () => !!document.querySelector('.fd-card .face'))
  await pressOn(page, boards.getByRole('button', { name: `Open ${COFFEE.title} in Design` }))
  coffee = await its(COFFEE)
  check('what its picture leads to', !!(await until(() => page.evaluate(() => document.activeElement?.title === 'Coffee bar, Design'))), true)
  await shows('what else is in front then', 'Design,Tea house*')

  // Both are there when the app's page loads anew.
  await page.reload()
  ;[coffee, tea] = [await its(COFFEE), await its(TEA)]
  await shows('after a reload', 'Design,Tea house*')
  check('the boards after it', [await open(coffee), await open(tea)].join(), 'coffee-bar,tea-house')

  // The folder of one goes, as with another branch. Its tab says so, and has it back.
  const file = join(folder(COFFEE), 'frames', 'home.html')
  const was = readFileSync(file, 'utf8')
  remove(folder(COFFEE))
  await coffee.getByText('Coffee bar is not there any more', { exact: true }).waitFor({ timeout: 20_000 })
  await picture('design-tabs-gone')
  await pressOn(page, coffee.getByRole('button', { name: 'Put it back', exact: true }))
  check('put back', !!(await until(() => existsSync(file) && readFileSync(file, 'utf8') === was)), true)
  check('and open', !!(await until(async () => (await open(coffee)) === COFFEE.name)), true)

  // The extension's name in the header leads from the board that it names to all of them, though the one beside it was in
  // use last.
  await page.getByRole('navigation', { name: 'Where you are' }).getByRole('link', { name: 'Design', exact: true }).click()
  await shows('the name in the header', 'Design*,Tea house')
  check('the page then', !!(await until(async () => (await open(await all())) === null)), true)
  check('its address', !!(await until(() => page.evaluate(() => location.hash === '#/extensions/design/design'))), true)

  await close('Tea house')
  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  await shows('Reset', 'Design*,Coffee bar')
  await close('Coffee bar')
  await gone()
  if (wrong.length) fail(`boards in tabs of their own: ${wrong.join('; ')}`)
  else step('two boards are open side by side, each in a tab with its name: an AI shows something on one, its picture on the project’s page leads there, both are there after a reload, and one whose folder went is put back')

  // The board that was open before is the one that opens next.
  if (before) {
    const last = await all() // which came anew with Reset
    await last.evaluate((name) => window.openBoard(name), before)
    await last.waitForFunction((name) => window.studio.board?.name === name, before, { timeout: 20_000 })
    await page.waitForTimeout(400)
  }
  await app('POST', '/app/extensions/disable', { key })
  remove(folder(COFFEE), folder(TEA))
  return undefined
}
