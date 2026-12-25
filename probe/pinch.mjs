// pinch.mjs facts | pinch X Y TIMES: asks the window's own web view, by its own port for this
import { createRequire } from 'node:module'
import { join } from 'node:path'
const { chromium } = createRequire(join(import.meta.dirname, '../dash/web/package.json'))('playwright-core')
const [what, ...more] = process.argv.slice(2)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333', { timeout: 20000 })
const page = browser.contexts()[0].pages().find((one) => one.url().startsWith('http://127.0.0.1'))
const facts = async () => {
  const all = []
  for (const frame of page.frames()) {
    const one = await frame.evaluate(() => {
      if (!window.__heard) {
        window.__heard = []
        for (const type of ['wheel', 'pointerdown', 'pointercancel', 'touchstart', 'scroll'])
          window.addEventListener(type, (event) => {
            const one = [type, event.ctrlKey, event.deltaY && Math.round(event.deltaY * 10) / 10, event.pointerType]
            window.__heard.push(one)
            setTimeout(() => one.push(event.defaultPrevented ? 'taken' : 'free'), 0)
          }, { capture: true, passive: true })
      }
      const heard = window.__heard.splice(0)
      const kinds = {}
      for (const [type, ...how] of heard) kinds[type] = [(kinds[type]?.[0] ?? 0) + 1, ...how]
      return { heard: kinds, webview: !!window.chrome?.webview, touch: navigator.maxTouchPoints, action: document.documentElement.style.touchAction, scale: visualViewport.scale, wide: innerWidth, zoom: document.querySelector('button.zoom, [aria-label^=Zoom]')?.textContent?.trim() }
    }).catch((error) => String(error).slice(0, 80))
    all.push([frame === page.mainFrame() ? 'page' : (frame.url().match(/ext\/([\w-]+)|\/([\w-]+)\/[\w.-]*$/)?.slice(1).find(Boolean) ?? 'frame'), one])
  }
  return JSON.stringify(all)
}
if (what === 'pinch') {
  const [x, y, scaleFactor] = more.map(Number)
  const size = await page.evaluate(() => [innerWidth, innerHeight])
  const cdp = await page.context().newCDPSession(page)
  await facts()
  await cdp.send('Input.synthesizePinchGesture', { x: x * size[0], y: y * size[1], scaleFactor, relativeSpeed: 800, gestureSourceType: 'mouse' })
  await new Promise((done) => setTimeout(done, 700))
}
console.log(await facts())
process.exit(0)
