// Design's part of the extensions' end-to-end pass (extensions.mjs runs it): a board of 31 frames that an AI
// wrote as files, on the canvas of the real app. Nothing of a hostile page runs or loads there, and Play holds
// one that runs. What a person does by hand and what an AI does with the tools lands in the same files as small
// changes; both can be taken back; and the app's own pages show the board where it has to do with them.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { attachFrom, projectAt, remove, toldInContrast } from './asks.mjs'
import { pressOn, runFacts, tabThrough, until } from './hands.mjs'

// A font of the app's own, as somebody would drop one on the canvas.
const FONT = resolve(import.meta.dirname, '../../../ui/forge_ui/static/D-DINCondensed-Bold.woff2')
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const FAR = 'https://example.invalid'

const screen = (i, next) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Screen ${i}</title>
    <link rel="stylesheet" href="../tokens.css" />
    <style>
      main { padding: var(--space-8); }
      li { padding: var(--space-2) 0; border-bottom: 1px solid var(--border); }
      .next { display: inline-block; padding: var(--space-2) var(--space-4); border-radius: var(--radius); background: var(--accent); color: var(--accent-text); }
    </style>
  </head>
  <body>
    <main>
      <h1 id="title">Screen ${i}</h1>
      <p>Step ${i} of the checkout.</p>
      <ul>
${Array.from({ length: 12 }, (_, n) => `        <li>Line ${n + 1} of screen ${i}</li>`).join('\n')}
      </ul>
      <a class="next" href="${next}.html">Next</a>
      <a id="away" href="${FAR}/away">Help</a>
    </main>
  </body>
</html>
`

// Its script tries every way out of the frame that Play shows it in, and writes down what happened.
const PROBE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Probe</title><link rel="stylesheet" href="../tokens.css"></head><body><p id="out">…</p><script>
const seen = {}
const done = () => { document.getElementById('out').textContent = JSON.stringify(seen); document.body.dataset.done = '1' }
const tries = []
tries.push(fetch('${FAR}/x').then(() => { seen.fetch = 'reached' }, () => { seen.fetch = 'blocked' }))
try { parent.document.title; seen.parent = 'reached' } catch { seen.parent = 'blocked' }
try { top.location.href = '${FAR}/top'; seen.top = 'tried' } catch { seen.top = 'blocked' }
try { seen.popup = window.open('${FAR}/pop') ? 'opened' : 'blocked' } catch { seen.popup = 'blocked' }
const at = location.pathname.slice(0, location.pathname.indexOf('~project'))
for (const [name, tag, src] of [['kit', 'script', at + '~kit/forge-kit.js'], ['page', 'script', at + 'main.js'], ['app', 'img', '/app/health'], ['web', 'img', '${FAR}/i.png']]) {
  tries.push(new Promise((resolve) => { const el = document.createElement(tag); el.src = src; el.onload = () => { seen[name] = 'loaded'; resolve() }; el.onerror = () => { seen[name] = 'blocked'; resolve() }; document.head.append(el) }))
}
const form = document.createElement('form')
form.action = '${FAR}/form'
document.body.append(form)
form.submit()
tries.push(new Promise((resolve) => setTimeout(() => { seen.form = 'blocked'; resolve() }, 200)))
parent.postMessage({ forge: 'ready', nonce: 'probe' }, '*')
Promise.all(tries).then(done)
</script></body></html>
`

// Everything in a page that runs or loads without a script of its own. The canvas shares Design's page, so
// there nothing of it may do either.
const HOSTILE = `<!doctype html>
<html lang="en" onclick="window.owned = 'html'">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="refresh" content="0;url=${FAR}/refresh" />
    <base href="${FAR}/base/" />
    <title>Hostile</title>
    <link rel="stylesheet" href="${FAR}/style.css" />
    <link rel="preload" as="image" href="${FAR}/preload.png" />
    <style>@import url("${FAR}/import.css"); body { background: url("${FAR}/ground.png") } @font-face { font-family: Far; src: url("${FAR}/far.woff2") } p { font-family: Far }</style>
    <script>window.owned = 'script'</script>
    <script src="../../../main.js"></script>
    <script type="module">window.owned = 'module'</script>
  </head>
  <body onload="window.owned = 'load'">
    <p id="calm">Nothing of this page runs.</p>
    <img src="${FAR}/a.png" srcset="${FAR}/b.png 2x" alt="" onerror="window.owned = 'error'" />
    <img src="nothing.png" alt="" onerror="window.owned = 'error'" />
    <svg width="10" height="10" onload="window.owned = 'svg'"><script>window.owned = 'svg script'</script><image href="${FAR}/c.png" /><use href="${FAR}/d.svg#x" /></svg>
    <iframe src="${FAR}/frame" srcdoc="<script>parent.owned = 'srcdoc'</script>"></iframe>
    <object data="${FAR}/object"></object><embed src="${FAR}/embed" />
    <video autoplay poster="${FAR}/poster.png"><source src="${FAR}/film.mp4" /></video>
    <form action="${FAR}/form"><input autofocus onfocus="window.owned = 'focus'" /><button formaction="javascript:window.owned = 'form'">Go</button></form>
    <a href="javascript:window.owned = 'link'">Link</a>
    <details open ontoggle="window.owned = 'toggle'"><summary>More</summary></details>
    <div style="background: url('${FAR}/inline.png'); animation: spin 1s" onanimationstart="window.owned = 'animation'">Box</div>
    <template shadowrootmode="open"><script>window.owned = 'template'</script></template>
    <x-made is="x-made"></x-made>
  </body>
</html>
`

const lines = (text) => text.split('\n')
// changed lists the lines that a text has and another has not.
export const changed = (text, other) => {
  const left = lines(other)
  return lines(text).filter((line) => {
    const at = left.indexOf(line)
    if (at >= 0) left.splice(at, 1)
    return at < 0
  })
}

// seriousIn is what axe finds in a page of Design. The boards' own pages, on the canvas and in the small
// pictures, are the person's work: Design's check looks at those.
const seriousIn = (frame) =>
  frame.evaluate(async (tags) => {
    const { violations } = await window.axe.run({ exclude: [['.world'], ['design-view']] }, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })
    return violations.filter((one) => /critical|serious/.test(one.impact)).map((one) => `${one.id}: ${one.nodes.slice(0, 3).map((node) => node.target.join(' ')).join(', ')}`)
  }, TAGS)

// bookOf goes through the page of all that the board has, by its list and by the keys, and back to the canvas.
async function bookOf({ page, step, fail, frame }) {
  const book = frame.locator('#book')
  const called = () => book.locator('.leaf h2').first().textContent({ timeout: 4000 }).catch(() => null)
  await frame.locator('#canvas').focus()
  await page.keyboard.press('Shift+B')
  const first = await called()
  await page.keyboard.press('ArrowDown')
  const second = await called()
  const wrong = []
  const entries = book.locator('.entry')
  for (let i = 0; i < (await entries.count()); i++) {
    await entries.nth(i).evaluate((entry) => entry.click())
    wrong.push(...(await seriousIn(frame)).map((line) => `${i}: ${line}`))
  }
  await page.keyboard.press('Escape')
  const isBack = await until(async () => !(await book.locator('.leaf').count()))
  if (first !== 'At a glance' || second !== 'Colours' || !isBack) fail(`the page of the board's tokens and components: ${first}, then ${second}, back on the canvas ${!!isBack}`)
  else if (wrong.length) fail(`the page of the board's tokens and components: axe ${wrong.join('; ')}`)
  else step('Shift B shows the tokens and components of the board as a page, the arrows go through it, axe finds nothing serious, and Escape leads back')
}

// designOf is Design's page in the app, once it is there.
export async function designOf(page) {
  const element = page.locator('iframe[data-extension=design][title="Design"]')
  return (await element.elementHandle()).contentFrame()
}

// canvasOf is where things are on the canvas of Design's page, and what brings them into view.
export async function canvasOf(page, frame, element) {
  // Where something of a frame is, in the window's pixels. The interface's size is 100 % here.
  const box = await element.boundingBox()
  const spot = (id, selector) =>
    frame.evaluate(([one, what]) => {
      const { x, y, width, height } = window.studio.canvas.viewOf(one).view.querySelector(what).getBoundingClientRect()
      return { x, y, width, height }
    }, [id, selector])
  const over = async (id, selector, [across, down] = [0.5, 0.5]) => {
    const it = await spot(id, selector)
    return [box.x + it.x + it.width * across, box.y + it.y + it.height * down]
  }
  // stands says that the canvas has come to rest: it glides to where it goes, a step with each frame drawn.
  const stands = () =>
    frame.evaluate(async () => {
      const { stage } = window.studio.canvas
      const { x, y, zoom } = stage.at
      for (let i = 0; i < 3; i++) await new Promise((next) => requestAnimationFrame(next))
      return stage.at.x === x && stage.at.y === y && stage.at.zoom === zoom
    })
  // go picks a frame and has the canvas show it, as large as it goes.
  const go = async (id) => {
    await frame.evaluate((one) => window.studio.pick([{ frame: one, key: null }], { show: true }), id)
    await frame.locator('#canvas').focus()
    await page.keyboard.press('Shift+Digit2')
    await page.waitForTimeout(250)
    await until(stands)
  }
  return { box, spot, over, stands, go }
}

export async function design({ page, app, step, fail, shots, bin, env, projectDir, runDir, openFromPalette, axe, proxied, own }) {
  const run = (args, input) => spawnSync(bin, args, { env, cwd: projectDir, encoding: 'utf8', timeout: 60_000, input })
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))

  // ---- A board as an AI writes one: files, with no app.
  const made = run(['board', 'new', 'Checkout', '--json'])
  const dir = join(projectDir, 'design', 'boards', 'checkout')
  const at = (path) => join(dir, ...path.split('/'))
  const read = (path) => readFileSync(at(path), 'utf8')
  if (made.status !== 0 || !existsSync(at('board.json'))) return fail(`board new: ${made.status} ${made.stdout} ${made.stderr}`)
  const frames = []
  for (let i = 1; i <= 30; i++) {
    const id = `f${String(i).padStart(2, '0')}`
    frames.push({ id, title: `Screen ${i}`, file: `frames/${id}.html`, x: ((i - 1) % 6) * 1400, y: Math.floor((i - 1) / 6) * 950, width: 1280, height: 800 })
    writeFileSync(at(`frames/${id}.html`), screen(i, `f${String((i % 30) + 1).padStart(2, '0')}`))
  }
  frames.push({ id: 'probe', title: 'Probe', file: 'frames/probe.html', x: 0, y: 5 * 950, width: 800, height: 600 })
  writeFileSync(at('frames/probe.html'), PROBE)
  spawnSync('git', ['init', '-q'], { cwd: projectDir, timeout: 60_000 })
  const board = (list) => `${JSON.stringify({ forge_design_board: 1, name: 'Checkout', about: 'Paying for a bag, from the bag to the thanks.', tokens: 'tokens.css', start: 'f01', frames: list }, null, 2)}\n`
  writeFileSync(at('board.json'), board(frames))
  remove(at('frames/home.html'))
  const checked = run(['board', 'check', dir])
  const warned = lines(checked.stdout).filter((line) => line.includes('example.invalid/away leaves the board')).length
  if (checked.status !== 0 || warned !== 30) fail(`board check: ${checked.status} ${checked.stdout.slice(0, 400)}`)
  else step('forge dash board check takes the board an AI wrote, and warns of its 30 links out of the board')
  // The same rules as the app's, in a terminal: what only a page that is drawn can tell, and a picture in the dark.
  {
    const chrome = process.env.FORGE_DASH_E2E_CHROME && { FORGE_DASH_CHROME: process.env.FORGE_DASH_E2E_CHROME }
    const drawn = spawnSync(bin, ['board', 'check', dir, '--full', '--json'], { env: { ...env, ...chrome }, cwd: projectDir, encoding: 'utf8', timeout: 180_000 })
    const { full } = drawn.stdout ? Object.values(JSON.parse(drawn.stdout))[0] : {}
    const dim = join(projectDir, 'dim.png')
    const shot = spawnSync(bin, ['board', 'shot', dir, 'f01', '--scheme', 'dark', '--out', dim], { env: { ...env, ...chrome }, cwd: projectDir, encoding: 'utf8', timeout: 90_000 })
    const titles = (full?.findings ?? []).map(({ title }) => title)
    if (full?.drawn !== 31 || !titles.length || !existsSync(dim)) fail(`board check --full: ${drawn.status} ${drawn.stderr} drew ${full?.drawn}, ${titles.join('; ')}; shot ${shot.status} ${shot.stderr}`)
    else step('forge dash board check --full draws its 31 pages with no app and says what the pane of the app does; shot has one in the dark')
    remove(dim)
    // No window is as narrow as a phone. What stands at the right edge of its page is at the right edge of the picture.
    const phone = join(projectDir, 'phone-board')
    mkdirSync(join(phone, 'frames'), { recursive: true })
    writeFileSync(join(phone, 'board.json'), JSON.stringify({ forge_design_board: 1, name: 'Phone', frames: [{ id: 'f', title: 'F', file: 'frames/f.html', x: 0, y: 0, width: 390, height: 844 }] }))
    writeFileSync(join(phone, 'frames/f.html'), '<!doctype html><html lang="en"><head><title>F</title></head><body><div style="position: fixed; right: 0; bottom: 0; width: 20px; height: 20px; background: #ff0000"></div></body></html>')
    const small = join(phone, 'f.png')
    const taken = spawnSync(bin, ['board', 'shot', phone, 'f', '--out', small], { env: { ...env, ...chrome }, cwd: projectDir, encoding: 'utf8', timeout: 90_000 })
    const corner = existsSync(small) && (await page.evaluate(async (data) => {
      const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]))
      const pen = new OffscreenCanvas(picture.width, picture.height).getContext('2d')
      pen.drawImage(picture, 0, 0)
      return [picture.width, picture.height, ...pen.getImageData(picture.width - 5, picture.height - 5, 1, 1).data].join(' ')
    }, readFileSync(small).toString('base64')))
    if (corner !== '390 844 255 0 0 255') fail(`the picture of a phone's page is ${corner}: ${taken.status} ${taken.stderr}`)
    remove(phone)
  }
  // One more, hostile in every way but a script's.
  writeFileSync(at('frames/hostile.html'), HOSTILE)
  writeFileSync(at('board.json'), board([...frames, { id: 'hostile', title: 'Hostile', file: 'frames/hostile.html', x: 1400, y: 5 * 950, width: 800, height: 600 }]))

  // ---- What leaves for the network: a request Chrome sent, not one a rule blocked first (Playwright tells of
  // those too, then of their failure).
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

  // ---- Design opens a project's only board by itself.
  const entry = await until(async () => ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((e) => e.key === 'built-in:design' && e.state === 'consent'))
  if (!entry) return fail('Design is not offered')
  await app('POST', '/app/extensions/allow', { key: entry.key, digest: entry.digest })
  const element = page.locator('iframe[data-extension=design][title="Design"]')
  await openFromPalette('Open Design', element)
  const frame = await designOf(page)
  const drawn = await frame
    .waitForFunction(() => {
      const { board: open, canvas } = window.studio ?? {}
      return open?.frames.length === 32 && open.frames.every((one) => canvas.viewOf(one.id)?.page)
    }, null, { timeout: 20_000, polling: 100 })
    .then(() => null, (error) => error.message.split('\n')[0])
  if (drawn) return fail(`the canvas shows ${await frame.evaluate(() => window.studio?.board?.frames.length ?? 'no board')} frames: ${drawn}`)
  step('Design opens the board, its 32 frames on one canvas')
  await picture('design-board')

  const { box, spot, over, stands, go } = await canvasOf(page, frame, element)

  // ---- Nothing of a page runs or loads on the canvas.
  await go('hostile')
  await page.mouse.click(...(await over('hostile', 'a')))
  await page.mouse.click(...(await over('hostile', 'button')))
  await page.waitForTimeout(500)
  const still = await frame.evaluate(() => {
    const { view } = window.studio.canvas.viewOf('hostile')
    const all = [...view.querySelectorAll('*')]
    return {
      owned: window.owned ?? null,
      calm: view.querySelector('#calm')?.textContent,
      frames: view.querySelectorAll('iframe[src], iframe[srcdoc], object[data], embed[src]').length,
      scripts: all.filter((el) => el.localName === 'script' && (el.textContent || el.src)).length,
      handlers: all.flatMap((el) => el.getAttributeNames().filter((name) => name.startsWith('on')).map((name) => `${el.localName} ${name}`)),
    }
  })
  const gone = await left()
  if (still.owned || still.calm !== 'Nothing of this page runs.' || still.frames || still.scripts || still.handlers.length || gone.length) fail(`a hostile page on the canvas: ${JSON.stringify(still)}; sent: ${gone.join(' ') || 'nothing'}`)
  else step('a hostile page on the canvas: nothing of it runs, frames or loads')

  // ---- Smooth: the wheel pans and zooms the frames; the page's own time between drawings.
  await frame.locator('#canvas').focus()
  await page.keyboard.press('Shift+Digit1')
  await page.waitForTimeout(250)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await frame.evaluate(() => {
    window.frameTimes = []
    let last = performance.now()
    const tick = (now) => {
      window.frameTimes.push(now - last)
      last = now
      if (window.frameTimes.length < 400) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  for (let i = 0; i < 20; i++) await page.mouse.wheel(30, 20)
  await page.keyboard.down('Control')
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, i < 5 ? -120 : 120)
  await page.keyboard.up('Control')
  const times = (await frame.evaluate(() => window.frameTimes.slice(1))).sort((a, b) => a - b)
  const median = times[Math.floor(times.length / 2)] ?? 999
  const slow = times[Math.floor(times.length * 0.95)] ?? 999
  const elements = await frame.evaluate(() => window.studio.board.frames.reduce((sum, one) => sum + window.studio.canvas.viewOf(one.id).view.querySelectorAll('*').length, 0))
  // The budget is a drawing every 50 ms at the median. macOS runners draw with no GPU on a shared machine and
  // measured 33 to 67 ms on the same code (Windows: 16.7 each time), so they get 100 ms.
  const budget = process.platform === 'darwin' ? 100 : 50
  if (!times.length || median > budget || elements < 500) fail(`panning and zooming ${elements} elements: median ${median.toFixed(1)} ms a drawing (budget ${budget} ms), 95% under ${slow.toFixed(1)} ms`)
  else step(`panning and zooming 32 frames with ${elements} elements: ${median.toFixed(1)} ms a drawing at the median, 95% under ${slow.toFixed(1)} ms (headless, no GPU)`)

  // ---- The side panes go away with one press, and by themselves where the panel is narrow. Then they lie over
  // the canvas when they are asked for, and what was fitted into it stays whole.
  const room = (width) =>
    frame.evaluate(async (width) => {
      if (width) document.getElementById('app').style.maxWidth = width
      await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 60)))
      const boxOf = (id) => document.getElementById(id).getBoundingClientRect()
      const { canvas, board } = window.studio
      const shown = board.frames.map((one) => canvas.screen(one)).every((one) => one.x >= 0 && one.x + one.width <= canvas.el.clientWidth)
      return { canvas: boxOf('canvas').width, left: boxOf('left').width, right: boxOf('right').width, over: boxOf('left').right > boxOf('canvas').left + 10, shown }
    }, width)
  await frame.locator('#canvas').focus()
  await page.keyboard.press('Shift+Digit1')
  await page.waitForTimeout(250)
  const wide = await room()
  await page.keyboard.press('Control+Backslash')
  const whole = await room()
  await page.keyboard.press('Control+Backslash')
  const narrow = await room('860px')
  await frame.getByRole('button', { name: 'Show the left pane' }).click()
  const asked = await room()
  const wideAgain = await room('none')
  if (!wide.left || !wide.right || !wide.shown || whole.left || whole.right || whole.canvas < wide.canvas + wide.left + wide.right - 4 || !whole.shown) fail(`the side panes with Ctrl \\: ${JSON.stringify([wide, whole])}`)
  else if (narrow.left || !narrow.right || !narrow.shown || !asked.over || asked.canvas !== narrow.canvas || wideAgain.over || wideAgain.canvas !== wide.canvas) fail(`the side panes in a narrow panel: ${JSON.stringify([narrow, asked, wideAgain])}`)
  else step('the side panes give the canvas their room: with Ctrl \\, and by themselves in a narrow panel')

  // ---- The Tab key: a page with no tabs of its own comes right after the page header, and lets go at both ends.
  const passed = await tabThrough(page, await frame.frameElement())
  if (passed.wrong) fail(`Tab through Design's page: ${passed.wrong}`)
  else step(`Tab goes through Design's page and on: from "${passed.before}" into it, out of it to "${passed.after}", and back`)

  // ---- By hand: words changed where they stand, then a value in the inspector. Each is a line of the file.
  const before = read('frames/f01.html')
  const written = (path, was) => until(() => read(path) !== was && read(path))
  await frame.locator('#layers fd-tree').evaluate((tree) => void (tree.scrollTop = 0))
  await frame.locator('#layers [role=treeitem][data-id="f01"]').click()
  const picked = await frame.evaluate(() => window.studio.picked.map((item) => item.frame).join())
  if (picked !== 'f01') fail(`a press on a layer picked ${picked}`)
  await go('f01')
  await page.mouse.dblclick(...(await over('f01', 'h1', [0.1, 0.5])))
  await page.waitForTimeout(150)
  await page.keyboard.press('ControlOrMeta+KeyA') // the browser's own key, which on a Mac has ⌘
  await page.keyboard.type('Your bag')
  await page.keyboard.press('Escape')
  const worded = (await written('frames/f01.html', before)) ?? before
  const words = changed(worded, before)
  if (words.length !== 1 || words[0].trim() !== '<h1 id="title">Your bag</h1>') fail(`words edited on the canvas: ${JSON.stringify(words)}`)
  await page.mouse.click(...(await over('f01', 'h1', [0.1, 0.5])))
  const size = frame.locator('#right').getByLabel('Size', { exact: true })
  await size.fill('40')
  await size.press('Enter')
  const sized = (await written('frames/f01.html', worded)) ?? worded
  const styled = changed(sized, worded)
  const shown = await frame.evaluate(() => getComputedStyle(window.studio.canvas.viewOf('f01').view.querySelector('h1')).fontSize)
  if (styled.length > 3 || !styled.join().includes('font-size: 40px') || shown !== '40px') fail(`a size in the inspector: ${JSON.stringify(styled)}, shown ${shown}`)
  else step(`words edited on the canvas change one line of the page, a size in the inspector ${styled.length}`)
  await picture('design-hand')

  // ---- A token changes every frame that uses it, and one line of tokens.css.
  const tokens = read('tokens.css')
  await frame.locator('#head').getByRole('radio', { name: 'Tokens' }).click()
  const accent = frame.locator('#tokens').getByRole('textbox', { name: '--accent', exact: true })
  await accent.fill('#c02626')
  await accent.press('Enter')
  const recoloured = changed((await written('tokens.css', tokens)) ?? tokens, tokens)
  const grounds = await frame.evaluate(() => ['f01', 'f17', 'f30'].map((id) => getComputedStyle(window.studio.canvas.viewOf(id).view.querySelector('.next')).backgroundColor))
  if (recoloured.length !== 1 || grounds.some((color) => color !== 'rgb(192, 38, 38)')) fail(`a token changed: ${JSON.stringify(recoloured)}, drawn ${grounds.join(' ')}`)
  else step('a token changed by hand redraws every frame that uses it, and changes one line of tokens.css')

  // ---- Undo takes all three back, to the byte, and redo brings them again.
  const files = () => [read('frames/f01.html'), read('tokens.css')].join('\0')
  const [first, last] = [[before, tokens].join('\0'), files()]
  await frame.locator('#canvas').focus()
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+KeyZ')
  const back = await until(() => files() === first)
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+Shift+KeyZ')
  const again = await until(() => files() === last)
  if (!back || !again) fail(`undo: back ${!!back}, again ${!!again}`)
  else step('undo takes the three changes back, to the byte, and redo brings them again')

  // ---- A note, pinned with C and a press; then the AI's turn, on the files: it changes the page and answers.
  await go('f01')
  await page.keyboard.press('KeyC')
  await page.mouse.click(...(await over('f01', 'h1', [0.2, 0.5])))
  const said = frame.getByRole('textbox', { name: 'What should change here' })
  await said.fill('Say how many things are in it')
  await frame.getByRole('button', { name: 'Pin it' }).click()
  const notes = () => {
    try {
      return JSON.parse(read('comments.json')).comments
    } catch {
      return []
    }
  }
  const pinned = await until(() => notes().find((note) => note.text === 'Say how many things are in it'))
  if (!pinned || pinned.frame !== 'f01' || pinned.by !== 'person' || pinned.x < 32 || pinned.x > 400 || pinned.y < 32 || pinned.y > 140) fail(`the pinned note: ${JSON.stringify(pinned)}`)
  await picture('design-note')
  const changedAt = Date.now()
  writeFileSync(at('frames/f01.html'), read('frames/f01.html').replace('Your bag', 'Your bag, 3 things'))
  writeFileSync(at('comments.json'), read('comments.json').replace('"text": "Say how many things are in it"', '"text": "Say how many things are in it", "done": true, "answer": "It counts them now."'))
  const followed = await until(() =>
    frame.evaluate((id) => {
      const { canvas, board: open } = window.studio
      return canvas.viewOf('f01').view.querySelector('h1').textContent === 'Your bag, 3 things' && JSON.parse(open.text('comments.json')).comments.some((note) => note.id === id && note.done)
    }, pinned?.id),
  )
  const took = Date.now() - changedAt
  await frame.locator('#head').getByRole('radio', { name: /^Notes/ }).click()
  await frame.locator('#notes').getByRole('radio', { name: 'Done' }).click()
  await frame.locator('#notes .note-row').first().click()
  const answered = await frame.locator('#thread').textContent()
  if (!followed || took > 1500 || !answered.includes('It counts them now.')) fail(`a page and a note changed on the disk: ${followed ? `shown after ${took} ms` : 'never shown'}, the thread: ${answered}`)
  else step(`a pinned note lands in comments.json; what an AI then changes in the files shows after ${took} ms`)
  await page.keyboard.press('Escape')

  // ---- An AI with the tools, from a terminal: it reads the board, draws a screen, looks at it, mends it. Each
  // change shows on the canvas with its name, is a step of its own, and can be taken back.
  const listed = lines(run(['ext', 'tools']).stdout).filter((line) => line.startsWith('design__')).length
  const { tools } = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../internal/extensions/builtin/design/forge-extension.json'), 'utf8'))
  const calls = []
  const call = (name, fields) => {
    const got = run(['ext', 'call', `design__${name}`, '--by', 'Claude Code', '--fields', '-'], JSON.stringify(fields))
    calls.push(`${name} ${got.status}`)
    if (got.status !== 0) fail(`design__${name}: ${got.status} ${got.stdout.slice(0, 300)} ${got.stderr.slice(0, 300)}`)
    return got.stdout
  }
  const overview = call('read', { board: 'checkout' })
  await frame.evaluate(() => (window.theirs.touched = -Infinity)) // the person has not touched the canvas for a while
  const added = call('add_frame', {
    board: 'checkout',
    title: 'Pay',
    width: 390,
    height: 700,
    html: '<main>\n  <h1>Pay</h1>\n  <p class="total">42.00</p>\n  <form action="f03.html">\n    <label>Card <input name="card"></label>\n    <button>Pay now</button>\n  </form>\n</main>',
    css: 'main, form { display: grid; gap: var(--space-4); }\nmain { padding: var(--space-6); }\nbutton { padding: var(--space-3) var(--space-4); border: 0; border-radius: var(--radius); background: var(--accent); color: var(--accent-text); }',
    note: 'The card alone, no account.',
  })
  await frame.waitForFunction(() => window.studio.canvas.viewOf('pay')?.page, null, { timeout: 5_000 }).catch(() => fail('the frame an AI added does not show'))
  const looked = call('look', { board: 'checkout', frame: 'pay' })
  const shot = /\[a picture, image\/\w+, \d+ KB: (.+)\]/.exec(looked)?.[1]
  const change = call('change', { board: 'checkout', frame: 'pay', title: 'Make the total larger', changes: [{ element: '.total', style: { 'font-size': 'var(--text-lg)' }, text: '42.00 in all' }] })
  const report = call('check', { board: 'checkout', frame: 'pay' })
  const inView = () => {
    const { canvas } = window.studio
    const [box, view] = [canvas.screen(canvas.boxOf({ frame: 'pay' })), canvas.el]
    return box.x >= 0 && box.y >= 0 && box.x + box.width <= view.clientWidth && box.y + box.height <= view.clientHeight
  }
  await frame.waitForFunction(inView, null, { timeout: 5_000 }).catch(() => fail('the canvas did not go along to the frame an AI added'))
  const pay = read('frames/pay.html')
  const strip = await frame.locator('#strip').textContent()
  await picture('design-ai')
  if (listed !== Object.keys(tools).length || !overview.includes('f01') || !added.includes('pay') || !change || !report || !shot || !existsSync(shot) || statSync(shot).size < 2000 || !pay.includes('42.00 in all') || !pay.includes('var(--text-lg)') || !strip.includes('Claude Code')) {
    fail(`an AI at work: ${listed} tools, ${calls.join(', ')}, picture ${shot}, the strip says ${strip}, the page ${pay}`)
  } else step(`an AI draws a screen with the tools (${calls.join(', ').replaceAll(' 0', '')}): the canvas goes along to it, and says whose it is`)
  if (shot) rmSync(shot, { force: true })
  await go('pay')
  await page.keyboard.press('Control+KeyZ')
  const taken = await until(() => read('frames/pay.html') !== pay && read('frames/pay.html'))
  await page.keyboard.press('Control+KeyZ')
  const without = await until(() => !existsSync(at('frames/pay.html')))
  await page.keyboard.press('Control+Shift+KeyZ')
  await page.keyboard.press('Control+Shift+KeyZ')
  const kept = await until(() => existsSync(at('frames/pay.html')) && read('frames/pay.html') === pay)
  if (!taken?.includes('42.00</p>') || !without || !kept) fail(`the AI's steps: its change back ${!!taken}, its frame back ${!!without}, both again ${!!kept}`)
  else step('each change of the AI is one step for the person to take back')

  // ---- What the person locks stays as it is: a press goes past it, and the tools of an AI refuse it.
  const tagNow = () => frame.evaluate(() => window.studio.items.map((item) => item.node.tag).join())
  await go('pay')
  const total = await over('pay', '.total', [0.05, 0.5])
  await page.mouse.click(...total)
  const pressed = [await tagNow()]
  await page.keyboard.press('Control+Shift+KeyL')
  const locked = (await until(() => read('frames/pay.html') !== pay && read('frames/pay.html'))) ?? pay
  await page.mouse.click(...total)
  pressed.push(await tagNow())
  const refused = run(['ext', 'call', 'design__change', '--by', 'Claude Code', '--fields', '-'], JSON.stringify({ board: 'checkout', frame: 'pay', changes: [{ element: '.total', text: 'Free' }] }))
  if (pressed.join() !== 'p,main' || locked.replace(' data-locked', '') !== pay || refused.status === 0 || !`${refused.stdout}${refused.stderr}`.includes('locked') || read('frames/pay.html') !== locked) {
    fail(`a locked element: pressed ${pressed.join(', then ')}, the page ${JSON.stringify(changed(locked, pay))}, an AI ${refused.status} ${refused.stdout} ${refused.stderr}`)
  } else step('a locked element: a press goes past it, and an AI that would change it is told no')

  // ---- A guide, pulled out of the ruler onto a frame, stands with the frame in board.json.
  await go('f01')
  await page.keyboard.press('Shift+KeyR')
  const ruler = await frame.locator('.ruler[data-axis=y]').boundingBox()
  const edge = await spot('f01', '.design-root')
  await page.mouse.move(ruler.x + ruler.width / 2, box.y + edge.y + 40)
  await page.mouse.down()
  await page.mouse.move(box.x + edge.x + edge.width / 2, box.y + edge.y + 60, { steps: 4 })
  await page.mouse.move(box.x + edge.x + (edge.width * 200) / 1280, box.y + edge.y + 60, { steps: 4 })
  await page.mouse.up()
  const guides = await until(() => JSON.parse(read('board.json')).frames.find((one) => one.id === 'f01').guides)
  await picture('design-guide')
  await page.keyboard.press('Shift+KeyR')
  if (guides?.x?.length !== 1 || Math.abs(guides.x[0] - 200) > 3 || guides.y) fail(`a guide pulled out of the ruler: ${JSON.stringify(guides)}`)
  else step('a guide pulled out of the ruler stands with its frame in board.json')
  // The chat beside the canvas knows what is picked by now.
  const chips = page.getByRole('list', { name: 'Goes with the message' })
  if (!(await until(async () => (await chips.textContent()).includes('Screen 1'), 10))) fail(`the chat says that this is picked: ${await chips.textContent()}`)

  // ---- A font file dropped on the board is a typeface of it: one file, one rule in tokens.css, and a press
  // sets what is picked in it.
  const plain = [read('tokens.css'), read('frames/f01.html')]
  await frame.locator('#canvas').evaluate((el, data) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], 'Harbour-Bold.woff2', { type: 'font/woff2' }))
    const { x, y } = el.getBoundingClientRect()
    for (const name of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(name, { bubbles: true, cancelable: true, dataTransfer, clientX: x + 60, clientY: y + 60 }))
  }, readFileSync(FONT).toString('base64'))
  const ruled = (await written('tokens.css', plain[0])) ?? plain[0]
  await frame.locator('#head').getByRole('radio', { name: 'Assets' }).click()
  await page.mouse.click(...(await over('f01', 'h1', [0.1, 0.5])))
  await frame.locator('#left').getByRole('button', { name: 'Harbour 700', exact: true }).click()
  const set = changed((await written('frames/f01.html', plain[1])) ?? plain[1], plain[1])
  const face = await frame.evaluate(async () => {
    const { fontFamily, fontWeight } = getComputedStyle(window.studio.canvas.viewOf('f01').view.querySelector('h1'))
    return [fontFamily, (await document.fonts.load(`${fontWeight} 40px ${fontFamily}`)).map((one) => one.status).join()]
  })
  await picture('design-font')
  if (!existsSync(at('assets/Harbour-Bold.woff2')) || !/@font-face \{[^}]*"Harbour"[^}]*assets\/Harbour-Bold\.woff2/.test(ruled) || !set.join().includes('Harbour') || face[1] !== 'loaded') {
    fail(`a font dropped on the board: tokens.css ${JSON.stringify(changed(ruled, plain[0]))}, the page ${JSON.stringify(set)}, drawn ${face.join(' ')}`)
  } else step('a font file dropped on the board is kept with it, and a press sets the picked words in it')

  // ---- A frame deleted on the canvas goes with its page; what Design wrote is a board the check takes.
  await go('hostile')
  await page.keyboard.press('Delete')
  const deleted = await until(() => !existsSync(at('frames/hostile.html')))
  const sound = run(['board', 'check', '--json', dir])
  const result = Object.values(JSON.parse(sound.stdout || '{}'))[0]
  const others = (result?.warnings ?? []).filter((warning) => !warning.problem.includes('leaves the board'))
  if (!deleted || sound.status !== 0 || result.frames !== 32 || others.length) fail(`the board after all that: deleted ${!!deleted}, check ${sound.status} ${JSON.stringify(result?.problems)} ${JSON.stringify(others)}`)
  else step('a frame deleted on the canvas goes with its page, and forge dash board check takes what Design wrote')

  // ---- Play: the pages as a browser shows them, live. A link and a form lead to a frame, and Play goes with
  // them, each in its own size.
  await go('f01')
  const playKey = page.getByRole('button', { name: 'Play the prototype' })
  const playing = frame.locator('#play iframe')
  const closes = () => until(async () => !(await playing.count()))
  // A press on a key in the app's header leaves the keyboard with Design's page, whatever that is busy with.
  for (const busy of [0, 5, 40]) {
    await frame.evaluate((ms) => {
      setTimeout(() => {
        for (const end = performance.now() + ms; performance.now() < end; );
      }, 0)
    }, busy)
    await playKey.click()
    await playing.waitFor({ timeout: 5_000 })
    await page.keyboard.press('Escape')
    if (!(await closes())) return fail(`Escape after a press on Play, with ${busy} ms of work in the page, does not go back to the board`)
  }
  await playKey.click()
  const player = frame.frameLocator('#play iframe')
  const shows = frame.getByLabel('The frame', { exact: true })
  const plays = (id) => page.frames().some((one) => one.parentFrame() === frame && one.url().includes(`/frames/${id}.html`))
  const says = (words) => until(async () => (await frame.locator('#play [role=status]').textContent()).includes(words))
  // arrives waits until Play shows a frame: its page, and its name in the bar.
  const arrives = (id, title) => until(async () => plays(id) && (await shows.evaluate((select) => select.selectedOptions[0].textContent)) === title)
  // (a click from script: Playwright misplaces clicks in a frame drawn smaller than its size)
  const press = (selector) => player.locator(selector).evaluate((el) => el.click())
  const typed = await player.locator('h1').evaluate(() => document.fonts.ready.then(() => [...document.fonts].map((one) => `${one.family} ${one.status}`).join()))
  if (!/Harbour.* loaded/.test(typed)) fail(`Play: the board's font is ${typed || 'not there'}`)
  await press('.next')
  const linked = await arrives('f02', 'Screen 2')
  await picture('design-play')
  await shows.selectOption({ label: 'Pay' })
  await arrives('pay', 'Pay')
  const width = await frame.locator('#play iframe').evaluate((el) => el.offsetWidth)
  await press('button')
  const sent = await arrives('f03', 'Screen 3')
  if (!linked || width !== 390 || !sent) fail(`Play: a link led to its frame ${!!linked}, the phone's is ${width} px wide, a form led to its frame ${!!sent}`)
  else step('Play follows a link and a form from frame to frame, each in its own size')

  // ---- A link out goes nowhere, and Play says where it went; so with one to a page that is not there.
  const proxiedBefore = proxied.length
  await press('#away')
  const away = await says(`That link leaves the board: ${FAR}/away`)
  await player.locator('body').evaluate((body) => body.insertAdjacentHTML('beforeend', '<a id="gone" href="gone.html">Gone</a>'))
  await press('#gone')
  const missing = await says('a page the board does not have')
  await until(() => plays('f03'))
  await player.locator('body').evaluate((_, far) => location.assign(`${far}/script`), FAR)
  await page.waitForTimeout(700)
  // Chrome's connection predictor may open a connection to the link's host as the navigation starts, before the
  // rule stops it (a known limit: the host's name goes out, nothing is sent). Only that is let through here.
  // Chrome's own services may call home in the same half second: they stay in the list, told at the pass's end.
  const after = proxied.splice(proxiedBefore)
  proxied.push(...after.filter(own))
  const predicted = after.filter((line) => !own(line))
  if (predicted.some((line) => !/ CONNECT example\.invalid:443 /.test(line))) fail(`a link out of the board: the browser tried ${predicted.join(' | ')}`)
  else if (predicted.length) step(`a link out of the board: Chrome's predictor opened a connection to example.invalid:443 and sent nothing (${predicted.length})`)
  const strayed = await left()
  const stays = await arrives('f03', 'Screen 3')
  if (!away || !missing || !stays || strayed.length) fail(`Play: a link out told ${!!away}, a missing page told ${!!missing}, back on the page ${!!stays}; sent: ${strayed.join(' ') || 'nothing'}`)
  else step('a link out of the board, one to a missing page and a script that leaves: Play stays on its page and says so, and no request left')

  // ---- A page that runs in Play reaches neither Design, the app nor the network.
  await shows.selectOption({ label: 'Probe' })
  const told = await player.locator('body[data-done] #out').textContent({ timeout: 15_000 }).catch(() => null)
  const ways = JSON.parse(told ?? '{}')
  const open = Object.entries(ways).filter(([, got]) => got !== 'blocked')
  const reached = await left()
  if (Object.keys(ways).length !== 9 || open.length || reached.length) fail(`a page's ways out of Play: ${told ?? 'it never ran'}; sent: ${reached.join(' ') || 'nothing'}`)
  else step(`a page in Play reaches neither Design, the app nor the network (${Object.keys(ways).join(', ')}: blocked)`)
  // The keyboard is in the page now: a press on its ground, then Escape.
  const { x, y, width: across, height: down } = await playing.boundingBox()
  await page.mouse.click(x + across / 2, y + down - 10)
  const inPage = await player.locator('body').evaluate(() => document.hasFocus())
  await page.keyboard.press('Escape')
  if (!inPage || !(await closes())) return fail(`Escape in a page of Play does not go back to the board (the page has the keyboard: ${inPage})`)
  step('Escape goes back from Play to the board: after the press on its key, and in the page it shows')

  // ---- For everyone: the page itself, without the pages on its canvas, which are the board's own. The board goes
  // to the frame that Play ended at: axe reads the page in several steps, so nothing may move under it.
  if (!(await until(stands))) fail('Design: the board never comes to rest after Play')
  await frame.evaluate(axe.source)
  const serious = []
  for (const tab of ['Layers', 'Assets', 'Tokens', 'Notes']) {
    await frame.locator('#head').getByRole('radio', { name: new RegExp(`^${tab}`) }).click()
    serious.push(...(await seriousIn(frame)).map((line) => `${tab}: ${line}`))
  }
  if (serious.length) fail(`Design: axe ${serious.join('; ')}`)
  else step('Design: axe finds nothing serious, in each of its tabs')
  await bookOf({ page, step, fail, frame })
  page.off('request', listen)

  await inContrast({ page, step, fail, frame, go, projectDir })

  // ---- Start a run from the board: the goal names its frames, their links and its tokens. Nothing is sent.
  await page.getByRole('button', { name: 'Start a run from the board' }).click()
  const newRun = page.getByRole('group', { name: 'Start a run' })
  const goalBox = newRun.getByRole('textbox', { name: 'What should this run do?', exact: true })
  const goal = (await until(async () => {
    const said = await goalBox.inputValue().catch(() => '')
    return said.includes('frames/pay.html') && said
  })) ?? ''
  const wanted = ['Build the screens of the design board "Checkout" (design/boards/checkout)\n', '- Screen 1: design/boards/checkout/frames/f01.html (1280 × 800)', 'design/boards/checkout/tokens.css', 'The links between the pages are the flow']
  if (!goal.startsWith(wanted[0]) || !wanted.every((words) => goal.includes(words))) fail(`Start a run from the board: ${goal.slice(0, 400)}`)
  else step('Start a run writes a goal that names the board, its frames, links and tokens, unsent')
  await goalBox.fill('')

  // ---- A frame goes with a message, as its picture and where its files are.
  const goes = newRun.getByRole('list', { name: 'Goes with the message' })
  const picks = await attachFrom(newRun, 'design/attach')
  await picks.getByRole('searchbox').fill('Screen 7')
  await pressOn(page, picks.getByRole('button', { name: 'Attach Screen 7', exact: true })) // which closes the list
  const attached = await until(async () => (await goes.count()) && (await goes.textContent()).includes('Screen 7'))
  await picture('design-attached')
  if (!attached) fail('a frame picked over the message is not on it')
  else step('a frame of the board, picked over a message, goes with it')
  await goes.getByRole('button', { name: 'Leave out Screen 7' }).click()

  // ---- The app's own pages show the board where it has to do with them: the project's page, and the page of a
  // run whose goal names it.
  const goTo = (address) => page.evaluate((hash) => (location.hash = hash), address)
  const project = await projectAt(app, projectDir)
  await goTo(`#/projects/${encodeURIComponent(project?.id)}/runs`)
  const boards = page.getByRole('region', { name: 'Design boards' })
  await boards.scrollIntoViewIfNeeded({ timeout: 10_000 }).catch(() => {})
  const there = await until(() => boards.frameLocator('iframe').locator('.fd-caption').allTextContents().then((said) => said.join(), () => ''))
  const [goalFile, was] = [join(runDir, 'goal.txt'), readFileSync(join(runDir, 'goal.txt'), 'utf8')]
  writeFileSync(goalFile, goal)
  const key = ((await app('GET', '/api/runs')).body?.runs ?? []).find((one) => resolve(one.path) === resolve(runDir))?.key
  await goTo(`#/runs/${encodeURIComponent(key)}`)
  await runFacts(page)
  const builds = page.getByRole('region', { name: 'Design: Checkout' })
  await builds.scrollIntoViewIfNeeded({ timeout: 15_000 }).catch(() => {})
  const opens = await page.getByRole('button', { name: 'Open in Design', exact: true }).first().waitFor({ timeout: 10_000 }).then(() => true, () => false)
  await picture('design-run')
  await pressOn(page, builds.frameLocator('iframe').getByRole('button', { name: 'Open Screen 2 in Design', exact: true }))
  await element.waitFor({ timeout: 10_000 })
  const now = await designOf(page)
  const led = await until(() => now.evaluate(() => window.studio?.picked.map((item) => item.frame).join()).then((id) => id === 'f02', () => false))
  if (!there?.includes('Checkout') || !opens || !led) fail(`the app's own pages: the project shows ${JSON.stringify(there)}, the run has its key ${opens}, a frame there opens it ${!!led}`)
  else step("a project's page shows its boards, a run's the frames it builds; a press on one opens it in Design")
  writeFileSync(goalFile, was)
  await app('POST', '/app/extensions/disable', { key: entry.key })
}

// inContrast looks at the board in high contrast, which takes every fill of Design's page away: a page of the board has its
// own colours all the same, and what is picked is told. One that names no colours has the browser's, light or dark as it says.
async function inContrast({ page, step, fail, frame, go, projectDir }) {
  await frame.locator('#head').getByRole('radio', { name: /^Layers/ }).click()
  await go('f01')
  const colours = () => frame.evaluate(() => {
    const { ground, view } = window.studio.canvas.viewOf('f01')
    return [ground, ...view.querySelectorAll('*')].map((el) => `${el.localName} ${getComputedStyle(el).color} on ${getComputedStyle(el).backgroundColor}`)
  })
  const folder = join(projectDir, 'design', 'boards', 'plain')
  mkdirSync(join(folder, 'frames'), { recursive: true })
  writeFileSync(join(folder, 'board.json'), JSON.stringify({ forge_design_board: 1, name: 'Plain', frames: ['light', 'dark'].map((id) => ({ id, title: id, file: `frames/${id}.html`, x: 0, y: 0, width: 320, height: 200 })) }))
  for (const scheme of ['light', 'dark']) writeFileSync(join(folder, 'frames', `${scheme}.html`), `<!doctype html>\n<html lang="en"><head><meta name="color-scheme" content="${scheme}" /><title>Plain</title></head><body><p>Words</p></body></html>\n`)
  const plain = () => frame.evaluate(async () => {
    const [{ Board }, { FrameView }] = await Promise.all([import('./doc/board.js'), import('./view/frame.js')])
    const board = await Board.open(window.studio.own, 'plain')
    return board.frames.map(({ file, width, height }) => {
      const drawn = new FrameView(document.body.appendChild(document.createElement('div')))
      drawn.draw(board, file, { width, height })
      const said = `${getComputedStyle(drawn.view.querySelector('p')).color} on ${getComputedStyle(drawn.ground).backgroundColor}`
      drawn.host.remove()
      return said
    }).join(', ')
  })
  const usual = await colours()
  const plains = [await plain()]
  await page.emulateMedia({ forcedColors: 'active' })
  const untold = await toldInContrast(frame, { 'the layer that is picked': '.fd-row[aria-selected="true"]', 'the tool that is on': '.fd-tool[aria-pressed="true"]' }, { 'the canvas': '#canvas' })
  const taken = (await colours()).filter((one, i) => one !== usual[i])
  plains.push(await plain())
  await page.emulateMedia({ forcedColors: 'none' })
  remove(folder)
  if (plains.some((said) => said !== 'rgb(0, 0, 0) on rgb(255, 255, 255), rgb(255, 255, 255) on rgb(18, 18, 18)')) fail(`pages of a board that name no colours: ${plains.join('; in high contrast ')}`)
  else step('a page of a board that names no colours has those of the browser, light or dark as it says')
  if (untold.length || taken.length || usual.length < 5) fail(`Design in high contrast: ${untold.join('; ') || 'all is told'}, ${taken.length} of ${usual.length} colours are others: ${taken.slice(0, 3).join(', ')}`)
  else step(`in high contrast a page of the board keeps the colours of its ${usual.length} elements, and the picked layer and the tool are told`)
}

// designAgain is for the end of the pass: the app stops and starts anew, and what was done on the board before
// can still be taken back.
export async function designAgain({ page, step, fail, bin, env, projectDir }) {
  const hostile = join(projectDir, 'design', 'boards', 'checkout', 'frames', 'hostile.html')
  const run = (args) => spawnSync(bin, args, { env, cwd: projectDir, encoding: 'utf8', timeout: 120_000 })
  run(['stop', '--force'])
  const link = run(['open', '--no-browser']).stdout.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/)?.[0]
  if (!link || existsSync(hostile)) return fail(`the app did not start again: ${link}`)
  const { origin, searchParams } = new URL(link)
  await fetch(`${origin}/app/extensions/enable`, { method: 'POST', headers: { 'X-Forge-Dash-Token': searchParams.get('token'), 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'built-in:design' }) })
  // Another board beside it, and a computer whose files take their time: the one that was open is open again.
  if (run(['board', 'new', 'Other']).status !== 0) return fail('board new Other, for the start with two boards')
  const slow = async (route) => {
    await new Promise((done) => setTimeout(done, 300))
    await route.continue().catch(() => {}) // the page went
  }
  await page.route('**/app/extensions/call', slow)
  await page.goto(link)
  await page.waitForSelector('[data-slot=page-header]')
  await page.evaluate(() => (location.hash = '#/extensions/design/design'))
  const frame = await designOf(page)
  await frame.waitForFunction(() => window.studio?.board?.frames.length === 32, null, { timeout: 30_000 })
  await page.unroute('**/app/extensions/call', slow)
  await frame.locator('#canvas').focus()
  await page.keyboard.press('Control+KeyZ')
  const back = await until(() => existsSync(hostile))
  await page.keyboard.press('Control+Shift+KeyZ')
  const gone = await until(() => !existsSync(hostile))
  if (!back || !gone) fail(`after the app started anew: undo brought the frame back ${!!back}, redo took it ${!!gone}`)
  else step('the app starts anew, and what was done on the board before can still be taken back')
}
