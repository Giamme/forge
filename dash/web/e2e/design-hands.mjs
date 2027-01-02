// Design by hand, for the extensions' end-to-end pass (extensions.mjs runs it after design.mjs): what a designer does all
// day, on a small board of its own. Everything is a real press or key, and what it leaves is read from the files. In the
// end every step is taken back, to the byte.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { remove } from './asks.mjs'
import { canvasOf, changed, designOf } from './design.mjs'
import { contentsOf, drawn, pressOn, until } from './hands.mjs'

const html = (title, css, body) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${title}</title>
    <link rel="stylesheet" href="../tokens.css" />
    <style>
${css}
    </style>
  </head>
  <body>
${body}
  </body>
</html>
`
const card = (name, about) => `      <article class="card">
        <h2>${name}</h2>
        <p>${about}</p>
        <button type="button">Buy</button>
      </article>`
const SHOP = html(
  'Shop',
  `      main { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; padding: 40px; }
      .card { padding: 24px; border: 1px solid #d8d2c4; }
      .card h2 { margin: 0; font-size: 22px; color: #1f7a5c; }
      .card p { margin: 8px 0 16px; }`,
  `    <main>
${[card('Assam', 'Malty and strong.'), card('Sencha', 'Fresh as cut grass.'), card('Rooibos', 'Red, with no caffeine.')].join('\n')}
    </main>`,
)
const TEA = html('A tea', '      main { padding: 40px; }', `    <main>
      <h1 id="name">Assam</h1>
      <p>From a garden by the river.</p>
      <button type="button">Buy</button>
    </main>`)
// A page of somebody who only places things: nothing in it is laid out.
const free = (tag, id, [x, y, width, height], more, words = '') => `      <${tag} id="${id}" class="free" style="position: absolute; left: ${x}px; top: ${y}px; margin: 0${width ? `; width: ${width}px` : ''}${height ? `; height: ${height}px` : ''}${more && `; ${more}`}">${words}</${tag}>`
const LOOSE = html('Loose', '      body { margin: 0; line-height: 24px; }', [
  free('p', 'shop', [40, 24], 'font-weight: 600', 'Leaf and pot'),
  free('p', 'teas', [1116, 24], '', 'Teas'),
  free('p', 'bag', [1184, 24, 56], '', 'Bag'),
  free('h1', 'name', [40, 120, 480], 'font-size: 48px; line-height: 56px', 'Slow tea'),
  free('p', 'words', [40, 192, 480], '', 'Picked by hand.'),
  free('button', 'buy', [40, 240, 160, 44], '', 'Buy'),
  free('div', 'photo', [680, 96, 560, 300], 'background: #c9bfa8'),
  ...[[40, 444], [448, 444], [856, 444], [40, 588], [448, 588]].map((spot, i) => free('div', `tile${i + 1}`, [...spot, 384, 120], 'background: #e7e2d6')),
  // What lies on the second tile.
  free('p', 'tag', [464, 460], 'font-weight: 600', 'Spring'),
  free('p', 'tins', [464, 488], '', 'Three tins'),
].join('\n'))
const LEAF = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#1f7a5c" d="M4 20C4 9 11 4 20 4c0 9-5 16-16 16z"/></svg>\n'
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><path fill="#1f7a5c" d="M0 0h40v40H0z"/><path fill="#1d2b26" d="M50 8h64v24H50z"/></svg>\n'

export async function designHands({ page, app, step, fail, shots, bin, env, projectDir, openFromPalette }) {
  const run = (args, input) => spawnSync(bin, args, { env, cwd: projectDir, encoding: 'utf8', input, timeout: 60_000 })
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
  const dir = join(projectDir, 'design', 'boards', 'tea-shop')
  const at = (path) => join(dir, ...path.split('/'))
  const read = (path) => contentsOf(at(path))
  const made = run(['board', 'new', 'Tea shop', '--json'])
  if (made.status !== 0) return fail(`board new: ${made.status} ${made.stdout} ${made.stderr}`)
  const frames = [
    { id: 'shop', title: 'Shop', file: 'frames/shop.html', x: 0, y: 0, width: 1280, height: 500 },
    { id: 'tea', title: 'A tea', file: 'frames/tea.html', x: 0, y: 620, width: 1280, height: 500 },
    { id: 'loose', title: 'Loose', file: 'frames/loose.html', x: 0, y: 1240, width: 1280, height: 800 },
  ]
  writeFileSync(at('frames/shop.html'), SHOP)
  writeFileSync(at('frames/tea.html'), TEA)
  writeFileSync(at('frames/loose.html'), LOOSE)
  writeFileSync(at('board.json'), `${JSON.stringify({ ...JSON.parse(read('board.json')), start: 'shop', frames }, null, 2)}\n`)
  remove(at('frames/home.html'))
  mkdirSync(join(projectDir, 'brand'), { recursive: true })
  writeFileSync(join(projectDir, 'brand', 'logo.svg'), LOGO)
  writeFileSync(join(projectDir, 'brand', 'leaf.svg'), LEAF)
  const files = ['board.json', 'tokens.css', 'components.css', 'frames/shop.html', 'frames/tea.html', 'frames/loose.html', 'assets/logo.svg', 'assets/leaf.svg', 'components/tea-card.html', 'components/buy.html', 'components/top.html', 'frames/slide.html', 'frames/growers.html']
  const all = () => JSON.stringify(files.map(read))
  const first = all()

  // ---- The page has the keyboard once it opens: R draws a box, with no press in it first.
  const { key, digest } = ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((one) => one.key === 'built-in:design')
  await app('POST', '/app/extensions/allow', { key, digest })
  const element = page.locator('iframe[data-extension=design][title="Design"]')
  await openFromPalette('Open Design', element)
  let frame = await designOf(page)
  await frame.waitForFunction(() => window.openBoard && window.studio?.board, null, { timeout: 20_000 })
  const before = await frame.evaluate(() => window.studio.board.name).then((name) => (name === 'tea-shop' ? null : name))
  await frame.evaluate(() => window.openBoard('tea-shop'))
  const ready = () => frame.waitForFunction(() => window.studio?.board?.name === 'tea-shop' && window.studio.canvas.viewOf('tea')?.page, null, { timeout: 20_000 })
  await ready()
  // again goes to another page of the app and comes back, as a person does. Chrome does not tell a page that the pointer of
  // this pass left it, so it has the time that a quick hand takes to the bar.
  const area = (name) => page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name, exact: true })
  const again = async () => {
    await page.waitForTimeout(300)
    await area('Home').click()
    await element.waitFor({ state: 'detached', timeout: 10_000 })
    await area('Design').click()
    await element.waitFor({ timeout: 10_000 })
    frame = await designOf(page)
    await ready()
  }
  await again()
  const holds = await until(() => frame.evaluate(() => document.hasFocus()))
  await page.keyboard.press('KeyR')
  const tool = await until(() => frame.evaluate(() => window.studio.tool === 'box'))
  await page.keyboard.press('Escape')
  if (!holds || !tool) fail(`Design opens: its page has the keys ${!!holds}, R takes the box ${!!tool}`)
  else step('Design has the keyboard once it opens: R takes the box, with no press in the page first')

  const { over, go, stands } = await canvasOf(page, frame, element)
  const written = (path, was) => until(() => read(path) !== was && read(path))
  // pick presses a thing, and goes on once the panes are drawn for it: on a slow computer the next key would else go to a
  // field that is still about the thing before. With Shift a press adds to what is picked, with Ctrl it never does. On a Mac
  // that is Cmd: Ctrl and a press are the right button there.
  const pick = async (id, selector, spot, keys = []) => {
    for (const key of keys) await page.keyboard.down(key)
    await page.mouse.click(...(await over(id, selector, spot)))
    for (const key of keys) await page.keyboard.up(key)
    await drawn(frame)
  }
  const deep = (id, selector, more = []) => pick(id, selector, undefined, ['ControlOrMeta', ...more])
  // Where each thing of a page stands, in the page's own pixels.
  const places = (id) =>
    frame.evaluate((one) => {
      const { root } = window.studio.canvas.viewOf(one)
      return [...root.querySelectorAll('h1, h2, p, button')].map((el) => [el.localName, ...['x', 'y', 'width', 'height'].map((name) => Math.round(el.getBoundingClientRect()[name] * 10) / 10)].join(' ')).join('\n')
    }, id)

  // ---- The middle button moves the canvas about, and brings nothing onto it: on Linux it pastes what was selected last.
  await go('shop')
  await frame.locator('#head').getByRole('radio', { name: 'Layers' }).click() // the page stands on the tab that was seen last
  const finds = frame.getByRole('searchbox', { name: 'Find a layer or words' })
  await finds.fill('chosen')
  await finds.dblclick()
  await finds.fill('')
  const view = () => frame.evaluate(() => JSON.stringify(window.studio.canvas.stage.at))
  const [viewWas, ground] = [await view(), await frame.locator('#canvas').boundingBox()]
  const [midX, midY] = [ground.x + ground.width / 2, ground.y + ground.height / 2]
  await page.mouse.move(midX, midY)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(midX + 60, midY - 40, { steps: 4 })
  await page.mouse.up({ button: 'middle' })
  const viewIs = await view()
  for (let i = 0; i < 3; i++) await drawn(frame)
  const onBoard = await frame.evaluate(() => window.studio.board.frames.length)
  if (viewIs === viewWas || onBoard !== frames.length || all() !== first) fail(`the canvas moved with the middle button: from ${viewWas} to ${viewIs}, ${onBoard} frames${all() === first ? '' : ', and the files changed'}`)
  else step('the middle button moves the canvas about, and what was selected last does not come onto it')

  // ---- Two things in a box of their own stand where they stood.
  await go('shop')
  const [stood, shop] = [await places('shop'), read('frames/shop.html')]
  await deep('shop', '.card:nth-of-type(2) h2')
  await deep('shop', '.card:nth-of-type(2) p', ['Shift'])
  await page.keyboard.press('ControlOrMeta+KeyG')
  const boxed = await written('frames/shop.html', shop)
  const kept = (await places('shop')) === stood
  await page.keyboard.press('ControlOrMeta+Shift+KeyG')
  const loose = await written('frames/shop.html', boxed)
  if (!boxed || !/<div[^>]*>\s*<h2>Sencha<\/h2>\s*<p>Fresh.*\s*<\/div>/.test(boxed) || !kept || !loose || /<div/.test(loose) || (await places('shop')) !== stood) fail(`two things in a box, in their places ${kept}: ${boxed && changed(boxed, shop)}; out of it: ${loose && changed(loose, shop)}`)
  else step('two things put into a box, and taken out of it, stand where they stood')

  // ---- The rules of a card hold in a card alone: what it leaves behind when it is taken away keeps its look.
  const looks = () =>
    frame.evaluate(() => {
      const { root } = window.studio.canvas.viewOf('shop')
      return ['h2', 'p', 'button'].map((name) => {
        const look = getComputedStyle(root.querySelector(name))
        return [name, look.color, look.fontSize, look.marginTop, look.marginBottom].join(' ')
      }).join('\n')
    })
  const [dressed, intact] = [await looks(), read('frames/shop.html')]
  await pick('shop', '.card', [0.5, 0.05], ['ControlOrMeta'])
  await page.keyboard.press('ControlOrMeta+Shift+KeyG')
  const apart = await written('frames/shop.html', intact)
  const undressed = await looks()
  await page.keyboard.press('ControlOrMeta+KeyZ')
  const together = await until(() => read('frames/shop.html') === intact)
  if (!apart || apart.split('class="card"').length !== 3 || undressed !== dressed || !together) fail(`a card taken away: ${apart && changed(apart, intact)}\nlooked ${dressed}\nlooks ${undressed}; taken back ${together}`)
  else step('what stood in a card keeps its look when the card is taken away')

  // ---- A row dragged in the layers moves the thing in the page.
  // The list opens at what is picked, two things in a card, once it is drawn: only then is something else picked.
  const cards = frame.locator('#layers [role=treeitem]').filter({ hasText: 'card' })
  await frame.locator('#head').getByRole('radio', { name: 'Layers' }).click()
  await until(async () => (await cards.count()) === 3)
  await go('shop')
  const beforeDrag = read('frames/shop.html')
  const [from, to] = [await cards.nth(2).boundingBox(), await cards.nth(0).boundingBox()]
  await page.mouse.move(from.x + 60, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 62, from.y - 4, { steps: 4 })
  await page.mouse.move(to.x + 60, to.y + 2, { steps: 6 })
  await page.mouse.up()
  const dragged = await written('frames/shop.html', beforeDrag)
  const order = [...(dragged ?? '').matchAll(/<h2>(\w+)/g)].map((found) => found[1]).join()
  if (order !== 'Rooibos,Assam,Sencha') fail(`a row dragged in the layers: ${order}`)
  else step('a row dragged in the layers moves the thing in the page')

  // ---- The space inside a box, the gap in it and its corners are pulled, and catch on the board's tokens.
  // pull points at what is picked, takes the handle there that says what it is, and goes by so many of the page's own
  // pixels.
  const pull = async (selector, spot, says, [x, y], keys = []) => {
    const was = read('frames/shop.html')
    const handle = frame.locator(`#canvas [data-tip^="${says}"]`).first()
    const [nearX, nearY] = await over('shop', selector, spot)
    await page.mouse.move(nearX - 4, nearY + 1)
    await page.mouse.move(nearX, nearY)
    if (!(await until(() => handle.count()))) return `no handle that says ${says}`
    const box = await handle.boundingBox()
    const zoom = await frame.evaluate(() => window.studio.canvas.stage.at.zoom)
    const [fromX, fromY] = [box.x + box.width / 2, box.y + box.height / 2]
    await page.mouse.move(fromX, fromY)
    await page.mouse.down()
    for (const key of keys) await page.keyboard.down(key)
    await page.mouse.move(fromX + (x * zoom) / 2, fromY + (y * zoom) / 2, { steps: 3 })
    await page.mouse.move(fromX + x * zoom, fromY + y * zoom, { steps: 3 })
    await page.mouse.up()
    for (const key of keys) await page.keyboard.up(key)
    return (await written('frames/shop.html', was)) ?? 'nothing written'
  }
  await go('shop')
  const [margin, edge, middle] = [[0.5, 0.06], [0.5, 0.05], '.card:nth-of-type(2)']
  await pick('shop', 'main', margin)
  await pull('main', margin, 'Between them', [-12, 0])
  const inside = await pull('main', margin, 'Padding, left', [-16, 0], ['Alt'])
  await pick('shop', middle, edge)
  await page.keyboard.press('Shift+Digit2')
  await until(stands)
  const round = await pull(middle, edge, 'Corner', [8, 8])
  await picture('design-insides')
  if (!inside.includes('gap: 24px var(--space-3); padding: 40px var(--space-6);') || !round.includes('border-radius: var(--radius)')) fail(`the insides of a box, pulled: ${inside} ${round}`)
  else step('the gap, the padding and the corners of a box are pulled on the canvas, and catch on the tokens')

  // ---- The menu of a layer is higher than either half of the window. In the middle of it, it still shows all that it has.
  const { height: high } = page.viewportSize()
  const around = await frame.locator('#canvas').boundingBox()
  await page.mouse.click(around.x + around.width / 2, high / 2, { button: 'right' })
  const menu = page.locator('[data-extension-menu]')
  await menu.getByRole('menuitem', { name: /^Delete/ }).waitFor()
  const menuLies = () => menu.evaluate((el) => ({ hidden: el.scrollHeight - el.clientHeight, top: el.getBoundingClientRect().top, foot: el.getBoundingClientRect().bottom }))
  const menuAt = (await until(async () => ((await menuLies()).hidden ? null : menuLies()), 20)) ?? (await menuLies())
  await picture('design-menu')
  await until(() => menu.evaluate((el) => el.contains(document.activeElement))) // it shows a moment before it has the keyboard
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'detached' })
  if (menuAt.hidden || menuAt.foot - menuAt.top <= high / 2 || menuAt.top < 0 || menuAt.foot > high) fail(`a long menu in the middle of the window: ${JSON.stringify(menuAt)} of ${high}`)
  else step('a long menu, opened in the middle of the window, shows all of its entries')

  // ---- What fills a box: a gradient whose colour is pulled, a picture of the project behind it, a shadow.
  await pick('shop', middle, edge)
  const plain = read('frames/shop.html')
  const add = async (what, title) => {
    await pressOn(page, frame.locator('#right').getByRole('button', { name: what }))
    await pressOn(page, page.getByRole('menuitem', { name: title, exact: true }))
  }
  const editor = frame.locator('.paint-editor')
  await add('Add a gradient or a picture', 'Gradient')
  const shade = await written('frames/shop.html', plain)
  const bar = await editor.locator('fd-ramp').boundingBox()
  await page.mouse.move(bar.x + bar.width - 3, bar.y + bar.height / 2)
  await page.mouse.down()
  await page.mouse.move(bar.x + bar.width * 0.7, bar.y + bar.height / 2, { steps: 4 })
  await page.mouse.up()
  const nearer = await written('frames/shop.html', shade)
  await picture('design-fills')
  await page.keyboard.press('Escape')
  const shut = await until(async () => !(await editor.isVisible()))
  await add('Add a gradient or a picture', 'Picture')
  await pressOn(page, editor.getByRole('button', { name: 'leaf.svg', exact: true }))
  const leaf = await written('frames/shop.html', nearer)
  await pressOn(page, editor.getByRole('radio', { name: 'Tile' }))
  const tiles = await written('frames/shop.html', leaf)
  await pressOn(page, editor.getByRole('button', { name: 'Send it back' }))
  const behind = await written('frames/shop.html', tiles)
  await page.keyboard.press('Escape')
  await add('Add a shadow or a blur', 'Medium shadow')
  const dark = await written('frames/shop.html', behind)
  await editor.getByLabel('How soft its edge is', { exact: true }).fill('20')
  await page.keyboard.press('Enter')
  const filled = await written('frames/shop.html', dark)
  await page.keyboard.press('Escape')
  const says = (text, name) => new RegExp(`[\\s;{"]${name}: ([^;"]+)`).exec((text ?? '').replaceAll('&quot;', "'"))?.[1]
  const fills = [says(nearer, 'background-image'), says(leaf, 'background-size'), says(filled, 'background-image'), says(filled, 'box-shadow')]
  const wanted = [/^linear-gradient\(180deg, .+ 0%, .+ (69|70|71)%\)$/, /^cover/, /^linear-gradient\(.+\), url\('\.\.\/assets\/leaf\.svg'\)$/, /^0 4px 20px rgba\(0, 0, 0, 0\.14\)$/]
  if (!wanted.every((one, i) => one.test(fills[i])) || !shut || read('assets/leaf.svg') !== LEAF) fail(`what fills a box: ${fills.join(' | ')}, closed with Escape ${!!shut}`)
  else step('a box gets a gradient, a picture of the project behind it and a shadow, each from its own small editor')

  // ---- Several things are sized by the box around them, and by the keys.
  const cardWidths = (text) => [...(text ?? '').matchAll(/<article class="card"[^>]*?(?:width: (\d+)px[^>]*)?>/g)].map((found) => Number(found[1] ?? 0))
  await go('shop')
  await pick('shop', '.card:nth-of-type(1)', edge)
  await pick('shop', middle, edge, ['Shift'])
  await page.keyboard.press('Shift+Digit2')
  await until(stands)
  await drawn(frame)
  const unsized = read('frames/shop.html')
  const side = await frame.locator('#canvas .handles > [data-side=e]').boundingBox()
  await page.mouse.move(side.x + side.width / 2, side.y + side.height / 2)
  await page.mouse.down()
  await page.mouse.move(side.x - 30, side.y + side.height / 2, { steps: 4 })
  await page.mouse.move(side.x - 60, side.y + side.height / 2 + 3, { steps: 4 })
  await page.mouse.up()
  const [wideA, wideB, wideC] = cardWidths(await written('frames/shop.html', unsized))
  await drawn(frame)
  const pulledSo = read('frames/shop.html')
  await page.keyboard.press('ControlOrMeta+ArrowLeft')
  await page.keyboard.press('ControlOrMeta+Shift+ArrowLeft')
  const byKeys = await until(() => cardWidths(read('frames/shop.html')).join() === [wideA - 11, wideB - 11, 0].join())
  if (!wideA || wideA !== wideB || wideC || pulledSo.includes('height:') || !byKeys) fail(`two cards sized at once: ${[wideA, wideB, wideC]}, then by the keys ${cardWidths(read('frames/shop.html'))}: ${changed(read('frames/shop.html'), unsized)}`)
  else step('two cards are sized at once, by a side of the box around them and by the keys, and keep their height')

  // ---- A new frame takes a size by its name, and columns to lay it out on.
  const boardWas = read('board.json')
  await page.keyboard.press('KeyF')
  await frame.locator('#right').getByRole('button', { name: /^Slide\b/ }).click()
  const board = JSON.parse((await written('board.json', boardWas)) ?? '{}')
  const slide = board.frames?.at(-1)
  await until(stands)
  await frame.locator('#canvas').focus()
  await page.keyboard.press('Shift+KeyG')
  const grid = await until(() => JSON.parse(read('board.json')).frames.at(-1).grid)
  const strips = frame.locator('#canvas .columns')
  const showing = await until(async () => (await strips.count()) === 1)
  await picture('design-columns')
  await page.keyboard.press('Shift+KeyG')
  const hidden = await until(async () => (await strips.count()) === 0)
  await page.keyboard.press('Shift+KeyG')
  if (slide?.title !== 'Slide' || slide.width !== 1280 || slide.height !== 720 || grid?.columns !== 12 || !showing || !hidden) fail(`a slide with columns: ${JSON.stringify(slide)}, ${JSON.stringify(grid)}, they show ${showing} and go ${hidden}`)
  else step('F offers the sizes of screens, slides and paper: a slide is made with a press, and Shift G lays it out on columns')
  await go('shop')

  // ---- What is copied to another page keeps its look, which its own page's rules gave it.
  await deep('shop', '.card:nth-of-type(2) h2')
  const look = (id, selector) =>
    frame.evaluate(([one, what]) => {
      const { fontSize, color, fontWeight } = getComputedStyle(window.studio.canvas.viewOf(one).root.querySelector(what))
      return [fontSize, color, fontWeight].join(' ')
    }, [id, selector])
  const was = await look('shop', '.card:nth-of-type(2) h2')
  await page.keyboard.press('ControlOrMeta+KeyC')
  await go('tea')
  await pick('tea', '#name', [0.05, 0.5])
  const tea = read('frames/tea.html')
  await page.keyboard.press('ControlOrMeta+KeyV')
  const pasted = await written('frames/tea.html', tea)
  const now = pasted && (await look('tea', 'h2'))
  if (now !== was || !was.startsWith('22px')) fail(`a copy on another page looks ${now}, and not ${was}`)
  else step(`what is copied to another page keeps its look (${was})`)

  // ---- A width in the unit that a person writes; Ctrl Z in the field takes it back.
  await pick('tea', '#name', [0.05, 0.5])
  const width = frame.locator('#right').getByLabel('Width', { exact: true })
  await width.fill('50%')
  await width.press('Enter')
  const half = await written('frames/tea.html', pasted)
  await page.keyboard.press('ControlOrMeta+KeyZ')
  const whole = await until(() => read('frames/tea.html') === pasted)
  if (!half?.includes('width: 50%') || !whole) fail(`a width of 50%: ${half?.includes('width: 50%')}, back with Ctrl Z in its field ${!!whole}`)
  else step('a width of 50% stands in the page as it was written, and Ctrl Z in its field takes it back')

  // ---- The project's own logo stands in the assets, and a press puts it on the page.
  await pick('tea', '#name', [0.05, 0.5])
  await frame.locator('#head').getByRole('radio', { name: 'Assets' }).click()
  await pressOn(page, frame.locator('#left').getByRole('button', { name: 'logo.svg', exact: true }))
  const shown = await until(() => existsSync(at('assets/logo.svg')) && /<img[^>]+src="\.\.\/assets\/logo\.svg"/.test(read('frames/tea.html')))
  await picture('design-hands')
  if (!shown || read('assets/logo.svg') !== LOGO) fail(`the project's logo: ${!!shown}`)
  else step("the project's own logo stands in the assets, and a press puts a copy on the page")

  // ---- Cards that look alike become copies of one component.
  await go('shop')
  await pick('shop', '.card:nth-of-type(1)', [0.5, 0.05])
  await page.keyboard.press('ControlOrMeta+Alt+KeyA')
  const three = await until(() => frame.evaluate(() => window.studio.picked.length === 3))
  await page.keyboard.press('ControlOrMeta+Alt+KeyK')
  const ask = page.getByRole('alertdialog')
  await ask.getByRole('textbox').fill('Tea card')
  await pressOn(page, ask.getByRole('button', { name: 'Make it' }))
  const copies = await until(() => (read('frames/shop.html').match(/data-component="tea-card"/g) ?? []).length === 3 && existsSync(at('components/tea-card.html')))
  if (!three || !copies) fail(`three cards made one component: picked ${!!three}, made ${!!copies}`)
  else step('three cards that look alike become copies of one component')

  // ---- What sets one copy apart becomes a variant, which another copy wears, and which is changed for all that do.
  const right = frame.locator('#right')
  // The app's question fades away over the page, and would take the first press.
  await ask.waitFor({ state: 'detached', timeout: 10_000 })
  const dims = () => frame.evaluate(() => [...window.studio.canvas.viewOf('shop').root.querySelectorAll('[data-component]')].map((el) => getComputedStyle(el).opacity).join())
  await go('shop') // the three cards are picked: near their edge is a handle of the box around them
  await pick('shop', middle, edge)
  await page.keyboard.press('Digit5')
  await until(async () => (await dims()) === '1,0.5,1')
  await pressOn(page, right.getByRole('button', { name: 'Make a variant of how it looks' }))
  await page.keyboard.type('Quiet')
  await page.keyboard.press('Enter')
  const quiet = await until(() => /\[data-kind="quiet"\] \{[^}]*box-shadow[^}]*opacity: 0\.5;/.test(read('components.css')) && (read('frames/shop.html').match(/data-kind="quiet"/g) ?? []).length === 1 && !read('frames/shop.html').includes('opacity'))
  await pick('shop', '.card:nth-of-type(1)', edge)
  await right.getByRole('combobox', { name: 'Kind' }).selectOption({ label: 'Quiet' })
  const worn = await until(async () => (await dims()) === '0.5,0.5,1')
  await pressOn(page, right.getByRole('button', { name: 'Edit', exact: true }))
  const tile = right.getByRole('button', { name: 'Quiet, 2 on the board' })
  const seen = await until(async () => (await tile.getAttribute('aria-pressed')) === 'true')
  await until(stands)
  await picture('design-variants')
  await frame.locator('#canvas').focus()
  await page.keyboard.press('Digit7')
  const both = await until(async () => (await dims()) === '0.7,0.7,1')
  if (!quiet || !worn || !seen || !both) fail(`a variant made of a copy ${!!quiet}, worn by another ${!!worn}, seen on the component ${!!seen}, changed for both ${!!both}: ${await dims()}, ${read('components.css')}`)
  else step('what sets one copy apart becomes a variant of its component: another copy wears it, and a change of it reaches both')
  // An AI sees them side by side, in one picture.
  const looked = run(['ext', 'call', 'design__look', 'board=tea-shop', 'frame=component:tea-card'])
  const [, shot] = /\[a picture, image\/\w+, \d+ KB: (.+)\]/.exec(looked.stdout) ?? []
  if (!/ as it is and as its variant, light: as it is, \d+×\d+; kind quiet, \d+×\d+\./.test(looked.stdout) || !shot || statSync(shot).size < 4000) fail(`an AI looks at a component with its variant: ${looked.status} ${looked.stdout} ${looked.stderr}`)
  else step('an AI sees a component and its variant side by side')
  if (shot && shots) copyFileSync(shot, join(shots, 'design-variants-ai.png'))
  // change is what an AI says to have something changed.
  const change = (at, changes) => run(['ext', 'call', 'design__change', '--by', 'Claude Code', '--fields', '-'], JSON.stringify({ board: 'tea-shop', frame: at, changes }))
  const framed = () => JSON.parse(read('board.json')).frames.find(({ file }) => file === 'components/tea-card.html')
  const small = framed()
  const roomier = change('component:tea-card', [{ element: '.card', style: { padding: '40px' } }])
  const grown = await until(() => framed().height > small.height && framed())
  if (roomier.status !== 0 || grown?.height !== small.height + 32) fail(`the frame of a component with 16 px more on each side: ${small.width} × ${small.height}, then ${grown?.width} × ${grown?.height}: ${roomier.stdout} ${roomier.stderr}`)
  else step('the frame of a component goes with it: more room in the card, and its frame is as much higher')
  if (shot) rmSync(shot, { force: true })
  await go('shop')

  // ---- A word said another way on every frame, and in the component.
  await frame.locator('#head').getByRole('radio', { name: 'Layers' }).click()
  await finds.fill('Buy')
  await frame.getByRole('textbox', { name: 'Say instead' }).fill('Add to bag')
  await frame.locator('#layers').getByRole('button', { name: /^Replace \d+/ }).click()
  const said = await until(() => ['frames/shop.html', 'frames/tea.html', 'components/tea-card.html'].every((path) => !read(path).includes('Buy') && read(path).includes('Add to bag')))
  if (!said) fail('words replaced on every frame')
  else step('a word said another way changes on every frame, and in the component')
  await finds.fill('')

  // ---- The words of a button are written where they stand.
  const worded = read('frames/tea.html')
  await go('tea')
  await page.mouse.dblclick(...(await over('tea', 'button')))
  await page.waitForTimeout(150)
  await page.keyboard.press('ControlOrMeta+KeyA')
  await page.keyboard.type('Add it to your bag')
  await page.keyboard.press('Escape')
  const button = await written('frames/tea.html', worded)
  if (!button?.includes('<button type="button">Add it to your bag</button>')) fail(`the words of a button: ${button?.match(/<button.*/)?.[0]}`)
  else step("a double press on a button writes its words, and Escape keeps them")

  // ---- Some of the words of a text: a colour, a link to the other frame that is taken back again, and in bold.
  const river = read('frames/tea.html')
  await page.mouse.dblclick(...(await over('tea', 'p')))
  await page.waitForTimeout(150)
  await page.keyboard.press('ControlOrMeta+KeyA')
  await page.keyboard.press('ArrowRight')
  for (let i = 0; i < 'the river.'.length; i++) await page.keyboard.press('Shift+ArrowLeft')
  const chosen = frame.getByRole('toolbar', { name: 'The chosen words' })
  await pressOn(page, chosen.getByRole('button', { name: /^Colour of these words/ }))
  await pressOn(page, frame.locator('.fd-picker').getByRole('button', { name: 'accent', exact: true }))
  const inked = await written('frames/tea.html', river)
  await page.keyboard.press('ControlOrMeta+KeyK')
  await frame.getByRole('dialog', { name: 'Where these words lead' }).getByRole('button', { name: 'Shop', exact: true }).waitFor()
  await picture('design-chosen-words')
  await page.keyboard.type('Shop')
  await page.keyboard.press('Enter')
  const linked = await written('frames/tea.html', inked)
  await chosen.getByRole('button', { name: 'Change the link' }).waitFor()
  await page.keyboard.press('ControlOrMeta+KeyZ')
  const unlinked = await until(() => read('frames/tea.html') === inked)
  await pressOn(page, chosen.getByRole('button', { name: 'Bold' }))
  await page.keyboard.press('Escape')
  const bold = await written('frames/tea.html', inked)
  const inks = (text) => `<p>From a garden by <span style="color: var(--accent)">${text}</span></p>`
  if (![[inked, 'the river.'], [linked, '<a href="shop.html" style="color: inherit">the river.</a>'], [bold, '<b>the river.</b>']].every(([text, words]) => text?.includes(inks(words))) || !unlinked) fail(`some words of a text: ${[inked, linked, bold].map((text) => text?.match(/<p>.*/)?.[0]).join(' | ')}, the link taken back ${!!unlinked}`)
  else step('some words of a text get a colour, a link that is taken back while they are written, and are in bold')

  // ---- Another icon in the place of one, by the keys alone: it shows before it is taken.
  await pick('tea', '#name', [0.05, 0.5])
  await frame.locator('#head').getByRole('radio', { name: 'Assets' }).click()
  await frame.locator('#assets').getByRole('searchbox').fill('truck')
  await pressOn(page, frame.locator('#assets').getByRole('button', { name: 'truck', exact: true }))
  await until(() => read('frames/tea.html').includes('data-icon="truck"'))
  await go('tea')
  const truck = read('frames/tea.html')
  await page.mouse.dblclick(...(await over('tea', 'svg')))
  const icons = frame.getByRole('dialog', { name: 'Another icon' })
  await icons.getByRole('button', { name: 'truck', exact: true }).waitFor()
  await page.keyboard.type('package')
  await icons.getByRole('button', { name: 'package', exact: true }).waitFor()
  await page.keyboard.press('ArrowDown')
  const shows = (id, selector) => until(() => frame.evaluate(([one, what]) => !!window.studio.canvas.viewOf(one).root.querySelector(what), [id, selector]))
  const tried = (await shows('tea', '[data-icon="package"]')) && read('frames/tea.html') === truck
  await picture('design-another-icon')
  await page.keyboard.press('Enter')
  const taken = await written('frames/tea.html', truck)
  if (!tried || !taken?.includes('data-icon="package"') || taken.includes('data-icon="truck"')) fail(`another icon: shown first ${!!tried}, taken: ${taken && changed(taken, truck)}`)
  else step('a double press on an icon offers others: one found by its name shows on the page, and Enter takes it')

  // ---- Another component in the place of a copy: the words stay. An AI puts the first one back.
  await pick('tea', 'button')
  await page.keyboard.press('ControlOrMeta+Alt+KeyK')
  await ask.getByRole('textbox').fill('Buy')
  await pressOn(page, ask.getByRole('button', { name: 'Make it' }))
  await until(() => existsSync(at('components/buy.html')))
  await ask.waitFor({ state: 'detached', timeout: 10_000 })
  await go('shop')
  const copied = read('frames/shop.html')
  await pick('shop', '.card:nth-of-type(3)', edge)
  await pressOn(page, right.getByRole('button', { name: 'tea-card: another component' }))
  const buy = frame.getByRole('dialog', { name: 'Another component' }).getByRole('button', { name: 'buy', exact: true })
  await buy.hover()
  const pointed = (await shows('shop', '[data-component="buy"]')) && read('frames/shop.html') === copied
  await picture('design-another-component')
  await pressOn(page, buy)
  const swapped = await written('frames/shop.html', copied)
  const count = (text, name) => (text?.match(new RegExp(`data-component="${name}"`, 'g')) ?? []).length
  if (!pointed || count(swapped, 'tea-card') !== 2 || !/data-component="buy"[^>]*>Add to bag</.test(swapped)) fail(`another component: shown first ${!!pointed}, taken: ${swapped && changed(swapped, copied)}`)
  else step('a copy becomes a copy of another component, which shows while it is pointed at, and keeps its words')
  const asked = change('shop', [{ element: '[data-component=buy]', component: 'tea-card' }])
  const returned = await until(() => count(read('frames/shop.html'), 'tea-card') === 3)
  if (asked.status !== 0 || !returned) fail(`an AI has a copy become one of another component: ${asked.status} ${asked.stdout} ${asked.stderr}`)
  else step('an AI has a copy become one of another component')

  // ---- A page where things were only placed. A copy pulled away with Alt lines up with the others, and Shift A makes rows,
  // columns and a grid of all of it: nothing moves by that.
  const spots = (id) =>
    frame.evaluate((one) => {
      const { stage } = window.studio.canvas
      const { root, view } = window.studio.canvas.viewOf(one)
      const from = view.getBoundingClientRect()
      const boxes = [...root.querySelectorAll('.free')].map((el) => el.getBoundingClientRect())
      return boxes.map(({ x, y, width, height }) => [x - from.x, y - from.y, width, height].map((n) => Math.round((n / stage.at.zoom) * 10) / 10)).sort((a, b) => a[1] - b[1] || a[0] - b[0])
    }, id)
  const same = (a, b) => a.length === b.length && a.every((box, i) => box.every((n, j) => Math.abs(n - b[i][j]) <= 1.5))

  // ---- What is held at the right, or at both sides, goes with the edge of its frame. Taken back, it is as it was.
  await go('loose')
  const placed = read('frames/loose.html')
  const spotOf = async (selector) => (await frame.evaluate((what) => {
    const { root, view } = window.studio.canvas.viewOf('loose')
    const { zoom } = window.studio.canvas.stage.at
    const { x, width } = root.querySelector(what).getBoundingClientRect()
    return [x - view.getBoundingClientRect().x, width].map((n) => Math.round(n / zoom))
  }, selector)).join()
  const holds2 = right.locator('fd-select[label="What holds it when its box gets wider"] select')
  for (const [selector, by] of [['#bag', 'Right'], ['#photo', 'Left & right']]) {
    await pick('loose', selector)
    const was = read('frames/loose.html')
    await holds2.selectOption({ label: by })
    await written('frames/loose.html', was)
  }
  await drawn(frame)
  await picture('design-held')
  const heldSo = [await spotOf('#bag'), await spotOf('#photo')].join(' ')
  await frame.evaluate(() => window.studio.pick([{ frame: 'loose', key: null }]))
  await drawn(frame)
  const narrow = read('board.json')
  const rim = await frame.locator('#canvas .handles > [data-side=e]').boundingBox()
  await page.mouse.move(rim.x + rim.width / 2, rim.y + rim.height / 2)
  await page.mouse.down()
  await page.mouse.move(rim.x + 20, rim.y + rim.height / 2, { steps: 3 })
  await page.mouse.move(rim.x + 60, rim.y + rim.height / 2, { steps: 3 })
  await page.mouse.up()
  const wider = JSON.parse((await written('board.json', narrow)) ?? narrow).frames.find(({ id }) => id === 'loose').width - 1280
  await drawn(frame)
  const heldNow = [await spotOf('#bag'), await spotOf('#photo')].join(' ')
  await frame.locator('#canvas').focus()
  for (let i = 0; i < 3; i++) await page.keyboard.press('ControlOrMeta+KeyZ')
  const unheld = await until(() => read('frames/loose.html') === placed && read('board.json') === narrow)
  if (heldSo !== '1184,56 680,560' || !(wider > 20) || heldNow !== `${1184 + wider},56 680,${560 + wider}` || !unheld) fail(`held at the right and at both sides: ${heldSo}, on a frame ${wider} px wider ${heldNow}, taken back ${!!unheld}`)
  else step('what is held at the right, or at both sides, goes with the edge of its frame')

  // ---- The colours of a page, in one list: another one goes wherever a colour is said, and its number picks what says it.
  await frame.evaluate(() => window.studio.pick([{ frame: 'loose', key: null }]))
  await pressOn(page, right.locator('summary', { hasText: 'Colours in it' }))
  const tileColor = right.locator('fd-color[label="#e7e2d6, in 5 places"] input').first()
  await tileColor.fill('#cfe3d4')
  await tileColor.press('Enter')
  const recolored = await written('frames/loose.html', placed)
  await drawn(frame)
  await picture('design-colors')
  await pressOn(page, right.getByRole('button', { name: 'Pick the 5 things with #cfe3d4' }))
  const five = await until(() => frame.evaluate(() => window.studio.picked.length === 5))
  await frame.locator('#canvas').focus()
  await page.keyboard.press('ControlOrMeta+KeyZ')
  const colorsBack = await until(() => read('frames/loose.html') === placed)
  if ((recolored?.match(/background: #cfe3d4/g) ?? []).length !== 5 || recolored.includes('#e7e2d6') || !five || !colorsBack) fail(`another colour for five things: picked ${!!five}, taken back ${!!colorsBack}: ${recolored && changed(recolored, placed)}`)
  else step('a colour that five things of a page have is changed in one place, and its number picks them')

  // ---- A corner turns a thing, with Shift by fifteen degrees. Pulled wider then, it goes the way it lies, and its other side
  // stays where it is.
  await go('loose')
  await pick('loose', '#photo')
  const spotOn = async (what) => {
    const { x, y, width, height } = await frame.locator(`#canvas .handles > ${what}`).boundingBox()
    return [x + width / 2, y + height / 2]
  }
  const pulled = async ([x, y], [toX, toY], keys = []) => {
    const was = read('frames/loose.html')
    for (const one of keys) await page.keyboard.down(one)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move((x + toX) / 2, (y + toY) / 2, { steps: 3 })
    await page.mouse.move(toX, toY, { steps: 3 })
    await page.mouse.up()
    for (const one of keys) await page.keyboard.up(one)
    const now = await written('frames/loose.html', was)
    await drawn(frame)
    return now
  }
  const swung = ([x, y], degrees) => {
    const at = (degrees * Math.PI) / 180
    return [x * Math.cos(at) - y * Math.sin(at), x * Math.sin(at) + y * Math.cos(at)]
  }
  const [nw, se, out] = [await spotOn('[data-side=nw]'), await spotOn('[data-side=se]'), await spotOn('[data-turn=se]')]
  const centre = [(nw[0] + se[0]) / 2, (nw[1] + se[1]) / 2]
  const goes = swung([out[0] - centre[0], out[1] - centre[1]], 17)
  const leans = await pulled(out, [centre[0] + goes[0], centre[1] + goes[1]], ['Shift'])
  const lies = (text) => {
    const [, says] = /id="photo"[^>]* style="([^"]*)"/.exec(text ?? '') ?? []
    const [left, top, width, height, turn] = ['left', 'top', 'width', 'height', 'rotate'].map((name) => parseFloat(new RegExp(`(?:^|; )${name}: (-?[\\d.]+)`).exec(says)?.[1] ?? 0))
    const corner = swung([-width / 2, -height / 2], turn)
    return { width, height, turn, corner: [left + width / 2 + corner[0], top + height / 2 + corner[1]] }
  }
  await picture('design-turned')
  const e = await spotOn('[data-side=e]')
  const on = swung([60, 0], 15)
  const longer = lies(await pulled(e, [e[0] + on[0], e[1] + on[1]]))
  const [had, reads] = [lies(leans), await right.getByLabel('Width', { exact: true }).inputValue()]
  await frame.locator('#canvas').focus()
  for (let i = 0; i < 2; i++) await page.keyboard.press('ControlOrMeta+KeyZ')
  const upright = await until(() => read('frames/loose.html') === placed)
  const stays = longer.corner.every((n, i) => Math.abs(n - had.corner[i]) < 0.1)
  if (had.turn !== 15 || had.width !== 560 || !(longer.width > 570) || longer.height !== 300 || !stays || reads !== String(longer.width) || !upright) fail(`turned at a corner: ${JSON.stringify([had, longer])}, its width reads ${reads}, taken back ${!!upright}`)
  else step('a corner turns a thing, by 15 degrees with Shift; its side goes the way it lies then, and the one across stays')

  // ---- Keys that other design tools have: one finds a layer, one finds something to put in, one flips, and one puts what was
  // copied in the place of what is picked.
  const picked = () => frame.evaluate(() => window.studio.picked.map(({ frame: id, key: one }) => `${id} ${window.studio.board.page(window.studio.board.frame(id).file).node(one)?.tag}`).join())
  await page.keyboard.press('ControlOrMeta+KeyF')
  await until(() => frame.evaluate(() => document.activeElement?.closest('fd-search')?.closest('#layers') !== undefined && !!document.activeElement?.closest('fd-search')))
  await page.keyboard.type('Picked by')
  await page.keyboard.press('Enter')
  const foundIt = await until(async () => (await picked()) === 'loose p')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  const keysBack = await until(() => frame.evaluate(() => !document.activeElement?.closest('fd-search')))
  await page.keyboard.press('Shift+KeyH')
  const mirrored = await written('frames/loose.html', placed)
  await page.keyboard.press('ControlOrMeta+KeyZ')
  await until(() => read('frames/loose.html') === placed)
  await page.keyboard.press('Shift+KeyI')
  await until(() => frame.evaluate(() => window.studio.tab === 'assets' && !!document.activeElement?.closest('fd-search')))
  await page.keyboard.type('button')
  await page.keyboard.press('Enter')
  const put = await written('frames/loose.html', placed)
  await frame.locator('#canvas').focus()
  await page.keyboard.press('ControlOrMeta+KeyZ')
  await until(() => read('frames/loose.html') === placed)
  await pick('loose', '#buy')
  await page.keyboard.press('ControlOrMeta+KeyC')
  await pick('loose', '#tile5')
  await page.keyboard.press('ControlOrMeta+Shift+KeyR')
  const over5 = await written('frames/loose.html', placed)
  await page.keyboard.press('ControlOrMeta+KeyZ')
  const keysDone = await until(() => read('frames/loose.html') === placed)
  const flips = /id="words"[^>]*scale: -1 1/.test(mirrored ?? '')
  const puts = (put?.match(/<button/g) ?? []).length === 2
  const takes = !over5?.includes('id="tile5"') && /<button[^>]*left: 448px; top: 588px/.test(over5 ?? '')
  if (!foundIt || !keysBack || !flips || !puts || !takes || !keysDone) fail(`keys of design tools: finds a layer ${!!foundIt}, gives the keys back ${!!keysBack}, flips ${flips}, puts a button in ${puts}, in the place of another ${takes}: ${over5 && changed(over5, placed)}, taken back ${!!keysDone}`)
  else step('Ctrl F finds a layer, Shift H flips it, Shift I puts a button in, and Ctrl Shift R puts what was copied in the place of another')

  await go('loose')
  await pick('loose', '#tile5')
  const zoom = await frame.evaluate(() => window.studio.canvas.stage.at.zoom)
  const [grabX, grabY] = await over('loose', '#tile5')
  await page.keyboard.down('Alt')
  await page.mouse.move(grabX, grabY)
  await page.mouse.down()
  await page.mouse.move(grabX + 200 * zoom, grabY + 20, { steps: 4 })
  await page.mouse.move(grabX + 405 * zoom, grabY + 3 * zoom, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Alt')
  const six = await written('frames/loose.html', placed)
  const lined = JSON.stringify((await spots('loose')).at(-1).slice(0, 2))
  if (!six || lined !== '[856,588]') fail(`a copy pulled away with Alt stands at ${lined}: ${six && changed(six, placed)}`)
  else step('a copy pulled away with Alt lines up with the others')

  // ---- A box that is drawn around things holds them, and what is dragged onto a box goes into it, as into a frame of Figma.
  const onPage = async (x, y) => {
    const [left, top] = await frame.evaluate(([right2, down]) => {
      const { canvas } = window.studio
      const from = canvas.viewOf('loose').view.getBoundingClientRect()
      return [from.x + right2 * canvas.stage.at.zoom, from.y + down * canvas.stage.at.zoom]
    }, [x, y])
    const { x: aside, y: above } = await page.locator('main iframe').first().boundingBox()
    return [left + aside, top + above]
  }
  const pullTo = async (from, to) => {
    await page.mouse.move(...(await onPage(...from)))
    await page.mouse.down()
    await page.mouse.move(...(await onPage((from[0] + to[0]) / 2, (from[1] + to[1]) / 2)), { steps: 4 })
    await page.mouse.move(...(await onPage(...to)), { steps: 4 })
    const says = await until(() => frame.evaluate(() => window.studio.gesture && [window.studio.gesture.words ?? '', !!window.studio.gesture.into].join()))
    await page.mouse.up()
    return says
  }
  const holderOf = (selector) => frame.evaluate((what) => {
    const { root } = window.studio.canvas.viewOf('loose')
    const { parentElement: around } = root.querySelector(what)
    return around.id || [...around.children].map(({ id }) => id).join()
  }, selector)
  await go('loose')
  const loose15 = await spots('loose')
  await frame.locator('#canvas').focus()
  await page.keyboard.press('KeyR')
  const saysBox = await pullTo([24, 104], [536, 232])
  const boxed2 = await written('frames/loose.html', six)
  const heldBy = await holderOf('#words')
  const stood2 = same(loose15, await spots('loose'))
  await page.keyboard.press('ControlOrMeta+KeyZ')
  await until(() => read('frames/loose.html') === six)
  await pick('loose', '#buy')
  const saysInto = await pullTo([120, 262], [640, 648])
  const dropped = await written('frames/loose.html', six)
  const wentIn = await holderOf('#buy')
  await picture('design-into')
  await page.keyboard.press('ControlOrMeta+KeyZ')
  const bothBack = await until(() => read('frames/loose.html') === six)
  if (!boxed2 || saysBox !== '512 × 128 around 2 things,false' || heldBy !== 'name,words' || !stood2) fail(`a box around two things: says ${saysBox}, holds ${heldBy}, they stay ${stood2}: ${boxed2 && changed(boxed2, six)}`)
  else if (!dropped || saysInto !== ',true' || wentIn !== 'tile5' || !bothBack) fail(`a button dragged onto a tile: says ${saysInto}, stands in ${wentIn}, taken back ${!!bothBack}: ${dropped && changed(dropped, six)}`)
  else step('a box drawn around two things holds them where they stand, and a button dragged onto a tile goes into it')

  await go('loose')
  await frame.evaluate(() => window.studio.pick([{ frame: 'loose', key: null }]))
  await drawn(frame)
  const before15 = await spots('loose')
  await picture('design-loose')
  await page.keyboard.press('Shift+KeyA')
  const laid = await written('frames/loose.html', six)
  const after15 = await spots('loose')
  await picture('design-laid')
  const lays = (laid?.match(/display: (flex|grid)/g) ?? []).join()
  if (!laid || laid.includes('absolute') || !same(before15, after15) || !/grid-template-columns: repeat\(3, 1fr\)/.test(laid) || (await holderOf('#tag')) !== 'tile2') fail(`a page laid out: ${lays}, moved: ${JSON.stringify(after15.map((box, i) => box.map((n, j) => Math.round(n - before15[i]?.[j]))))}: ${laid && changed(laid, six)}`)
  else step('Shift A on a page where 16 things were only placed makes rows, columns and a grid of them, a tile takes in the words on it, and nothing moves')

  // ---- The same page on a phone. Its new frame shows all of it, and comes into view; what has no room side by side there goes one
  // under another at once, and the wide page stays as it is.
  await pressOn(page, right.getByRole('button', { name: 'Phone', exact: true }))
  const phone = await until(() => JSON.parse(read('board.json')).frames.find(({ id }) => id === 'loose-phone'))
  await until(stands)
  const [whole2, inView] = await frame.evaluate(() => {
    const { board, canvas } = window.studio
    const { x, y, width, height } = board.frame('loose-phone')
    const seen = canvas.stage.seen()
    const { root, view } = canvas.viewOf('loose-phone')
    const low = Math.max(...[...root.querySelectorAll('.free')].map((el) => el.getBoundingClientRect().bottom - view.getBoundingClientRect().y))
    return [low / canvas.stage.at.zoom <= height + 1, x >= seen.x - 1 && y >= seen.y - 1 && x + width <= seen.x + seen.width + 1 && y + height <= seen.y + seen.height + 1]
  })
  if (!phone || !whole2 || !inView) fail(`a frame for a phone: ${JSON.stringify(phone)}, shows all of its page ${whole2}, is in view ${inView}`)
  else step('the same page for a phone is a press away: its frame shows all of it, and comes into view')
  const edgeOf = async (id) => Math.max(...(await spots(id)).map(([x, , width]) => x + width))
  const fitted = await written('frames/loose.html', laid)
  const [photo, buys, tile1, tile2] = await Promise.all(['#photo', '#buy', '#tile1', '#tile2'].map((what) => frame.evaluate((one) => window.studio.canvas.viewOf('loose-phone').root.querySelector(one).getBoundingClientRect().y, what)))
  await picture('design-phone')
  if (!fitted || !fitted.includes('@media (max-width: 768px)') || (await edgeOf('loose-phone')) > 390 || photo < buys || tile2 <= tile1 || !same(await spots('loose'), after15)) fail(`what a phone has no room for: goes to ${await edgeOf('loose-phone')} px, the picture at ${photo} and the button at ${buys}, two tiles at ${tile1} and ${tile2}: ${fitted && changed(fitted, laid)}`)
  else step('what has no room side by side on the phone stands one under another there at once, and not on the wide page')

  // ---- What is made too wide there is found, and a press has it take the room there is.
  await go('loose-phone')
  await pick('loose-phone', '#photo')
  const wide500 = right.getByLabel('Width', { exact: true })
  await wide500.fill('500')
  await wide500.press('Enter')
  await until(async () => (await edgeOf('loose-phone')) > 500)
  await frame.evaluate(() => window.studio.pick([]))
  const toMend = read('frames/loose.html')
  await pressOn(page, right.getByRole('button', { name: 'Let it take the room there is' }))
  const stacked = await written('frames/loose.html', toMend)
  if (!stacked || (await edgeOf('loose-phone')) > 390 || !same(await spots('loose'), after15)) fail(`a picture too wide for the phone, mended: goes to ${await edgeOf('loose-phone')} px: ${stacked && changed(stacked, toMend)}`)
  else step('the check finds what is too wide for the phone, and a press has it take the room there is')

  // ---- A change on the phone's frame holds there alone, is told of, and is taken back with a press. After Enter in a field the
  // next letter is a tool again. An AI's change holds there alone, too, and it hears so.
  const type = (id) => frame.evaluate((one) => getComputedStyle(window.studio.canvas.viewOf(one).root.querySelector('#name')).fontSize, id)
  const types = async () => [await type('loose'), await type('loose-phone')].join()
  await go('loose-phone')
  await pick('loose-phone', '#name', [0.2, 0.5])
  const size = right.getByLabel('Size', { exact: true })
  await size.fill('32')
  await size.press('Enter')
  const smaller = await until(async () => (await types()) === '48px,32px')
  await page.keyboard.press('KeyR')
  const toolAgain = await until(() => frame.evaluate(() => window.studio.tool === 'box'))
  await page.keyboard.press('Escape')
  await until(() => read('frames/loose.html') !== stacked)
  await pressOn(page, right.getByRole('button', { name: /^Text size: Take it back/ }))
  const takenBack = await until(async () => (await types()) === '48px,48px' && !read('frames/loose.html').includes('32px;\n        }'))
  if (!smaller || !toolAgain || !takenBack) fail(`a type size for the phone alone: ${await types()}, R after Enter takes the box ${!!toolAgain}, taken back ${!!takenBack}`)
  else step('a type size said on the phone holds there alone, and a press takes it back; after Enter in its field R is the box again')
  const phoned = change('loose-phone', [{ element: '#name', style: { 'font-size': '30px' } }])
  const byAI = await until(async () => (await types()) === '48px,30px')
  if (phoned.status !== 0 || !byAI || !phoned.stdout.includes('holds up to 768 px')) fail(`an AI's change on the phone's frame: ${await types()}: ${phoned.status} ${phoned.stdout} ${phoned.stderr}`)
  else step("an AI's change on the phone's frame holds there alone, too, and its answer says so")
  const cardsOf = (id) => frame.evaluate((one) => {
    const { root, view } = window.studio.canvas.viewOf(one) ?? {}
    const [zoom, from] = [window.studio.canvas.stage.at.zoom, view?.getBoundingClientRect()]
    return view ? [...root.querySelectorAll('[data-component="tea-card"]')].map((el) => el.getBoundingClientRect()).map(({ x, y, right: end }) => [x - from.x, y - from.y, end - from.right].map((n) => Math.round(n / zoom))) : []
  }, id)
  const besides = await cardsOf('shop')
  const forPhone = run(['ext', 'call', 'design__copy', '--by', 'Claude Code', '--fields', '-'], JSON.stringify({ board: 'tea-shop', frame: 'shop', size: 'phone', same_page: true, title: 'Shop, phone' }))
  const below = await until(async () => {
    const all = await cardsOf('shop-phone')
    return all.length > 1 && all.every(([x, y, past], n) => x >= 0 && past <= 0 && (!n || y > all[n - 1][1]))
  })
  const stay2 = JSON.stringify(await cardsOf('shop')) === JSON.stringify(besides)
  if (forPhone.status !== 0 || !forPhone.stdout.includes('gave way, at its width alone') || !below || !stay2) fail(`an AI's copy for a phone: its cards stand at ${JSON.stringify(await cardsOf('shop-phone'))}, those of the wide page stay ${stay2}: ${forPhone.status} ${forPhone.stdout} ${forPhone.stderr}`)
  else step('an AI that copies a page for a phone gets one that fits there, and is told what gave way')

  // ---- A header that is a component gives way in the component: any page that has one fits a phone then.
  const asAI = (tool, input) => run(['ext', 'call', `design__${tool}`, '--by', 'Claude Code', '--fields', '-'], JSON.stringify({ board: 'tea-shop', ...input }))
  const TOP = '<header class="top"><strong>Leaf and pot</strong><nav class="ways"><a href="shop.html">All our teas</a><a href="tea.html">Our growers</a><a href="loose.html">Tea school</a></nav><button type="button">Bag, two teas</button></header>'
  const LOOKS = '.top { display: flex; align-items: center; gap: 32px; padding: 20px 64px; } .top button { margin-left: auto; } .ways { display: flex; gap: 32px; }'
  const built = [asAI('add_frame', { title: 'Growers', html: `${TOP}<main><p>By hand, twice a year.</p></main>`, css: LOOKS }), asAI('component', { do: 'make', frame: 'growers', element: '.top', name: 'top' })]
  await until(() => read('components/top.html') && frame.evaluate(() => !!window.studio.canvas.viewOf('growers')?.page))
  const growers = read('frames/growers.html')
  await go('growers')
  await pressOn(page, right.getByRole('button', { name: 'Phone', exact: true }))
  // past is how far a header goes past the right edge of its frame, and how high it is.
  const past = (id) => frame.evaluate((one) => {
    const { root, view } = window.studio.canvas.viewOf(one) ?? {}
    const top = root?.querySelector('[data-component=top]')
    if (!top) return null
    const zoom = window.studio.canvas.stage.at.zoom
    const ends = [...top.querySelectorAll('*')].map((el) => el.getBoundingClientRect().right)
    return [Math.max(...ends) - view.getBoundingClientRect().right, top.getBoundingClientRect().height].map((n) => Math.round(n / zoom))
  }, id)
  const headed = await until(async () => (await past('growers-phone'))?.[0] <= 0)
  const isTold = await until(() => page.locator('[data-slot=toast]').filter({ hasText: 'The component top gives way too' }).count())
  await picture('design-phone-header')
  const more = asAI('write', { frame: 'shop', element: 'main', where: 'before', component: 'top' })
  const there = await until(async () => (await past('shop-phone'))?.[0] <= 0)
  const inPart = read('components.css').split('@media (max-width: 768px)').slice(1).join('')
  if ([...built, more].some(({ status }) => status !== 0) || !headed || !isTold || !there || !inPart.includes('.top') || read('frames/growers.html') !== growers) {
    fail(`a header that is a component, on a phone: past the edge by ${await past('growers-phone')}, on another page by ${await past('shop-phone')}, told ${!!isTold}, its component says ${inPart}, its page ${changed(read('frames/growers.html'), growers)}: ${[...built, more].map(({ stdout, stderr }) => stdout + stderr).join(' ')}`)
  } else step('a header that is a component gives way in the component: another page that gets one fits a phone, too')

  // ---- A page of many kinds on a phone: what says a width takes the room there is and keeps its columns, tabs and a table
  // scroll, and the rows of a list stay rows.
  const TABS = ['Overview', 'How it tastes', 'How to brew it', 'Where it grows'].map((tab) => `<a href="shop.html">${tab}</a>`).join('')
  const DAYS = Array.from({ length: 14 }, (_, i) => `<span>${i + 1}</span>`).join('')
  const TEAS = ['Assam Gold', 'First flush Darjeeling'].map((tea) => `<tr>${[tea, '80 °C', '3 min', 'In stock', '€ 14.00'].map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')
  const LINES = ['Assam Gold', 'Smoky lapsang souchong'].map((tea) => `<li class="line"><p>${tea}, picked by hand twice a year</p><span class="count">2 × 50 g</span><b>€ 14.00</b></li>`).join('')
  const ofKinds = asAI('add_frame', {
    title: 'Kinds',
    html: `<nav class="tabs">${TABS}</nav><main class="kinds"><div class="month">${DAYS}</div><section><table>${TEAS}</table></section><ul class="lines">${LINES}</ul></main>`,
    css: '.tabs { display: flex; gap: 32px; padding: 12px 64px; border-bottom: 1px solid #ddd; white-space: nowrap; } .kinds { padding: 40px 64px; } .month { display: grid; grid-template-columns: repeat(7, 1fr); gap: 8px; width: 720px; } .kinds table { width: 100%; } .kinds td { padding: 12px 16px; } .lines { margin: 0; padding: 0; } .line { display: flex; align-items: center; gap: 16px; } .line p { flex: 1; } .count { width: 140px; }',
  })
  await until(() => frame.evaluate(() => !!window.studio.canvas.viewOf('kinds')?.page))
  const wideKinds = read('frames/kinds.html')
  await go('kinds')
  await pressOn(page, right.getByRole('button', { name: 'Phone', exact: true }))
  // kinds is what goes past the edge of the phone and cannot be scrolled to, and how the rest stands.
  const kinds = () => frame.evaluate(() => {
    const { root, view } = window.studio.canvas.viewOf('kinds-phone') ?? {}
    const has = (one) => getComputedStyle(root.querySelector(one))
    if (!root?.querySelector('.line')) return null
    const end = view.getBoundingClientRect().right + 1
    const scrolls = (el) => !!el && (/auto|scroll/.test(getComputedStyle(el).overflowX) || scrolls(el.parentElement))
    const out = [...root.querySelectorAll('.tabs *, .kinds *')].filter((el) => el.getBoundingClientRect().right > end && !scrolls(el.parentElement)).map((el) => el.className || el.localName)
    return JSON.stringify([out, has('.month').gridTemplateColumns.split(' ').length, has('.line').flexDirection, has('.tabs').overflowX, has('.kinds section').overflowX])
  })
  const fits = await until(async () => (await kinds()) === '[[],7,"row","auto","auto"]')
  await picture('design-phone-kinds')
  if (ofKinds.status !== 0 || !fits || !read('frames/kinds.html').startsWith(wideKinds.split('</style>')[0].trimEnd())) fail(`a page of many kinds on a phone: ${await kinds()}, ${ofKinds.stdout} ${ofKinds.stderr}, ${changed(read('frames/kinds.html'), wideKinds)}`)
  else step('a page of many kinds fits a phone as somebody would have drawn it: a calendar of seven columns, tabs and a table that scroll, rows that stay rows')

  // ---- A page on which everything was only placed is laid out in the same step: nothing on it moves, and a phone shows all of it.
  const standsAt = (x, y, more = '') => `class="free" style="margin: 0; position: absolute; left: ${x}px; top: ${y}px;${more}"`
  const onlyPlaced = asAI('add_frame', {
    title: 'Placed',
    html: `<h1 ${standsAt(80, 80, ' width: 480px; font: 600 48px/1.2 sans-serif')}>Boats leave before the light</h1><p ${standsAt(80, 220, ' width: 440px')}>They come back at noon, with what the tide has left for them.</p><div ${standsAt(720, 80, ' width: 480px; height: 360px; background: #dfe7e2')}></div><p ${standsAt(80, 520)}>Harbour street 4</p>`,
  })
  await until(() => frame.evaluate(() => !!window.studio.canvas.viewOf('placed')?.page))
  await go('placed')
  const [byHand, stoodAt] = [read('frames/placed.html'), await spots('placed')]
  await pressOn(page, right.getByRole('button', { name: 'Phone', exact: true }))
  const inRows = await written('frames/placed.html', byHand)
  const isSaid = await until(() => page.locator('[data-slot=toast]').filter({ hasText: 'Placed is laid out in rows and columns now' }).count())
  const allIn = await until(async () => (await edgeOf('placed-phone')) <= 390)
  await picture('design-phone-placed')
  if (onlyPlaced.status !== 0 || !inRows || inRows.includes('absolute') || !isSaid || !allIn || !same(await spots('placed'), stoodAt)) fail(`a page where all was only placed, on a phone: goes to ${await edgeOf('placed-phone')} px, told ${!!isSaid}, on the wide page ${JSON.stringify(await spots('placed'))} and not ${JSON.stringify(stoodAt)}: ${inRows && changed(inRows, byHand)}`)
  else step('a page where everything was only placed is laid out before a phone shows it: nothing on it moves, and all of it fits')

  // ---- What lies over words is named, to the AI that put it there and to the person, until it stands elsewhere: of a drawing
  // only what is filled hides something.
  const sun = '<svg id="sun" viewBox="0 0 160 160" width="160" height="160" style="position: absolute; left: 60px; top: 10px"><circle cx="80" cy="80" r="70" fill="#1f7a5c"/></svg>'
  const shone = run(['ext', 'call', 'design__write', '--by', 'Claude Code', '--fields', '-'], JSON.stringify({ board: 'tea-shop', frame: 'tea', html: sun }))
  await frame.evaluate(() => window.studio.pick([]))
  const named = right.getByRole('button', { name: /Covers words/ })
  const told = await until(async () => (await named.count()) === 1)
  const aside = change('tea', [{ element: '#sun', style: { left: '400px' } }])
  const unsaid = await until(async () => (await named.count()) === 0)
  if (shone.status !== 0 || !/Covers words\. It hides .* of “Assam”/.test(shone.stdout) || !told || aside.status !== 0 || /Covers words/.test(aside.stdout) || !unsaid) fail(`what lies over words: ${shone.stdout} ${shone.stderr}, in the pane ${!!told}; moved: ${aside.stdout} ${aside.stderr}, still in the pane ${!unsaid}`)
  else step('what lies over words is named, to the AI that put it there and in the pane, until it stands elsewhere')

  // ---- Another page of the app and back: the same things are picked, in the same place.
  const place = () => frame.evaluate(() => JSON.stringify([window.studio.words(), Object.values(window.studio.canvas.stage.at).map((one) => Math.round(one * 10) / 10)]))
  await go('tea')
  await pick('tea', '#name', [0.05, 0.5])
  await until(stands)
  const left = await place()
  await again()
  const back = await until(async () => (await place().catch(() => null)) === left)
  if (!back || !left.includes('"frame":"tea","element":"#name"')) fail(`Design after another page: ${await place()}, and not ${left}`)
  else step('after another page of the app, Design has the same things picked, in the same place')

  // ---- All of it goes back, to the byte.
  await frame.locator('#canvas').focus()
  let steps = 0
  for (; steps < 60 && all() !== first; steps++) {
    const now = all()
    await page.keyboard.press('ControlOrMeta+KeyZ')
    await until(() => all() !== now, 20)
  }
  if (all() !== first) fail(`undone ${steps} times: ${files.filter((path, i) => read(path) !== JSON.parse(first)[i]).join(', ')} not as before`)
  else step(`${steps} steps taken back, and every file is as it was, to the byte`)

  // The board that was open before is the one that opens next.
  if (before) {
    await frame.evaluate((name) => window.openBoard(name), before)
    await frame.waitForFunction((name) => window.studio?.board?.name === name, before, { timeout: 20_000 })
    await page.waitForTimeout(400)
  }
  await app('POST', '/app/extensions/disable', { key })
  remove(dir, join(projectDir, 'brand'))
}
