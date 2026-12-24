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
  // Each press goes to the app on a channel whose end here no script of the page can reach. On the window the page could say
  // that somebody pressed something in it when nobody did, and Chrome alone tells the app better (web/src/lib/frame-input.ts).
  const presses = new MessageChannel()
  const pressed = presses.port1.postMessage.bind(presses.port1)
  for (const type of ['pointerdown', 'click', 'keydown']) addEventListener(type, (event) => event.isTrusted && pressed(type === 'keydown'), true)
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
  parent.postMessage({ forge: 'here' }, '*', [presses.port2])
})()
