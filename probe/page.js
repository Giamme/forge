
// ---- a throwaway probe: does what the trial asks, and tells what the page heard (in the app's page and in an extension's)
;(() => {
  const inFrame = window !== window.top
  let lines = []
  let pointer = null
  let frameSaid = null
  const tell = (line) => (inFrame ? parent.postMessage({ probe: { line } }, '*') : lines.push(line))
  const short = (el) => {
    if (!el || el.nodeType !== 1) return String(el && el.nodeName)
    const role = el.getAttribute('data-slot') || el.getAttribute('role') || el.getAttribute('type') || ''
    return `<${el.tagName.toLowerCase()}${role ? ' ' + role : ''}>`
  }
  const marked = () => String(getSelection() || '').replace(/\s+/g, ' ').trim()
  const cut = (text) => (text.length > 44 ? text.slice(0, 44) + '...' : text)
  for (const type of ['mousedown', 'selectstart', 'contextmenu', 'mouseup', 'click', 'auxclick', 'dragstart']) {
    addEventListener(type, (e) => {
      const at = short(e.composedPath()[0])
      setTimeout(() => tell(`${inFrame ? 'frame: ' : ''}${type}${e.button ? ' ' + e.button : ''} on ${at}${e.defaultPrevented ? ', refused' : ''}${marked() ? `, marked "${cut(marked())}"` : ''}`))
    }, true)
  }
  addEventListener('mousemove', (e) => {
    pointer = { x: e.clientX, y: e.clientY }
    if (inFrame) parent.postMessage({ probe: { pointer } }, '*')
  }, true)
  // where NAME: SELECTOR: the first of these that is to be seen, by the first line of its words
  const where = (asked) => Object.fromEntries(Object.entries(asked).map(([name, selector]) => {
    const [these, said] = selector.split('@') // SELECTOR@WORDS: the one that has these words
    for (const el of document.querySelectorAll(these)) {
      if (said && !(el.innerText || el.value || el.placeholder || '').includes(said)) continue
      const words = document.createRange()
      words.selectNodeContents(el)
      const rect = el.matches('input, textarea, button') ? el.getBoundingClientRect() : [...words.getClientRects()].find((r) => r.width > 8) || el.getBoundingClientRect()
      const x = rect.left + Math.min(rect.width / 2, 30), y = rect.top + rect.height / 2
      if (rect.width < 4 || rect.height < 4 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue
      const hit = document.elementFromPoint(x, y)
      if (!hit || !(el.contains(hit) || hit.contains(el))) continue
      const line = getComputedStyle(hit)
      return [name, { x, y, w: rect.width, h: rect.height, text: cut((el.innerText || el.value || el.placeholder || '').replace(/\s+/g, ' ')), cursor: line.cursor, what: short(el) }]
    }
    return [name, null]
  }))
  const about = () => ({
    marked: marked(), pointer, wide: innerWidth, high: innerHeight,
    webview: !!(window.chrome && window.chrome.webview), webkit: !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.external),
    desktop: document.documentElement.dataset.desktop ?? null, ground: getComputedStyle(document.documentElement).cursor,
  })
  const frame = () => [...document.querySelectorAll('iframe')].find((f) => f.getBoundingClientRect().width > 100 && document.elementFromPoint(f.getBoundingClientRect().left + 40, f.getBoundingClientRect().top + f.getBoundingClientRect().height / 2) === f)
  if (inFrame) {
    addEventListener('message', (e) => {
      const ask = e.data && e.data.probeAsk
      if (!ask) return
      if (ask.unmark) getSelection().removeAllRanges()
      parent.postMessage({ probe: { said: { id: ask.id, where: where(ask.where || {}), ...about() } } }, '*')
    })
    return
  }
  addEventListener('message', (e) => {
    const said = e.data && e.data.probe
    if (!said) return
    if (said.line) lines.push(said.line)
    if (said.pointer && frameSaid) frameSaid.pointer = said.pointer
    if (said.said) frameSaid = said.said
  })
  let last = null
  const loop = async () => {
    const prefs = await (await fetch('/app/prefs')).json()
    const ask = prefs['probe.ask']
    if (ask && ask.id !== last) {
      const first = last === null && ask.stale
      last = ask.id
      if (first) return
      if (ask.hash) window.location.hash = ask.hash
      if (ask.unmark) getSelection().removeAllRanges()
      await new Promise((done) => setTimeout(done, ask.wait || 60))
      const f = frame()
      if (ask.frame) f && f.contentWindow.postMessage({ probeAsk: ask }, '*')
      for (let n = 0; n < (ask.frame ? 60 : 2) && !(ask.frame && frameSaid && frameSaid.id === ask.id); n++) await new Promise((done) => setTimeout(done, 50))
      const box = f && f.getBoundingClientRect()
      const answer = { id: ask.id, hash: window.location.hash, lines, where: where(ask.frame ? {} : ask.where || {}), ...about(), title: document.title, frame: ask.frame ? frameSaid : null, box: box ? [box.left, box.top, box.width, box.height] : null, focus: document.hasFocus() }
      lines = []
      await fetch('/app/prefs/probe.said', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(answer) })
    }
  }
  const go = () => loop().catch((error) => lines.push('probe: ' + error)).finally(() => setTimeout(go, 120))
  addEventListener('DOMContentLoaded', go)
})()
