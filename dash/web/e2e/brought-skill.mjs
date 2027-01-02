// brought-skill.mjs: the skill that an extension brings for the person's agents in a terminal. It comes with the card's one key,
// into the folders the card names; an update of the extension shows what is different in it, and waits; a copy that was changed
// by hand outlives both the update and the removal, which takes the others along. For the extensions' pass (extensions.mjs
// runs it), whose home is a folder of its own and whose harnesses are stand-ins.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ended, shown, until } from './asks.mjs'
import { pressOn } from './hands.mjs'

export async function broughtSkill({ page, step, fail, shots, bin, env, box, home, dash, install, manageExtension, axeIn }) {
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `brought-skill-${name}.png`) }))
  const drafts = join(box, 'drafts')
  mkdirSync(drafts, { recursive: true })
  const made = spawnSync(bin, ['ext', 'new', 'Logbook', '--in', drafts, '--template', 'app'], { env, encoding: 'utf8', timeout: 60_000 })
  if (made.status !== 0) return fail(`ext new: ${made.status} ${made.stdout} ${made.stderr}`)
  install(join(drafts, 'logbook'), 'logbook')
  const inClaude = join(home, '.claude', 'skills', 'logbook', 'SKILL.md')
  const inCodex = join(home, '.codex', 'skills', 'logbook', 'SKILL.md')
  const says = (file, text) => existsSync(file) && readFileSync(file, 'utf8').includes(text)
  const part = page.locator('[data-slot=extension-skill]')
  const dialog = page.getByRole('alertdialog')
  // confirms presses a key of the dialog once it can be pressed: until its command is prepared, which takes a slow computer a
  // moment, a press on it is for nothing.
  const confirms = async (name) => {
    const key = dialog.getByRole('button', { name, exact: true })
    await until(() => key.isEnabled({ timeout: 500 }).catch(() => false), 30)
    await pressOn(page, key)
  }

  await manageExtension('Logbook')
  const offer = page.locator('[data-slot=skill-offer]')
  const ticked = await until(() => offer.getByRole('checkbox', { name: /Add its skill to your agents/ }).isChecked())
  const places = await offer.getByRole('list', { name: 'Where it goes' }).innerText()
  await picture('card')
  const violations = await axeIn('[data-slot=consent-card]')
  await pressOn(page, page.getByRole('button', { name: 'Allow and turn on' }))
  const there = await until(() => says(inClaude, 'name: logbook') && says(inCodex, 'name: logbook'), 60)
  if (!ticked || !/skills.logbook for claude/.test(places) || !/skills.logbook for codex/.test(places)) fail(`the skill on the card: ticked ${ticked}, places ${places}`)
  else if (violations.length) fail(`the skill on the card: axe ${violations.join('; ')}`)
  else if (!there || !(await shown(part, /Your agents have it\./))) fail(`the skill did not come with the card's key: ${await part.innerText()}`)
  else step('an extension that is allowed puts its skill where the card said, for claude and codex')

  // Its own copy in claude's folder is the person's from here on.
  writeFileSync(inClaude, `${readFileSync(inClaude, 'utf8')}\nMine.\n`)
  const source = join(dash, 'extensions', 'logbook', 'skills', 'logbook', 'SKILL.md')
  writeFileSync(source, `${readFileSync(source, 'utf8')}\nSign each note.\n`)
  const update = part.getByRole('button', { name: 'Update it…' })
  const waits = await until(() => update.count(), 60)
  const untold = !says(inCodex, 'Sign each note.')
  await picture('update')
  await pressOn(page, update)
  await confirms('Update it')
  const updated = await until(() => says(inCodex, 'Sign each note.'), 60)
  await ended(dialog) // a moment after its files are there
  await confirms('Close')
  // A press as the last question goes may come to that one still, and then nothing asks (Linux CI).
  await dialog.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {})
  if (!waits || !untold || !updated) fail(`an update of the skill: it waits ${!!waits}, unasked it changed nothing ${untold}, asked it came ${!!updated}`)
  else if (!says(inClaude, 'Mine.') || says(inClaude, 'Sign each note.')) fail('an update wrote over the copy that was changed by hand')
  else step('a changed skill waits on the page with what is different, and leaves the copy that was changed by hand')

  for (let i = 0; i < 3 && !(await dialog.count()); i++) {
    await pressOn(page, page.getByRole('button', { name: 'Remove…' }))
    await until(() => dialog.count(), 5)
  }
  const told = (await shown(dialog, /Its skill goes from your agents too/)) && (await shown(dialog, /was changed by hand, so it stays/))
  await picture('remove')
  await confirms('Remove')
  const gone = await until(() => !existsSync(join(dash, 'extensions', 'logbook')) && !existsSync(inCodex), 60)
  if (!told || !gone || !says(inClaude, 'Mine.')) fail(`the skill at a removal: told ${told}, gone ${!!gone}, mine kept ${says(inClaude, 'Mine.')}`)
  else step('a removal takes the skill along, but for the copy that was changed by hand')
}
