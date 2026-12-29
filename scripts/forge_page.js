// What forge asks of a page that it has open (scripts/forge_browser.py). It runs in a world of its own beside the page's
// scripts, and its value is an object with four functions:
//
//   clear()      takes away what a development server lays over the page for whoever works on it
//   check()      tries every control that a person can see, without pressing any: elementFromPoint says what a click there
//                would land on. What stands in the way is told once for all the controls it stands in the way of.
//   find(text)   the same for one control, by the words on it: where to press it
//   scroll(to)   one window further down (null), or to a position. The position before, null where nothing moved
(() => {
  const ROLES = ['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio',
    'option', 'slider', 'combobox', 'spinbutton', 'textbox']
  const CONTROLS = ['button', 'a[href]', 'input:not([type=hidden])', 'select', 'textarea', 'summary', '[onclick]',
    ...ROLES.map((role) => `[role=${role}]`)].join(',')
  const DIALOG = 'dialog[open],[aria-modal=true],[role=dialog],[role=alertdialog]'
  const LEAST = 4            // pixels: what is smaller is there for a screen reader, not to be clicked
  const SPOTS = [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5], [0.5, 0.2], [0.5, 0.8]]
  const TIME = 5000          // milliseconds for all of a page's controls

  // The parent as the page shows it: through slots, and out of a shadow root to its host.
  const up = (el) => el.assignedSlot || el.parentElement || (el.parentNode instanceof ShadowRoot ? el.parentNode.host : null)
  const around = (el, test) => {
    for (let at = el; at; at = up(at)) if (test(at)) return at
    return null
  }
  const holds = (outer, inner) => Boolean(around(inner, (at) => at === outer))

  const tidy = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()
  const words = (el) => tidy(el?.innerText ?? el?.textContent)
  const tag = (el) => {
    if (!el) return ''
    const classes = [...el.classList].slice(0, 2).join(' ').slice(0, 60)
    return `<${el.localName}${el.id ? ` id="${String(el.id).slice(0, 60)}"` : classes ? ` class="${classes}"` : ''}>`
  }
  const name = (el) => {
    const field = /^(input|textarea|select)$/.test(el.localName)
    const labels = tidy(el.getAttribute('aria-labelledby')).split(' ').filter(Boolean)
      .map((id) => words(el.getRootNode().getElementById?.(id)))
    return [tidy(el.getAttribute('aria-label')), tidy(labels.join(' ')), field ? '' : words(el), words(el.labels?.[0]),
      /^(submit|button|reset)$/.test(el.type) ? tidy(el.value) : '', tidy(el.querySelector('img[alt]')?.alt),
      tidy(el.querySelector('svg title')?.textContent), tidy(el.getAttribute('title')), tidy(el.placeholder)]
      .find(Boolean) || ''
  }

  const controls = (root = document, found = []) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.matches(CONTROLS)) found.push(el)
      if (el.shadowRoot) controls(el.shadowRoot, found)
    }
    return found
  }
  const seen = (el) => !el.checkVisibility || el.checkVisibility({ opacityProperty: true, visibilityProperty: true,
    contentVisibilityAuto: true, checkOpacity: true, checkVisibilityCSS: true })
  const takesNoClicks = (el) => getComputedStyle(el).pointerEvents === 'none'
  const disabled = (el) => {
    if (el.matches(':disabled') || around(el, (at) => at.inert || at.getAttribute('aria-disabled') === 'true')) return true
    // Bootstrap's way to disable a link: its own style turns clicks off, and it looks like it.
    return takesNoClicks(el) && !(up(el) && takesNoClicks(up(el))) &&
      (Number(getComputedStyle(el).opacity) < 1 || /disabled|loading|busy/i.test(el.getAttribute('class') || ''))
  }

  // Where the window shows an element, the largest part first: a link over two lines has two parts.
  const width = () => Math.min(innerWidth, document.documentElement.clientWidth || innerWidth)
  const cut = (box, by) => ({ left: Math.max(box.left, by.left), top: Math.max(box.top, by.top),
    right: Math.min(box.right, by.right), bottom: Math.min(box.bottom, by.bottom) })
  const size = (box) => (box.right - box.left) * (box.bottom - box.top)
  const parts = (el) => {
    let boxes = [...el.getClientRects()]
    around(el, (at) => {
      const style = getComputedStyle(at)
      const page = at === document.documentElement || at === document.body
      if (at !== el && !page && (style.overflowX !== 'visible' || style.overflowY !== 'visible')) {
        const by = at.getBoundingClientRect()
        boxes = boxes.map((box) => cut(box, by))
      }
      return style.position === 'fixed'
    })
    return boxes.map((box) => cut(box, { left: 0, top: 0, right: width(), bottom: innerHeight }))
      .filter((box) => box.right - box.left >= LEAST && box.bottom - box.top >= LEAST)
      .sort((a, b) => size(b) - size(a)).slice(0, 4)
  }

  const landing = (x, y) => {
    let hit = document.elementFromPoint(x, y)
    while (hit?.shadowRoot) {
      const inner = hit.shadowRoot.elementFromPoint(x, y)
      if (!inner || inner === hit) break
      hit = inner
    }
    return hit
  }
  const reaches = (el, hit) => Boolean(around(hit, (at) => at === el || (at.localName === 'label' && at.control === el) ||
    (at.matches(CONTROLS) && holds(at, el))))         // the last: one that this one is a part of

  // { at: [x, y] } where a click reaches it, { lands, off, over } where none does, null when the window does not show it.
  // `off`: the element that turns clicks off around it. `over`: what a click lands on lies on top, and is not around it.
  const attempt = (el) => {
    let first = null
    for (const box of parts(el)) {
      for (const [x, y] of SPOTS) {
        const spot = [box.left + (box.right - box.left) * x, box.top + (box.bottom - box.top) * y]
        const hit = landing(...spot)
        if (reaches(el, hit)) return { at: spot }
        first ??= { hit }
      }
    }
    if (!first) return null
    let cover = first.hit
    const over = Boolean(cover) && !holds(cover, el)
    while (over && up(cover) && !holds(up(cover), el)) cover = up(cover)
    // A dialog covers the page on purpose, as long as a person can see it.
    const dialog = over && (cover.matches(DIALOG) ? cover : cover.querySelector(DIALOG))
    if (dialog && seen(dialog)) return null
    let off = takesNoClicks(el) ? el : null
    while (off && up(off) && takesNoClicks(up(off))) off = up(off)
    return { lands: tag(cover), off: off === el ? 'itself' : tag(off), over }
  }
  // The same, after bringing it into the window where it is not, or lies under something at its edge.
  const reach = (el, stay = false) => {
    const now = attempt(el)
    if (now?.at) return now
    const places = []
    around(up(el), (at) => { places.push([at, at.scrollLeft, at.scrollTop]) })
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
    const then = attempt(el)
    for (const [at, left, top] of stay ? [] : places) {
      if (at.scrollLeft !== left || at.scrollTop !== top) at.scrollTo({ left, top, behavior: 'instant' })
    }
    return then || now
  }

  const find = (text) => {
    const wanted = tidy(text).toLowerCase()
    const all = controls().filter(seen).map((el) => [name(el).toLowerCase(), el])
    let found = all.filter(([called]) => called === wanted)
    if (!found.length) found = all.filter(([called]) => called.includes(wanted))
    if (!found.length) {     // what the page listens to by itself: the innermost thing with these words
      found = [...document.querySelectorAll('body *')].filter((el) => words(el).toLowerCase() === wanted && seen(el))
        .slice(-1).map((el) => [wanted, el])
    }
    let first = null
    for (const [, el] of found) {
      const result = disabled(el) ? { disabled: true } : reach(el, true)
      if (result?.at) return { ...result, name: name(el) }
      if (result && (!first || first.disabled)) first = { ...result, name: name(el) }
    }
    return first
  }

  // How far the page goes past the window's right edge, and the first element that does.
  const sideways = () => {
    const root = document.documentElement, edge = root.clientWidth + 2
    const cuts = (el) => /hidden|clip/.test(getComputedStyle(el).overflowX)
    if (root.scrollWidth <= edge || cuts(root) || (document.body && cuts(document.body))) return null
    const past = [...document.querySelectorAll('body *')].find((el) => {
      const box = el.getBoundingClientRect()
      return box.width > 0 && box.right + scrollX > edge && seen(el) &&
        !around(up(el), (at) => at !== document.body && at !== root && getComputedStyle(at).overflowX !== 'visible')
    })
    return { page: root.scrollWidth, by: tag(past) }
  }

  const check = () => {
    const until = performance.now() + TIME
    const groups = new Map(), blocked = new Set()
    let tried = 0
    for (const el of controls()) {
      if (performance.now() > until) break
      if (!seen(el) || disabled(el)) continue
      const result = reach(el)
      if (!result) continue
      tried += 1
      if (result.at) continue
      const part = around(up(el), (at) => blocked.has(at))      // of one that is told already
      blocked.add(el)
      if (part) continue
      const key = JSON.stringify(result)
      const group = groups.get(key) || { ...result, names: [], count: 0 }
      groups.set(key, group)
      group.count += 1
      if (group.names.length < 3) group.names.push([name(el), tag(el)])
    }
    const body = document.body
    const empty = !body || (!words(body) && !body.querySelector('canvas,img,svg,video,iframe,input,button'))
    return { tried, blocked: [...groups.values()], sideways: sideways(), laid: document.documentElement.clientWidth, empty }
  }

  // The badges of Next.js, Astro, Nuxt, Vue and TanStack: no visitor has them, and one can lie over a button. An error that they
  // show over the whole window stays.
  const tool = (el) => /^(nextjs-portal|astro-dev-toolbar|devframes-|nuxt-devtools|vercel-live-feedback)/.test(el.localName) ||
    /devtools-container|tsqd-parent/.test(`${el.id} ${el.getAttribute('class') || ''}`)
  const clear = () => {
    const window = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
    const large = (el) => {
      const box = cut(el.getBoundingClientRect(), window)
      return box.right > box.left && box.bottom > box.top && size(box) > size(window) / 4 && !takesNoClicks(el) && seen(el)
    }
    for (const el of [...document.querySelectorAll('*')].filter(tool)) {
      if (![el, ...(el.shadowRoot || el).querySelectorAll('*')].some(large)) el.style.setProperty('display', 'none', 'important')
    }
  }

  // What a person scrolls: the page, or the part of it that fills most of the window.
  const scroller = () => {
    const goesOn = (el, height) => el.scrollHeight > height * 1.15
    const page = document.scrollingElement || document.documentElement
    if (goesOn(page, innerHeight)) return page
    return [...document.querySelectorAll('body *')]
      .filter((el) => el.clientHeight > innerHeight / 2 && el.clientWidth > innerWidth / 2 && goesOn(el, el.clientHeight) &&
        /auto|scroll/.test(getComputedStyle(el).overflowY) && seen(el))[0] || null
  }
  const scroll = (to) => {
    const el = scroller()
    if (!el) return null
    const was = el.scrollTop
    el.scrollTo({ top: to ?? was + el.clientHeight * 0.9, behavior: 'instant' })
    return el.scrollTop === was ? null : was
  }

  return { clear, check, find, scroll }
})()
