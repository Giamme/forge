// What the app puts at the head of a page of the project that a frame shows (live.go). The page tells the one
// around it which page it is. A link out of the project is told and not followed: the frame's rules would stop
// it as well, and leave the browser's error in its place. A form leads where it says, as a link does. All that
// the page is told in return is to show where its links are, and what its root wears: the dark, or a mode of a design's
// tokens, which a script of the product sets there.
;(() => {
  document.currentScript.remove()
  delete window.RTCPeerConnection // as in watch.js
  delete window.webkitRTCPeerConnection
  const base = /^.*?\/~project-\w+\//.exec(location.href)[0]
  const tell = (forge, more) => parent.postMessage({ forge, ...more }, '*')

  // The frame has that as its name, [{name, value}], so that the page wears it from its first picture on.
  let worn = []
  const wear = (words) => {
    const root = document.documentElement
    const isWord = ({ name, value }) => (name === 'class' ? /^\S+$/.test(value) : /^data-[\w-]+$/.test(name)) && typeof value === 'string'
    for (const { name, value, was } of worn) {
      if (name === 'class') root.classList.remove(value)
      else if (was === null) root.removeAttribute(name)
      else root.setAttribute(name, was)
    }
    worn = words.filter(isWord).map((word) => ({ ...word, was: root.getAttribute(word.name) }))
    for (const { name, value } of worn) {
      if (name === 'class') root.classList.add(value)
      else root.setAttribute(name, value)
    }
  }
  try {
    if (name.startsWith('wears ')) wear(JSON.parse(name.slice(6)))
  } catch {
    // The name is one of the page's own.
  }

  addEventListener('DOMContentLoaded', () => {
    const path = decodeURIComponent(location.href.slice(base.length).split(/[?#]/)[0])
    tell('page', { path, title: document.title })
  })

  const go = (to) => {
    let url
    try {
      url = new URL(to, document.baseURI)
    } catch {
      return
    }
    if (!url.href.startsWith(base)) tell('away', { href: url.href })
    else if (url.pathname === location.pathname && url.hash) location.hash = url.hash
    else location.assign(url)
  }

  // last looks at an event that no listener of the page took: it is the last in line, whatever the page added.
  const last = (type, look) => {
    const late = (event) => event.defaultPrevented || look(event)
    addEventListener(type, () => (removeEventListener(type, late), addEventListener(type, late)), true)
  }

  const link = 'a[*|href], area[href]'
  const answers = 'button, input, select, textarea, label, summary, audio, video, [onclick], [role], [tabindex], [contenteditable]'
  last('click', (event) => {
    const under = event.composedPath().filter((one) => one instanceof Element)
    const it = under.find((one) => one.matches(link))
    if (!it) return under.some((one) => one.matches(answers)) || tell('press')
    const to = it.getAttribute('href') ?? it.getAttribute('xlink:href')
    const frame = it.getAttribute('target')
    // Left to the browser: a place on this page, a script, and what opens in a frame of the page's own.
    if (/^\s*(#|javascript:)/i.test(to) || (frame && document.querySelector(`iframe[name="${CSS.escape(frame)}"]`))) return
    event.preventDefault()
    go(to)
  })

  const send = (form, by) => {
    const to = by?.getAttribute('formaction') ?? form.getAttribute('action')
    if (to) go(to)
  }
  last('submit', (event) => {
    const { target: form, submitter: by } = event
    if (/^dialog$/i.test(by?.getAttribute('formmethod') ?? form.getAttribute('method'))) return
    event.preventDefault()
    send(form, by)
  })
  HTMLFormElement.prototype.submit = function () {
    send(this)
  }

  last('keydown', ({ key }) => {
    if (key === 'Escape' && !document.querySelector('dialog[open], :popover-open')) tell('escape')
  })

  // In the app's own window a right click brings the web view's menu (Back, Reload) no more than on the page around (watch.js):
  // only a field has it, and words that are marked. Without one WebKit takes it on a label for a press on what it names.
  if (window.webkit?.messageHandlers?.external || window.chrome?.webview) {
    const marked = ({ clientX: x, clientY: y }) => {
      const words = getSelection()
      return !words.isCollapsed && [...words.getRangeAt(0).getClientRects()].some((line) => x >= line.left && x <= line.right && y >= line.top && y <= line.bottom)
    }
    last('contextmenu', (event) => event.composedPath()[0].matches?.(':read-write') || marked(event) || event.preventDefault())
    last('auxclick', (event) => event.button === 2 && event.preventDefault())
  }

  const boxes = (el) => (getComputedStyle(el).display === 'contents' ? [...el.children].flatMap(boxes) : [el])
  addEventListener('message', ({ source, data }) => {
    if (source === parent && data?.forge === 'wear' && Array.isArray(data.words)) wear(data.words)
    if (source !== parent || data?.forge !== 'links') return
    const sends = 'form[action] :is(button:not([type]), [type="submit"])'
    for (const el of [...document.querySelectorAll(`:is(${link}):not([href="#"]), ${sends}`)].flatMap(boxes)) {
      el.animate({ outline: ['2px solid rgb(37 99 235)', '2px solid rgb(37 99 235 / 0)'], outlineOffset: ['2px', '2px'] }, { duration: 1000, easing: 'ease-in' })
    }
  })
})()
