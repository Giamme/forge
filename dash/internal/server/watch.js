// What the app puts at the head of each page of an extension (watch.go). The app's page cannot see into the frame:
// neither that its page did not come, nor that a script or a stylesheet of it did not. So the page tells it.
;(() => {
  document.currentScript.remove()
  // A call to another browser reaches any address, and the page's policy cannot say otherwise in each browser (ext.go).
  delete window.RTCPeerConnection
  delete window.webkitRTCPeerConnection
  // The frame comes with the app's theme as its name (web/src/workbench/frame-bridge.ts). The page wears it from its first
  // picture on: its hello has it too, but is read only once all of its scripts ran. Then the name is the page's own again.
  try {
    const { mode, palette, tokens } = JSON.parse(name)
    if ((mode === 'dark' || mode === 'light') && tokens) {
      const { dataset, style } = document.documentElement
      for (const [token, value] of Object.entries(tokens)) style.setProperty(`--fd-${token}`, value)
      Object.assign(dataset, { theme: mode, palette })
      name = ''
    }
  } catch {
    // It has no name, or one of its own.
  }
  // In the app's own window the page is a part of a program, and does as the app's own pages do: web/src/lib/own-mouse.ts
  // says why. What can be pressed has no hand over it (the kit's sheet). A right click brings the web view's menu (Back,
  // Reload) only where it has words to cut, copy or paste. A marking begins on words, not on the ground, and never on a key.
  if (window.webkit?.messageHandlers?.external || window.chrome?.webview) {
    document.documentElement.dataset.desktop = ''
    let marked = null
    let marks = true
    const lies = (words, x, y, beside = 0) =>
      [...words.getClientRects()].some((line) => x >= line.left - beside && x <= line.right + beside && y >= line.top - beside && y <= line.bottom + beside)
    const markedNow = () => {
      const selection = getSelection()
      return selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0).cloneRange() : null
    }
    const mayMark = (target, { shiftKey, clientX, clientY }) => {
      if (shiftKey || !(target instanceof Element) || target.matches('input, textarea, :read-write')) return true
      if (target.closest('a, button, label, summary, [role="option"], [role="treeitem"], .fd-row')) return false
      if (target.closest('fd-markdown') || /pre|break/.test(getComputedStyle(target).whiteSpace)) return true
      const words = document.caretRangeFromPoint(clientX, clientY)
      if (!(words?.startContainer instanceof Text)) return false
      words.selectNodeContents(words.startContainer)
      return lies(words, clientX, clientY, 6)
    }
    const hasWords = (target, { clientX, clientY }) => {
      if (!(target instanceof Element)) return false
      if (target.matches(':read-write')) return true
      if (target instanceof HTMLTextAreaElement) return target.selectionStart !== target.selectionEnd
      const words = /auto|text/.test(getComputedStyle(target).cursor) ? markedNow() : marked
      return !!words && lies(words, clientX, clientY)
    }
    const unmark = () => {
      const now = markedNow()
      if (!now || (marked && !now.compareBoundaryPoints(Range.START_TO_START, marked) && !now.compareBoundaryPoints(Range.END_TO_END, marked))) return
      getSelection().removeAllRanges()
      if (marked) getSelection().addRange(marked)
    }
    const press = (event) => {
      marked = markedNow()
      marks = mayMark(event.composedPath()[0], event)
    }
    addEventListener('mousedown', press, true)
    addEventListener('mousemove', ({ buttons }) => (marks ||= !(buttons & 1)), true)
    addEventListener('mouseup', () => (marks = true), true)
    addEventListener('selectstart', (event) => {
      if (marks) return
      event.preventDefault()
      if (markedNow()) getSelection().removeAllRanges()
    })
    addEventListener('contextmenu', (event) => {
      if (!event.defaultPrevented && !hasWords(event.composedPath()[0], event)) event.preventDefault()
      if (event.defaultPrevented) unmark()
    })
    // Where no menu came, WebKit takes the right click on a label for a press on what it names.
    addEventListener('auxclick', (event) => event.button === 2 && event.preventDefault())
  }
  const tell = (forge, more) => parent.postMessage({ forge, ...more }, '*')
  // A script is lost with any script it imports. The browser may say which one the app does not have.
  const refused = () => performance.getEntriesByType('resource').find((one) => one.responseStatus >= 400 && /\.m?js$/.test(one.name))?.name
  const lost = ({ target }) => {
    if (target instanceof HTMLScriptElement && target.src) tell('lost', { file: refused() ?? target.src })
    if (target instanceof HTMLLinkElement && target.relList.contains('stylesheet')) tell('lost', { file: target.href, sheet: true })
  }
  addEventListener('error', lost, true)
  addEventListener('load', () => removeEventListener('error', lost, true))
  // The app asks now and then whether the page is still there (web/src/workbench/pulse.ts). That is no message for the page.
  addEventListener('message', (event) => {
    if (event.data?.forge !== 'there?') return
    event.stopImmediatePropagation()
    tell('there')
  })
  tell('here')
})()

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
  // An older WebKit says where a thing is in the thing's own pixels. Before the app mends that, the trial has to know it.
  const inOwn = () => {
    const probe = document.createElement('div')
    probe.style.cssText = 'position: absolute; width: 100px; height: 1px; visibility: hidden; zoom: 0.5'
    document.body.append(probe)
    const { width } = probe.getBoundingClientRect()
    probe.remove()
    return width > 75
  }
  const real = (el, r) => {
    if (!inOwn()) return r
    let zoom = 1
    for (let at = el; at; at = at.parentElement) zoom *= Number(getComputedStyle(at).zoom) || 1
    return new DOMRect(r.left * zoom, r.top * zoom, r.width * zoom, r.height * zoom)
  }
  // where NAME: SELECTOR: the first of these that is to be seen, by the first line of its words
  const where = (asked) => Object.fromEntries(Object.entries(asked).map(([name, selector]) => {
    const [these, said] = selector.split('@') // SELECTOR@WORDS: the one that has these words
    for (const el of document.querySelectorAll(these)) {
      if (said && !(el.innerText || el.value || el.placeholder || '').includes(said)) continue
      const words = document.createRange()
      words.selectNodeContents(el)
      const rect = real(el, el.matches('input, textarea, button, [role=menu], [role=dialog]') ? el.getBoundingClientRect() : [...words.getClientRects()].find((r) => r.width > 8) || el.getBoundingClientRect())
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
    desktop: document.documentElement.dataset.desktop ?? null, own: inOwn(), ground: getComputedStyle(document.documentElement).cursor,
  })
  const frame = () => [...document.querySelectorAll('iframe')].find((f) => {
    const { left, top, width, height } = real(f, f.getBoundingClientRect())
    return width > 100 && document.elementFromPoint(left + 40, top + height / 2) === f
  })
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
      if (ask.write) {
        const [selector, words] = ask.write
        const field = document.querySelector(selector)
        if (field) {
          field.focus()
          document.execCommand('insertText', false, words)
        }
      }
      if (ask.unmark) getSelection().removeAllRanges()
      await new Promise((done) => setTimeout(done, ask.wait || 60))
      const f = frame()
      if (ask.frame) f && f.contentWindow.postMessage({ probeAsk: ask }, '*')
      for (let n = 0; n < (ask.frame ? 60 : 2) && !(ask.frame && frameSaid && frameSaid.id === ask.id); n++) await new Promise((done) => setTimeout(done, 50))
      const box = f && real(f, f.getBoundingClientRect())
      const answer = { id: ask.id, hash: window.location.hash, lines, where: where(ask.frame ? {} : ask.where || {}), ...about(), title: document.title, frame: ask.frame ? frameSaid : null, box: box ? [box.left, box.top, box.width, box.height] : null, focus: document.hasFocus() }
      lines = []
      await fetch('/app/prefs/probe.said', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(answer) })
    }
  }
  const go = () => loop().catch((error) => lines.push('probe: ' + error)).finally(() => setTimeout(go, 120))
  addEventListener('DOMContentLoaded', go)
})()
