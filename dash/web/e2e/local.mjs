// The programs of this computer that an extension talks to, in the extensions' end-to-end pass (extensions.mjs runs it):
// the skill's worked example, Ask Ollama, and a stand-in for Ollama on a port of its own. The user reads on the card what
// goes there, moves the port and shuts the way in the app; an answer shows while the program still writes it; and
// whatever the card does not list never reaches the program.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pageOf, serious, shown, until } from './asks.mjs'
import { pressOn } from './hands.mjs'

const listen = (server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)))
const sum = (bytes) => bytes.reduce((all, one) => (all * 31 + one) >>> 0, 7)

// program is the stand-in. It keeps what it is asked, writes the lines of an answer when the pass says so, and is no model.
async function program() {
  const asked = []
  const models = []
  const it = { asked, models, away: false, left: 0, writing: null }
  const server = createServer(async (request, response) => {
    const body = Buffer.concat(await request.toArray())
    const line = `${request.method} ${request.url}`
    if (line !== 'GET /api/version') asked.push({ line, body, headers: request.headers })
    const json = (value) => response.setHeader('Content-Type', 'application/json').end(JSON.stringify(value))
    if (line === 'GET /api/version') return json({ version: '0.33.3' })
    if (line === 'GET /api/tags' && it.away) return response.writeHead(302, { Location: '/api/ps' }).end()
    if (line === 'GET /api/tags') return json({ models: models.map((name) => ({ name })) })
    if (line === 'POST /api/chat' && body.length > 1e6) return json({ sum: sum(body), back: 'x'.repeat(body.length) })
    if (line === 'POST /api/chat' || line === 'POST /api/pull') {
      response.setHeader('Content-Type', 'application/x-ndjson')
      response.on('close', () => (it.left += response.writableFinished ? 0 : 1))
      it.writing = { say: (value) => response.write(`${JSON.stringify(value)}\n`), end: () => response.end() }
      return
    }
    response.writeHead(404).end()
  })
  it.port = await listen(server)
  it.close = () => {
    server.closeAllConnections()
    return new Promise((done) => server.close(done))
  }
  return it
}

export async function local({ page, app, step, fail, shots, origin, example, install, manageExtension, axeIn, axe }) {
  const ollama = await program()
  // The port of the manifest is one that nothing listens on, wherever the pass runs.
  const nobody = createServer()
  const usual = await listen(nobody)
  await new Promise((done) => nobody.close(done))
  const box = mkdtempSync(join(tmpdir(), 'forge-dash-local-'))
  cpSync(example, join(box, 'ask-ollama'), { recursive: true })
  const manifest = join(box, 'ask-ollama', 'forge-extension.json')
  writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('"port": 11434', `"port": ${usual}`))
  install(join(box, 'ask-ollama'), 'ask-ollama')
  rmSync(box, { recursive: true, force: true })
  const about = async () => (await app('GET', '/app/extensions')).body?.extensions?.find((e) => e.key === 'user:ask-ollama')
  if (!(await until(async () => (await about())?.state === 'consent'))) throw new Error('the example Ask Ollama did not show')

  // ---- its card, and the program in its page under Manage
  const own = page.locator('[data-slot=extension-page]')
  const section = own.getByRole('region', { name: 'Local programs' })
  await manageExtension('Ask Ollama')
  const card = own.getByRole('region', { name: 'Ask Ollama asks to' })
  const says = await shown(card, /Talk to Ollama/)
  const told = [`Talk to Ollama on this computer, port ${usual}, while you run it.`, 'What Ollama does with what it hears is up to Ollama.', 'Asks you first, each time', 'Fetch a model', 'Goes at once', 'Write an answer']
  const untold = told.filter((words) => !says?.includes(words))
  if (untold.length) fail(`the card of a local program does not say ${untold.join(' | ')}: ${says}`)
  else step('the card says which program of this computer it talks to, each call, and which of them ask first')
  for (const mode of ['light', 'dark']) {
    await app('PUT', '/app/prefs/theme', mode)
    await page.waitForFunction((m) => document.documentElement.dataset.theme === m, mode)
    await page.waitForTimeout(400)
    const found = await axeIn('[data-slot=extension-page]')
    if (found.length) fail(`the card of a local program, ${mode}: axe ${found.join('; ')}`)
    if (shots) await page.screenshot({ path: join(shots, `local-card-${mode}.png`) })
  }
  await pressOn(page, card.getByRole('button', { name: 'Allow and turn on' }))
  if (!(await shown(section, /Ollama does not run.*Nothing answers on port/i))) fail(`with no program there: ${await section.allInnerTexts()}`)
  else step('with nothing on its port, the app says that Ollama does not run')

  const toPanel = async () => {
    await page.evaluate(() => (location.hash = '#/extensions/ask-ollama/main'))
    return pageOf(page, 'ask-ollama', 'Ask Ollama', () => {
      const none = document.querySelector('fd-empty')
      return none && (none.hidden || none.getAttribute('heading') !== 'Looking for Ollama')
    })
  }
  let frame = await toPanel()
  const heading = () => frame.locator('#none').evaluate((none) => (none.hidden ? '' : none.getAttribute('heading')))
  if ((await heading()) !== 'Ollama does not run on this computer' || ollama.asked.length) fail(`its page with no program there: ${await heading()}, asked ${ollama.asked.length}`)

  // The app's own port, and one that the app refuses, are taken for no program.
  const port = section.getByRole('spinbutton', { name: 'Port' })
  const move = async (to) => {
    await manageExtension('Ask Ollama')
    await port.fill(String(to))
    await pressOn(page, section.getByRole('button', { name: 'Look there' }))
  }
  await move(new URL(origin).port)
  const itself = await shown(section, /the app’s own|the app's own|its own port/i)
  await move(5432)
  const base = await shown(section, /5432/)
  if (!itself || !base) fail(`a refused port: ${itself}, ${base}, ${await section.allInnerTexts()}`)
  else step('the app’s own port and a database’s are refused')

  await move(ollama.port)
  if (!(await shown(section, /Ollama runs, 0\.33\.3/))) fail(`on the port that the user gave: ${await section.allInnerTexts()}`)
  else step('on the port that the user gives, it runs')
  frame = await toPanel()
  if (!(await until(async () => (await heading()) === 'Ollama has no model yet'))) fail(`its page with the program there: ${await heading()}`)

  // ---- a call that changes something: the app asks, each time
  const dialog = page.getByRole('alertdialog')
  await frame.getByRole('textbox', { name: 'A model to fetch' }).fill('small')
  await pressOn(page, frame.getByRole('button', { name: 'Fetch it…' }))
  const asks = await shown(dialog, /Change something in Ollama\?.*Fetch a model.*POST \/api\/pull.*"model": ?"small"/)
  if (shots) await page.screenshot({ path: join(shots, 'local-confirm.png') })
  await pressOn(page, dialog.getByRole('button', { name: 'Cancel' }))
  await until(async () => !(await dialog.count()))
  const quiet = !ollama.asked.some((one) => one.line === 'POST /api/pull')
  await pressOn(page, frame.getByRole('button', { name: 'Fetch it…' }))
  await dialog.waitFor({ timeout: 10_000 })
  await pressOn(page, dialog.getByRole('button', { name: 'Send' }))
  const went = await until(() => ollama.writing)
  ollama.writing?.say({ status: 'pulling', completed: 30, total: 100 })
  const far = await until(async () => (await frame.locator('#far').getAttribute('value')) === '0.3')
  ollama.models.push('small')
  ollama.writing?.say({ status: 'success' })
  ollama.writing?.end()
  const listed = await until(async () => !(await frame.locator('#ask').isHidden()))
  if (!asks || !quiet || !went || !far || !listed) fail(`a change: asked ${asks}, sent before ${!quiet}, sent ${!!went}, shown ${far}, its model there ${listed}`)
  else step('a call that changes something asks in the app’s dialog, sends nothing when cancelled, and tells how far it is')

  // ---- an answer shows while it is written, and Stop ends the writing
  ollama.writing = null
  const question = frame.getByRole('textbox', { name: 'Your question' })
  const ask = frame.getByRole('button', { name: 'Ask', exact: true })
  await question.fill('How long does green tea steep?')
  const [field, key] = [await question.boundingBox(), await ask.boundingBox()]
  const apart = key.y - field.y - field.height >= 6
  await pressOn(page, ask)
  await until(() => ollama.writing)
  const answer = frame.locator('#answer')
  const parts = []
  for (const words of ['Two ', 'to **three** ', 'minutes, ']) {
    ollama.writing.say({ message: { role: 'assistant', content: words } })
    parts.push(await shown(answer, new RegExp(words.replaceAll('*', '').trim())))
  }
  const chat = ollama.asked.findLast((one) => one.line === 'POST /api/chat')
  const right = JSON.parse(chat?.body ?? '{}').messages?.[0]?.content === 'How long does green tea steep?'
  const names = Object.keys(chat?.headers ?? {}).sort().join(' ')
  const clean = names === 'content-length content-type host user-agent' && chat.headers['user-agent'] === 'forge-dash extension ask-ollama'
  if (shots) await page.screenshot({ path: join(shots, 'local-panel-dark.png') })
  const before = ollama.left
  await pressOn(page, frame.getByRole('button', { name: 'Stop' }))
  const left = await until(() => ollama.left > before)
  const again = await until(async () => await frame.locator('#stop').isHidden())
  const inField = await question.evaluate((box) => box === document.activeElement)
  if (parts.includes(undefined) || parts.includes(false) || !right || !clean || !left || !again || !inField || !apart) fail(`an answer: ${JSON.stringify(parts)}, its key clear of the field ${apart}, the keyboard back in the field ${inField}, question ${right}, nothing of the app’s sent ${clean} (${names}), the program heard Stop ${!!left}, ${again}`)
  else step('an answer shows as the program writes it, and Stop ends the writing at the program')

  // ---- what is not on the card, a redirect, and the frame by itself
  const seen = ollama.asked.length
  ollama.away = true
  const tried = await frame.evaluate(async (at) => {
    const { forge } = await import('./~kit/forge-kit.js')
    const ollama = forge.local('ollama')
    const kind = (call) => call.then((answer) => `answered ${answer.status ?? ''}`, (error) => error.kind ?? String(error))
    return {
      undeclared: await kind(ollama.fetch('/api/ps')),
      climbing: await kind(ollama.fetch('/api/tags/../ps')),
      other: await kind(forge.local('other').fetch('/api/tags')),
      away: await kind(ollama.fetch('/api/tags')),
      itself: await kind(fetch(`http://127.0.0.1:${at}/api/tags`)),
    }
  }, ollama.port)
  ollama.away = false
  const arrived = ollama.asked.slice(seen).map((one) => one.line)
  if (tried.undeclared !== 'permission' || /answered/.test(tried.climbing) || tried.other !== 'invalid' || !/TypeError/.test(tried.itself) || arrived.join() !== 'GET /api/tags') {
    fail(`what the card does not list: ${JSON.stringify(tried)}, arrived ${arrived.join(', ')}`)
  } else step(`a call off the card is refused, a redirect is not followed (${tried.away}), and the frame by itself reaches nothing`)

  // ---- more than one message of the bridge, both ways
  const large = await frame.evaluate(async () => {
    const { forge } = await import('./~kit/forge-kit.js')
    const bytes = Uint8Array.from({ length: 3_000_000 }, (_, at) => (at * 7) % 251)
    const sum = bytes.reduce((all, one) => (all * 31 + one) >>> 0, 7)
    const answer = await forge.local('ollama').json('/api/chat', { body: bytes })
    return { same: answer.sum === sum, back: answer.back.length }
  })
  if (!large.same || large.back !== 3_000_000) fail(`3 MB to the program and back: ${JSON.stringify(large)}`)
  else step('3 MB go to the program and come back whole')

  for (const mode of ['light', 'dark']) {
    await app('PUT', '/app/prefs/theme', mode)
    await frame.waitForFunction((m) => document.documentElement.dataset.theme === m, mode, { timeout: 10_000, polling: 100 })
    await page.waitForTimeout(300)
    const found = await serious(frame, axe)
    if (found.length) fail(`the page of Ask Ollama, ${mode}: axe ${found.join('; ')}`)
    if (shots) await page.screenshot({ path: join(shots, `local-page-${mode}.png`) })
  }

  // ---- the user's switch, and a program that ends while the page shows
  await manageExtension('Ask Ollama')
  await section.getByText('Last calls').click()
  const calls = await shown(section.getByRole('list', { name: /The last calls to Ollama/ }), /POST \/api\/chat.*GET \/api\/tags/)
  for (const mode of ['light', 'dark']) {
    await app('PUT', '/app/prefs/theme', mode)
    await page.waitForFunction((m) => document.documentElement.dataset.theme === m, mode)
    await page.waitForTimeout(400)
    const found = await axeIn('[data-slot=extension-page]')
    if (found.length) fail(`the local programs of an extension, ${mode}: axe ${found.join('; ')}`)
    if (shots) await section.screenshot({ path: join(shots, `local-section-${mode}.png`) })
  }
  await pressOn(page, section.getByRole('switch', { name: 'May talk to it' }))
  const shut = await shown(section, /you switched it off here/)
  frame = await toPanel()
  const off = await until(async () => (await heading()) === 'Ollama is switched off for this extension')
  await manageExtension('Ask Ollama')
  await pressOn(page, section.getByRole('switch', { name: 'May talk to it' }))
  await shown(section, /Ollama runs/)
  frame = await toPanel()
  const back = await until(async () => !(await frame.locator('#ask').isHidden()))
  await ollama.close()
  const ended = await until(async () => (await heading()) === 'Ollama does not run on this computer', 15)
  if (!calls || !shut || !off || !back || !ended) fail(`the switch and the end: calls ${calls}, shut ${!!shut}, told ${off}, back ${back}, ended ${ended} (${await heading()})`)
  else step('the user sees the last calls and shuts the way; a page hears that, and when the program ends')
  await app('POST', '/app/extensions/disable', { key: 'user:ask-ollama' })
}
