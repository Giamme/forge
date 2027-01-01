// SVG Studio's part of the extensions' end-to-end pass (extensions.mjs runs it): a project with hundreds of drawings, on
// the wall and on the canvas of the real app. Nothing of a hostile drawing runs or loads in either. What a person does by
// hand and what an AI does with the tools lands in the same files as small changes, and both can be taken back. New
// drawings come from a picture and from words, one drawing becomes the icons of an app, and the app's own pages show what
// a run did to them, before and after.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { attachFrom, caller, openIn, pageOf, projectAt, remove, serious, shown, toldInContrast, until, worksIn } from './asks.mjs'
import { drawn, pace, pasteOn, pressOn, runFacts, still, tabThrough } from './hands.mjs'
import { pageTabs } from './page-tabs.mjs'

const FAR = 'https://example.invalid'
const PANEL = 'iframe[data-extension=svg][title="SVG Studio"]'
const json = (value) => `${JSON.stringify(value, null, 2)}\n`

// ---- the project: a shop for tea, with its icons, its mark, and the many drawings of its labels

const icon = (...lines) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">\n${lines.map((line) => `  ${line}\n`).join('')}</svg>\n`

const FILES = {
  'src/icons/bag.svg': icon('<path id="bag" d="M5 8h14l1 12H4z" />', '<path id="handles" d="M9 8V7a3 3 0 0 1 6 0v1" />'),
  'src/icons/clock.svg': icon('<circle id="face" cx="12" cy="12" r="9" />', '<path id="hands" d="M12 7v5l3 2" />'),
  'src/icons/cup.svg': icon('<path id="cup" d="M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" />', '<path id="ear" d="M16 11h1.500a2.500 2.500 0 0 1 0 5H16" />', '<path id="steam" d="M9 3v2M13 3v2" />'),
  'src/icons/heart.svg': icon('<path id="heart" d="M12 20l-7.500-7.500a4.600 4.600 0 0 1 7.500-5 4.600 4.600 0 0 1 7.500 5z" />'),
  'src/icons/kettle.svg': icon('<path id="pot" d="M5 12h12v5a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z" />', '<path id="spout" d="M17 15l4-4" />', '<path id="handle" d="M6 12a5 5 0 0 1 10 0" />', '<path id="knob" d="M11 4v3" />'),
  'src/icons/leaf.svg': icon('<path id="leaf" d="M5 19C4 10 9 5 19 5c0 10-5 15-14 14z" />', '<path id="vein" d="M5 19l8-8" />'),
  'src/icons/pin.svg': icon('<path id="pin" d="M12 21c-4-5-6-8-6-11a6 6 0 0 1 12 0c0 3-2 6-6 11z" />', '<circle id="eye" cx="12" cy="10" r="2" />'),
  'brand/logo.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
  <title>Kettle</title>
  <path id="cup" fill="#1f7a5c" d="M16 40h52v18a20 20 0 0 1-20 20H36a20 20 0 0 1-20-20z" />
  <path id="ear" fill="none" stroke="#1f7a5c" stroke-width="7" d="M68 47h4a10 10 0 0 1 0 20h-7" />
  <path id="leaf" fill="#f2b33d" d="M40 33c-4-13 3-21 17-22 1 13-5 21-17 22z" />
</svg>
`,
  // Everything in a drawing that runs or loads without a script of its own. On the wall it is a picture. The canvas
  // shares the studio's page, so there nothing of it may do either.
  'public/hostile.svg': `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 48 48" onload="window.owned = 'load'">
  <script>window.owned = 'script'</script>
  <script href="${FAR}/far.js" />
  <style>@import url("${FAR}/import.css"); @font-face { font-family: Far; src: url("${FAR}/far.woff2") } #ground { fill: url("${FAR}/paint.svg#a") } text { font-family: Far }</style>
  <rect id="ground" width="48" height="48" fill="url(${FAR}/ground.svg#a) #e6efe9" />
  <rect id="calm" x="4" y="4" width="18" height="18" fill="#1f7a5c" onclick="window.owned = 'click'" onpointerdown="window.owned = 'down'" onmouseover="window.owned = 'over'" />
  <a href="javascript:window.owned = 'link'"><circle id="link" cx="35" cy="13" r="8" fill="#f2b33d" /></a>
  <image href="${FAR}/a.png" width="8" height="8" onerror="window.owned = 'image'" />
  <image xlink:href="${FAR}/b.png" width="8" height="8" />
  <use href="${FAR}/c.svg#x" />
  <text id="words" x="4" y="36" font-size="6">Nothing of it runs</text>
  <foreignObject y="38" width="48" height="10"><iframe xmlns="http://www.w3.org/1999/xhtml" src="${FAR}/frame" srcdoc="&lt;script>parent.owned = 'srcdoc'&lt;/script>"></iframe><img xmlns="http://www.w3.org/1999/xhtml" src="${FAR}/d.png" onerror="window.owned = 'img'" /><video xmlns="http://www.w3.org/1999/xhtml" autoplay="" src="${FAR}/film.mp4"></video></foreignObject>
  <animate href="#calm" attributeName="x" values="4;6;4" dur="1s" repeatCount="indefinite" onbegin="window.owned = 'animation'" />
  <set href="#link" attributeName="href" to="javascript:window.owned = 'set'" />
</svg>
`,
}
// A sign whose word is lost on a dark ground, with a leaf that goes from one colour to another.
const SIGN = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 30">
  <defs>
    <linearGradient id="tint" gradientUnits="userSpaceOnUse" x1="2" y1="15" x2="28" y2="15"><stop stop-color="#1f7a5c" /><stop offset="1" stop-color="#f2b33d" /></linearGradient>
  </defs>
  <path id="leaf" fill="url(#tint)" d="M2 2h26v26H2z" />
  <path id="word" fill="#1d2b26" d="M38 6h48v12H38z" />
</svg>
`
const SETS = ['black', 'fruit', 'green', 'herbs', 'white']
const TINTS = ['#1f7a5c', '#f2b33d', '#c4552d', '#5b6fb5', '#8a5a83']
for (const [s, set] of SETS.entries()) {
  for (let n = 1; n <= 60; n++) {
    const corners = 3 + ((n + s) % 8)
    const points = Array.from({ length: corners * 2 }, (_, i) => {
      const [far, turn] = [i % 2 ? 10 + (n % 9) : 22, (i * Math.PI) / corners]
      return `${(24 + far * Math.sin(turn)).toFixed(2)} ${(24 - far * Math.cos(turn)).toFixed(2)}`
    })
    FILES[`labels/${set}/label-${String(n).padStart(2, '0')}.svg`] =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">\n  <path fill="${TINTS[(n + s) % TINTS.length]}" d="M${points.join('L')}z" />\n  <circle cx="24" cy="24" r="${3 + (n % 5)}" fill="#fff" />\n</svg>\n`
  }
}
const BADGE = 'assets/badge.png'

// What the run does to them: a heart that is full, a truck that is new, a clock in another folder, and no pin.
const TRUCK = icon('<path id="box" d="M2 6h11v11H2z" />', '<path id="cab" d="M13 10h4l4 4v3h-8" />', '<circle id="back" cx="7" cy="18" r="2" />', '<circle id="front" cx="17" cy="18" r="2" />')
const FULL = FILES['src/icons/heart.svg'].replace('fill="none"', 'fill="#c4552d"')

const lines = (text) => text.split('\n')
// changed lists the lines that a text has and another has not.
const changed = (text, other) => {
  const left = lines(other)
  return lines(text).filter((line) => {
    const at = left.indexOf(line)
    if (at >= 0) left.splice(at, 1)
    return at < 0
  })
}
// sizeOf is how large a PNG says it is.
const sizeOf = (png) => (png.subarray(1, 4).toString() === 'PNG' ? `${png.readUInt32BE(16)}×${png.readUInt32BE(20)}` : 'no PNG')

export async function svg({ page, app, step, fail, shots, bin, env, projectDir, runDir, harnessDir, openFromPalette, axe }) {
  const dir = join(dirname(projectDir), 'kettle')
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
  const at = (path) => join(dir, ...path.split('/'))
  const read = (path) => readFileSync(at(path), 'utf8')
  const write = (path, content) => {
    mkdirSync(dirname(at(path)), { recursive: true })
    writeFileSync(at(path), content)
  }
  const git = (...args) => {
    const got = spawnSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, env, encoding: 'utf8', timeout: 60_000 })
    if (got.status !== 0) throw new Error(`git ${args.join(' ')}: ${got.stderr || got.error}`)
    return got.stdout.trim()
  }

  // ---- The project, and a run of forge that changed its icons in a branch of its own.
  mkdirSync(dir)
  for (const [path, text] of Object.entries(FILES)) write(path, text)
  const badge = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 160, height: 160 })
    const pen = canvas.getContext('2d')
    const fill = (color, draw) => {
      pen.fillStyle = color
      pen.beginPath()
      draw()
      pen.fill()
    }
    fill('#1f7a5c', () => pen.arc(80, 80, 68, 0, 2 * Math.PI))
    fill('#f7f3e8', () => pen.arc(80, 80, 50, 0, 2 * Math.PI))
    fill('#f2b33d', () => {
      pen.moveTo(80, 42)
      pen.bezierCurveTo(120, 60, 116, 104, 80, 118)
      pen.bezierCurveTo(44, 104, 40, 60, 80, 42)
    })
    return canvas.toDataURL('image/png').split(',')[1]
  })
  write(BADGE, Buffer.from(badge, 'base64'))
  git('init', '-q', '-b', 'main')
  git('config', 'core.autocrlf', 'false')
  git('add', '-A')
  git('commit', '-q', '-m', 'A place to start')
  const base = git('rev-parse', 'HEAD')
  const id = readFileSync(join(runDir, 'run_id'), 'utf8').trim()
  git('checkout', '-q', '-b', `forge/${id}-integration`)
  write('src/icons/heart.svg', FULL)
  write('src/icons/truck.svg', TRUCK)
  mkdirSync(at('src/icons/ui'))
  renameSync(at('src/icons/clock.svg'), at('src/icons/ui/clock.svg'))
  remove(at('src/icons/pin.svg'))
  git('add', '-A')
  git('commit', '-q', '-m', 'forge: merge icons')
  // One of the run's tasks did it, and left its diff in the run's folder.
  const task = readdirSync(join(runDir, 'tasks')).sort()[0]
  git('branch', `forge/${id}/${task}`)
  writeFileSync(join(runDir, 'tasks', task, 'changes.diff'), `${git('diff', '--no-renames', 'main', 'HEAD', '--', 'src/icons/heart.svg', 'src/icons/truck.svg')}\n`)
  git('checkout', '-q', 'main')
  worksIn(runDir, dir, 'main')
  writeFileSync(join(runDir, 'integration.base'), `${base}\n`)
  const project = await until(() => projectAt(app, dir))
  if (!project) return fail(`the project of the drawings is not listed: ${JSON.stringify((await app('GET', '/api/projects')).body?.projects?.map((one) => one.root))}`)
  // The project is newer than the app's list of them: its own page has the app read the list again.
  const goTo = (address) => page.evaluate((hash) => (location.hash = hash), address)
  await goTo(`#/projects/${encodeURIComponent(project.id)}`)
  await page.locator('[data-slot=project-strip]').getByRole('heading', { name: 'kettle' }).waitFor({ timeout: 15_000 })
  await app('PUT', '/app/prefs/projects.picked', project.id)

  // ---- What leaves for the network: a request Chrome sent, not one a rule blocked first (Playwright tells of those too,
  // then of their failure).
  const requests = []
  const listen = (request) => requests.push(request)
  page.on('request', listen)
  const left = async () => {
    const out = []
    for (const request of requests) {
      if (!request.url().includes('example.invalid')) continue
      const failure = request.failure()?.errorText ?? ''
      const response = await request.response().catch(() => null)
      if (response || !/^csp$|^origin$|ERR_BLOCKED_BY_(CSP|CLIENT|RESPONSE)|ERR_ABORTED/.test(failure)) out.push(`${request.url()} (${response ? response.status() : failure || 'sent'})`)
    }
    return out
  }

  // ---- The wall: every drawing in the project's files, by folder, each looked over.
  const entry = await until(async () => ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((one) => one.key === 'built-in:svg' && one.state === 'consent'))
  if (!entry) return fail('SVG Studio is not offered')
  await app('POST', '/app/extensions/allow', { key: entry.key, digest: entry.digest })
  const element = page.locator(PANEL)
  await openFromPalette('Open SVG Studio', element)
  const looked = () => {
    const { loaded, library } = window.studio ?? {}
    return !!loaded && library.entries.length > 0 && library.entries.every((one) => library.known(one))
  }
  const frame = await pageOf(page, 'svg', 'SVG Studio', looked)
  const gallery = frame.locator('#gallery')
  const tile = (name) => gallery.getByRole('option', { name: new RegExp(`^${name}(,|$)`) })
  // tiles are the names of those in view, and of those whose picture is not there.
  const tiles = () =>
    frame.evaluate(() => {
      const all = [...document.querySelectorAll('#gallery .tile')]
      const nameOf = (one) => one.getAttribute('aria-label')
      return { names: all.map(nameOf), blank: all.filter((one) => !one.querySelector('img')?.naturalWidth).map(nameOf) }
    })
  const whole = await until(async () => {
    const { names, blank } = await tiles()
    return names.length > 20 && !blank.length
  })
  const wall = await frame.evaluate(() => {
    const { library } = window.studio
    return { drawings: library.entries.length, folders: library.folders.length, wrong: library.entries.filter((one) => library.known(one).problems.some(({ lamp }) => lamp !== 'info')).map((one) => one.path).join() }
  })
  await picture('svg-wall')
  if (!whole || wall.drawings !== Object.keys(FILES).length || wall.folders !== 8 || wall.wrong !== 'public/hostile.svg') fail(`the wall: ${JSON.stringify(wall)}, drawn: ${JSON.stringify(await tiles())}`)
  else step(`SVG Studio shows the project's ${wall.drawings} drawings by folder, and says of the hostile one that something is wrong with it`)

  const speed = await pace(frame, async () => {
    const box = await element.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    for (let i = 0; i < 40; i++) await page.mouse.wheel(0, i < 30 ? 240 : -240)
  })
  if (speed.wrong) fail(`scrolling over ${wall.drawings} drawings: ${speed.wrong}`)
  else step(`scrolling over ${wall.drawings} drawings: ${speed.words}`)

  // ---- A hostile drawing: a picture on the wall, and on the canvas its shapes alone.
  const find = gallery.getByRole('searchbox', { name: 'Find a drawing' })
  // openOne finds a drawing on the wall and opens it, as a person would.
  const openOne = async (name) => {
    await find.fill(name)
    await tile(name).waitFor()
    await drawn(frame)
    await pressOn(page, tile(name), 2)
    await frame.waitForFunction((name) => window.studio.place === 'edit' && window.studio.doc?.path.endsWith(`/${name}.svg`), name, { polling: 50 })
    await drawn(frame)
  }
  // spot is where a point of the open drawing is, in the window's pixels. The interface's size is 100 % here.
  const spot = async (x, y) => {
    const box = await element.boundingBox()
    const on = await frame.evaluate(
      ([x, y]) => {
        const { el, stage } = window.studio.canvas
        const { left, top } = el.getBoundingClientRect()
        const to = stage.view(x, y)
        return [left + to.x, top + to.y]
      },
      [x, y],
    )
    return [box.x + on[0], box.y + on[1]]
  }
  await openOne('hostile')
  for (const [x, y] of [[12, 12], [35, 13], [8, 35], [20, 44]]) await page.mouse.click(...(await spot(x, y)))
  await page.waitForTimeout(500)
  const still = await frame.evaluate(() => {
    const { shadow } = window.studio.canvas.scene
    const all = [...shadow.querySelectorAll('*')]
    return {
      owned: window.owned ?? null,
      says: shadow.querySelector('text')?.textContent,
      alien: all.filter((one) => /^(script|iframe|video|set)$/i.test(one.localName)).map((one) => one.localName).join(),
      handlers: all.flatMap((one) => one.getAttributeNames().filter((name) => /^on/i.test(name)).map((name) => `${one.localName} ${name}`)).join(),
      links: all.filter((one) => /^\s*javascript:/i.test(one.getAttribute('href') ?? one.getAttribute('xlink:href') ?? '')).length,
    }
  })
  await picture('svg-hostile')
  const sent = await left()
  if (still.owned || still.says !== 'Nothing of it runs' || still.alien || still.handlers || still.links || sent.length) fail(`a hostile drawing on the canvas: ${JSON.stringify(still)}; sent: ${sent.join(' ') || 'nothing'}`)
  else step('a hostile drawing, on the wall and on the canvas: its shapes show, and nothing of it runs or loads')
  await frame.getByRole('button', { name: 'All drawings', exact: true }).click()

  // ---- By hand: a part of an icon moved on the canvas, then its lines made thinner in the inspector. Each is a line of
  // the file. Undo takes both back, to the byte.
  const kettle = 'src/icons/kettle.svg'
  const plain = read(kettle)
  const written = (path, was) => until(() => read(path) !== was && read(path))
  await openOne('kettle')
  const drag = async (from, to) => {
    const [a, b] = [await spot(...from), await spot(...to)]
    await page.mouse.move(...a)
    await page.mouse.down()
    for (let i = 1; i <= 6; i++) await page.mouse.move(a[0] + ((b[0] - a[0]) * i) / 6, a[1] + ((b[1] - a[1]) * i) / 6)
    await page.mouse.up()
  }
  await drag([19, 13], [20, 12])
  const moved = (await written(kettle, plain)) ?? plain
  const by = changed(moved, plain)
  await picture('svg-hand')
  if (by.length !== 1 || !by[0].includes('id="spout"')) fail(`a part moved by hand: ${JSON.stringify(by)}`)
  const right = frame.locator('#right')
  const width = right.getByLabel('How wide the line is', { exact: true })
  await width.fill('1.5')
  await width.press('Enter')
  const thin = (await written(kettle, moved)) ?? moved
  const thinner = changed(thin, moved)
  await frame.locator('#canvas').focus()
  for (let i = 0; i < 2; i++) await page.keyboard.press('Control+KeyZ')
  const back = await until(() => read(kettle) === plain)
  for (let i = 0; i < 2; i++) await page.keyboard.press('Control+Shift+KeyZ')
  const again = await until(() => read(kettle) === thin)
  if (thinner.length !== 1 || !thinner[0].includes('id="spout"') || !thinner[0].includes('stroke-width="1.5"')) fail(`a thinner line in the inspector: ${JSON.stringify(thinner)}`)
  else if (!back || !again) fail(`undo: back ${!!back}, again ${!!again}`)
  else step('an icon worked on by hand: a part moved and its line made thinner change one line of the file; undo takes both back, to the byte')

  // The tools under a drawing go by the room that the panes beside it leave, and stay one row.
  const size = page.viewportSize()
  const rows = []
  for (const width of [1120, 1020, 940]) {
    await page.setViewportSize({ width, height: size.height })
    await until(() => frame.evaluate((wide) => innerWidth < wide, width))
    await drawn(frame)
    rows.push(await frame.evaluate(() => [innerWidth, document.querySelector('#float > .fd-float').offsetHeight]))
  }
  await page.setViewportSize(size)
  await until(() => frame.evaluate((wide) => innerWidth > wide, rows[0][0]))
  if (rows.some(([, high]) => high > 44)) fail(`the tools in more than one row: ${rows.map(([wide, high]) => `${high} px high in a page of ${wide}`).join('; ')}`)
  else step(`the tools stay one row in a page of ${rows.map(([wide]) => wide).join(', ')} pixels`)

  // ---- A sign that comes while the studio is open: its gradient turned on the drawing, a word that Escape keeps, and one
  // of it for a dark ground. All of it goes back.
  write('art/sign.svg', SIGN)
  await frame.getByRole('button', { name: 'All drawings', exact: true }).click()
  // How many drawings there are is on the wall as a whole, or not at all: half a number says another one.
  const counts = []
  for (const width of [size.width, 1120, 1020]) {
    await page.setViewportSize({ width, height: size.height })
    await until(() => frame.evaluate((wide) => innerWidth < wide && innerWidth > wide - 200, width))
    await drawn(frame)
    counts.push(
      await gallery.locator('.what > small').first().evaluate((number) => {
        const [here, row] = [number, number.parentElement].map((one) => one.getBoundingClientRect())
        return [innerWidth, here.top >= row.bottom ? 'not there' : number.scrollWidth <= number.clientWidth && here.right <= row.right ? 'whole' : 'cut']
      }),
    )
  }
  await page.setViewportSize(size)
  await until(() => frame.evaluate((wide) => innerWidth > wide, counts[1][0]))
  const seenAs = counts.map(([wide, how]) => `${how} in a page of ${wide} pixels`).join(', ')
  if (counts[0][1] !== 'whole' || counts.some(([, how]) => how === 'cut')) fail(`how many drawings there are: ${seenAs}`)
  else step(`how many drawings there are: ${seenAs}`)
  await openOne('sign')
  await page.mouse.click(...(await spot(15, 20)))
  await page.keyboard.press('KeyG')
  await until(() => frame.evaluate(() => window.studio.tool === 'gradient'))
  await drawn(frame)
  await drag([28, 15], [15, 28])
  const tinted = (await written('art/sign.svg', SIGN)) ?? SIGN
  const ends = changed(tinted, SIGN)
  if (ends.length !== 1 || !/x1="2" y1="15" x2="15" y2="28"/.test(ends[0])) fail(`a gradient turned on the drawing: ${JSON.stringify(ends)}`)
  await page.keyboard.press('KeyT')
  await page.mouse.click(...(await spot(42, 27)))
  await until(() => frame.evaluate(() => document.activeElement?.closest?.('#canvas') || document.activeElement?.isContentEditable || document.activeElement?.matches('input, textarea')))
  await page.keyboard.type('Tea')
  await page.keyboard.press('Escape')
  const worded = (await written('art/sign.svg', tinted)) ?? tinted
  await picture('svg-sign')
  if (!/<text [^>]*>Tea<\/text>/.test(changed(worded, tinted).join('\n'))) fail(`a word that Escape keeps: ${JSON.stringify(changed(worded, tinted))}`)
  await frame.locator('#canvas').focus()
  for (let i = 0; i < 2; i++) await page.keyboard.press('Control+KeyZ')
  const signed = await until(() => read('art/sign.svg') === SIGN)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  const night = at('art/sign-on-dark.svg')
  await pressOn(page, right.getByRole('button', { name: 'Make one for it', exact: true }))
  const other = await until(() => existsSync(night) && readFileSync(night, 'utf8'))
  const opens = await until(() => frame.evaluate(() => window.studio.doc?.path === 'art/sign-on-dark.svg'))
  await drawn(frame)
  await picture('svg-dark')
  const nightly = other ? changed(other, SIGN) : []
  await frame.locator('#canvas').focus()
  await page.keyboard.press('Control+KeyZ')
  const without = await until(() => !existsSync(night))
  if (!signed || nightly.length !== 1 || !/id="word" fill="#[c-f]/.test(nightly[0]) || !opens || !without) fail(`a sign for a dark ground: back ${!!signed}, ${JSON.stringify(nightly)}, open ${!!opens}, taken back ${!!without}`)
  else step('a gradient turned on the drawing, a word that Escape keeps, and one of the drawing for a dark ground: each a step that goes back')
  remove(at('art'))
  await frame.evaluate(() => window.studio.go('gallery'))
  await until(() => frame.evaluate(() => !window.studio.library.entries.some((one) => one.path.startsWith('art/'))))
  await openOne('kettle')

  // ---- An AI with the tools, from a terminal: it draws an icon, changes it, looks at it and checks the folder. Each
  // change shows in the studio, says whose it is, and can be taken back.
  const call = caller({ bin, env, projectDir: dir, extension: 'svg' })
  const calls = []
  const ask = async (tool, fields) => {
    const got = await call(tool, fields)
    calls.push(tool)
    if (got.code !== 0) fail(`svg__${tool}: ${got.code} ${got.text.slice(0, 400)}`)
    return got.text
  }
  const listed = lines(spawnSync(bin, ['ext', 'tools'], { env, cwd: dir, encoding: 'utf8', timeout: 60_000 }).stdout).filter((line) => line.startsWith('svg__')).length
  await frame.evaluate(() => (window.studio.theirs.touched = -Infinity)) // the person has not touched it for a while
  const outline = await ask('read', {}) // with no drawing named it is the one that is open
  const turned = await ask('change', { changes: [{ element: '#knob', set: { stroke: '#c4552d' } }] })
  const told = await shown(frame.locator('#strip'), /Claude Code/)
  await picture('svg-ai')
  const drew = await ask('draw', { folder: 'src/icons', drawings: [{ name: 'tea bag', svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path id="bag" d="M7 11l5-3 5 3v9H7z"/><path id="string" d="M12 8V3h6v4"/></svg>' }], match: true })
  const teabag = 'src/icons/tea-bag.svg'
  const seen = await ask('look', { drawings: [teabag], ground: 'dark' })
  const report = await ask('check', { folder: 'src/icons' })
  const shot = /\[a picture, image\/\w+, \d+ KB: (.+)\]/.exec(seen)?.[1]
  const looks = !!shot && existsSync(shot) && readFileSync(shot).length > 1500
  for (const text of [turned, drew, seen]) rmSync(/\[a picture, image\/\w+, \d+ KB: (.+)\]/.exec(text)?.[1] ?? '', { force: true })
  const theirs = read(kettle)
  await frame.locator('#canvas').focus()
  await page.keyboard.press('Control+KeyZ')
  const taken = await until(() => read(kettle) === thin)
  if (listed !== 26 || !outline.includes('spout') || !told || !changed(theirs, thin).join().includes('#c4552d') || !read(teabag).includes('stroke-linecap="round"') || !looks || !report || !taken) {
    fail(`an AI at work: ${listed} tools, ${calls.join(', ')}; the strip says ${told}; ${JSON.stringify({ outline: outline.slice(0, 200), kettle: changed(theirs, thin), report: report.slice(0, 200), looks, taken: !!taken })}; its icon: ${existsSync(at(teabag)) && read(teabag)}`)
  } else step(`an AI draws and changes icons with the tools (${calls.join(', ')}): the open drawing shows it and says whose it is, and the person takes it back`)

  // ---- From a picture: the tracer draws it at once, and what it made goes into the project, one step to take back.
  await frame.getByRole('button', { name: 'All drawings', exact: true }).click()
  await pressOn(page, frame.getByRole('navigation', { name: 'Folders' }).getByRole('button', { name: /^icons/ }))
  // anew begins a drawing, from the key in the app's header.
  const anew = async (way) => {
    await page.getByRole('button', { name: 'New drawing', exact: true }).click()
    await pressOn(page, page.getByRole('menuitem', { name: way, exact: true })) // exact is for a name, not for a pattern
  }
  await anew('From a picture')
  await pressOn(page, frame.locator('#make').getByRole('button', { name: BADGE, exact: true }))
  const add = right.getByRole('button', { name: 'Add to project', exact: true })
  await add.waitFor({ timeout: 20_000 })
  await drawn(frame)
  await picture('svg-picture')
  const made = () => frame.evaluate(() => window.making.now.text)
  await until(async () => /viewBox="0 0 24 24"/.test(await made())) // once it is known what the icons there share
  const traced = await made()
  await pressOn(page, add)
  const badgeAt = await until(() => ['src/icons/badge.svg'].find((path) => existsSync(at(path))))
  const shapes = (badgeAt ? read(badgeAt).match(/<(path|circle|ellipse|rect)\b/g) : null)?.length ?? 0
  if (!badgeAt || read(badgeAt).trim() !== traced.trim() || shapes !== 3 || !/viewBox="0 0 24 24"/.test(read(badgeAt))) fail(`a picture drawn as an SVG: ${badgeAt}, ${shapes} shapes: ${traced.slice(0, 600)}`)
  else step('a PNG becomes three shapes in an SVG, as large as the icons of the folder it goes to')

  // ---- From nothing: a form asks how large it is and where it goes, and the next key is one of the canvas. A box pulled
  // over a ground that is locked picks what lies on it, and a copy that was moved goes on in steps.
  await anew('An empty one')
  const form = frame.getByRole('dialog', { name: 'New drawing', exact: true })
  await form.getByLabel('Its name', { exact: true }).fill('evening')
  await form.getByText('Illustration', { exact: true }).click()
  await form.getByLabel('Its folder', { exact: true }).selectOption({ label: 'Another folder' })
  await form.getByLabel('From the project’s own folder', { exact: true }).fill('art')
  await page.keyboard.press('Enter')
  const evening = 'art/evening.svg'
  const ready = await until(() => existsSync(at(evening)) && frame.evaluate(() => window.studio.doc?.path === 'art/evening.svg' && document.activeElement?.id === 'canvas'))
  await drawn(frame)
  await page.keyboard.press('KeyR')
  await drag([0, 0], [480, 320])
  await page.keyboard.press('Control+Shift+KeyL')
  await page.keyboard.press('KeyO')
  await drag([40, 40], [80, 80])
  await page.keyboard.press('Control+KeyD')
  await drag([60, 60], [160, 60])
  await page.keyboard.press('Control+KeyD')
  await page.keyboard.press('Escape')
  await drag([10, 10], [470, 300])
  const over = await until(() => frame.evaluate(() => window.studio.picked.length === 3))
  await picture('svg-evening')
  const moon = (x) => `  <circle cx="${x}" cy="60" r="20" fill="#ffffff"/>\n`
  const scene = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320">\n  <rect width="480" height="320" data-locked=""/>\n${[60, 160, 260].map(moon).join('')}</svg>\n`
  const wrote = await until(() => existsSync(at(evening)) && read(evening) === scene)
  if (!ready || !over || !wrote) fail(`a drawing from nothing: ready ${!!ready}, three picked ${!!over}: ${existsSync(at(evening)) ? read(evening) : 'no file'}`)
  else step('a drawing from nothing: a form asks what it is, a box goes past the ground that is locked, and a copy goes on in steps')
  await page.keyboard.press('Escape')
  remove(at('art'))
  await frame.evaluate(() => window.studio.go('gallery'))

  // ---- From the clipboard: its text comes with the app's own Paste, from the key in the header and from a menu of this
  // page. That page may not read it itself, also once the browser lets the app do so, as after a Paste in a terminal.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin })
  const flag = '<svg viewBox="0 0 24 24"><path id="flag" d="M5 3v18M5 4h13l-3 4 3 4H5"/></svg>'
  const flags = () => ['pasted', 'pasted-2'].filter((name) => existsSync(at(`src/icons/${name}.svg`)) && read(`src/icons/${name}.svg`).includes('M5 3v18'))
  await page.getByRole('button', { name: 'New drawing', exact: true }).focus() // who writes to the clipboard has the focus
  await page.evaluate((text) => navigator.clipboard.writeText(text), flag)
  await anew(/^Paste/)
  const fromKey = await until(() => flags().length === 1)
  const itself = await frame.evaluate(async () => [document.featurePolicy.allowsFeature('clipboard-read'), await navigator.clipboard.readText().catch(({ name }) => name)])
  await frame.locator('#gallery .wall').click({ button: 'right', position: { x: 6, y: 6 } })
  await pasteOn(page, page.getByRole('menuitem', { name: /^Paste/ }))
  const fromMenu = await until(() => flags().length === 2)
  await frame.locator('#gallery').getByRole('listbox').focus()
  for (let left = 1; left >= 0; left--) {
    await page.keyboard.press('ControlOrMeta+KeyZ')
    await until(() => flags().length === left)
  }
  if (!fromKey || !fromMenu || flags().length || `${itself}` !== 'false,NotAllowedError') fail(`what was copied: ${JSON.stringify({ fromKey, fromMenu, left: flags(), itself })}`)
  else step('what was copied becomes a drawing with Paste, from the header and from a menu of the studio, and goes again; the studio itself cannot read the clipboard')

  // ---- From words: the person asks in the studio, the app's chat has their AI (the stand-in claude, which calls the
  // tools as the real one does) draw two ideas, and one of them goes into the project.
  const idea = (name, more) => ({ name, svg: icon('<path id="pot" d="M6 11h11v5a4 4 0 0 1-4 4h-3a4 4 0 0 1-4-4z" />', '<path id="lid" d="M8 11V9h7v2" />', ...more) })
  writeFileSync(
    join(harnessDir, 'chat.json'),
    json([
      { tool: 'svg__drawings', input: { folder: 'src/icons' } },
      { say: 'They are lines, two units wide and round everywhere. Two ideas:' },
      { tool: 'svg__draw', input: { request: '$request', drawings: [idea('teapot', ['<path id="spout" d="M17 14l4-3" />']), idea('teapot-hot', ['<path id="steam" d="M10 3v3M13 3v3" />'])] } },
      { say: 'The one with steam says best that it is ready.' },
    ]),
  )
  await anew('From words')
  const words = frame.locator('#ways').getByLabel('What to draw', { exact: true })
  await words.fill('A teapot that is ready')
  await pressOn(page, frame.locator('#ways').getByRole('radio', { name: '2', exact: true }))
  await words.press('Enter')
  const ideas = await until(() => frame.evaluate(() => window.studio.takes.list.filter((take) => take.request).map((take) => take.title).sort().join()).then((names) => names === 'teapot,teapot-hot' && names), 60)
  const answered = await shown(page.locator('main'), /They are lines.*says best that it is ready/, 60) // what it said first stays as it goes on
  await picture('svg-words')
  const along = await page.getByRole('list', { name: 'Goes with the message' }).count() // what was marked before is not
  await drawn(frame)
  await pressOn(page, frame.locator('#make').getByRole('option', { name: /^teapot-hot/ }))
  await pressOn(page, right.getByRole('button', { name: 'Add to project', exact: true }))
  const hot = await until(() => existsSync(at('src/icons/teapot-hot.svg')) && read('src/icons/teapot-hot.svg'))
  if (!ideas || !answered || along || !hot?.includes('id="steam"')) fail(`two ideas from words: ${JSON.stringify(await frame.evaluate(() => ({ takes: window.studio.takes.list.map((take) => take.title), asks: window.studio.asks.list })))}; the app says: ${(await page.locator('main').innerText()).slice(-600)}`)
  else step('words to the studio go to the AI in its chat, which draws two ideas with the tools; one of them goes into the project')

  // ---- An app's icons from its mark: every file where it belongs, and one step takes all of them back.
  await frame.getByRole('button', { name: 'All drawings', exact: true }).click()
  await pressOn(page, frame.getByRole('button', { name: /^App icons/ }))
  await pressOn(page, frame.locator('#make').getByRole('button', { name: 'brand/logo.svg', exact: true }))
  for (const name of ['An iPhone or iPad app', 'An Android app']) await pressOn(page, frame.locator('#ways').getByRole('switch', { name, exact: true }))
  await pressOn(page, right.getByRole('button', { name: 'Put them into the project', exact: true }))
  const put = await shown(right, /They are in the project as they show here/, 30)
  await drawn(frame)
  await picture('svg-app-icons')
  const APPLE = 'ios/Assets.xcassets/AppIcon.appiconset/'
  const ANDROID = 'android/app/src/main/'
  const wide = {
    'public/apple-touch-icon.png': 180, 'public/icon-192.png': 192, 'public/icon-512.png': 512, 'public/icon-maskable-512.png': 512,
    [`${APPLE}AppIcon.png`]: 1024, [`${APPLE}AppIcon-dark.png`]: 1024, [`${APPLE}AppIcon-tinted.png`]: 1024,
    [`${ANDROID}ic_launcher-playstore.png`]: 512, [`${ANDROID}res/mipmap-xxxhdpi/ic_launcher_foreground.png`]: 432,
  }
  const icons = Object.entries(wide).filter(([path, size]) => !existsSync(at(path)) || sizeOf(readFileSync(at(path))) !== `${size}×${size}`).map(([path]) => path)
  const tab = existsSync(at('public/favicon.ico')) && readFileSync(at('public/favicon.ico'))
  const inTab = tab && tab.readUInt16LE(2) === 1 && tab.readUInt16LE(4) === 3 // an icon file with three pictures
  const vector = existsSync(at('public/favicon.svg')) && read('public/favicon.svg').includes('<svg')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  const allBack = await until(() => [...Object.keys(wide), 'public/favicon.ico', 'public/favicon.svg'].every((path) => !existsSync(at(path))))
  // The studio hears a moment later that they are gone, and what comes next takes the first picture that it has.
  const heardIt = await until(() => frame.evaluate((gone) => window.studio.library.pictures.every((one) => !gone.includes(one.path)), Object.keys(wide)))
  if (!put || icons.length || !inTab || !vector || !allBack || !heardIt) fail(`an app's icons: made ${put}, wrong: ${icons.join(', ') || 'none'}, favicon.ico ${inTab}, favicon.svg ${vector}, taken back ${!!allBack}, and off the wall ${!!heardIt}`)
  else step("a mark becomes an app's icons for the browser, iPhone and Android, each file of its size in its place, and one step takes them back")

  // ---- Every page as axe reads it, dark and light. By now the AI is done, and the studio says so.
  if (!(await until(() => frame.evaluate(() => window.studio.running === false), 30))) fail('SVG Studio still says that its AI is at work, half a minute after its last words')
  const theme = (await app('GET', '/app/prefs/theme')).body?.value
  const PAGES = {
    'the wall': () => window.studio.go('gallery'),
    'a drawing': () => window.studio.open('src/icons/kettle.svg'),
    'from words': () => window.making.open('words'),
    'from a picture': () => window.making.open('picture', window.studio.library.pictures[0]),
    'from the icon set': () => window.making.open('icons', 'tea'),
    'app icons': () => window.making.open('pack'),
    'what can draw': () => window.studio.engines.open(),
  }
  const wrong = []
  for (const mode of ['light', 'dark']) {
    await app('PUT', '/app/prefs/theme', mode)
    await frame.waitForFunction((mode) => document.documentElement.dataset.theme === mode, mode, { polling: 50 })
    for (const [name, open] of Object.entries(PAGES)) {
      await frame.evaluate(open)
      await drawn(frame)
      wrong.push(...(await serious(frame, axe)).map((found) => `${name}, ${mode}: ${found}`))
    }
  }
  await app(theme ? 'PUT' : 'DELETE', '/app/prefs/theme', theme)
  if (wrong.length) fail(`SVG Studio: axe ${wrong.join('; ')}`)
  else step(`SVG Studio: axe finds nothing serious on its ${Object.keys(PAGES).length} pages, dark and light`)
  await frame.evaluate(() => window.studio.go('gallery'))

  // ---- High contrast takes every fill away: the drawings have their grounds all the same, and what is picked is told.
  await frame.locator('.tile').first().click()
  await page.emulateMedia({ forcedColors: 'active' })
  const untold = await toldInContrast(frame, { 'the drawing that is picked': '.tile[aria-selected="true"]' }, { 'the ground of a drawing': '.tile > .ground' })
  await page.emulateMedia({ forcedColors: 'none' })
  if (untold.length) fail(`SVG Studio in high contrast: ${untold.join('; ')}`)
  else step('in high contrast a drawing has its ground, and the picked one is told')
  const passed = await tabThrough(page, await frame.frameElement())
  if (passed.wrong) fail(`Tab through SVG Studio's page: ${passed.wrong}`)
  else step(`Tab goes through SVG Studio's page and on: from "${passed.before}" into it, out of it to "${passed.after}", and back`)

  // ---- The app's own pages: a run shows the drawings it changed, as they were and as they are; one of them leads to the
  // studio, which compares the two. A project shows those that changed last. One goes with a message.
  const sectionOf = async (piece) => {
    const section = page.locator(`[data-slot=piece-section][data-piece="svg/${piece}"]`)
    await section.scrollIntoViewIfNeeded({ timeout: 15_000 })
    const inner = await (await section.locator('iframe').elementHandle()).contentFrame()
    await inner.waitForFunction(() => document.querySelectorAll('.shot img').length > 0 && [...document.querySelectorAll('.shot img')].every((one) => one.naturalWidth), null, { timeout: 15_000, polling: 50 })
    return { inner, names: await inner.locator('.shot').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label'))), serious: await serious(inner, axe) }
  }
  const key = ((await app('GET', '/api/runs')).body?.runs ?? []).find((one) => resolve(one.path) === resolve(runDir))?.key
  await goTo(`#/runs/${encodeURIComponent(key)}`)
  await runFacts(page)
  const ofRun = await sectionOf('changed')
  await picture('svg-run-section')
  await pressOn(page, ofRun.inner.getByRole('button', { name: /^heart, changed/ }))
  const ofChanges = await pageOf(page, 'svg', 'SVG Studio', () => !!window.making?.ways.run.one?.read)
  const compared = await ofChanges.evaluate(() => {
    const { place } = window.studio
    const { way, now } = window.making
    return { page: `${place} ${way}`, path: now.one.path, was: now.one.before, is: now.one.after }
  })
  const said = await ofChanges.locator('#ways').innerText()
  const groups = ['Changed', 'New', 'Moved', 'Gone'].every((group) => said.includes(group))
  await drawn(ofChanges)
  await picture('svg-run')
  await ofChanges.locator('#right').getByRole('button', { name: 'Keep a copy', exact: true }).click() // the run is not merged yet
  const copy = await until(() => ofChanges.evaluate(() => window.studio.takes.list.some((take) => take.engine === 'run' && take.title === 'heart')))
  const axed = [...ofRun.serious, ...(await serious(ofChanges, axe))]
  if (!['heart, changed', 'truck, new', 'clock, moved', 'pin, gone'].every((start) => ofRun.names.some((name) => name.startsWith(start))) || ofRun.names.length !== 4 || compared.page !== 'make run' || compared.path !== 'src/icons/heart.svg' || compared.is !== FULL || compared.was !== FILES['src/icons/heart.svg'] || !groups || !copy || axed.length) {
    fail(`what a run changed: ${JSON.stringify({ names: ofRun.names, page: compared.page, path: compared.path, said, copy: !!copy })}; axe: ${axed.join('; ')}`)
  } else step('a run shows the four drawings it changed, before and after; a press on one compares the two in the studio, where a copy can be kept')

  // Over a task's diff stands a key that leads there, too.
  await goTo(`#/runs/${encodeURIComponent(key)}/changes?task=${encodeURIComponent(task)}`)
  await page.getByRole('navigation', { name: 'Changed files' }).getByText('truck.svg').click()
  await page.getByRole('button', { name: 'Open in SVG Studio', exact: true }).click()
  const ofDiff = await pageOf(page, 'svg', 'SVG Studio', () => window.making?.ways.run.one?.read && window.making.ways.run.one.path !== 'src/icons/heart.svg') // the one it was left on
  const fromDiff = await ofDiff.evaluate(() => ({ path: window.making.now.one?.path, how: window.making.now.one?.how }))
  if (fromDiff.path !== 'src/icons/truck.svg' || fromDiff.how !== 'new') fail(`from the diff of a drawing: ${JSON.stringify(fromDiff)}`)
  else step("the key over a drawing's diff in the run's changes opens it in the studio")

  await goTo(`#/projects/${encodeURIComponent(project.id)}/runs`)
  const ofProject = await sectionOf('drawings')
  await picture('svg-project')
  const first = ofProject.names[0]?.match(/^Open (.+) in SVG Studio$/)?.[1]
  const more = ofProject.inner.getByRole('button', { name: /^All \d+ drawings$/ }).count() // whole rows, and a key to the rest
  await pressOn(page, ofProject.inner.getByRole('button', { name: ofProject.names[0], exact: true }))
  const opened = await (await pageOf(page, 'svg', 'SVG Studio', () => !!window.studio?.doc)).evaluate(() => window.studio.doc.path)
  if (first !== 'teapot-hot' || ofProject.names.length < 8 || !(await more) || !opened.endsWith(`/${first}.svg`) || ofProject.serious.length) fail(`a project's drawings: ${JSON.stringify(ofProject)}, opened ${opened}`)
  else step('a project shows the drawings that changed last, and a press opens one')

  await goTo('#/new')
  const newRun = page.getByRole('group', { name: 'Start a run' })
  const goes = newRun.getByRole('list', { name: 'Goes with the message' })
  await newRun.getByRole('button', { name: /^Repository |^Pick a repository$/ }).click()
  await page.getByRole('dialog', { name: 'In the repository' }).getByRole('button', { name: 'kettle', exact: true }).click()
  const picks = await attachFrom(newRun, 'svg/attach')
  await picks.getByRole('searchbox').fill('icons kettle')
  await pressOn(page, picks.getByRole('option', { name: 'kettle', exact: true })) // which closes the list
  const attached = await until(async () => (await goes.count()) && (await goes.textContent()).includes('kettle'))
  await picture('svg-attached')
  if (!attached) fail('a drawing picked over the message is not on it')
  else step('a drawing of the project, picked over a message, goes with it')
  await goes.getByRole('button', { name: 'Leave out kettle' }).click()

  // The studio opens where it was left: on the drawing that was pressed on the project's page.
  await goTo('#/extensions/svg/studio')
  const lastSeen = await pageOf(page, 'svg', 'SVG Studio', () => window.studio?.loaded)
  if (!(await until(() => lastSeen.evaluate((name) => window.studio.doc?.path.endsWith(`/${name}.svg`), first)))) fail('the studio does not open where it was left')

  await inTabs({ page, step, fail, picture, at, goTo, ask })

  // ---- With Design, while that is on: a drawing goes from the wall onto the project's board. A page that is open hears
  // that Design was turned on.
  await goTo('#/extensions/svg/studio')
  const wallAgain = await pageOf(page, 'svg', 'SVG Studio', () => window.studio?.loaded)
  const design = ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((one) => one.key === 'built-in:design')
  await app('POST', '/app/extensions/allow', { key: design.key, digest: design.digest })
  const board = spawnSync(bin, ['board', 'new', 'Label'], { env, cwd: dir, encoding: 'utf8', timeout: 60_000 })
  await wallAgain.waitForFunction(() => window.studio.design, null, { timeout: 10_000, polling: 100 })
  await wallAgain.evaluate(() => window.studio.go('gallery'))
  const logo = wallAgain.locator('#gallery').getByRole('option', { name: /^logo(,|$)/ })
  await wallAgain.locator('#gallery').getByRole('searchbox', { name: 'Find a drawing' }).fill('logo')
  await logo.waitFor()
  await drawn(wallAgain)
  await logo.click({ button: 'right' })
  await pressOn(page, page.getByRole('menuitem', { name: 'Put it on a board in Design' }))
  const onBoard = await pageOf(page, 'design', 'Design', () => window.studio?.board?.name === 'label')
  const boardDir = at('design/boards/label')
  const lies = await until(() => existsSync(join(boardDir, 'assets', 'logo.svg')) && readFileSync(join(boardDir, 'frames', 'home.html'), 'utf8').includes('assets/logo.svg'))
  await drawn(onBoard)
  await picture('svg-on-board')
  if (board.status !== 0 || !lies) fail(`a drawing put on a board: ${board.status} ${board.stderr}, there ${!!lies}`)
  else step('the studio opens on the drawing it was left on; from the wall one goes onto the board in Design, in its folder and on its page')
  await app('POST', '/app/extensions/disable', { key: design.key })
  remove(at('design'))

  const out = await left()
  page.off('request', listen)
  if (out.length) fail(`SVG Studio reached the network: ${out.join(', ')}`)
  await app('POST', '/app/extensions/disable', { key: entry.key })
  const before = await projectAt(app, projectDir)
  await app('PUT', '/app/prefs/projects.picked', before.id)
}

// inTabs opens drawings in tabs of their own from the wall. Each has its one drawing, and the wall is the studio's page.
async function inTabs({ page, step, fail, picture, at, goTo, ask }) {
  const { tab, shows, check, inHand, close, gone, wrong } = pageTabs(page)
  const its = (title) => pageOf(page, 'svg', `${title}, SVG Studio`, () => !!window.studio?.doc)
  await goTo('#/extensions/svg/studio')
  const itsPage = () => pageOf(page, 'svg', 'SVG Studio', () => window.studio?.loaded)
  const wall = await itsPage()
  const look = (frame, name) => frame.locator('#gallery').getByRole('searchbox', { name: 'Find a drawing' }).fill(name)
  await wall.evaluate(() => window.studio.go('gallery'))
  const tile = async (name) => {
    await look(wall, name)
    const found = wall.locator('#gallery').getByRole('option', { name: new RegExp(`^${name}(,|$)`) })
    await found.waitFor()
    await drawn(wall)
    return found
  }
  await pressOn(page, await tile('logo'), 1, null, 'middle')
  const logo = await its('logo')
  await shows('the middle button', 'SVG Studio,logo*')
  // On Linux the browser pastes what was selected last with it, which is no drawing.
  check('what the middle button brought', (await page.locator('[data-slot=toast]').allInnerTexts()).filter((text) => text.includes('copied')).join(), '')
  await tab('SVG Studio').click()
  await pressOn(page, await tile('leaf'))
  await page.keyboard.press('ControlOrMeta+Enter')
  let leaf = await its('leaf')
  await shows('Ctrl Enter', 'SVG Studio,logo,leaf*')

  // Side by side. An AI that is asked about what is open hears of the one that the person pressed something in last, and the
  // chat is about that one.
  await tab('logo').click({ modifiers: ['ControlOrMeta'] })
  await shows('beside', 'SVG Studio,leaf*')
  await Promise.all([still(logo), still(leaf)])
  await picture('svg-tabs-beside')
  const about = page.locator('[data-slot=extension-chat]').getByRole('list', { name: 'Goes with the message' })
  for (const [frame, name, path] of [[logo, 'logo', 'brand/logo.svg'], [leaf, 'leaf', 'src/icons/leaf.svg'], [logo, 'logo', 'brand/logo.svg'], [leaf, 'leaf', 'src/icons/leaf.svg']]) {
    await pressOn(page, frame.locator('#canvas'))
    const heard = await until(async () => (await ask('read', {})).includes(path), 10)
    check(`what is open after a press in ${path}`, !!heard, true)
    check(`what the chat is about after it`, !!(await until(async () => (await about.innerText()).startsWith(name), 10)), true)
  }

  // What an AI shows is before the person at once where it is open. For a folder, which only the page itself has, they get a
  // key.
  const answer = async (fields) => (await ask('show', fields)).trim()
  check('the answer to an AI that shows one of them', await answer({ drawing: 'brand/logo.svg' }), 'The user has logo before them now.')
  check('the answer to one that shows a folder', await answer({ folder: 'brand' }), 'The user has a key in the app that brings it before them.')
  await pressOn(page, page.locator('[data-slot=toast]', { hasText: 'SVG Studio has something to show' }).getByRole('button', { name: 'Show', exact: true }))
  await shows('the folder', 'SVG Studio*,leaf')
  const shelf = () => wall.evaluate(() => Object.values(window.studio.shelf).join())
  check('what the page shows of it', await until(async () => (await shelf()).includes('brand') && (await shelf()), 10), 'folder,brand')
  await wall.evaluate(() => window.studio.lookIn(''))
  await tab('leaf').click()
  await inHand('after a press on its tab', leaf)

  // Its name in the studio is the tab's, and one that goes another way goes along: also in an undo. The pane with the name
  // has no room beside another page, and comes for it.
  await page.keyboard.press('Escape')
  await page.keyboard.press('F2')
  const name = leaf.locator('#right input.title')
  await name.waitFor()
  await picture('svg-tabs-name')
  check('what is written over', await name.evaluate((input) => document.activeElement === input && getSelection().toString()), 'leaf')
  await page.keyboard.type('sprig')
  await page.keyboard.press('Enter')
  await shows('another name', 'SVG Studio,sprig*')
  check('its file', existsSync(at('src/icons/sprig.svg')), true)
  leaf = await its('sprig')
  await pressOn(page, leaf.locator('#canvas'))
  await page.keyboard.press('Control+KeyZ')
  await shows('taken back', 'SVG Studio,leaf*')
  check('its old file', existsSync(at('src/icons/leaf.svg')), true)

  // All drawings are at the page.
  leaf = await its('leaf')
  await pressOn(page, leaf.locator('#canvas'))
  await page.keyboard.press('Control+Backspace')
  await shows('to the wall', 'SVG Studio*,leaf')
  await close('leaf')
  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  await shows('Reset', 'SVG Studio*,logo')
  await close('logo')
  await gone()
  await look(await itsPage(), '') // which came anew with Reset
  if (wrong.length) fail(`drawings in tabs of their own: ${wrong.join('; ')}`)
  else step('two drawings are open side by side, each in a tab with its name, and an AI hears of the one that was pressed last')
}

// STUDIO is the studio in the project of the drawings, for openIn.
const STUDIO = { key: 'built-in:svg', panel: 'studio', title: 'SVG Studio', ready: () => window.studio?.loaded && window.studio.project.name === 'kettle' }

// svgAgain is for the end of the pass, when the app was started anew: what waits under Results is there, and what was done
// before can still be taken back.
export async function svgAgain({ page, step, fail, bin, env, projectDir }) {
  const dir = join(dirname(projectDir), 'kettle')
  const added = join(dir, 'src', 'icons', 'teapot-hot.svg')
  const text = readFileSync(added, 'utf8')
  const frame = await openIn({ page, bin, env, dir, ...STUDIO })
  const results = await frame.evaluate(() => window.studio.takes.list.map((take) => take.title).sort().join())
  const keys = page.getByRole('group', { name: 'Keys of SVG Studio' }) // a notice may have an Undo of its own
  await keys.getByRole('button', { name: 'Undo', exact: true }).click()
  const back = await until(() => !existsSync(added))
  await keys.getByRole('button', { name: 'Redo', exact: true }).click()
  const again = await until(() => existsSync(added) && readFileSync(added, 'utf8') === text)
  if (results !== 'heart,teapot,teapot-hot' || !back || !again) fail(`after the app started anew: results ${results}, undo took the drawing away ${!!back}, redo brought it back ${!!again}`)
  else step('the app starts anew: the results wait where they were, and a drawing that was added before can still be taken back')
}

// svgLocked is for an app that was started to look only: every drawing can be looked at, and neither a hand nor an AI
// changes one.
export async function svgLocked({ page, step, fail, bin, env, projectDir }) {
  const dir = join(dirname(projectDir), 'kettle')
  const kettle = join(dir, 'src', 'icons', 'kettle.svg')
  const was = readFileSync(kettle, 'utf8')
  const frame = await openIn({ page, bin, env, dir, ...STUDIO }, '--read-only')
  await frame.evaluate(() => window.studio.open('src/icons/kettle.svg'))
  await drawn(frame)
  await frame.locator('#canvas').focus()
  await page.keyboard.press('ControlOrMeta+KeyA')
  await page.keyboard.press('Delete')
  const fields = await frame.locator('#right input:not([readonly], [disabled])').count()
  const call = caller({ bin, env, projectDir: dir, extension: 'svg' })
  const read = await call('read', { drawing: 'src/icons/kettle.svg' })
  const wrote = await call('change', { drawing: 'src/icons/kettle.svg', changes: [{ element: '#knob', set: { stroke: 'red' } }] })
  if (read.code !== 0 || !read.text.includes('knob') || wrote.code === 0 || readFileSync(kettle, 'utf8') !== was || fields) {
    fail(`to look only: read ${read.code} ${read.text.slice(0, 200)}; wrote ${wrote.code} ${wrote.text.slice(0, 200)}; the file is the same ${readFileSync(kettle, 'utf8') === was}, ${fields} fields to type in`)
  } else step(`started to look only, the drawings are there to see, and neither a hand nor an AI changes one (${wrote.text.trim().split('\n').pop()})`)
}
