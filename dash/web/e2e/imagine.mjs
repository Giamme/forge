// Imagine's part of the extensions' end-to-end pass (extensions.mjs runs it): the extension as the index has it, added to
// the running app. Its own model weighs 3.9 GB and needs a graphics card, so ComfyUI draws here: a stand-in that answers as
// it does (comfy.mjs). A person draws, keeps a picture in the project and makes a heavy one light; a second window draws
// through the first; and an AI draws from a terminal, straight into the project. Then what a run of forge changed, and
// Imagine in the app's own pages.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { caller, openIn, pageOf, projectAt, serious, shown, until, worksIn } from './asks.mjs'
import { comfy, png } from './comfy.mjs'
import { drawn, pressOn, runFacts, tabThrough } from './hands.mjs'

const SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), '../../extensions/imagine')
const PANEL = 'iframe[data-extension=imagine][title="Imagine"]'
const MARK = 'trainedAlgorithmicMedia' // what a file says of itself that a model drew

// kindOf is what a file is, by its first bytes.
const kindOf = (file) => ({ '89504e47': 'png', '52494646': 'webp', ffd8ffe0: 'jpg', ffd8ffe1: 'jpg' })[file.subarray(0, 4).toString('hex')] ?? file.subarray(0, 4).toString('hex')

export async function imagine({ page, app, step, fail, shots, bin, env, projectDir, runDir, install, openFromPalette, manageExtension, axeIn, axe }) {
  const dir = join(dirname(projectDir), 'kettle') // SVG Studio's project, or one like it
  const at = (path) => join(dir, ...path.split('/'))
  const write = (path, content) => {
    mkdirSync(dirname(at(path)), { recursive: true })
    writeFileSync(at(path), content)
  }
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
  const about = async () => (await app('GET', '/app/extensions')).body?.extensions?.find((one) => one.key === 'user:imagine')
  write('site/images/teapots.png', png(1600, 800, 3, { level: 0 }))
  write('site/images/leaf.png', png(120, 120, 4))
  write('site/index.html', '<!doctype html>\n<img src="images/teapots.png" alt="Three teapots">\n')
  writeFileSync(join(runDir, 'repo'), `${dir}\n`)
  const project = await until(() => projectAt(app, dir))
  if (!project) throw new Error('the project to draw for is not listed')
  await page.evaluate((hash) => (location.hash = hash), `#/projects/${encodeURIComponent(project.id)}`)
  await page.locator('[data-slot=project-strip]').getByRole('heading', { name: 'kettle' }).waitFor({ timeout: 15_000 })
  await app('PUT', '/app/prefs/projects.picked', project.id)

  // ---- Its card, and the page while nothing can draw.
  let program = await comfy()
  const { port } = program
  await program.close()
  const box = mkdtempSync(join(tmpdir(), 'forge-dash-imagine-'))
  cpSync(SOURCE, join(box, 'imagine'), { recursive: true })
  const manifest = join(box, 'imagine', 'forge-extension.json')
  writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('"port": 8188', `"port": ${port}`))
  install(join(box, 'imagine'), 'imagine')
  rmSync(box, { recursive: true, force: true })
  if (!(await until(async () => (await about())?.state === 'consent'))) throw new Error(`Imagine did not show: ${JSON.stringify(await about())}`)
  await manageExtension('Imagine')
  const card = page.locator('[data-slot=extension-page]').getByRole('region', { name: 'Imagine asks to' })
  const says = await shown(card, /Bonsai Image 4B/)
  const untold = ['Apache-2.0', '3.9 GB', `Talk to ComfyUI on this computer, port ${port}`].filter((words) => !says?.includes(words))
  await picture('imagine-card')
  const wrongCard = await axeIn('[data-slot=extension-page]')
  if (untold.length || wrongCard.length) fail(`Imagine's card does not say ${untold.join(' | ')}; axe ${wrongCard.join('; ')}: ${says}`)
  await pressOn(page, card.getByRole('button', { name: 'Allow and turn on' }))
  const element = page.locator(PANEL)
  await openFromPalette('Open Imagine', element)
  const ready = () => window.studio?.loaded && window.studio.stands && window.studio.files
  let frame = await pageOf(page, 'imagine', 'Imagine', ready)
  const ask = (work, given) => frame.evaluate(work, given)
  const button = (name, exact = true) => frame.getByRole('button', { name, exact })
  const words = frame.getByRole('textbox', { name: 'What should be on the picture' })
  await pressOn(page, button(/^A small fishing harbor at dawn/, false))
  const sample = await words.inputValue()
  const lacks = await frame.locator('#ask .say').innerText()
  await picture('imagine-first')
  // Without a graphics card there is nothing to fetch; with one, the model is offered.
  if (!sample.startsWith('A small fishing harbor') || !/ComfyUI draws for Imagine too, while it runs/.test(lacks) || (await button('Draw').count()) || !/Get the model, 3\.9 GB|cannot run here/.test(lacks)) fail(`Imagine with nothing that draws: ${sample}; ${lacks}`)
  else step('while nothing can draw, Imagine says what would: ComfyUI, or a model of its own that is fetched when one asks for it')

  // ---- A picture by hand: its words, its look and its shape, then Enter.
  program = await comfy({ port, slow: 500 })
  const runs = await until(() => ask(() => window.studio.engine === 'comfyui'), 20)
  await words.fill('A red kettle on a wooden table')
  const pill = (n) => frame.locator('#ask .pill').nth(n)
  await pressOn(page, pill(0))
  await pressOn(page, frame.getByRole('radio', { name: 'Linocut' }))
  await pressOn(page, pill(1))
  await pressOn(page, frame.getByRole('radio', { name: /^Landscape/ }))
  await words.click()
  await page.keyboard.press('Enter')
  const order = frame.locator('.order')
  await order.waitFor({ timeout: 10_000 }).catch(() => {}) // the picture can be quicker than this looks
  const wall = frame.getByRole('listbox', { name: 'Made here' })
  const first = wall.getByRole('option', { name: 'A red kettle on a wooden table' }).first()
  await first.waitFor({ timeout: 30_000 })
  const loaded = await until(() => first.locator('img').evaluate((img) => img.naturalWidth))
  const [run] = program.asked
  const told = Object.values(run?.graph ?? {}).find((node) => node.inputs.text)?.inputs.text
  await picture('imagine-drawn')
  if (!runs || told !== 'A red kettle on a wooden table. Linocut print, bold carved lines, two ink colors on cream paper' || !(loaded > 0)) fail(`a picture by hand: ComfyUI found ${runs}, asked for ${told}, shown ${loaded}`)
  else step('words, a look and a shape make a picture: ComfyUI draws it as soon as it runs, and it stands on the wall')

  // ---- Kept in the project, in the shape that a chat shows of a link.
  await first.click()
  await frame.getByRole('textbox', { name: 'Name' }).fill('kettle-link')
  await frame.locator('#right').getByRole('combobox', { name: 'Shape' }).selectOption('link')
  await pressOn(page, frame.locator('#right').getByRole('radio', { name: 'JPEG' }))
  const sum = frame.locator('#right .sum')
  await until(async () => /^1200 × 624, .+B$/.test(await sum.innerText())) // the file is made while one chooses
  const weight = await sum.innerText()
  await picture('imagine-one')
  await pressOn(page, button('Keep it'))
  const link = at('site/images/kettle-link.jpg')
  const kept = await until(() => existsSync(link) && readFileSync(link))
  // The page reads its list anew when it hears of the file, and what was measured in the old one is then asked again.
  const size = (await until(() => ask(async () => {
    const { files } = window.studio
    await files.load()
    await files.measure()
    const { width, height, size: heavy } = files.find('site/images/kettle-link.jpg') ?? {}
    return width ? { width, height, heavy } : null
  }))) ?? {}
  if (!kept || kindOf(kept) !== 'jpg' || !kept.includes(MARK) || Math.abs(size.width / size.height - 1200 / 624) > 0.01 || !weight.startsWith(`${size.width} × ${size.height}, `)) fail(`a picture kept: ${kept && kindOf(kept)}, says what made it ${kept && kept.includes(MARK)}, ${JSON.stringify(size)}, told before ${weight}`)
  else step(`it is kept beside the project's own pictures, cut for a link, ${weight}, and its file says that a model drew it`)

  // ---- A heavy picture of the project gets light, and the question what names it goes to the app.
  await pressOn(page, frame.locator('#left').getByRole('button', { name: /^Heavy/ }))
  await frame.getByRole('option', { name: /^teapots\.png/ }).click()
  await until(() => ask(() => window.studio.making?.sum.there))
  const before = statSync(at('site/images/teapots.png')).size
  await frame.getByRole('slider', { name: 'Where the two pictures meet' }).press('Home')
  await picture('imagine-lighter')
  await pressOn(page, button('Replace'))
  const dialog = page.getByRole('alertdialog')
  const asks = await shown(dialog, /It is teapots\.webp now/)
  await pressOn(page, dialog.getByRole('button', { name: 'Cancel' }))
  const lighter = existsSync(at('site/images/teapots.webp')) && readFileSync(at('site/images/teapots.webp'))
  const wentAway = !existsSync(at('site/images/teapots.png'))
  await pressOn(page, page.getByRole('button', { name: /^Undo/ }).first())
  const back = await until(() => existsSync(at('site/images/teapots.png')) && !existsSync(at('site/images/teapots.webp')))
  const shows = await until(() => ask(() => window.studio.one === 'site/images/teapots.png'))
  if (!asks || !lighter || kindOf(lighter) !== 'webp' || !(lighter.length < before / 10) || lighter.includes(MARK) || !wentAway || !back || !shows) fail(`a heavy picture: asked ${asks}, ${before} bytes became ${lighter && lighter.length} of ${lighter && kindOf(lighter)}, the old one gone ${wentAway}, back ${!!back}, shown ${!!shows}`)
  else step(`a picture of ${(before / 1e6).toFixed(1)} MB is ${(lighter.length / 1e3).toFixed(0)} KB in its place, the app asks who changes the pages that name it, and Undo brings it back`)

  // ---- Another window of the app: only one page draws, and both see what comes of it.
  const other = await page.context().newPage()
  await other.goto(page.url())
  const second = await pageOf(other, 'imagine', 'Imagine', ready)
  await second.evaluate(() => window.studio.go('made'))
  const there = second.getByRole('textbox', { name: 'What should be on the picture' })
  await there.fill('A blue cup')
  await there.press('Enter')
  const has = (one) => until(() => one.evaluate(() => !window.studio.orders.length && window.studio.library.drawings[0]?.words === 'A blue cup'), 30)
  const [inOther, inFirst] = [await has(second), await has(frame)]
  const once = program.asked.filter(({ graph }) => Object.values(graph).some(({ inputs }) => /^A blue cup/.test(inputs.text))).length
  await other.close()
  if (!inOther || !inFirst || once !== 1) fail(`drawn from another window: seen there ${!!inOther}, here ${!!inFirst}, asked for ${once} times`)
  else step('another window draws too: it is drawn once, and both windows have it')

  // ---- An AI draws from a terminal, straight into the project, and takes it back.
  const call = caller({ bin, env, projectDir: dir, extension: 'imagine' })
  const made = await call('draw', { words: 'Tea leaves in warm water, seen from above', shape: 'banner', look: 'none', keep: 'site/images/leaves.webp' })
  const leaves = existsSync(at('site/images/leaves.webp')) && readFileSync(at('site/images/leaves.webp'))
  const [, seen] = /(\S+\.jpg)/.exec(made.text.split('\n').find((line) => /picture/i.test(line) && /\.jpg/.test(line)) ?? '') ?? []
  const looks = seen && existsSync(seen) && kindOf(readFileSync(seen))
  const [ref] = /^[a-z0-9]{4}-1/m.exec(made.text) ?? []
  await until(() => ask((id) => window.studio.library.find(id), ref))
  await ask((id) => window.studio.open(id), ref)
  const author = await shown(frame.locator('#right dl'), /For Claude Code/)
  await picture('imagine-ai')
  const refused = await call('draw', { words: 'Something else', keep: 'site/images/leaves.webp' })
  const heavy = await call('pictures', { heavy: true })
  const undone = await call('undo', {})
  if (made.code !== 0 || !leaves || kindOf(leaves) !== 'webp' || !leaves.includes(MARK) || looks !== 'jpg' || !author || refused.code === 0 || !/is there already/.test(refused.text) || !/teapots\.png: 1600 × 800/.test(heavy.text) || undone.code !== 0 || existsSync(at('site/images/leaves.webp'))) {
    fail(`an AI's picture: ${made.code} ${made.text}; its file ${leaves && kindOf(leaves)}, the picture it sees ${seen} ${looks}, in its name ${!!author}; again ${refused.code} ${refused.text}; heavy ones ${heavy.text}; undo ${undone.code} ${undone.text}`)
  } else step(`an AI draws into the project from a terminal, and looks at what it drew: ${made.text.split('\n').find((line) => line.startsWith('site/'))}`)

  // ---- Stopped, it leaves nothing, and ComfyUI hears of it.
  program.hold = true
  await ask(() => window.studio.go('made'))
  await words.fill('A green cup')
  await words.press('Enter')
  await until(() => program.asked.some(({ graph }) => Object.values(graph).some(({ inputs }) => /^A green cup/.test(inputs.text))))
  await pressOn(page, button('Stop'))
  const stopped = await until(() => program.stopped.length === 1)
  const empty = await until(() => ask(() => !window.studio.orders.length && !window.studio.library.drawings.some((one) => one.words === 'A green cup')))
  program.hold = false
  if (!stopped || !empty) fail(`Stop: ComfyUI heard ${!!stopped}, nothing left ${!!empty}`)
  else step('Stop ends a drawing here and in ComfyUI')

  // ---- Every place, for a keyboard and a screen reader, light and dark.
  const places = {
    wall: () => ask(() => window.studio.go('made')),
    looks: () => pressOn(page, pill(0)),
    shapes: async () => {
      await page.keyboard.press('Escape')
      await pressOn(page, pill(1))
    },
    by: async () => {
      await page.keyboard.press('Escape')
      await pressOn(page, frame.getByRole('button', { name: /ComfyUI/ }))
      await until(() => frame.locator('.by-pop fd-select').count())
    },
    one: async () => {
      await page.keyboard.press('Escape')
      await ask((id) => window.studio.open(id), ref)
      await until(() => ask(() => window.studio.making?.sum.there))
    },
    files: () => ask(() => window.studio.go('files')),
    file: async () => {
      await ask(() => window.studio.open('site/images/teapots.png'))
      await until(() => ask(() => window.studio.making?.sum.there))
    },
  }
  for (const mode of ['light', 'dark']) {
    await app('PUT', '/app/prefs/theme', mode)
    await frame.waitForFunction((m) => document.documentElement.dataset.theme === m, mode, { timeout: 10_000, polling: 100 })
    for (const [name, go] of Object.entries(places)) {
      await go()
      await drawn(frame)
      const found = await serious(frame, axe)
      if (found.length) fail(`Imagine's ${name}, ${mode}: axe ${found.join('; ')}`)
      await picture(`imagine-${name}-${mode}`)
    }
  }
  await ask(() => window.studio.go('made'))
  await drawn(frame)
  const passed = await tabThrough(page, await frame.frameElement())
  if (passed.wrong) fail(`the Tab key in Imagine: ${passed.wrong}`)
  else step(`every place of Imagine passes axe, light and dark, and Tab goes through and out of it (to "${passed.after}")`)
  await program.close()
  await inTheApp({ page, app, step, fail, picture, env, projectDir, runDir, axe })
  // It stays on: an app that may only look turns nothing on (imagineLocked). The next part works in the project it had.
  const usual = await projectAt(app, projectDir)
  await app('PUT', '/app/prefs/projects.picked', usual.id)
}

// inTheApp looks at Imagine in the app's own pages, in a project of its own: a run shows the pictures it changed, and one
// opens as it was and as it is; the project shows its own; and one of them goes with a message.
async function inTheApp({ page, app, step, fail, picture, env, projectDir, runDir, axe }) {
  const dir = join(dirname(projectDir), 'gallery')
  const at = (path) => join(dir, ...path.split('/'))
  const git = (...args) => {
    const got = spawnSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, env, encoding: 'utf8', timeout: 60_000 })
    if (got.status !== 0) throw new Error(`git ${args.join(' ')}: ${got.stderr || got.error}`)
    return got.stdout.trim()
  }
  const commits = (message) => {
    git('add', '-A')
    git('commit', '-q', '-m', message)
    return git('rev-parse', 'HEAD')
  }
  const put = (files) => Object.entries(files).forEach(([path, file]) => writeFileSync(at(path), file))
  mkdirSync(at('public'), { recursive: true })
  put({ 'public/harbor.png': png(1200, 600, 5, { level: 0 }), 'public/header.png': png(900, 600, 6), 'public/old.png': png(300, 200, 7), 'public/kiln.png': png(600, 600, 8) })
  git('init', '-q', '-b', 'main')
  git('config', 'core.autocrlf', 'false')
  const base = commits('A place to start')
  const id = readFileSync(join(runDir, 'run_id'), 'utf8').trim()
  git('checkout', '-q', '-b', `forge/${id}-integration`)
  put({ 'public/harbor.png': png(1200, 600, 5), 'public/header.png': png(1200, 400, 6), 'public/lamp.png': png(640, 480, 9) })
  rmSync(at('public/old.png'))
  commits('forge: merge pictures')
  git('checkout', '-q', 'main')
  // The run works elsewhere for as long as this part lasts.
  const own = ['repo', 'repo.identity', 'integration.base'].map((name) => join(runDir, name)).map((path) => [path, existsSync(path) ? readFileSync(path) : null])
  worksIn(runDir, dir, 'main')
  writeFileSync(join(runDir, 'integration.base'), `${base}\n`)
  const project = await until(() => projectAt(app, dir))
  if (!project) throw new Error('the project with the pictures is not listed')
  const goTo = (address) => page.evaluate((hash) => (location.hash = hash), address)
  await goTo(`#/projects/${encodeURIComponent(project.id)}/runs`)
  await page.locator('[data-slot=project-strip]').getByRole('heading', { name: 'gallery' }).waitFor({ timeout: 15_000 })
  await app('PUT', '/app/prefs/projects.picked', project.id)
  // sectionOf is Imagine's part of a page of the app, once each picture in it is there.
  const sectionOf = async (piece) => {
    const section = page.locator(`[data-slot=piece-section][data-piece="imagine/${piece}"]`)
    await section.scrollIntoViewIfNeeded({ timeout: 15_000 })
    const inner = await (await section.locator('iframe').elementHandle()).contentFrame()
    await inner.waitForFunction(() => document.querySelectorAll('.shot').length > 0 && [...document.querySelectorAll('.looks > span')].every((one) => one.querySelector('img')?.naturalWidth), null, { timeout: 30_000, polling: 100 })
    const says = await inner.locator('.shot').evaluateAll((all) => all.map((one) => one.textContent.replace(/\s+/g, ' ').trim()))
    return { inner, says, axed: await serious(inner, axe) }
  }
  const opened = async (key) => {
    const frame = await pageOf(page, 'imagine', 'Imagine', () => window.studio?.loaded)
    return { frame, there: await until(() => frame.evaluate((one) => window.studio.one === one, key)) }
  }

  const ofProject = await sectionOf('pictures')
  await picture('imagine-project')
  await pressOn(page, ofProject.inner.getByRole('button', { name: /^kiln\.png/ }))
  const its = await opened('public/kiln.png')
  if (ofProject.says.map((one) => one.split(' ')[0]).toSorted().join() !== 'harbor.png,header.png,kiln.png,old.png' || !its.there || ofProject.axed.length) fail(`a project's pictures: ${ofProject.says.join(' | ')}, opened ${its.there}, axe ${ofProject.axed.join('; ')}`)
  else step(`a project shows its ${ofProject.says.length} pictures on its page, and a press opens one`)

  const key = ((await app('GET', '/api/runs')).body?.runs ?? []).find((one) => resolve(one.path) === resolve(runDir))?.key
  await goTo(`#/runs/${encodeURIComponent(key)}`)
  await runFacts(page)
  const ofRun = await sectionOf('changed')
  await picture('imagine-run-section')
  await pressOn(page, ofRun.inner.getByRole('button', { name: /^harbor\.png/ }))
  const { frame, there } = await opened('//public/harbor.png')
  const line = frame.getByRole('slider', { name: 'Where the two pictures meet' })
  await line.waitFor({ state: 'attached', timeout: 15_000 }) // it is a line, without a width of its own
  await line.press('End')
  const old = await until(async () => (await line.getAttribute('aria-valuenow')) === '100')
  const lighter = await shown(frame.locator('#right .sum'), /% lighter/)
  await drawn(frame)
  await picture('imagine-run')
  const axed = [...ofRun.axed, ...(await serious(frame, axe))]
  // The other one has another shape by now: its two stand beside each other.
  await frame.locator('#one').getByRole('button', { name: 'The next one' }).click()
  const beside = await until(() => frame.evaluate(() => window.studio.one === '//public/header.png' && document.querySelectorAll('#one .both > .paper img').length === 2))
  await frame.getByRole('button', { name: 'Back to all', exact: true }).or(frame.locator('#one > .bar > .fd-key')).first().click()
  const wall = await until(() => frame.evaluate(() => document.querySelectorAll('#wall [role="option"]').length === 4))
  await drawn(frame)
  await picture('imagine-run-wall')
  axed.push(...(await serious(frame, axe)))
  const became = ofRun.says.map((one) => one.replace(/[\d.,]+ (bytes|KB|MB)/g, '…'))
  if (became.join('|') !== 'harbor.png … → …|header.png … → …|lamp.png New, …|old.png Gone, …' || !there || !old || !lighter || !beside || !wall || axed.length) fail(`the pictures that a run changed: ${JSON.stringify({ says: ofRun.says, there, old, lighter, beside, wall, axed })}`)
  else step(`a run shows the pictures it changed: one opens with how it was over how it is, ${/\d+ % lighter/.exec(lighter)}, and one of another shape side by side`)

  await goTo('#/new')
  const newRun = page.getByRole('group', { name: 'Start a run' })
  const goes = newRun.getByRole('list', { name: 'Goes with the message' })
  await newRun.getByRole('button', { name: /^Repository |^Pick a repository$/ }).click()
  await page.getByRole('dialog', { name: 'In the repository' }).getByRole('button', { name: 'gallery', exact: true }).click()
  await newRun.locator('[data-piece="imagine/attach"]').click()
  const picks = page.frameLocator('iframe[data-piece="imagine/attach"]')
  await pressOn(page, picks.getByRole('button', { name: /^kiln\.png/ }))
  await pressOn(page, picks.getByRole('button', { name: /^A red kettle on a wooden table/ }).first())
  await picture('imagine-attach')
  await pressOn(page, picks.getByRole('button', { name: 'Attach 2 pictures', exact: true }))
  const attached = await until(async () => (await goes.count()) && /kiln\.png.*with 2 pictures|with 2 pictures.*kiln\.png/s.test(await newRun.innerText()), 20)
  await picture('imagine-attached')
  if (!attached) fail(`pictures picked over a message are not on it: ${(await newRun.innerText()).replace(/\s+/g, ' ').slice(0, 300)}`)
  else step('a picture that was drawn here and one of the project, picked over a message, go with it')
  for (const name of [/^Leave out kiln\.png/, /^Leave out A red kettle/]) await goes.getByRole('button', { name }).first().click()
  for (const [path, file] of own) file ? writeFileSync(path, file) : rmSync(path, { force: true })
}

// imagineLocked is for an app that was started to look only: everything that was drawn is there, and neither a hand nor an
// AI draws or changes a file.
export async function imagineLocked({ page, step, fail, bin, env, projectDir }) {
  const dir = join(dirname(projectDir), 'kettle')
  const frame = await openIn({ page, bin, env, dir, key: 'user:imagine', panel: 'imagine', title: 'Imagine', ready: () => window.studio?.loaded && window.studio.files && window.studio.library.drawings.length }, '--read-only')
  const wall = frame.getByRole('listbox', { name: 'Made here' })
  await wall.getByRole('option').first().waitFor({ timeout: 10_000 })
  await frame.evaluate(() => window.studio.open('site/images/teapots.png'))
  await until(() => frame.evaluate(() => window.studio.making?.sum.there))
  const replaces = await frame.getByRole('button', { name: 'Replace', exact: true }).isEnabled()
  const call = caller({ bin, env, projectDir: dir, extension: 'imagine' })
  const [lists, draws] = [await call('made', {}), await call('draw', { words: 'A cup' })]
  if (replaces || lists.code !== 0 || !/A blue cup/.test(lists.text) || draws.code === 0) fail(`to look only: Replace ${replaces}, listed ${lists.code} ${lists.text.slice(0, 200)}, drew ${draws.code} ${draws.text.slice(0, 300)}`)
  else step(`started to look only, what was drawn is there, and neither a hand nor an AI changes anything (${draws.text.trim().split('\n').pop()})`)
}
