// What the steps of the extensions that work with gh share (github.mjs, ci.mjs): waiting without a locator that waits by itself,
// the app's dialog before a command, an AI's call of a tool, and what axe finds in a frame.
import { spawn } from 'node:child_process'
import { onScreen, pressOn, still, until as tries } from './hands.mjs'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

// until asks until there is an answer: 10 seconds, unless it is given more.
export const until = (look, seconds = 10) => tries(look, seconds * 10)

// shown is the text of something, once it fits.
export const shown = (locator, fits, seconds) => until(async () => {
  const text = (await locator.allInnerTexts()).join('\n').replace(/\s+/g, ' ')
  return fits.test(text) && text
}, seconds)

// pageOf is the page of an extension's panel in the app, once it is there and ready says so. The panel can be laid
// out anew, with a new frame: ask again after each way there.
export async function pageOf(page, extension, title, ready) {
  const element = page.locator(`iframe[data-extension=${extension}][title="${title}"]`)
  await element.waitFor({ timeout: 15_000 })
  const frame = await (await element.elementHandle()).contentFrame()
  await frame.waitForFunction(ready, null, { timeout: 30_000, polling: 100 })
  await onScreen(element)
  return frame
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
    // run has the command run, waits for its end and closes the dialog. Up to 60 s: on a macOS runner a change has
    // waited long behind the panels' reads. The dialog's Close would let a command that still runs go on alone.
    async run(what) {
      await runIn(dialog, what)
      const ended = await until(async () => {
        const all = await words()
        return / Ran .*(Done|Failed|Stopped|Not run|Did not start)/.test(all) && all
      }, 60)
      if (!ended?.includes('Done')) throw new Error(`${what} did not go well: ${ended ?? (await words())}`)
      await pressOn(page, dialog.getByRole('button', { name: 'Close' }))
      await gone()
    },
  }
}
