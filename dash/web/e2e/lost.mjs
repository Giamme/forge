// Part of the extensions' pass (e2e/extensions.mjs): what gets lost on its way although the app runs. A browser drops
// what it asks for while the computer's network changes (a laptop wakes, a VPN comes up). A panel's code, its
// stylesheets and forge's answers, an extension's page, a script of it and one that this imports: each comes a moment
// later, and a file that is not there is named.
export async function lostOnTheWay(page, { address, title, ready, step, fail }) {
  const names = new Set()
  let next = 0
  const lost = []
  await page.route(/\/(assets|api|ext)\//, (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop()
    if (route.request().method() !== 'GET' || !(next > 0 ? next-- : names.delete(name))) return route.continue()
    lost.push(name)
    return route.abort('connectionreset')
  })
  const go = (hash) => page.evaluate((to) => void (window.location.hash = to), hash)
  const stopped = () => page.locator('[data-slot=panel-error]').allInnerTexts()

  next = 6
  await go('#/projects/all')
  const rows = await page.locator('main [data-row]').first().waitFor({ timeout: 20_000 }).then(() => true, () => false)
  const said = await stopped()
  if (!rows || said.length || lost.length !== 6) fail(`Projects without the first six files it asks for: rows ${rows}, ${JSON.stringify(said)}, lost ${lost.join(' ')}`)
  else step('Projects shows although the first six files it asked for got lost')

  lost.length = 0
  for (const name of ['index.html', 'main.js', 'forge-kit.js']) names.add(name)
  await go(address)
  const frame = await (await page.waitForSelector(`iframe[title="${title}"]`, { state: 'attached' })).contentFrame()
  const runs = await frame.waitForFunction(ready, null, { timeout: 30_000, polling: 100 }).then(() => true, () => false)
  const seen = await page.waitForSelector(`iframe[title="${title}"][data-dressed]`, { timeout: 5_000 }).then(() => true, () => false)
  if (!runs || !seen || names.size) fail(`an extension's page that got lost, then its script, then the kit: runs ${runs}, seen ${seen}, ${JSON.stringify(await stopped())}, lost ${lost.join(' ')}`)
  else step('an extension’s page shows although it got lost, then its script, then the kit that this imports')
  await page.unroute(/\/(assets|api|ext)\//)
}
