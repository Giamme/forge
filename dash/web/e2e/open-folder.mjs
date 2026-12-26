// open-folder.mjs: a folder that no run was ever in becomes the project an extension works in, picked by hand from the
// extension's own header; it is made a git repository, as a run needs one; and it is taken off the list again. For the
// extensions' pass (extensions.mjs runs it), since a project's folder has to be spelled the same by the picker, by git, by
// forge and by the app, on Windows too.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { asGit, pageOf, projectAt, shown, until } from './asks.mjs'
import { contentsOf, pressOn, still } from './hands.mjs'

const DESIGN = 'built-in:design'

export async function openFolder({ page, app, step, fail, shots, bin, env, home, shop }) {
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `open-folder-${name}.png`) }))
  const folder = join(home, 'code', 'atlas')
  mkdirSync(folder, { recursive: true })
  const made = spawnSync(bin, ['board', 'new', 'Harbour'], { env, cwd: folder, encoding: 'utf8', timeout: 60_000 })
  if (made.status !== 0) return fail(`board new in a folder of its own: ${made.status} ${made.stdout} ${made.stderr}`)
  const project = (name) => page.locator('[data-slot=page-header]').getByRole('button', { name: `Project: ${name}`, exact: true })
  const notice = page.locator('[data-slot=toast]')
  const root = asGit(folder)
  const listed = () => projectAt(app, folder)

  await app('PUT', '/app/prefs/projects.picked', shop)
  await app('POST', '/app/extensions/enable', { key: DESIGN })
  await page.evaluate(() => (location.hash = '#/extensions/design/design'))
  const design = await pageOf(page, 'design', 'Design', () => !!window.studio?.boards)
  await pressOn(page, project('shop'))
  await pressOn(page, page.getByRole('menuitem', { name: /^Open a folder/ }))
  const dialog = page.getByRole('dialog', { name: 'Open a folder' })
  const use = dialog.getByRole('button', { name: 'Use this folder' })
  await dialog.getByRole('option', { name: /^shop/ }).waitFor() // it begins beside the project of now
  await pressOn(page, dialog.getByRole('button', { name: 'Home', exact: true })) // a step of the path may be "home"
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

  // One question makes it a repository with a first commit, without what no commit should hold, and a run can start there.
  writeFileSync(join(folder, '.env'), 'KEY=1\n')
  await page.evaluate((id) => (location.hash = `#/projects/${id}/runs`), (await listed())?.id)
  const runs = page.locator('[data-slot=project-runs]')
  await pressOn(page, runs.getByRole('button', { name: 'Make it a repository' }))
  const asks = page.getByRole('alertdialog', { name: 'Make atlas a git repository?' })
  const takesIn = await shown(asks, /The first commit takes in \d+ files?, .* leaves out \.env\./)
  const itsLines = await shown(asks, /init .*\.gitignore.* add .* commit /)
  await picture('repository')
  await pressOn(page, asks.getByRole('button', { name: 'Make it one' }))
  const starts = await until(() => runs.getByRole('button', { name: 'New run here' }).count(), 60)
  const git = (...args) => spawnSync('git', ['-C', folder, ...args], { env, encoding: 'utf8', timeout: 60_000 }).stdout
  const holds = git('ls-files').trim().split('\n')
  const clean = git('status', '--porcelain') === ''
  const ignores = contentsOf(join(folder, '.gitignore'))
  if (!takesIn || !itsLines || !starts || !clean || ignores !== '.env\n' || !holds.includes('design/boards/harbour/board.json') || holds.includes('.env')) fail(`a folder made a repository: ${await asks.allInnerTexts()}; a run can start there ${!!starts}, nothing is left to commit ${clean}, the commit holds ${holds}, .gitignore ${JSON.stringify(ignores)}`)
  else step('one question makes it a git repository with a first commit, without its .env, and a run can start there')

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
