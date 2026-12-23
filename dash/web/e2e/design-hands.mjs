// Design by hand, for the extensions' end-to-end pass (extensions.mjs runs it after design.mjs): what a designer does all
// day, on a small board of its own. Everything is a real press or key, and what it leaves is read from the files. In the
// end every step is taken back, to the byte.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { canvasOf, changed, designOf } from './design.mjs'
import { drawn, pressOn, until } from './hands.mjs'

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
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><path fill="#1f7a5c" d="M0 0h40v40H0z"/><path fill="#1d2b26" d="M50 8h64v24H50z"/></svg>\n'

export async function designHands({ page, app, step, fail, shots, bin, env, projectDir, openFromPalette }) {
  const run = (args) => spawnSync(bin, args, { env, cwd: projectDir, encoding: 'utf8', timeout: 60_000 })
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
  const dir = join(projectDir, 'design', 'boards', 'tea-shop')
  const at = (path) => join(dir, ...path.split('/'))
  const read = (path) => (existsSync(at(path)) ? readFileSync(at(path), 'utf8') : null)
  const made = run(['board', 'new', 'Tea shop', '--json'])
  if (made.status !== 0) return fail(`board new: ${made.status} ${made.stdout} ${made.stderr}`)
  const frames = [
    { id: 'shop', title: 'Shop', file: 'frames/shop.html', x: 0, y: 0, width: 1280, height: 500 },
    { id: 'tea', title: 'A tea', file: 'frames/tea.html', x: 0, y: 620, width: 1280, height: 500 },
  ]
  writeFileSync(at('frames/shop.html'), SHOP)
  writeFileSync(at('frames/tea.html'), TEA)
  writeFileSync(at('board.json'), `${JSON.stringify({ ...JSON.parse(read('board.json')), start: 'shop', frames }, null, 2)}\n`)
  rmSync(at('frames/home.html'), { force: true })
  mkdirSync(join(projectDir, 'brand'), { recursive: true })
  writeFileSync(join(projectDir, 'brand', 'logo.svg'), LOGO)
  const files = ['board.json', 'tokens.css', 'components.css', 'frames/shop.html', 'frames/tea.html', 'assets/logo.svg', 'components/tea-card.html']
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

  const { over, go } = await canvasOf(page, frame, element)
  const written = (path, was) => until(() => read(path) !== was && read(path))
  // pick presses a thing, and goes on once the panes are drawn for it: on a slow computer the next key would else go to a
  // field that is still about the thing before. With keys, a press goes deeper, or adds to what is picked. On a Mac that is
  // Cmd: Ctrl and a press are the right button there.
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

  // ---- A word said another way on every frame, and in the component.
  await frame.locator('#head').getByRole('radio', { name: 'Layers' }).click()
  const finds = frame.getByRole('searchbox', { name: 'Find a layer or words' })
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

  // ---- Another page of the app and back: the same things are picked, in the same place.
  const place = () => frame.evaluate(() => JSON.stringify([window.studio.words(), Object.values(window.studio.canvas.stage.at).map((one) => Math.round(one * 10) / 10)]))
  await pick('tea', '#name', [0.05, 0.5])
  const left = await place()
  await again()
  const back = await until(async () => (await place().catch(() => null)) === left)
  if (!back) fail(`Design after another page: ${await place()}, and not ${left}`)
  else step('after another page of the app, Design has the same things picked, in the same place')

  // ---- All of it goes back, to the byte.
  await frame.locator('#canvas').focus()
  let steps = 0
  for (; steps < 24 && all() !== first; steps++) {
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
  rmSync(dir, { recursive: true, force: true })
  rmSync(join(projectDir, 'brand'), { recursive: true, force: true })
}
