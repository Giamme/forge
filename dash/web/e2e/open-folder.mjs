// open-folder.mjs: a folder that no run was ever in becomes the project an extension works in, picked by hand from the
// extension's own header; and it is taken off the list again. For the extensions' pass (extensions.mjs runs it), since a
// project's folder has to be spelled the same by the picker, by forge and by the app, on Windows too.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { pageOf, shown, until } from './asks.mjs'
import { pressOn, still } from './hands.mjs'

const DESIGN = 'built-in:design'

export async function openFolder({ page, app, step, fail, shots, bin, env, home, shop }) {
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `open-folder-${name}.png`) }))
  const folder = join(home, 'code', 'atlas')
  mkdirSync(folder, { recursive: true })
  const made = spawnSync(bin, ['board', 'new', 'Harbour'], { env, cwd: folder, encoding: 'utf8', timeout: 60_000 })
  if (made.status !== 0) return fail(`board new in a folder of its own: ${made.status} ${made.stdout} ${made.stderr}`)
  const project = (name) => page.locator('[data-slot=page-header]').getByRole('button', { name: `Project: ${name}`, exact: true })
  const notice = page.locator('[data-slot=toast]')
  const root = folder.replaceAll('\\', '/') // as git writes it on Windows too, and so forge
  const listed = async () => ((await app('GET', '/api/projects')).body?.projects ?? []).find((one) => one.root === root)

  await app('PUT', '/app/prefs/projects.picked', shop)
  await app('POST', '/app/extensions/enable', { key: DESIGN })
  await page.evaluate(() => (location.hash = '#/extensions/design/design'))
  const design = await pageOf(page, 'design', 'Design', () => !!window.studio?.boards)
  await pressOn(page, project('shop'))
  await pressOn(page, page.getByRole('menuitem', { name: /^Open a folder/ }))
  const dialog = page.getByRole('dialog', { name: 'Open a folder' })
  const use = dialog.getByRole('button', { name: 'Use this folder' })
  await dialog.getByRole('option', { name: /^shop/ }).waitFor() // it begins beside the project of now
  await pressOn(page, dialog.getByRole('button', { name: 'Home' }))
  await dialog.getByRole('option', { name: /^code/ }).waitFor()
  const wholeHome = await use.isEnabled()
  await pressOn(page, dialog.getByRole('option', { name: /^code/ }), 2)
  await pressOn(page, dialog.getByRole('option', { name: /^atlas/ }))
  await picture('dialog')
  await pressOn(page, use)
  const said = await until(() => project('atlas').count())
  const reads = await until(() => design.evaluate(() => window.studio.board?.name === 'harbour')) // the only one opens by itself
  const worksIn = await design.evaluate(() => window.studio.project?.root)
  await picture('design')
  if (wholeHome || !said || !reads || worksIn !== root) fail(`a folder opened as a project: the home folder may be used ${wholeHome}, the header says it ${!!said}, the page shows its board ${!!reads} and works in ${worksIn}, not ${root}`)
  else step('a folder no run was in is opened from an extension’s header, whose page stays and works in it; the home folder is refused')

  // Off the list, back by Undo, and off again. The folder stays as it was.
  await page.evaluate((id) => (location.hash = `#/projects/${id}`), (await listed())?.id)
  const off = page.getByRole('button', { name: 'Take it off the list' })
  await off.waitFor()
  const before = await off.boundingBox()
  await page.locator('[data-slot=piece-section]').first().waitFor()
  await still(page)
  const after = await off.boundingBox()
  const stood = before.x === after.x && before.y === after.y // what extensions add comes in below it
  await picture('project')
  await pressOn(page, off)
  const told = await shown(notice, /atlas is off the list/)
  const left = await until(async () => !(await listed()))
  await pressOn(page, notice.getByRole('button', { name: 'Undo' }))
  const back = await until(async () => (await listed()) && (await off.count()))
  await pressOn(page, off)
  const gone = await until(async () => !(await listed()))
  const stays = existsSync(join(folder, 'design', 'boards', 'harbour', 'board.json'))
  if (!stood || !told || !left || !back || !gone || !stays) fail(`a folder taken off the list: its key stood at ${JSON.stringify(before)} and then at ${JSON.stringify(after)}, told ${told}, off ${!!left}, back by Undo ${!!back}, off again ${!!gone}, its files are there ${stays}`)
  else step('it is taken off the list and put back by Undo, and nothing in the folder changes')
  await app('PUT', '/app/prefs/projects.picked', shop)
  return void (await app('POST', '/app/extensions/disable', { key: DESIGN }))
}
