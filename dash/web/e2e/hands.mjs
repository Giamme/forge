// What a person's hands do, for the end-to-end passes: a press that lands where it should, and Tab through an
// extension's page. And how a pass waits, reads what the app writes, and ends.
import { readFileSync } from 'node:fs'

// until asks until there is an answer: 6 seconds, unless it is given more.
export const until = async (look, tries = 60) => {
  for (let i = 0; i < tries; i++) {
    const got = await look()
    if (got) return got
    await new Promise((done) => setTimeout(done, 100))
  }
  return null
}

// contentsOf is what a file holds, or null where there is none. That is one question and not two: what is there at one moment
// can be taken away by an Undo before it is read.
export function contentsOf(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

// askApp asks the app for what its page could, with the token that the page keeps (src/lib/token.ts).
export const askApp = (page, path, method = 'GET', body = undefined) =>
  page.evaluate(
    async ([path, method, body]) => {
      const headers = { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Forge-Dash-Token': localStorage.getItem('forge-dash-token') }
      const answer = await fetch(path, { method, headers, body })
      const said = await answer.text()
      if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${said}`)
      return said && JSON.parse(said)
    },
    [path, method, body === undefined ? undefined : JSON.stringify(body)],
  )

// closing ends the browser, and waits a minute for it at most: one that left a program behind is never told to be closed,
// since that program holds its output open. Nor does it keep the pass from its end, with soonOver.
export const closing = (browser) => Promise.race([browser.close(), new Promise((done) => setTimeout(done, 60_000).unref())])
export const soonOver = () => void setTimeout(() => process.exit(), 5_000).unref()

// runFacts opens what a run's page says of the run itself, whatever task is picked: its facts in the Inspector, with the
// sections that extensions add to them.
export async function runFacts(page) {
  await page.getByRole('tab', { name: 'Inspector', exact: true }).click()
  await page.getByRole('tab', { name: 'Run', exact: true }).click()
}

// steadyHands goes on when a press or a key is never answered: 5 seconds after it was sent.
//
// Chrome answers the one who drives it once the page that the press went to has taken it in. When that is an
// extension's page, and it goes away before that (the press closes it, and the computer is slow), no answer ever
// comes, though the press did all it should: the pass stood still until CI's time was over. What a press does is for
// the next step to see.
export function steadyHands({ mouse, keyboard }, most = 5000) {
  const answered = (sent, within = most) => {
    let timer
    const late = new Promise((done) => (timer = setTimeout(done, within, false)))
    return Promise.race([sent.then(() => true), late]).finally(() => clearTimeout(timer))
  }
  for (const name of ['down', 'up']) {
    const send = mouse[name].bind(mouse)
    mouse[name] = async (...how) => void (await answered(send(...how)))
  }
  const press = keyboard.press.bind(keyboard)
  keyboard.press = async (keys, ...how) => {
    if (await answered(press(keys, ...how))) return
    // The way down was not answered, so the keys were never let go: the next one would come with them held.
    for (const key of keys.split('+').reverse()) await answered(keyboard.up(key))
  }
  // A text is sent key by key, and none goes out before the last one was answered.
  const type = keyboard.type.bind(keyboard)
  keyboard.type = async (text, ...how) => void (await answered(type(text, ...how), most + 100 * text.length))
}

// comesTo brings the pointer to something, as often as it is asked to, and gives each try more time than the last: half a
// second first, then twice as long, 4 seconds at most. Playwright waits until a thing has stood still for two pictures of
// the screen. Where few are drawn (macOS CI) that takes over a second, and no number of tries of half a second gets there.
export function comesTo(target, how = {}) {
  let patience = 250
  return () => target.hover({ ...how, timeout: (patience = Math.min(2 * patience, 4000)) }).catch(() => {})
}

// pressOn presses something once the pointer is on it: its own page says so. It is also the way to press what closes
// the page it stands in (steadyHands).
//
// An extension's page is a page of its own to the browser, which goes by what is on the screen to find whose a
// press is. What has only just been drawn, or moved, is not there yet: a press on a menu 40 ms after it opened
// over an extension's page went to that page, the app never heard of it, and the menu stayed open. So it is the
// other way round: a press in an extension's page that had only just opened over the app went to the app, and so did
// one that came right after the page was scrolled by its whole length on a slow computer (macOS CI). times is 2 for a
// double press, and meanwhile is done while the button of the mouse is down.
//
// On a busy computer the browser still gives the app a press now and then that was the page's: the pointer was on a row,
// and of the press only the way up came. So the page also says whether it heard the press, and one it never heard is
// made again, as a person would. That is told, for the log. So is a press of which the page heard only the way down: what
// was pressed had moved from under the pointer by then, and nothing came of it.
//
// A notice of the app that lies over it is put away first, as a person does: it stays for as long as the pointer is on it. One
// that has the target in it stays: it still moves when it has just come, and the pointer is then beside the target for a moment.
// The pointer on one holds them all, but not one that was on its way out by then. Those above it drop into its place, and the
// way up of a press in that moment came to the page beneath: so it is pressed once none goes any more.
export async function pressOn(page, target, times = 1, meanwhile = null, button = 'left') {
  for (let again = 0; again < 3; again++) {
    await isOver(page, target)
    const ears = await target.evaluateHandle((el) => {
      const heard = { presses: 0, ends: 0 }
      el.ownerDocument.addEventListener('pointerdown', () => heard.presses++, { capture: true })
      el.ownerDocument.addEventListener('pointerup', () => heard.ends++, { capture: true })
      return heard
    }, null, { timeout: 500 }).catch(() => null)
    for (let clickCount = 1; clickCount <= times; clickCount++) {
      await page.mouse.down({ clickCount, button })
      await meanwhile?.()
      await page.mouse.up({ clickCount, button })
    }
    // A page that went away with the press heard it. One that is busy hears it a moment later, and so does one whose press the
    // browser gave to the app, which hands it on (workbench/stray-press.ts): made again at once, a press that leads elsewhere
    // was looked for on the page that it had led to.
    const all = { presses: times, ends: times }
    let heard = all
    await until(async () => {
      if (ears) heard = await Promise.race([ears.evaluate((so) => so).catch(() => all), new Promise((done) => setTimeout(done, 1000, all))])
      return heard.presses && heard.ends
    }, 5)
    if (heard.presses && !heard.ends && !meanwhile) console.log(`  note: the way up of a press on ${target} came to something else`)
    if (heard.presses) return
    console.log(`  note: the browser lost a press on ${target}: pressed again`)
  }
}

async function isOver(page, target, how) {
  const come = comesTo(target, how)
  const on = await until(async () => {
    await come()
    const is = await target
      .evaluate(
        (el) => {
          const notice = el.closest('[data-slot=toast]')
          const drops = !!notice && [...el.ownerDocument.querySelectorAll('[data-slot=toast][data-ending-style]')].some((one) => one !== notice)
          return el.matches(':hover') && !drops ? 'on' : notice ? 'in a notice' : ''
        },
        null,
        { timeout: 500 },
      )
      .catch(() => '')
    if (is === 'on') return true
    if (!is) await page.locator('[data-slot=toast]:hover [data-slot=toast-close]').click({ timeout: 500 }).catch(() => {})
    return false
  }, 16)
  if (!on) throw new Error(`the pointer never came to ${target}: ${await inTheWay(target)}`)
}

// inTheWay says for the log what keeps the pointer from something: what lies where it is, and what the page takes the pointer
// to be on; or that there is nothing of the kind, or more than one.
function inTheWay(target) {
  const look = (el) => {
    const said = (one) => (one ? `<${one.localName} class="${one.className}"> ${one.textContent.trim().slice(0, 60)}` : 'nothing')
    const { x, y, width, height } = el.getBoundingClientRect()
    const there = el.ownerDocument.elementFromPoint(x + width / 2, y + height / 2)
    const lies = el.contains(there) ? `it lies free${el.disabled ? ', and is off' : ''}` : `${said(there)} is there`
    return `at ${Math.round(x)}, ${Math.round(y)} ${lies}, and the pointer is on ${said([...el.ownerDocument.querySelectorAll(':hover')].at(-1))}`
  }
  return target.evaluate(look, null, { timeout: 500 }).catch((error) => error.message.split('\n')[0])
}

// wordsUnder gives the words in a row that a key lies over which only shows as the pointer comes: whoever reads the row has
// the pointer on it.
export async function wordsUnder(row, key) {
  await row.hover({ position: { x: 14, y: 12 } })
  return row.evaluate((el, over) => {
    const { left, right, top, bottom } = over.getBoundingClientRect()
    if (getComputedStyle(over).opacity !== '1') return 'nothing, as it does not show'
    const under = []
    const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let text = texts.nextNode(); text; text = texts.nextNode()) {
      const home = text.parentElement
      if (over.contains(text) || !home.checkVisibility({ visibilityProperty: true })) continue
      const cut = home.getBoundingClientRect()
      const words = document.createRange()
      words.selectNodeContents(text)
      for (const box of words.getClientRects()) {
        const wide = Math.min(box.right, cut.right, right) - Math.max(box.left, cut.left, left)
        const high = Math.min(box.bottom, bottom) - Math.max(box.top, top)
        if (wide > 1 && high > 3) under.push(text.data.trim())
      }
    }
    return under.join(', ')
  }, await key.elementHandle())
}

// answers says whether something looks another once the pointer is on it, as all that can be pressed does.
export async function answers(page, target) {
  await page.mouse.move(1, 1)
  const atRest = await target.screenshot()
  await isOver(page, target)
  const over = await target.screenshot()
  await page.mouse.move(1, 1)
  return !atRest.equals(over)
}

// tipOver rests the pointer on something, in the app or in an extension's page, and gives what its tip says and what is wrong
// with it. A browser shows a title in a tip of its own: it must find none meanwhile, and the thing has its title back afterwards.
export async function tipOver(page, target) {
  const thing = await target.elementHandle({ timeout: 5_000 })
  const title = await thing.getAttribute('title')
  const look = () =>
    thing.evaluate((el) => {
      const tips = [...el.ownerDocument.querySelectorAll('[data-slot=tooltip-content][data-open], .fd-tip:popover-open')]
      return { says: tips.map((tip) => [...tip.children].map((part) => part.textContent).join(' ')).join(' and '), left: el.closest('[title]:not([title=""])')?.title, title: el.getAttribute('title') }
    })
  // What the pointer was over before may have a tip too, which comes late on a busy machine: that one goes first.
  await page.mouse.move(0, 0, { steps: 8 })
  await until(async () => !(await look()).says)
  await isOver(page, thing)
  const over = await until(async () => {
    const now = await look()
    return now.says && now
  })
  await page.mouse.move(0, 0, { steps: 8 }) // a driven browser does not tell a frame of a pointer that jumps out of it
  const after = await until(async () => {
    const now = await look()
    return !now.says && now.title === title
  })
  const wrong = [over?.left && `the browser would say "${over.left}" too`, !after && 'it stays, or its title does not come back'].filter(Boolean).join('; ')
  return { says: over?.says ?? 'nothing', wrong }
}

// pasteOn presses Paste in the app's menu over an extension's page. The app takes it from a pointer that went some way
// over the menu, so that no page has it under the second press of a double click. Just after the menu opened the browser
// gives what the pointer does to the page below (Windows CI): it goes its way once the menu has it.
export async function pasteOn(page, item) {
  await isOver(page, item, { position: { x: 4, y: 4 } })
  await item.hover({ position: { x: 16, y: 8 } })
  await pressOn(page, item)
}

// onScreen waits until Chrome has an extension's page that has just opened on the screen: with the pointer in its
// corner, the page says so. Until then what is pressed in it goes to the app (pressOn). What is no page is let be.
export async function onScreen(element) {
  const frame = await (await element.elementHandle?.())?.contentFrame()
  if (!frame) return
  const come = comesTo(element, { position: { x: 8, y: 8 } })
  await until(async () => {
    await come()
    return frame.evaluate(() => document.documentElement.matches(':hover')).catch(() => true)
  }, 16)
}

// astray presses something in an extension's page as Chrome does it for a moment while another one comes or goes: the
// press goes to the app, all of it or, split, its way down alone, and the way up comes to the page.
export async function astray(page, element, selector, split) {
  await onScreen(element)
  const frame = await (await element.elementHandle()).contentFrame()
  const at = await frame.evaluate((selector) => {
    const target = document.querySelector(selector)
    target.scrollIntoView({ block: 'center' })
    const { x, y, width, height } = target.getBoundingClientRect()
    return [(x + width / 2) / innerWidth, (y + height / 2) / innerHeight]
  }, selector)
  await element.evaluate((frame, { at, types }) => {
    const { x, y, width, height } = frame.getBoundingClientRect()
    const place = { clientX: x + at[0] * width, clientY: y + at[1] * height }
    for (const type of types) frame.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1, ...place }))
  }, { at, types: split ? ['mousedown'] : ['mousedown', 'mouseup', 'click'] })
  if (!split) return
  const { x, y, width, height } = await element.boundingBox()
  await page.mouse.move(x + at[0] * width, y + at[1] * height)
  await page.mouse.up()
}

// drawn waits until an extension's page has drawn what was just done to it: most draw on the next frame.
export const drawn = (frame) => frame.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))))

// moving is what comes in, fades or slides on a page right now, by name. What moves for as long as it shows, such as the
// lamp of a run at work, does not count, nor does what only follows a scroll, such as the fade of the bar of areas.
const moving = () => [
  ...[...document.querySelectorAll('[data-starting-style], [data-ending-style]')].map((one) => one.dataset.slot ?? one.tagName),
  ...document
    .getAnimations()
    .filter((one) => one.playState === 'running' && one.timeline instanceof DocumentTimeline && one.effect?.getComputedTiming().iterations !== Infinity)
    .map((one) => one.animationName ?? one.transitionProperty ?? one.id),
]

// still waits until nothing on a page moves any more: axe takes a text that is half there for too faint a text, and on a
// slow computer a fade of 100 ms lasts longer than any pause. After 8 seconds it goes on, and says what still moved: one
// thing that never stands still makes a pass of ten minutes last an hour.
export async function still(page) {
  const names = () => page.evaluate(moving).catch(() => ['the page']) // it is just being loaded
  for (const end = Date.now() + 8000; ; await new Promise((done) => setTimeout(done, 50))) {
    const now = await names()
    if (!now.length) return
    if (Date.now() > end) return console.log(`  note: after 8 seconds this still moves: ${[...new Set(now)].join(', ')}`)
  }
}

// pace measures how fast an extension's page draws while work goes on in it: the median time between two drawings, which
// may be 50 ms at most. It answers {words}, and {wrong} where that is not kept or nothing was drawn.
//
// macOS runners draw with no GPU on a shared machine and measured 33 to 67 ms on the same code (Windows: 16.7 each time),
// so they get 100 ms.
export async function pace(frame, work) {
  await frame.evaluate(() => {
    const times = (window.frameTimes = [])
    let last = performance.now()
    const tick = (now) => {
      times.push(now - last)
      last = now
      if (window.frameTimes === times && times.length < 600) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await work()
  const times = await frame.evaluate(() => {
    const measured = window.frameTimes.slice(1)
    window.frameTimes = null
    return measured.sort((a, b) => a - b)
  })
  const [median, slow] = [0.5, 0.95].map((share) => times[Math.floor(times.length * share)] ?? 999)
  const budget = process.platform === 'darwin' ? 100 : 50
  const words = `${median.toFixed(1)} ms a drawing at the median, 95% under ${slow.toFixed(1)} ms (headless, no GPU)`
  return median > budget ? { words, wrong: `${words}, and ${budget} ms are the most` } : { words }
}

// tabThrough goes out of an extension's page with the Tab key, at its last control and at its first, and back in
// each time, and from a text within the page only one control back. It answers what in the app came after the page and
// before it, or what went wrong. What is on the page is drawn first: a control that a key before this was about to take
// away would take the focus with it.
export async function tabThrough(page, element) {
  const frame = await element.contentFrame()
  const settle = () => page.waitForTimeout(150)
  const inside = () => element.evaluate((el) => el.ownerDocument.activeElement === el)
  const outside = () =>
    page.evaluate(() => {
      const at = document.activeElement
      return at?.getAttribute('aria-label') || at?.textContent?.trim().slice(0, 40) || at?.tagName
    })
  // Whether the focus is on the page's first or last control, or on a text within it, which gets it before that when it
  // is given. What is asked for and is not there is null.
  const on = (end, give) =>
    frame.evaluate(
      ([end, give]) => {
        const all = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [contenteditable]:not([contenteditable=false]), [tabindex]')]
        const stops = all.filter((el) => (el.tabIndex >= 0 || el.isContentEditable) && !el.disabled && !el.closest('[inert], [hidden]') && el.getClientRects().length > 0)
        const one = end === 'text' ? stops.slice(1, -1).find((el) => el.isContentEditable) : stops.at(end === 'first' ? 0 : -1)
        if (!one) return null
        if (give) one.focus()
        return document.hasFocus() && document.activeElement === one
      },
      [end, give],
    )
  const met = {}
  await element.focus()
  await drawn(frame)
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
  if (await on('text', true)) {
    await page.keyboard.press('Shift+Tab')
    await settle()
    if (!(await inside()) || (await on('text'))) return { wrong: `Shift+Tab in a text went to "${await outside()}", not one control back` }
  }
  return { after: met.last, before: met.first }
}

// oneStepBehind is how many parts of a page still have the value from before right after one is set. With less motion
// there must be none: a rule that shortens every transition gives one to each part that had none, and what sets
// something and measures it at once then measures the step before.
export const oneStepBehind = (page, parts = 'body *') =>
  page.evaluate(
    (parts) =>
      [...document.querySelectorAll(parts)].filter((part) => {
        const before = part.style.paddingTop
        part.style.paddingTop = '13px'
        const now = getComputedStyle(part).paddingTop
        part.style.paddingTop = before
        return now !== '13px'
      }).length,
    parts,
  )

// uneven names what stands side by side in one bar and differs a little in height: keys, fields, pickers and banks of
// choices. They all read their height from the theme, and a pixel or two between them looks like a mistake. A bar is what
// holds both and is no higher than two lines of keys.
export const uneven = (page) =>
  page.evaluate(() => {
    const whole = '[data-slot=toggle-group], [data-slot=tabs-list]'
    const field = 'input:not([type=checkbox], [type=radio], [type=range], [type=hidden], [type=color]), textarea, select'
    const seen = (e) => {
      const { borderTopWidth, borderTopColor, backgroundColor, boxShadow } = getComputedStyle(e)
      return (parseFloat(borderTopWidth) > 0 && borderTopColor !== 'rgba(0, 0, 0, 0)') || backgroundColor !== 'rgba(0, 0, 0, 0)' || boxShadow !== 'none'
    }
    const named = (e) => (e.getAttribute('aria-label') || e.placeholder || e.textContent || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 40)
    const all = [...document.querySelectorAll(`${field}, [data-slot=button], [data-slot=toggle], ${whole}`)]
      .filter((e) => !e.parentElement.closest(`${whole}, [role=grid], [role=tree]`) && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && seen(e))
      .map((e) => ({ e, at: e.getBoundingClientRect() }))
    const bar = (a, b) => {
      let both = a.parentElement
      while (both && !both.contains(b)) both = both.parentElement
      return !!both && both.getBoundingClientRect().height <= 90
    }
    return all.flatMap((a, i) =>
      all.slice(i + 1).flatMap((b) => {
        const beside = Math.min(a.at.bottom, b.at.bottom) - Math.max(a.at.top, b.at.top) > Math.min(a.at.height, b.at.height) * 0.6
        const off = Math.abs(a.at.height - b.at.height)
        return beside && off > 0.4 && off < 9 && !a.e.contains(b.e) && bar(a.e, b.e) ? [`"${named(a.e)}" is ${a.at.height.toFixed(1)} px high beside "${named(b.e)}" with ${b.at.height.toFixed(1)}`] : []
      }),
    )
  })
