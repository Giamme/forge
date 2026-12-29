// way-in.mjs: the page that the app's link opened keeps the token to itself. Another server of this computer that the same
// browser opens never sees it (#355), a page of the app that is opened by hand beside it goes on, and in a browser that has no
// token such a page says how to open the app, until the link is opened there.
import { createServer } from 'node:http'

export async function wayIn(page, { step, fail, link, axeCheck }) {
  const { origin, searchParams } = new URL(link)
  const token = searchParams.get('token')
  const wrong = []
  if (/[?&](token|enter)=/.test(page.url())) wrong.push('the way in is still in the address of the page')

  const asked = []
  const other = createServer((request, response) => {
    asked.push(`${request.url} ${request.rawHeaders.join(' ')}`)
    response.setHeader('Content-Type', 'text/html')
    response.end('<!doctype html><title>Another server</title><script>fetch("/again")</script>')
  })
  await new Promise((up) => other.listen(0, '127.0.0.1', up))
  const beside = await page.context().newPage()
  await beside.goto(`http://127.0.0.1:${other.address().port}/`, { waitUntil: 'networkidle' })
  if (asked.length < 2) wrong.push(`the other server was asked for ${asked.length} things`)
  if (asked.some((all) => all.includes(token))) wrong.push('another server on 127.0.0.1 got the token of the app from the browser')
  const kept = await beside.evaluate(() => [document.cookie, ...Object.values(localStorage)].join())
  if (kept) wrong.push('a page of another server on 127.0.0.1 reads what the app keeps in the browser')
  await beside.goto(origin)
  await beside.waitForSelector('[data-slot=page-header]')
  await beside.close()
  other.close()
  if (wrong.length) fail(wrong.join('; '))
  else step('another server on 127.0.0.1 never sees the token, and the app opens beside its own page')

  const stranger = await page.context().browser().newContext({ viewport: page.viewportSize() })
  const byHand = await stranger.newPage()
  await byHand.goto(`${origin}/#/runs/all`)
  await byHand.getByRole('heading', { name: 'This page needs Forge’s link' }).waitFor()
  await axeCheck('the page that needs the link', { of: byHand })
  const refused = await byHand.evaluate(async () => (await fetch('/api/runs')).status)
  const opened = await stranger.newPage()
  await opened.goto(link)
  await byHand.waitForSelector('[data-slot=page-header]')
  const at = new URL(byHand.url()).hash
  await stranger.close()
  if (refused !== 401 || at !== '#/runs/all') fail(`a page without the token got ${refused} for the runs, and went on at ${at} once the link was opened`)
  else step('a page without the token says how to open the app, and goes on once the link was opened beside it')
}
