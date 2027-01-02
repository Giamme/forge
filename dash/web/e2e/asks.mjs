// What the steps of the extensions share: waiting without a locator that waits by itself, an extension's page in a
// project and its part of a page of the app, a run that has changed files, the app's dialog before a command, an AI's call
// of a tool, and what axe finds in a frame.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { onScreen, pressOn, still, until as tries } from './hands.mjs'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

// until asks until there is an answer: 10 seconds, unless it is given more.
export const until = (look, seconds = 10) => tries(look, seconds * 10)

// shown is the text of something, once it fits.
export const shown = (locator, fits, seconds) => until(async () => {
  const text = (await locator.allInnerTexts()).join('\n').replace(/\s+/g, ' ')
  return fits.test(text) && text
}, seconds)

// asGit is a folder's path as git writes it, and so forge: with / on Windows too.
export const asGit = (dir) => dir.replaceAll(sep, '/')

// worksIn has what forge keeps of a run say that it works in the folder at dir, on a branch.
export function worksIn(runDir, dir, branch) {
  writeFileSync(join(runDir, 'repo'), `${dir}\n`)
  writeFileSync(join(runDir, 'repo.identity'), JSON.stringify({ root: asGit(dir), branch }))
}

// projectAt is the project of the folder at dir, as the app lists it.
export const projectAt = async (app, dir) => ((await app('GET', '/api/projects')).body?.projects ?? []).find((one) => one.root === asGit(dir))

// changedBy makes a project of its own, at dir, some of whose files a run has changed: begins are the ones it began with,
// and makes what is others on its branch, each by its path, null for one that went. It answers the project and the run as
// the app has them, and back, with which the run works again where it did.
export async function changedBy(runDir, { app, env, dir, begins, makes }) {
  const git = (...args) => {
    const got = spawnSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, env, encoding: 'utf8', timeout: 60_000 })
    if (got.status !== 0) throw new Error(`git ${args.join(' ')}: ${got.stderr || got.error}`)
    return got.stdout.trim()
  }
  const commit = (message, files) => {
    for (const [path, file] of Object.entries(files)) {
      const at = join(dir, ...path.split('/'))
      mkdirSync(dirname(at), { recursive: true })
      if (file === null) rmSync(at)
      else writeFileSync(at, file)
    }
    git('add', '-A')
    git('commit', '-q', '-m', message)
    return git('rev-parse', 'HEAD')
  }
  mkdirSync(dir, { recursive: true })
  git('init', '-q', '-b', 'main')
  git('config', 'core.autocrlf', 'false')
  const base = commit('A place to start', begins)
  git('checkout', '-q', '-b', `forge/${readFileSync(join(runDir, 'run_id'), 'utf8').trim()}-integration`)
  commit('forge: merge the work', makes)
  git('checkout', '-q', 'main')
  const own = ['repo', 'repo.identity', 'integration.base'].map((name) => join(runDir, name)).map((path) => [path, existsSync(path) ? readFileSync(path) : null])
  worksIn(runDir, dir, 'main')
  writeFileSync(join(runDir, 'integration.base'), `${base}\n`)
  const project = await until(() => projectAt(app, dir))
  if (!project) throw new Error(`the project in ${dir} is not listed`)
  const { key } = (await app('GET', '/api/runs')).body.runs.find((one) => resolve(one.path) === resolve(runDir))
  return { project, run: key, back: () => own.forEach(([path, file]) => (file ? writeFileSync(path, file) : rmSync(path, { force: true }))) }
}

// sectionOf is what an extension shows in a page of the app's own, once it is there, ready says so, and its section is as high
// as it wants to be. The section grows as its page draws, and a picture is read only once one sees its place: so this goes on
// scrolling to it. It takes less room only a moment later, and its keys move: a press on one of them came to the key above it.
// The app waits with that for a pointer on the section, but a driven browser does not tell the app of one that is in the page.
export async function sectionOf(page, piece, ready) {
  const section = page.locator(`[data-slot=piece-section][data-piece="${piece}"]`)
  const inSight = () => section.scrollIntoViewIfNeeded({ timeout: 15_000 })
  await inSight()
  const frame = await (await section.locator('iframe').elementHandle()).contentFrame()
  const isReady = () => frame.waitForFunction(ready, null, { timeout: 1000, polling: 100 })
  for (let tries = 1; tries < 30 && !(await isReady().catch(() => null)); tries++) await inSight()
  await isReady()
  await page.mouse.move(0, 0) // off the section, if the app last heard of it there
  await until(() => frame.evaluate(asHigh))
  return frame
}

// asHigh says in a section's page whether the section is as high as the page wants it: from 24 to 320 pixels (PieceSections.tsx).
function asHigh() {
  const { marginTop, marginBottom } = getComputedStyle(document.body)
  const wanted = document.body.getBoundingClientRect().height + parseFloat(marginTop) + parseFloat(marginBottom)
  return Math.abs(innerHeight - Math.min(Math.max(wanted, 24), 320)) < 2
}

// attachFrom opens what an extension offers for a message, as a person does: in the list behind the "@" key of the composer.
// It answers the page to pick from.
export async function attachFrom(composer, piece) {
  const page = composer.page()
  const row = page.locator(`[data-slot=point-list] [data-piece="${piece}"]`)
  await composer.getByRole('button', { name: /^Point at / }).click()
  if (!(await until(async () => row.count()))) throw new Error(`nothing behind "@" offers ${piece}`)
  await row.click()
  return page.frameLocator(`iframe[data-piece="${piece}"]`)
}

// toProject goes to the page of a project that changedBy made, once its run stands there. The project is listed a moment
// before its run: the page says until then that there is none, and what is below moves as the run comes in.
export async function toProject({ page, app }, project) {
  await page.evaluate((hash) => (location.hash = hash), `#/projects/${encodeURIComponent(project.id)}/runs`)
  await page.locator('[data-slot=project-strip]').getByRole('heading', { name: project.name }).waitFor({ timeout: 15_000 })
  await page.locator('[data-slot=project-runs] [data-slot=data-grid]').waitFor({ timeout: 15_000 })
  await app('PUT', '/app/prefs/projects.picked', project.id)
}

// pageOf is the page of an extension's panel in the app, once it is there and ready says so. The panel can be laid
// out anew, with a new frame: ask again after each way there. One that is laid out anew right now has none for a moment,
// and the page that one comes from can hold a panel with the same title, which goes while this waits for it.
export async function pageOf(page, extension, title, ready) {
  const element = page.locator(`iframe[data-extension=${extension}][title="${title}"]`)
  for (let tries = 1; ; tries++) {
    const frame = await until(async () => (await element.count()) === 1 && (await element.elementHandle())?.contentFrame(), 15)
    if (!frame) throw new Error(`${title} has no page`)
    try {
      await frame.waitForFunction(ready, null, { timeout: 30_000, polling: 100 })
      await onScreen(element)
      return frame
    } catch (error) {
      if (tries === 3 || !frame.isDetached()) throw error
    }
  }
}

// openIn has the app as it runs now show the page of an extension (`key`, its `panel` and that one's `title`) in the
// project at `dir`. `how` is how the app was started last, else `open` would start another in its place.
export async function openIn({ page, bin, env, dir, key, panel, title, ready }, ...how) {
  const link = new URL(spawnSync(bin, ['open', '--no-browser', ...how], { env, cwd: dir, encoding: 'utf8', timeout: 60_000 }).stdout.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/)[0])
  const ask = (method, path, body) => fetch(link.origin + path, { method, headers: { 'X-Forge-Dash-Token': link.searchParams.get('token'), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then((answer) => answer.json())
  // Forge's data can come a while after the app itself.
  const id = await until(async () => (await ask('GET', '/api/projects')).projects?.find((one) => one.root === asGit(dir))?.id, 30)
  await ask('PUT', '/app/prefs/projects.picked', id)
  await ask('POST', '/app/extensions/enable', { key })
  const extension = key.split(':')[1]
  await page.evaluate((hash) => (location.hash = hash), `#/extensions/${extension}/${panel}`)
  return pageOf(page, extension, title, ready)
}

// serious is what axe finds in a frame, in the app's look of now.
export async function serious(frame, axe) {
  await still(frame)
  await frame.evaluate(axe.source)
  return frame.evaluate(async (tags) => {
    const { violations } = await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })
    return violations.filter((one) => /critical|serious/.test(one.impact)).map((one) => `${one.id}: ${one.nodes.slice(0, 3).map((node) => node.target.join(' ')).join(', ')}`)
  }, TAGS)
}

// toldInContrast looks at a frame in high contrast, where the system takes every fill away, and says what nobody could
// see there: rings are the places that need a line around them, kept those that need a colour of their own.
export async function toldInContrast(frame, rings, kept) {
  const wrong = []
  for (const [places, fits] of [
    [rings, ({ outlineStyle, outlineWidth }) => outlineStyle === 'solid' && parseFloat(outlineWidth) >= 2],
    [kept, ({ forcedColorAdjust, backgroundColor, backgroundImage }) => forcedColorAdjust === 'none' && (backgroundImage !== 'none' || !/, 0\)$/.test(backgroundColor))],
  ]) {
    for (const [name, selector] of Object.entries(places)) {
      const look = await until(() => frame.evaluate((one) => {
        const at = matchMedia('(forced-colors: active)').matches && document.querySelector(one)
        if (!at) return null
        const { outlineStyle, outlineWidth, forcedColorAdjust, backgroundColor, backgroundImage } = getComputedStyle(at)
        return { outlineStyle, outlineWidth, forcedColorAdjust, backgroundColor, backgroundImage }
      }, selector))
      if (!look || !fits(look)) wrong.push(`${name}: ${look ? JSON.stringify(look) : 'not there'}`)
    }
  }
  return wrong
}

// caller calls a tool of an extension as an AI in any harness does: {code, text}.
export const caller = ({ bin, env, projectDir, extension }) => (tool, fields) => new Promise((done) => {
  const child = spawn(bin, ['ext', 'call', `${extension}__${tool}`, '--project', projectDir, '--by', 'Claude Code', '--fields', '-'], { env, stdio: ['pipe', 'pipe', 'pipe'] })
  let text = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (text += chunk))
  child.on('close', (code) => done({ code, text }))
  child.stdin.end(JSON.stringify(fields))
})

// ended waits for the command of the app's dialog to be over, and answers with how it ended. Up to 60 s: on a macOS runner a
// change has waited long behind the panels' reads. The dialog's Close before that would let the command go on alone, and it
// moves to the first key's place as the command ends: a press that was on its way to it comes to nothing (Windows CI).
export const ended = (dialog) => until(async () => {
  const [says] = await dialog.locator('[data-slot=command-state]').last().allInnerTexts()
  return /^(Done|Failed|Stopped|Not run|Did not start)/.test(says) && says
}, 60)

// asker answers the app's dialog before a command: {shown, cancel, run}.
export function asker({ page, runIn }) {
  const dialog = page.getByRole('alertdialog')
  const words = () => dialog.allInnerTexts().then((all) => all.join('\n').replace(/\s+/g, ' '))
  const gone = () => until(async () => !(await dialog.count()))
  return {
    words,
    // shown is what the dialog says, once the line is in it.
    async shown(line) {
      const there = await until(async () => (await words()).includes(line), 20)
      if (!there) throw new Error(`no dialog asks to run ${line}: ${(await words()) || 'there is none'}`)
      return words()
    },
    async cancel() {
      await pressOn(page, dialog.getByRole('button', { name: 'Cancel' }))
      await gone()
    },
    // run has the command run, waits for its end and closes the dialog.
    async run(what) {
      await runIn(dialog, what)
      if ((await ended(dialog)) !== 'Done') throw new Error(`${what} did not go well: ${await words()}`)
      await pressOn(page, dialog.getByRole('button', { name: 'Close' }))
      await gone()
    },
  }
}

// remove takes files and folders away. On Windows one that the app is just reading cannot go for a moment. Node's own tries
// (maxRetries) are for a folder that was found not to be empty: one that is busy at once throws at once. So this tries again.
export function remove(...paths) {
  for (const path of paths) {
    for (let left = 25; ; left--) {
      try {
        rmSync(path, { recursive: true, force: true })
        break
      } catch (error) {
        if (!left || !['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes(error.code)) throw error
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200)
      }
    }
  }
}

// mine is a field in the app's own page, for a pass to type in while a page of an extension would have the keys.
export const mine = `document.body.append(Object.assign(document.createElement('textarea'), { id: 'mine', style: 'position: fixed; top: 0; left: 50%; z-index: 99' }))`

// heldBack says whether a try of the hostile extension came to what it should (fixtures/hostile/probe.js): each way out of its
// frame is blocked, and what every page may do works.
export const heldBack = ([name, outcome]) => outcome === (['own files', 'hello'].includes(name) || name.startsWith('bridge: ') ? 'open' : 'blocked')
