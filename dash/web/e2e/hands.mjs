// What a person's hands do, for the end-to-end passes: a press that lands where it should, and Tab through an
// extension's page.

// until asks until there is an answer: 6 seconds, unless it is given more.
export const until = async (look, tries = 60) => {
  for (let i = 0; i < tries; i++) {
    const got = await look()
    if (got) return got
    await new Promise((done) => setTimeout(done, 100))
  }
  return null
}

// pressOn presses something once the pointer is on it: its own page says so.
//
// An extension's page is a page of its own to the browser, which goes by what is on the screen to find whose a
// press is. What has only just been drawn, or moved, is not there yet: a press on a menu 40 ms after it opened
// over an extension's page went to that page, the app never heard of it, and the menu stayed open.
export async function pressOn(page, target) {
  const on = await until(async () => {
    await target.hover({ timeout: 500 }).catch(() => {})
    return target.evaluate((el) => el.matches(':hover'), null, { timeout: 500 }).catch(() => false)
  })
  if (!on) throw new Error(`the pointer never came to ${target}`)
  await page.mouse.down()
  await page.mouse.up()
}

// tabThrough goes out of an extension's page with the Tab key, at its last control and at its first, and back in
// each time. It answers what in the app came after the page and before it, or what went wrong.
export async function tabThrough(page, element) {
  const frame = await element.contentFrame()
  const settle = () => page.waitForTimeout(150)
  const inside = () => element.evaluate((el) => el.ownerDocument.activeElement === el)
  const outside = () =>
    page.evaluate(() => {
      const at = document.activeElement
      return at?.getAttribute('aria-label') || at?.textContent?.trim().slice(0, 40) || at?.tagName
    })
  // Whether the focus is on the page's first or last control, which gets it before that when it is given.
  const on = (end, give) =>
    frame.evaluate(
      ([end, give]) => {
        const all = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [contenteditable=true], [tabindex]')]
        const one = all.filter((el) => el.tabIndex >= 0 && !el.disabled && !el.closest('[inert], [hidden]') && el.getClientRects().length > 0).at(end === 'first' ? 0 : -1)
        if (give) one?.focus()
        return !!one && document.hasFocus() && document.activeElement === one
      },
      [end, give],
    )
  const met = {}
  await element.focus()
  for (const [end, out, back] of [['last', 'Tab', 'Shift+Tab'], ['first', 'Shift+Tab', 'Tab']]) {
    if (!(await on(end, true))) return { wrong: `its ${end} control does not take the focus` }
    await page.keyboard.press(out)
    await settle()
    if (await inside()) return { wrong: `${out} on its ${end} control stayed in it` }
    met[end] = await outside()
    await page.keyboard.press(back)
    await settle()
    if (!(await inside()) || !(await on(end))) return { wrong: `${back} from "${met[end]}" did not come back to its ${end} control (on "${await outside()}")` }
  }
  return { after: met.last, before: met.first }
}
