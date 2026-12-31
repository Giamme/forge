// What the app puts at the head of a page of the project that a frame shows (live.go). The page tells the one
// around it which page it is. A link out of the project is told and not followed: the frame's rules would stop
// it as well, and leave the browser's error in its place. A form leads where it says, as a link does. In return
// the page is told to show where its links are, how far it is scrolled, what its root wears (the dark, or a mode of
// a design's tokens, which a script of the product sets there), and to leave a link that says how it goes
// (data-motion and the like) to the one around it, which has the next page come in that way.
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

  let moves = null // once the page around sees to links itself: {all}, whether to every one or to those that say how they go
  const asks = '[data-motion], [data-motion-opens], [data-motion-back], [data-motion-scroll]'

  // alike are the elements that another page may have as well: by their name, or by their component and words.
  const alike = () => {
    const found = new Map()
    for (const el of document.querySelectorAll('[data-name], [data-component]')) {
      const name = el.getAttribute('data-name') || `${el.getAttribute('data-component')} ${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 80)}`
      const { width, height, top, bottom } = el.getBoundingClientRect()
      if (!found.has(name) && width && height && bottom > 0 && top < innerHeight) found.set(name, el)
    }
    return found
  }
  const boxOf = (el) => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return { x, y, width, height }
  }

  // how is what a link says of the way it goes. The browser works out its time and easing: they may be tokens.
  const how = (by) => {
    const said = (name) => by?.getAttribute(`data-motion${name}`)
    const probe = document.documentElement.appendChild(document.createElement('i'))
    probe.style.transition = `all ${said('-time') || '0s'} ${said('-ease') || 'ease'}`
    const { transitionDuration, transitionTimingFunction } = getComputedStyle(probe)
    probe.remove()
    const way = said('')
    return {
      way,
      time: said('-time') ? parseFloat(transitionDuration) * 1000 : null,
      ease: said('-ease') ? transitionTimingFunction : null,
      opens: said('-opens'),
      scroll: said('-scroll') === 'keep' ? { x: scrollX, y: scrollY } : null,
      from: { x: scrollX, y: scrollY },
      box: by && boxOf(by),
      boxes: way === 'alike' ? [...alike()].map(([name, el]) => ({ name, ...boxOf(el) })) : [],
    }
  }

  // from has what was on the page before move from where it was, and the rest fade in.
  const from = ({ boxes, time: duration, ease: easing }) => {
    const now = alike()
    const moved = []
    for (const was of boxes) {
      const el = now.get(was.name)
      if (!el || moved.some((one) => one.contains(el) || el.contains(one))) continue
      const is = boxOf(el)
      const [x, y] = [was.x + was.width / 2 - is.x - is.width / 2, was.y + was.height / 2 - is.y - is.height / 2]
      const [wide, high] = [was.width / is.width, was.height / is.height]
      // What has another shape there keeps its own.
      const scale = Math.abs(Math.log(wide / high)) < 0.3 ? `${wide} ${high}` : `${Math.min(wide, high)}`
      el.animate([{ translate: `${x}px ${y}px`, scale, zIndex: 1 }, {}], { duration, easing })
      moved.push(el)
    }
    const fade = (el) => {
      if (moved.includes(el)) return
      if (moved.some((one) => el.contains(one))) [...el.children].forEach(fade)
      else el.animate([{ opacity: 0 }, {}], { duration, easing })
    }
    ;[...document.body.children].forEach(fade)
  }

  const go = (to, by = null) => {
    let url
    try {
      url = new URL(to, document.baseURI)
    } catch {
      return
    }
    if (!url.href.startsWith(base)) tell('away', { href: url.href })
    else if (url.pathname === location.pathname && url.hash) location.hash = url.hash
    else if (moves && (moves.all || by?.matches(asks))) tell('go', { path: decodeURIComponent(url.pathname.slice(new URL(base).pathname.length)), ...how(by) })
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
    if (moves && under.some((one) => one.matches('[data-motion-back]'))) {
      event.preventDefault()
      return tell('go', { back: true })
    }
    const it = under.find((one) => one.matches(link))
    if (!it) return under.some((one) => one.matches(answers)) || tell('press')
    const to = it.getAttribute('href') ?? it.getAttribute('xlink:href')
    const frame = it.getAttribute('target')
    // Left to the browser: a place on this page, a script, and what opens in a frame of the page's own.
    if (/^\s*(#|javascript:)/i.test(to) || (frame && document.querySelector(`iframe[name="${CSS.escape(frame)}"]`))) return
    event.preventDefault()
    go(to, it)
  })

  const send = (form, by) => {
    const to = by?.getAttribute('formaction') ?? form.getAttribute('action')
    if (to) go(to, by?.matches(asks) ? by : form)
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
    if (source !== parent) return
    if (data?.forge === 'wear' && Array.isArray(data.words)) wear(data.words)
    if (data?.forge === 'moves') moves = { all: data.all === true }
    if (data?.forge === 'scroll') scrollTo({ left: data.x, top: data.y, behavior: 'instant' })
    if (data?.forge === 'from') from(data)
    if (data?.forge !== 'links') return
    const sends = 'form[action] :is(button:not([type]), [type="submit"])'
    for (const el of [...document.querySelectorAll(`:is(${link}):not([href="#"]), ${sends}`)].flatMap(boxes)) {
      el.animate({ outline: ['2px solid rgb(37 99 235)', '2px solid rgb(37 99 235 / 0)'], outlineOffset: ['2px', '2px'] }, { duration: 1000, easing: 'ease-in' })
    }
  })
})()
