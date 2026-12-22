// asks.mjs: what the parts of the extensions' end-to-end pass share that have to do with gh (github.mjs): waiting
// without a locator that waits by itself, the app's dialog before a command, and what axe finds in a frame.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

// until asks until there is an answer: 10 seconds, unless it is given more.
export async function until(look, seconds = 10) {
  for (const end = Date.now() + seconds * 1000; ; ) {
    const got = await look()
    if (got) return got
    if (Date.now() > end) return null
    await new Promise((done) => setTimeout(done, 100))
  }
}

// pageOf is the page of an extension's panel in the app, once it is there and ready says so. The panel can be laid
// out anew, with a new frame: ask again after each way there.
export async function pageOf(page, extension, title, ready) {
  const element = page.locator(`iframe[data-extension=${extension}][title="${title}"]`)
  await element.waitFor({ timeout: 15_000 })
  const frame = await (await element.elementHandle()).contentFrame()
  await frame.waitForFunction(ready, null, { timeout: 30_000, polling: 100 })
  return frame
}

// pressIn presses something in a frame of a panel that scrolls, once the pointer is on it: the frame's page says so.
// While the panels around it still find their size, the browser can hand a press to where the frame was.
export async function pressIn(page, target) {
  const on = await until(async () => {
    await target.hover({ timeout: 500 }).catch(() => {})
    return target.evaluate((el) => el.matches(':hover'), null, { timeout: 500 }).catch(() => false)
  })
  if (!on) throw new Error(`the pointer never came to ${target}`)
  await page.mouse.down()
  await page.mouse.up()
}

// serious is what axe finds in a frame, in the app's look of now.
export async function serious(frame, axe) {
  await frame.evaluate(axe.source)
  return frame.evaluate(async (tags) => {
    const { violations } = await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })
    return violations.filter((one) => /critical|serious/.test(one.impact)).map((one) => `${one.id}: ${one.nodes.slice(0, 3).map((node) => node.target.join(' ')).join(', ')}`)
  }, TAGS)
}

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
      await dialog.getByRole('button', { name: 'Cancel' }).click()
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
      await dialog.getByRole('button', { name: 'Close' }).click()
      await gone()
    },
  }
}
