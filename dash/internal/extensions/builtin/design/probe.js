// Throwaway: who shows the two popovers of this page, and what the browser says of them. It only listens for nine seconds, since
// a look at the computed style could mend what is to be seen; then it reports, and tries things out, three seconds apart.
;(() => {
  const post = (text) => {
    try {
      window.webkit.messageHandlers.external.postMessage(`probe:${new Date().toISOString().slice(11, 23)} ${text}`)
    } catch {}
  }
  const named = (el) => (el?.tagName ? `${el.tagName.toLowerCase()}#${el.id}.${el.className}` : String(el))
  for (const name of ['showPopover', 'hidePopover', 'togglePopover']) {
    const was = HTMLElement.prototype[name]
    HTMLElement.prototype[name] = function (...args) {
      post(`${name} on ${named(this)} ${new Error().stack.split('\n').slice(0, 7).join(' < ')}`)
      return was.apply(this, args)
    }
  }
  for (const name of ['beforetoggle', 'toggle']) addEventListener(name, (event) => post(`event ${name} ${named(event.target)} ${event.newState ?? ''}`), true)
  for (const name of ['focus', 'blur', 'error', 'load', 'DOMContentLoaded']) addEventListener(name, (event) => event.target === window || event.target === document ? post(`event ${name} ${event.message ?? ''}`) : undefined, true)
  const facts = (el) => {
    const s = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    return [
      named(el), `attr=${el.getAttribute('popover')}`, `prop=${el.popover}`, `open=${el.matches(':popover-open')}`, `not-open=${el.matches(':not(:popover-open)')}`,
      `display=${s.display}`, `visibility=${s.visibility}`, `opacity=${s.opacity}`, `position=${s.position}`, `translate=${s.translate}`,
      `box=${[r.x, r.y, r.width, r.height].map(Math.round)}`, `moves=${el.getAnimations().map((one) => `${one.transitionProperty ?? one.animationName}:${one.playState}`)}`,
      `outline=${s.outlineColor}`, `rule=${s.columnRuleColor}`, `line=${s.textDecorationColor}`,
    ].join(' ')
  }
  const all = (why) => {
    for (const el of document.querySelectorAll('fd-popover, .probe')) post(`${why}: ${facts(el)}`)
    post(`${why}: at 10,10 stands ${named(document.elementFromPoint(10, 10))}; open ones: ${[...document.querySelectorAll(':popover-open')].map(named)}`)
  }
  const wait = (ms) => new Promise((done) => setTimeout(done, ms))
  const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  const steps = [
    ['the first look', () => {}],
    ['a sheet of rules added', () => {
      const style = document.createElement('style')
      style.textContent = `fd-popover:not(:popover-open) { outline-color: rgb(1, 1, 1) } fd-popover:popover-open { outline-color: rgb(2, 2, 2) }
        [popover]:not(:popover-open) { column-rule-color: rgb(3, 3, 3) } [popover]:popover-open { column-rule-color: rgb(4, 4, 4) }
        [popover] { text-decoration-color: rgb(5, 5, 5) }`
      document.head.append(style)
    }],
    ['new ones made', () => {
      const own = document.createElement('fd-popover')
      own.className = 'note-thread probe'
      document.body.append(own)
      const plain = document.createElement('div')
      plain.className = 'probe plain'
      plain.setAttribute('popover', 'auto')
      plain.textContent = 'plain'
      document.body.append(plain)
    }],
    ['shown and hidden again', async () => {
      const el = document.getElementById('thread')
      el.showPopover()
      await frames()
      all('while shown')
      el.hidePopover()
    }],
  ]
  const run = async () => {
    await wait(9000)
    post(`page ${location.pathname} ${document.readyState} visible=${document.visibilityState} focus=${document.hasFocus()} ${innerWidth}x${innerHeight} at ${devicePixelRatio} ${navigator.userAgent}`)
    for (const [name, act] of steps) {
      try {
        await act()
        all(`${name}, at once`)
        await frames()
        all(`${name}, two frames on`)
      } catch (error) {
        post(`${name}: ${error}`)
      }
      await wait(3000)
    }
    post('over')
  }
  post('begins')
  run()
})()
