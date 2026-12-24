// Throwaway: what the webview of the app's own window can do, and whether what a page measures is where it stands.
;(() => {
  const who = location.pathname.includes('/ext/') ? 'frame' : 'page'
  const post = (text) => {
    try {
      window.webkit.messageHandlers.external.postMessage(`probe:${who} ${text}`)
    } catch {}
  }
  const four = (r) => [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(',')
  const named = (el) => (el?.tagName ? `${el.tagName.toLowerCase()}${el.id && `#${el.id}`}[${el.getAttribute('aria-label') ?? el.textContent.trim().slice(0, 24)}]` : String(el))
  addEventListener('error', (event) => post(`error: ${event.message}`))
  const css = ['selector(:popover-open)', 'selector(::highlight(a))', 'scrollbar-color: red blue', 'scrollbar-width: thin', 'anchor-name: --a', 'field-sizing: content', 'text-wrap-style: pretty', 'color: light-dark(red, blue)', 'interpolate-size: allow-keywords', 'transition-behavior: allow-discrete', 'corner-shape: squircle', 'user-select: none']
  const facts = () => {
    post(`${innerWidth}x${innerHeight} at ${devicePixelRatio}; popover=${'popover' in HTMLElement.prototype} highlight=${typeof Highlight} trusted=${typeof trustedTypes} closewatcher=${typeof CloseWatcher} notification=${typeof Notification} unload=${'onunload' in window}`)
    post(`css: ${css.map((one) => `${one}=${CSS.supports(one) || CSS.supports(`(${one})`)}`).join('; ')}`)
    const box = document.createElement('div')
    box.style.cssText = 'position:fixed;left:0;top:0;zoom:0.9;visibility:hidden'
    box.innerHTML = '<div style="position:absolute;left:1000px;top:100px;width:100px;height:50px">words</div>'
    document.body.append(box)
    const range = document.createRange()
    range.selectNodeContents(box.firstChild)
    post(`a box at 1000,100,100,50 in zoom 0.9: rect ${four(box.firstChild.getBoundingClientRect())}, client rect ${four(box.firstChild.getClientRects()[0])}, its words ${four(range.getBoundingClientRect())}, offsetWidth ${box.firstChild.offsetWidth}`)
    box.remove()
  }
  const astray = () => {
    const keys = [...document.querySelectorAll('button, a, input')].filter((el) => el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? true)
    const off = []
    let seen = 0
    for (const el of keys) {
      const r = el.getBoundingClientRect()
      const [x, y] = [r.x + r.width / 2, r.y + r.height / 2]
      if (!r.width || x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue
      seen++
      const at = document.elementFromPoint(x, y)
      if (!at || !(el.contains(at) || at.contains(el))) off.push(`${named(el)} ${four(r)} has ${named(at)}`)
    }
    post(`${seen} keys, not where they say: ${off.length}${off.slice(0, 6).map((one) => `\n    ${one}`).join('')}`)
  }
  addEventListener('pointerdown', (event) => {
    const el = event.target.closest('button, a, input, [role]') ?? event.target
    post(`press at ${event.clientX},${event.clientY} (screen ${event.screenX},${event.screenY}) on ${named(el)}, whose rect is ${four(el.getBoundingClientRect())}`)
    setTimeout(() => {
      for (const one of document.querySelectorAll('[role=menu], [role=dialog], dialog[open], [popover]')) {
        const r = one.getBoundingClientRect()
        if (r.width) post(`  after it: ${one.tagName.toLowerCase()} ${one.getAttribute('role') ?? ''} ${one.className.toString().slice(0, 40)} ${four(r)} shown=${getComputedStyle(one).display !== 'none'}`)
      }
    }, 900)
  }, true)
  const show = HTMLElement.prototype.showPopover
  if (show) {
    HTMLElement.prototype.showPopover = function (...args) {
      post(`showPopover on ${named(this)}`)
      return show.apply(this, args)
    }
  }
  setTimeout(() => (facts(), astray()), 4500)
})()
