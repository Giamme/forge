// Speak's part of the extensions' end-to-end pass (extensions.mjs runs it): the extension as the index has it, added to the
// running app. Its voices are a model of 111 MB, so a thread that hums takes their place, a tone for each word, and says as
// they do when each word is heard. A person says something, writes a script line after line and makes sounds of it; an AI
// writes, records and asks what is picked; a document is read aloud; Forge says by itself that a run waits; and the app's own
// pages have a project's sounds and those that a run changed.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { caller, changedBy, openIn, pageOf, projectAt, sectionOf, serious, shown, until } from './asks.mjs'
import { drawn, pace, pressOn, runFacts, tabThrough } from './hands.mjs'

const SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), '../../extensions/speak')
const PANEL = 'iframe[data-extension=speak][title="Speak"]'
const RATE = 24_000 // of the voices, and so of a sound that is saved
const WORD = 0.12 // seconds that the stand-in hums for each word
const AROUND = 0.35 // seconds of silence that a file has before and after what is said

// The stand-in for engine/worker.js, which says what goes to and fro. It knows every word but Qwen and Saoirse.
const HUM = `const [RATE, WORD] = [${RATE}, ${WORD}]
const gone = new Set()
let line = Promise.resolve()
const hum = (words, pitch) => Int16Array.from({ length: Math.round(words * WORD * RATE) }, (_, i) => (i % (WORD * RATE) < 0.9 * WORD * RATE ? 6000 * Math.sin((2 * Math.PI * pitch * i) / RATE) : 0))
const guesses = (text, words) => (text.match(/Qwen|Saoirse/g) ?? []).filter((word) => !(word in words))
async function say({ id, text, voice, words: own }) {
  for (const { 0: sentence, index } of text.matchAll(/[^.!?]+[.!?]*\\s*/g)) {
    await new Promise((done) => setTimeout(done))
    if (gone.delete(id)) break
    const words = [...sentence.matchAll(/\\S+/g)]
    const marks = words.map(({ 0: word, index: at }, i) => ({ at: index + at, end: index + at + word.length, from: i * WORD, to: (i + 1) * WORD, guess: guesses(word, own).length > 0 }))
    if (words.length) postMessage({ id, piece: { samples: hum(words.length, 140 + 25 * (voice.charCodeAt(0) % 9)), marks } })
  }
  postMessage({ id, done: true })
}
onmessage = ({ data }) => {
  if (data.stop) gone.add(data.stop)
  if (data.reads) line = line.then(() => postMessage({ id: data.reads.id, done: { text: data.reads.text, guessed: guesses(data.reads.text, data.reads.words) } }))
  if (data.say) line = line.then(() => say(data.say))
}
`

// The stand-in for what the voices' runtime does to use several cores: it puts a script together, runs it, and starts it
// once more as a worker of its own, which writes into the memory that both have.
const SHARES = `const script = URL.createObjectURL(new Blob([\`
  if (self.name === 'helper') onmessage = ({ data }) => postMessage((new Int32Array(data.buffer)[0] = 7))
  export const start = () => new Worker(import.meta.url, { type: 'module', name: 'helper' })
\`], { type: 'text/javascript' }))
const { start } = await import(script)
const memory = new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true })
const helper = start()
helper.onerror = () => postMessage('its helper did not start')
helper.onmessage = () => postMessage(new Int32Array(memory.buffer)[0])
helper.postMessage(memory)
`

// bell is a sound of so many seconds, as a project has it already.
function bell(seconds = 2) {
  const length = 8000 * seconds
  const samples = Int16Array.from({ length }, (_, i) => 9000 * Math.sin(i / 3) * (1 - i / length))
  const head = Buffer.alloc(44)
  head.write('RIFF')
  head.writeUInt32LE(36 + samples.byteLength, 4)
  head.write('WAVEfmt ', 8)
  for (const [at, value] of [[16, 16], [24, 8000], [28, 16_000], [40, samples.byteLength]]) head.writeUInt32LE(value, at)
  for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) head.writeUInt16LE(value, at)
  head.write('data', 36)
  return Buffer.concat([head, Buffer.from(samples.buffer)])
}

const BREWING = `# Brewing green tea

Pour **water of 80 degrees** over the leaves, and wait [two minutes](https://example.invalid/timer).

\`\`\`sh
kettle --degrees 80
\`\`\`

- A fine leaf takes less.
- A coarse one takes more.
`

// secondsOf is how long a .wav is, or what it is instead.
const secondsOf = (file) => (file.subarray(0, 4).toString() === 'RIFF' && file.readUInt32LE(24) === RATE ? (file.length - 44) / 2 / RATE : `no sound: ${file.subarray(0, 12)}`)
const wordsIn = (text) => text.split(/\s+/).filter(Boolean).length
const near = (one, other) => Math.abs(one - other) < 0.05

// speak has its project from a run that is over, and its question from one that is at work.
export async function speak({ page, app, step, fail, shots, bin, env, projectDir, runDir, working, install, extensions, openFromPalette, manageExtension, axeIn, axe }) {
  const dir = join(dirname(projectDir), 'kettle') // SVG Studio's project, or one like it
  const at = (path) => join(dir, ...path.split('/'))
  const read = (path) => (existsSync(at(path)) ? readFileSync(at(path), 'utf8') : '')
  const write = (path, content) => {
    mkdirSync(dirname(at(path)), { recursive: true })
    writeFileSync(at(path), content)
  }
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
  const about = async () => (await app('GET', '/app/extensions')).body?.extensions?.find((one) => one.key === 'user:speak')
  write('docs/brewing.md', BREWING)
  write('assets/sounds/bell.wav', bell())
  writeFileSync(join(runDir, 'repo'), `${dir}\n`)
  const project = await until(() => projectAt(app, dir))
  if (!project) throw new Error('the project to speak in is not listed')
  await page.evaluate((hash) => (location.hash = hash), `#/projects/${encodeURIComponent(project.id)}`)
  await page.locator('[data-slot=project-strip]').getByRole('heading', { name: 'kettle' }).waitFor({ timeout: 15_000 })
  await app('PUT', '/app/prefs/projects.picked', project.id)

  // ---- Its card, and the page before the voices are on this computer.
  const box = mkdtempSync(join(tmpdir(), 'forge-dash-speak-'))
  cpSync(SOURCE, join(box, 'speak'), { recursive: true })
  writeFileSync(join(box, 'speak', 'engine', 'worker.js'), HUM)
  writeFileSync(join(box, 'speak', 'engine', 'shares.js'), SHARES)
  install(join(box, 'speak'), 'speak')
  rmSync(box, { recursive: true, force: true })
  if (!(await until(async () => (await about())?.state === 'consent'))) throw new Error(`Speak did not show: ${JSON.stringify(await about())}`)
  await manageExtension('Speak')
  const card = page.locator('[data-slot=extension-page]').getByRole('region', { name: 'Speak asks to' })
  const says = await shown(card, /Kale voices/)
  const untold = ['Apache-2.0', '111 MB', 'voice'].filter((words) => !says?.includes(words))
  await picture('speak-card')
  const wrongCard = await axeIn('[data-slot=extension-page]')
  if (untold.length || wrongCard.length) fail(`Speak's card does not say ${untold.join(' | ')}; axe ${wrongCard.join('; ')}: ${says}`)
  await pressOn(page, card.getByRole('button', { name: 'Allow and turn on' }))
  const element = page.locator(PANEL)
  await openFromPalette('Open Speak', element)
  const opened = () => pageOf(page, 'speak', 'Speak', () => !window.old && window.studio?.loaded && window.studio.model.file)
  let frame = await opened()
  const ask = (work, given) => frame.evaluate(work, given)
  const button = (name, exact = true) => frame.getByRole('button', { name, exact })
  const shares = await ask(async () => {
    const { bridge } = window.studio
    const thread = bridge.worker('./engine/shares.js')
    const wrote = await new Promise((done) => {
      thread.onmessage = ({ data }) => done(data)
      thread.onerror = ({ message }) => done(message)
      setTimeout(() => done('nothing for 15 s'), 15_000)
    })
    thread.terminate()
    return { wrote, ...(await bridge.models.device()) }
  })
  if (shares.wrote !== 7 || !(shares.threads > 1)) fail(`Speak's voices cannot use several cores: ${JSON.stringify(shares)}`)
  else step('several cores of the processor work on one piece of memory in a page that asked for it, a library that starts its threads itself included')
  // tape waits until a file of the project, or the sample of a voice, is heard.
  const tape = () => until(() => ask(() => window.studio.tape.element?.currentTime > 0 && window.studio.tape.id))
  await pressOn(page, frame.getByRole('radio', { name: /^Jack/ }))
  const sample = await tape()
  await pressOn(page, button('Play bell.wav'))
  const rang = await tape()
  await pressOn(page, button(/^Get the voices, 111 MB/, false))
  const dialog = page.getByRole('alertdialog', { name: 'Get the model Kale voices?' })
  const asks = await shown(dialog, /111 MB/)
  await picture('speak-first')
  await pressOn(page, dialog.getByRole('button', { name: 'Not now' }))
  await until(async () => !(await dialog.count()))
  const { state: still } = await ask(() => window.studio.model.file)
  if (sample !== 'd13' || rang !== 'assets/sounds/bell.wav' || !/Apache-2\.0/.test(asks) || !/huggingface\.co/.test(asks) || still !== 'missing') fail(`before the voices are there: a sample ${sample}, a sound ${rang}, ${asks}; then ${still}`)
  else step('before its voices are on the computer, Speak lets each be heard, and says what they weigh and where they come from before it gets them')

  // ---- With the voices there. What is typed is heard, and the word that is said stands out.
  // The app loads the page again for the changed files, a while later on a slow computer. The old page is told of the voices
  // too, and what was typed went into it as it went away: it is marked, and the new one waited for.
  await ask(() => (window.old = true))
  const manifest = join(extensions, 'speak', 'forge-extension.json')
  const { models: [voices], ...rest } = JSON.parse(readFileSync(manifest, 'utf8'))
  writeFileSync(join(extensions, 'speak', 'voices.json'), '{}\n')
  writeFileSync(manifest, JSON.stringify({ ...rest, models: [{ ...voices, files: [{ path: 'voices.json' }] }] }))
  const anew = await until(async () => {
    const now = await about()
    if (now?.state === 'changed') await app('POST', '/app/extensions/allow', { key: now.key, digest: now.digest })
    return now?.state === 'on' && now.manifest?.models?.[0]?.files?.length === 1
  }, 20)
  await page.evaluate(() => (location.hash = '#/extensions/speak/speak'))
  frame = await opened().catch(opened) // the old one's frame can go while it is looked at
  const ready = await until(() => ask(() => window.studio.model.ready))
  if (!anew || !ready) throw new Error(`the stand-in voices are not there: ${JSON.stringify(await about())?.slice(0, 600)}`)

  // listenTo waits until nothing is said any more, and answers the words that stood out, one after the other, and how
  // many times it looked: once a frame, and a slow screen draws few.
  const listenTo = (start) => ask(async (start) => {
    const { studio } = window
    const words = []
    const look = () => {
      const now = [...(CSS.highlights.get('said') ?? [])].map(String).join(' ')
      if (now && now !== words.at(-1)) words.push(now)
    }
    if (start) document.querySelector(start).click()
    const since = performance.now()
    let ran = false
    let looks = 0
    while (performance.now() - since < 15_000) {
      await new Promise((done) => requestAnimationFrame(done))
      look()
      ran ||= studio.speaker.runs
      if (ran && studio.speaker.state === 'still') break
      if (ran) looks++
    }
    return { words, looks, over: studio.speaker.state === 'still' }
  }, start)
  const words = frame.getByRole('textbox', { name: 'What should be said' })
  await words.click()
  await page.keyboard.type('Two minutes for green tea. Four for black tea, and never boiling water.')
  const listens = listenTo()
  await page.keyboard.press('Enter')
  const first = await listens
  const spoken = 'Two minutes for green tea Four for black tea and never boiling water'
  const inOrder = first.words.every((word, i) => spoken.split(' ').indexOf(word) >= 0 && (i === 0 || spoken.indexOf(word, spoken.indexOf(first.words[i - 1])) >= 0))
  if (!first.over || first.words.length < Math.min(4, first.looks / 2) || !inOrder) {
    fail(`what is typed is heard to its end ${first.over}, with these words marked in ${first.looks} looks: ${first.words.join(' ')}`)
  } else step(`what is typed is heard at Enter, and the word that is said stands out (${first.words.length} of 13 seen)`)

  // ---- A script by hand: of what was said, then line after line. Its file is what one would write by hand.
  await pressOn(page, button('Make it a script'))
  const open = () => ask(() => window.studio.doc?.path ?? null)
  const made = await until(open)
  await pressOn(page, button('New script').last())
  const path = await until(async () => {
    const now = await open()
    return now && now !== made && now
  })
  await until(() => ask(() => document.activeElement?.classList.contains('title')))
  await page.keyboard.type('How tea is made')
  await page.keyboard.press('Enter')
  for (const line of ['Kenzie: Welcome to Kettle. Tea is mostly patience.', 'Owen: And how much patience is that?', 'Kenzie: Two minutes for a green one. Then it is ready.']) {
    await page.keyboard.type(line)
    if (!line.endsWith('ready.')) await page.keyboard.press('Enter')
  }
  // The caret goes before "Then", where Enter makes two lines of it, and Backspace one again.
  for (let i = 0; i < 'Then it is ready.'.length; i++) await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  const four = await ask(() => window.studio.script.items.length)
  await page.keyboard.press('Backspace')
  const three = await ask(() => window.studio.script.items.length)
  await page.keyboard.press('Alt+ArrowUp')
  const file = `voice/how-tea-is-made.md`
  const wrote = await until(() => (read(file).includes('ready.\n\nOwen: And') ? read(file) : null))
  const expected = `# How tea is made\n\nKenzie: Welcome to Kettle. Tea is mostly patience.\n\nTwo minutes for a green one. Then it is ready.\n\nOwen: And how much patience is that?\n`
  // The file has its name a moment before the page has noted the step.
  const follows = await until(async () => (await open()) === 'how-tea-is-made.md')
  await picture('speak-script')
  if (!path || four !== 4 || three !== 3 || wrote !== expected || !follows) fail(`a script by hand: split ${four}, joined ${three}, open ${await open()}, its file ${JSON.stringify(wrote ?? read(file))}`)
  else step('a script is written as a play is: names say who speaks, Enter splits and Backspace joins, and its file reads the same')

  // The number at a line's left carries it, and the app's own keys take that back.
  const item = (n) => frame.locator('.item').nth(n - 1)
  const texts = () => ask(() => window.studio.script.items.map(({ text }) => text.split(' ')[0]).join())
  const from = await item(3).locator('.gutter').boundingBox()
  const to = await item(1).boundingBox()
  await item(3).locator('.gutter').hover()
  await page.mouse.down()
  for (const y of [from.y - 20, (from.y + to.y) / 2, to.y + 4]) await page.mouse.move(from.x + 8, y, { steps: 4 })
  await page.mouse.up()
  await drawn(frame)
  const carried = await texts()
  await pressOn(page, page.getByRole('button', { name: /^Undo/ }).first())
  const back = await until(async () => (await texts()) === 'Welcome,Two,And' && read(file) === expected)
  // The page draws its lines a moment after the script has them, and a press before that would meet another's.
  const drew = await until(() => ask(() => document.querySelectorAll('.item')[2]?.querySelector('.who')?.textContent.trim().startsWith('Owen')))
  if (carried !== 'And,Welcome,Two' || !back || !drew) fail(`a line that is dragged: ${carried}, taken back ${await texts()}, and shown so ${!!drew}`)
  else step('a line is dragged by its number to where it belongs, and Undo in the app’s header brings it back, in the file too')

  // Who speaks: another name and another voice.
  await pressOn(page, button(/^Owen: change who speaks/, false))
  const who = frame.getByRole('dialog', { name: 'Who speaks' })
  await who.getByRole('textbox', { name: 'Name' }).fill('Guest')
  await page.keyboard.press('Enter')
  await pressOn(page, who.getByRole('radio', { name: /^Simone/ }))
  await picture('speak-who')
  await page.keyboard.press('Escape')
  const renamed = await until(() => read(file).includes('Guest: And how') && read(file).includes('cast: Guest = Simone'))
  // The whole of it, from the bar at the bottom.
  const whole = wordsIn('Welcome to Kettle. Tea is mostly patience. Two minutes for a green one. Then it is ready. And how much patience is that?')
  const length = whole * WORD + 2 * 0.4
  const known = await until(() => ask((most) => Math.abs(window.player.length - most) < 0.05, length))
  await pressOn(page, button('Play').last())
  await until(() => ask(() => window.studio.speaker.place?.at > 0.1))
  await pressOn(page, button('Pause').last())
  const paused = await ask(() => window.studio.where)
  await page.waitForTimeout(300)
  const stays = near(paused, await ask(() => window.studio.where))
  const all = await listenTo('#player .main')
  if (!renamed || !known || !stays || !all.over || !all.words.includes('patience')) fail(`the script heard: renamed ${!!renamed}, as long as its words ${!!known} (${await ask(() => window.player.length)} for ${length}), pause holds ${stays}, to its end ${all.over}: ${all.words.join(' ')}`)
  else step(`somebody gets another name and another voice, and the whole of it is heard, ${length.toFixed(1)} seconds with its silences`)

  // ---- Sounds of it, among the project's others: one with captions, and one for each line.
  const save = frame.getByRole('dialog', { name: 'Save as a sound' })
  const saveAs = async (...choices) => {
    await pressOn(page, button('Save').last())
    await save.waitFor()
    for (const choice of choices) await pressOn(page, save.getByRole('radio', { name: choice, exact: true }))
    await drawn(frame)
  }
  const can = await ask(async () => (await import('./sound/ogg.js')).canOgg())
  await saveAs(...(can ? ['WAV'] : []), '.vtt')
  await picture('speak-save')
  await pressOn(page, save.getByRole('button', { name: 'Save', exact: true }))
  const sound = 'assets/sounds/how-tea-is-made.wav'
  const captions = await until(() => read('assets/sounds/how-tea-is-made.vtt'))
  const seconds = existsSync(at(sound)) ? secondsOf(readFileSync(at(sound))) : 'none'
  const cues = captions?.split('\n\n').filter((one) => one.includes('-->')).length
  const keeps = await until(() => read(file).includes(`file: ${sound}`))
  if (!near(seconds, length + AROUND) || !captions?.startsWith('WEBVTT') || cues !== 4 || !captions.includes('<v Guest>And how much patience is that?') || !keeps) fail(`the sound: ${seconds} s for ${length}, kept ${!!keeps}, captions ${JSON.stringify(captions)}`)
  else step(`a sound of ${seconds.toFixed(1)} seconds lies beside the project's others, with captions that say who speaks when`)
  await saveAs(...(can ? ['Ogg'] : []), 'One for each line', 'None')
  await pressOn(page, save.getByRole('button', { name: 'Save', exact: true }))
  const each = at('assets/sounds/how-tea-is-made')
  // A file has another name, .forge-write-…, until it is whole: it does not count before that.
  const written = () => (existsSync(each) ? readdirSync(each).filter((name) => !name.startsWith('.')).sort() : [])
  const files = await until(() => written().length === 3 && written())
  const oggs = files && files.every((name) => readFileSync(join(each, name)).subarray(0, 4).toString() === (can ? 'OggS' : 'RIFF'))
  // The browser itself plays what was made.
  const plays = files && (await ask(async (name) => {
    const { entries } = await window.studio.bridge.files.list({ folder: '.', kinds: ['ogg', 'wav'] })
    const one = new Audio(entries.find((entry) => entry.path.endsWith(name)).href)
    return new Promise((done) => {
      one.onloadedmetadata = () => done(one.duration)
      one.onerror = () => done(one.error.message)
    })
  }, files[0]))
  if (!oggs || !near(plays, 7 * WORD + AROUND)) fail(`a sound for each line: ${JSON.stringify(files)}, the first is ${plays} s long`)
  else step(`and one for each line: ${files.join(', ')}${can ? '' : ' (this browser makes no Ogg)'}`)

  // ---- An AI at the same script, while the person writes in it.
  const call = caller({ bin, env, projectDir: dir, extension: 'speak' })
  await item(1).locator('.text').click()
  await ask(() => window.page.go(window.studio.script.items[0].id, Infinity)) // the key End does not go there on macOS
  const picks = await until(async () => {
    const { text } = await call('selection', {})
    return /line 1\b|1\. Kenzie/.test(text) && text
  })
  const changed = await call('change_script', { changes: [{ item: 3, was: 'And how much', text: 'And how long is that, Saoirse?' }, { item: 3, add: 'Kenzie: Until it smells of spring.' }], step: 'Ask her by name' })
  const marked = await until(() => ask(() => document.querySelectorAll('.item[data-is~=theirs]').length))
  await page.keyboard.type(' Really.')
  const both = await until(() => read(file).includes('mostly patience. Really.') && read(file).includes('Until it smells of spring.'))
  await picture('speak-ai')
  const refused = await call('change_script', { changes: [{ item: 1, was: 'Something else', text: 'No' }] })
  if (!picks || changed.code !== 0 || !/guess Saoirse/.test(changed.text) || marked !== 2 || !both || refused.code === 0 || !/not that any more/.test(refused.text)) {
    fail(`an AI at the script: picked ${picks}, changed ${changed.code} ${changed.text}, marked ${marked}, both there ${!!both}, a line that is another ${refused.code} ${refused.text}`)
  } else step('an AI changes the script that the person writes in: both stay, its lines are marked, and it is told which name the voices guess')
  const named = await call('pronounce', { words: { Saoirse: 'seer sha' } })
  const told = await call('record', { file: 'assets/sounds/tour.wav', captions: 'srt' })
  const tour = existsSync(at('assets/sounds/tour.wav')) && secondsOf(readFileSync(at('assets/sounds/tour.wav')))
  const undone = await call('undo', {})
  await until(async () => !/tour/.test(read(file)))
  // The page hears of the sound a moment later: its row comes above the documents, and moves the one that is pressed next.
  await until(() => ask(() => window.studio.library.sounds.some(({ path }) => path === 'assets/sounds/tour.wav')))
  if (named.code !== 0 || told.code !== 0 || !(tour > length) || /guess/.test(told.text) || !read('assets/sounds/tour.srt').startsWith('1\n00:00:00,050 --> ') || undone.code !== 0) {
    fail(`an AI's sound: ${named.code}, ${told.code} ${told.text}, ${tour} s, undo ${undone.code} ${undone.text}`)
  } else step(`it says how a name sounds, and makes the sound: ${told.text.split('\n')[0]}`)

  // ---- A document, read aloud: no code, no address. It stays a script where the person wants that.
  await pressOn(page, button('Say something'))
  await pressOn(page, button('Listen to docs/brewing.md'))
  const reading = await until(() => ask(() => window.studio.reading && window.studio.speaker.runs && window.studio.heard.map(({ text }) => text).join('|')))
  const code = await ask(() => window.studio.script.items.filter(({ kind }) => kind === 'note').map(({ text }) => text).join('|'))
  await drawn(frame)
  await picture('speak-reading')
  await pressOn(page, page.getByRole('button', { name: /^Keep/ }))
  const kept = await until(() => read('voice/brewing-green-tea.md'))
  if (!/^Brewing green tea\.\|Pour water of 80 degrees over the leaves, and wait two minutes\.\|A fine leaf/.test(reading) || /kettle --degrees/.test(reading) || !kept?.includes('Pour water of 80 degrees')) fail(`a document read aloud: ${reading}; not heard: ${code}; kept: ${JSON.stringify(kept)}`)
  else step('a document of the project is read aloud without its code and addresses, and is kept as a script')

  // ---- Words that the project says its own way.
  await pressOn(page, button('Pronunciations'))
  const sheet = frame.locator('#words')
  const seen = await until(() => sheet.getByRole('textbox', { name: 'How Saoirse is said' }).inputValue({ timeout: 500 }).catch(() => null))
  await sheet.getByRole('textbox', { name: 'As it is written' }).first().fill('Qwen')
  await sheet.getByRole('textbox', { name: 'As it is said' }).first().fill('kwen')
  await page.keyboard.press('Enter')
  const list = await until(() => read('voice/words.json').includes('kwen') && read('voice/words.json'))
  await picture('speak-words')
  if (seen !== 'seer sha' || list !== '{\n  "Qwen": "kwen",\n  "Saoirse": "seer sha"\n}\n') fail(`the project's words: ${seen}, ${list}`)
  else step('the words that the project says its own way are in one list, the AI’s among them')

  // ---- What Forge says by itself: that a run waits, with its question, once the person has switched that on.
  await pressOn(page, button('Announcements'))
  const needs = frame.getByRole('switch', { name: 'A run waits for you' })
  await pressOn(page, needs)
  await picture('speak-aloud')
  const behind = await until(() => page.frames().find((one) => /\/speak\/.*background\.html/.test(one.url())))
  await behind.evaluate(() => {
    window.said = []
    const { postMessage } = Worker.prototype
    Worker.prototype.postMessage = function (message, ...more) {
      if (message?.say) window.said.push(message.say.text)
      return postMessage.call(this, message, ...more)
    }
  })
  const task = readdirSync(join(working, 'tasks')).map((name) => join(working, 'tasks', name)).find((one) => /RUNNING/.test(readFileSync(join(one, 'status'), 'utf8')))
  const status = join(task, 'status')
  const question = join(task, 'needs_input.md')
  writeFileSync(question, 'The implementer asked:\n\nShould it say *nothing* at all, or only what went wrong?\n')
  writeFileSync(status, 'NEEDS_INPUT\n')
  const cried = await until(() => behind.evaluate(() => window.said.find((one) => one.includes('question'))), 30)
  writeFileSync(status, 'RUNNING\n')
  rmSync(question, { force: true, maxRetries: 5, retryDelay: 200 })
  if (!/^The run, .+, has a question for you\. Should it say nothing at all, or only what went wrong\?$/.test(cried)) fail(`Forge says that a run waits: ${cried} (${JSON.stringify(await behind.evaluate(() => window.said))})`)
  else step(`with the switch on, Forge says aloud: ${cried}`)
  await pressOn(page, needs)

  // ---- The page of a long script draws while it is heard, and every page is there for a keyboard and a screen reader.
  await call('write_script', { name: 'A long one', text: Array.from({ length: 150 }, (_, i) => `${i % 2 ? 'Guest' : 'Host'}: This is line ${i + 1}, and it says a little more than the one before it does. Then it goes on.`).join('\n\n'), cast: { Host: 'Amy', Guest: 'Jack' } })
  await until(() => ask(() => window.studio.library.scripts.some(({ path: one }) => one === 'a-long-one.md')))
  await ask(() => window.studio.open('a-long-one.md'))
  await until(() => ask(() => document.querySelectorAll('.item').length === 150))
  const speed = await pace(frame, async () => {
    await ask(() => window.studio.play())
    await page.waitForTimeout(1500)
    await item(2).locator('.text').click()
    await page.keyboard.type('And so it is. ', { delay: 30 })
  })
  await ask(() => window.studio.speaker.stop())
  if (speed.wrong) fail(`a script of 150 lines, heard while one writes in it: ${speed.wrong}`)
  else step(`a script of 150 lines is heard while one writes in it: ${speed.words}`)
  const places = {
    home: () => pressOn(page, button('Say something')),
    script: async () => {
      await ask(() => window.studio.open('how-tea-is-made.md'))
      await until(() => ask(() => window.studio.timeline.every(({ sound }) => sound?.done)))
    },
    who: () => pressOn(page, button(/^Guest Simone: change who speaks/, false)),
    save: async () => {
      await page.keyboard.press('Escape')
      await saveAs()
    },
    words: () => pressOn(page, button('Pronunciations')),
    aloud: () => pressOn(page, button('Announcements')),
  }
  for (const mode of ['light', 'dark']) {
    await app('PUT', '/app/prefs/theme', mode)
    await frame.waitForFunction((m) => document.documentElement.dataset.theme === m, mode, { timeout: 10_000, polling: 100 })
    for (const [name, go] of Object.entries(places)) {
      await go()
      await drawn(frame)
      const found = await serious(frame, axe)
      if (found.length) fail(`Speak's ${name}, ${mode}: axe ${found.join('; ')}`)
      await picture(`speak-${name}-${mode}`)
    }
  }
  await ask(() => window.studio.go('home'))
  await drawn(frame)
  const passed = await tabThrough(page, await frame.frameElement())
  if (passed.wrong) fail(`the Tab key in Speak: ${passed.wrong}`)
  else step(`every page of Speak passes axe, light and dark, and Tab goes through and out of it (to "${passed.after}")`)

  // ---- What is typed just before another page of the app comes: the page that was left writes it, unseen, and is gone. It is
  // busy with something for a moment as it is left, and hears of that only afterwards.
  await ask(() => window.studio.open('how-tea-is-made.md'))
  await frame.locator('.item[data-kind=line] .text').first().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' So put the kettle on.')
  await ask(() => void setTimeout(() => { for (const end = performance.now() + 700; performance.now() < end; ); }))
  await page.evaluate(() => (location.hash = '#/home'))
  const last = await until(() => read(file).includes('So put the kettle on.'))
  const went = await until(() => page.evaluate(() => !document.querySelector('#extension-pages-left iframe')))
  if (!last || !went) fail(`what is typed just before another page comes: in the file ${last}, its page gone ${went}`)
  else step('what is typed just before another page comes is in the file: the page that was left writes it')
  await inTheApp({ page, app, step, fail, picture, env, projectDir, runDir, axe })
  // It stays on: an app that may only look turns nothing on (speakLocked).
  const before = await projectAt(app, projectDir)
  await app('PUT', '/app/prefs/projects.picked', before.id)
}

// inTheApp looks at Speak in the app's own pages, in a project of its own: its sounds, and those that a run changed.
async function inTheApp({ page, app, step, fail, picture, env, projectDir, runDir, axe }) {
  const { project, run, back } = await changedBy(runDir, {
    app,
    env,
    dir: join(dirname(projectDir), 'jukebox'),
    begins: { 'sounds/door.wav': bell(2.5), 'sounds/old.wav': bell(1.5), 'music/tea.wav': bell(3) },
    makes: { 'sounds/door.wav': bell(2), 'sounds/lamp.wav': bell(1), 'sounds/old.wav': null },
  })
  const goTo = (address) => page.evaluate((hash) => (location.hash = hash), address)
  const rows = (inner) => inner.locator('.sounds > li').evaluateAll((all) => all.map((one) => one.textContent.replace(/\s+/g, ' ').trim()))
  // hears presses a key of a section, and answers whose row says then that it is heard, once some of it was.
  const hears = async (inner, name) => {
    await pressOn(page, inner.getByRole('button', { name }))
    return until(() => inner.evaluate(() => Number(document.getElementById('app').style.getPropertyValue('--heard')) > 0 && document.querySelector('[data-on] b').textContent))
  }

  await goTo(`#/projects/${encodeURIComponent(project.id)}/runs`)
  await page.locator('[data-slot=project-strip]').getByRole('heading', { name: 'jukebox' }).waitFor({ timeout: 15_000 })
  await app('PUT', '/app/prefs/projects.picked', project.id)
  const its = await sectionOf(page, 'speak/sounds', () => document.querySelectorAll('.sounds > li').length === 3 && [...document.querySelectorAll('.sounds small')].every((one) => one.textContent))
  const all = (await rows(its)).toSorted()
  const first = await hears(its, /^Play door\.wav/)
  const axed = await serious(its, axe)
  await picture('speak-project')
  await pressOn(page, its.getByRole('button', { name: 'Show tea.wav in Speak' }))
  const frame = await pageOf(page, 'speak', 'Speak', () => window.studio?.loaded && window.studio.project.name === 'jukebox')
  const there = await until(() => frame.evaluate(() => document.querySelector('.sounds > li[data-on] b')?.textContent))
  if (all.join('|') !== 'door.wav 0:03|old.wav 0:02|tea.wav 0:03' || first !== 'door.wav' || there !== 'tea.wav' || axed.length) fail(`a project's sounds: ${all.join(' | ')}, heard ${first}, shown in Speak ${there}, axe ${axed.join('; ')}`)
  else step('a project shows its sounds on its page, with how long each is: one is heard there, and another one shown in Speak')

  await goTo(`#/runs/${encodeURIComponent(run)}`)
  await runFacts(page)
  const ofRun = await sectionOf(page, 'speak/changed', () => document.querySelectorAll('.sounds > li').length === 3)
  const became = await rows(ofRun)
  const now = await hears(ofRun, /^Play door\.wav/)
  await picture('speak-run')
  const was = await hears(ofRun, 'Before: door.wav as it was')
  const pressed = await ofRun.getByRole('button', { name: 'Before: door.wav as it was' }).getAttribute('aria-pressed')
  const gone = await hears(ofRun, /^Play old\.wav/)
  axed.push(...(await serious(ofRun, axe)))
  if (became.join('|') !== 'door.wav 40 KB → 32 KB Before|lamp.wav New, 16 KB|old.wav Gone, 24 KB' || now !== 'door.wav' || was !== 'door.wav' || pressed !== 'true' || gone !== 'old.wav' || axed.length) {
    fail(`the sounds that a run changed: ${became.join(' | ')}, heard ${now}, as it was ${was} (${pressed}), one that is gone ${gone}, axe ${axed.join('; ')}`)
  } else step(`a run shows the sounds it changed, and lets each be heard as it is and as it was: ${became.join(', ')}`)
  back()
}

// speakLocked is for an app that was started to look only: every script can be heard, and neither a hand nor an AI changes
// one.
export async function speakLocked({ page, step, fail, bin, env, projectDir }) {
  const dir = join(dirname(projectDir), 'kettle')
  const file = join(dir, 'voice', 'how-tea-is-made.md')
  const was = readFileSync(file, 'utf8')
  const ready = () => window.studio?.loaded && window.studio.model.ready && window.studio.project.name === 'kettle'
  const frame = await openIn({ page, bin, env, dir, key: 'user:speak', panel: 'speak', title: 'Speak', ready }, '--read-only')
  await frame.evaluate(() => window.studio.open('how-tea-is-made.md'))
  await until(() => frame.evaluate(() => window.studio.timeline.length && window.studio.timeline.every(({ sound }) => sound?.done)))
  // With the keyboard: at the interface size of now, 90 %, Playwright's pointer lands beside what is in a frame.
  await frame.getByRole('button', { name: 'Play', exact: true }).last().press('Enter')
  const heard = await until(() => frame.evaluate(() => window.studio.speaker.place?.at > 0.1))
  const fields = await frame.locator('#script [contenteditable]').count()
  const saves = await frame.getByRole('button', { name: 'Save', exact: true }).last().isEnabled()
  const call = caller({ bin, env, projectDir: dir, extension: 'speak' })
  const [read, wrote] = [await call('read_script', { script: 'how-tea-is-made' }), await call('write_script', { text: 'Something new.' })]
  if (!heard || fields || saves || read.code !== 0 || wrote.code === 0 || readFileSync(file, 'utf8') !== was) fail(`to look only: heard ${heard}, ${fields} fields to write in, Save ${saves}, read ${read.code}, wrote ${wrote.code} ${wrote.text.slice(0, 300)}`)
  else step(`started to look only, a script is heard, and neither a hand nor an AI changes one (${wrote.text.trim().split('\n').pop()})`)
}
