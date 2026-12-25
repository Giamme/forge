// What the app puts at the head of each page of an extension (watch.go). The app's page cannot see into the frame:
// neither that its page did not come, nor that a script or a stylesheet of it did not. So the page tells it.
;(() => {
  // The comment before this script holds its word. Both take themselves out of the page before any script of the page runs,
  // and where no script may run, neither a rule of a stylesheet nor a font can tell what stands in a comment.
  let before = document.currentScript
  while (!before.previousSibling) before = before.parentNode
  before = before.previousSibling
  const word = before.data
  before.remove()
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
  // Chrome says of what a page tells whether somebody just pressed something in it, and lets no page take the keys by itself.
  // Firefox and WebKit do neither: there the app hears it from here (web/src/lib/frame-heads.ts), and the word shows that it
  // is not the page that says so. A page may put its own in place of anything of the browser's, so this takes what it needs
  // before any script of the page runs, and is the first to hear.
  if (word && navigator.userActivation && parent === top && !('userActivation' in MessageEvent.prototype)) {
    const { apply } = Reflect
    const reads = (type, name) => {
      const { get } = Object.getOwnPropertyDescriptor(type.prototype, name)
      return (of) => apply(get, of, [])
    }
    const targetOf = reads(Event, 'target')
    const prevented = reads(Event, 'defaultPrevented')
    const dataOf = reads(MessageEvent, 'data')
    const keyOf = reads(KeyboardEvent, 'key')
    const codeOf = reads(KeyboardEvent, 'code')
    const tagOf = reads(Element, 'tagName')
    const focused = reads(Document, 'activeElement')
    const isActive = reads(UserActivation, 'isActive')
    const { hasFocus } = Document.prototype
    const [app, page, activation, soon] = [parent, document, navigator.userActivation, setTimeout]
    const say = (what) => app.postMessage({ forge: 'head', word, what }, '*')
    const hear = (type, what) => addEventListener(type, (event) => event.isTrusted && what(event), true)
    hear('pointerdown', () => say('press'))
    // A click that neither a pointer nor a key makes is that of a screen reader, whose own keys hold these four.
    let key = false
    let tab = null // the last key, a Tab that led nowhere yet
    hear('click', () => key || say('press'))
    hear('keydown', (event) => {
      const name = keyOf(event)
      if (name !== 'Alt' && name !== 'Control' && name !== 'Meta' && name !== 'Shift') key = true
      tab = name === 'Tab' || (name === 'Unidentified' && codeOf(event) === 'Tab') ? event : null // WebKit on Linux, with Shift
      say('key')
    })
    hear('keyup', () => soon(() => (key = false)))
    hear('focus', (event) => (targetOf(event) === window ? say('focus') : (tab = null)))
    // The browser goes on from the last control of a page to the next frame by itself.
    hear('blur', (event) => targetOf(event) === window && say(tab && !prevented(tab) ? 'tabbed' : 'blur'))
    // Nothing tells of a press in a page inside this one. But it gets the keys, and for some seconds the browser knows of it.
    const inside = () => {
      const at = focused(page)
      return !!at && tagOf(at) === 'IFRAME' && isActive(activation)
    }
    hear('message', (event) => {
      if (dataOf(event)?.forge !== 'pressed?') return
      say(!apply(hasFocus, page, []) ? 'away' : inside() ? 'active' : 'idle')
      event.stopImmediatePropagation()
    })
  }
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
