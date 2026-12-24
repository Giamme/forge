// The part of the end-to-end pass on the desk and its keys: terminals and tiles by the keyboard and by dragging, what
// the palette opens, a locked page, the drawer and an empty workspace. After each step it asks what has the keys, since
// what one types next goes there.

// desk does its part in page, whose app has a run (its key).
export async function desk(page, { step, fail, go, drawn, run }) {
  const keys = page.keyboard
  const has = (selector) => page.waitForFunction((s) => !!document.activeElement?.closest(s), selector, { timeout: 10_000 }).then(() => true, () => false)
  const holds = async (selector, what) => {
    if (await has(selector)) return
    const at = await page.evaluate(() => `${document.activeElement?.tagName.toLowerCase()} “${(document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '').trim().slice(0, 40)}”`)
    fail(`${what}: the keys are on ${at}, not in ${selector}`)
  }
  // find types words in the palette and runs the command it marks, which has to be title.
  const find = async (words, title) => {
    await keys.press('Alt+Shift+KeyK')
    const palette = page.getByRole('dialog', { name: 'Search or run a command' })
    await palette.waitFor()
    await keys.type(words)
    await page.waitForFunction((t) => document.querySelector('[role=option][data-highlighted]')?.textContent.trim().startsWith(t), title, { timeout: 10_000 })
    await keys.press('Enter')
    await palette.waitFor({ state: 'hidden' })
  }
  // tiles are the groups of the page that show, from the left and from the top.
  const tiles = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.dv-groupview')]
        .filter((group) => group.getBoundingClientRect().width > 0 && group.querySelector('.dv-tab'))
        .map((group) => {
          const [box, tab] = [group, group.querySelector('.dv-tab')].map((element) => element.getBoundingClientRect())
          return { id: group.querySelector('.dv-tab').dataset.tabPanelId, x: box.x, y: box.y, width: box.width, height: box.height, tab: [tab.x + tab.width / 2, tab.y + tab.height / 2] }
        })
        .sort((a, b) => a.x - b.x || a.y - b.y),
    )
  const told = (all) => all.map(({ id, x, y, width, height }) => `${id.slice(-4)} at ${[x, y, width, height].map(Math.round)}`).join('; ')
  const alike = (some, others) => some.length === others.length && some.every((a, i) => a.id === others[i].id && ['x', 'y', 'width', 'height'].every((side) => Math.abs(a[side] - others[i][side]) <= 2))
  // stand waits until the tiles are as they are told to.
  const stand = async (want, what) => {
    let now = []
    for (let i = 0; i < 40; i++) {
      now = await tiles()
      if (alike(now, want)) return
      await page.waitForTimeout(100)
    }
    fail(`${what}: the tiles are ${told(now)}, not ${told(want)}`)
  }
  const drag = async ([x, y], [toX, toY]) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 6, y + 8, { steps: 3 })
    await page.mouse.move(toX, toY, { steps: 15 })
    await drawn()
    await page.mouse.move(toX - 1, toY - 1)
    await page.mouse.up()
    await drawn()
  }

  step('tiles by the keyboard and by dragging: a view from the palette, three terminals, each move undone')
  await go('#/terminals')
  await find('new view of', 'New view of terminals')
  await holds('[role=alertdialog] input', 'a name that a command of the palette asks for')
  await keys.type('E2E tiles')
  await keys.press('Enter')
  await page.waitForFunction(() => window.location.hash.startsWith('#/terminals/e2e-tiles'), null, { timeout: 10_000 })
  for (let n = 1; n <= 3; n++) {
    // Held down a moment too long, the key opens one all the same. What is typed at once waits for it.
    await keys.down('Alt')
    await keys.down('Shift')
    for (let i = 0; i < n; i++) await keys.down('KeyT')
    for (const key of ['KeyT', 'Shift', 'Alt']) await keys.up(key)
    await keys.type(`echo tile ${n}`)
    await page.waitForFunction((want) => [...document.querySelectorAll('.dv-tab')].filter((tab) => tab.getBoundingClientRect().width > 0).length === want, n, { timeout: 20_000 })
    await holds('.xterm', `terminal ${n}, opened by its key`)
    const typed = (words) => document.activeElement?.closest('.xterm')?.querySelector('.xterm-rows')?.textContent.includes(words)
    await page.waitForFunction(typed, `echo tile ${n}`, { timeout: 10_000 }).catch(() => fail(`what was typed as terminal ${n} opened is not in it`))
  }
  // One beside two: the first goes under the last, then along the page's lower edge, which is there at any interface size.
  const before = await tiles()
  if (before.length !== 3) fail(`a key held down opened more than one terminal: ${told(before)}`)
  const [first, middle, last] = before
  await drag(first.tab, [last.x + last.width / 2, last.y + last.height - 10])
  await holds('.xterm', 'a tile dragged by its tab')
  const under = await tiles()
  if (under.at(-1)?.id !== first.id) fail(`dragged under the last tile, ${first.id.slice(-4)} is not there: ${told(under)}`)
  await keys.press('Alt+Shift+KeyZ')
  await stand(before, 'the move undone')
  await keys.press('Alt+Shift+KeyY')
  await stand(under, 'the move done again')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await stand(before, 'the move undone from its notice')
  await drag(middle.tab, [first.x + first.width / 2, first.y + first.height - 2])
  const along = (await tiles()).find(({ id }) => id === middle.id)
  if (!along || along.width < first.width + middle.width - 2) fail(`dropped on the page's lower edge, a tile is ${Math.round(along?.width)} wide, where the page has ${Math.round(first.width + middle.width)}`)
  await keys.press('Alt+Shift+KeyZ')
  await stand(before, 'the drop on the page’s edge undone')

  step('the text of a terminal made bigger by its key, and as big after a reload')
  const size = () => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.xterm-rows')).fontSize))
  await page.locator('.xterm').first().click()
  const usual = await size()
  const saved = page.waitForResponse((answer) => answer.request().method() === 'PUT' && answer.url().endsWith('/app/prefs/terminal.font-size'), { timeout: 15_000 }).then(() => true, () => false)
  await keys.press('ControlOrMeta+Equal')
  await page.waitForFunction((was) => parseFloat(getComputedStyle(document.querySelector('.xterm-rows')).fontSize) > was, usual, { timeout: 10_000 }).catch(() => fail(`the terminal's text stayed at ${usual} px`))
  if (!(await saved)) fail('the size of the terminal’s text was never saved')
  await page.reload()
  await page.locator('.xterm-rows').first().waitFor()
  await drawn() // until then the browser gives a page no key
  if (!((await size()) > usual)) fail(`after a reload the terminal's text is ${await size()} px, as before it was made bigger than ${usual}`)
  await holds('.xterm', 'a page of terminals that was loaded again')
  await keys.press('ControlOrMeta+Digit0')
  await page.waitForFunction((was) => parseFloat(getComputedStyle(document.querySelector('.xterm-rows')).fontSize) === was, usual, { timeout: 10_000 }).catch(() => fail(`the terminal's text is not back at ${usual} px`))

  step('a locked page says why a key does nothing, and unlocks')
  const here = await tiles()
  await find('lock this page', 'Lock this page')
  await keys.press('Alt+Shift+KeyD')
  const locked = page.getByRole('dialog', { name: 'This page is locked' })
  await locked.waitFor({ timeout: 10_000 }).catch(() => fail('a split on a locked page says nothing'))
  await stand(here, 'a split on a locked page')
  await locked.getByRole('button', { name: 'Unlock' }).click()
  await keys.press('Alt+Shift+KeyW') // closes the tile in use, now that it may
  await page.waitForFunction(() => [...document.querySelectorAll('.dv-tab')].filter((tab) => tab.getBoundingClientRect().width > 0).length === 2, null, { timeout: 10_000 }).catch(() => fail('the page is still locked'))

  step('the drawer, opened by its key and closed from the palette: the keys come back')
  await go(`#/runs/${run}/tasks`)
  const drawer = page.getByRole('button', { name: 'Show the drawer', exact: true })
  if ((await drawer.getAttribute('aria-pressed')) === 'true') await drawer.click()
  const tab = '[data-slot=page-tabs] [aria-current=page]'
  await page.locator(tab).focus()
  await keys.press('Alt+Shift+KeyJ')
  await holds('.dv-edge-group, [data-dock=bottom], .dv-groupview', 'the drawer')
  if (await page.evaluate((s) => !!document.activeElement?.closest(s), tab)) fail('the drawer opened by its key has no keys')
  await find('show or hide the drawer', 'Show or hide the drawer')
  await holds(tab, 'the drawer closed from the palette')

  step('an empty workspace, and its own key for the first panel')
  await find('new workspace', 'New workspace')
  await holds('[role=alertdialog] input', 'the name of a new workspace')
  await keys.type('E2E blank')
  await keys.press('Enter')
  await page.waitForFunction(() => /^#\/workspaces\/u-/.test(window.location.hash), null, { timeout: 10_000 })
  await page.locator('[data-slot=empty]').getByRole('button', { name: 'Add panel' }).click()
  await keys.type('worktrees')
  await keys.press('Enter')
  await page.locator('.dv-tab', { hasText: 'Worktrees' }).waitFor({ timeout: 10_000 }).catch(() => fail('the empty workspace took no panel'))
}
