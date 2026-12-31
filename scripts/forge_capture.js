// What `forge screens capture` asks of a page (scripts/forge_capture.py): the page as it stands, as plain HTML and CSS.
// Its value is an object with functions. In the page that is captured, in a world of its own beside the page's scripts:
//
//   facts()            what the page is: its title, its links, whether it asks to sign in, shows an error or nothing
//   roll(), top()      one window further down, so that what loads late does; everything back to its start
//   rest(keep)         movements at their end, and nothing focused unless `keep`
//   face(), dark(), wear(to)   how the page is coloured, in a word; the class or attribute that turns it dark or light
//   gather()           every text, field and picture that may hold personal data, for forge_scrub.py to look at
//   dress(new, base), undress()   put the harmless ones in their place; and the page's own back
//   needs()            what the page itself cannot read: another site's stylesheet, a picture in another file
//   take(given)        the page: its markup, the rules that it uses, its files, and where everything stands
//   hints()            the component and the source file of each element, where a framework's development build tells
//
// In the page's own world: told() answers for hints(), and says the framework; ways() lists the routes of its router.
// In the window where forge works on the copy, which has no scripts:
//
//   finish(work)       takes out the wrappers that do nothing, mends what looks otherwise, and writes HTML and CSS
//   off(live)          what does not stand where it stood in the live page
//   differ(a, b)       the share of the pixels of two pictures that differ
//   stitch(...)        pictures that lie one under the other, as one
//   smaller(...)       a picture again, with fewer pixels
(() => {
  // --- selectors and values ------------------------------------------------------------------------------------------

  // Where the bracket that opens at `at` closes.
  const closes = (text, at) => {
    let depth = 0, quote = ''
    for (let i = at; i < text.length; i++) {
      const c = text[i]
      if (c === '\\') i++
      else if (quote) { if (c === quote) quote = '' }
      else if (c === '"' || c === "'") quote = c
      else if ('([{'.includes(c)) depth++
      else if (')]}'.includes(c) && --depth <= 0) return i + 1
    }
    return text.length
  }
  // The parts of a text between a character that stands outside of brackets and quotes.
  const cut = (text, at) => {
    const out = []
    let from = 0, quote = ''
    for (let i = 0; i < text.length; i++) {
      const c = text[i]
      if (c === '\\') i++
      else if (quote) { if (c === quote) quote = '' }
      else if (c === '"' || c === "'") quote = c
      else if ('([{'.includes(c)) i = closes(text, i) - 1
      else if (c === at) { out.push(text.slice(from, i)); from = i + 1 }
    }
    out.push(text.slice(from))
    return out.map((part) => part.trim()).filter(Boolean)
  }

  // A selector without commas as its compounds: [{join, simples: ['a', '.b', ':is(.c, .d)']}].
  const SIMPLE = /(?:::?|[.#])?(?:\\[0-9a-fA-F]{1,6}\s?|\\[^]|[\w|-]|[^\x00-\x7f])+|\*|&/y
  const parse = (selector) => {
    const text = selector.trim(), out = [{ join: '', simples: [] }]
    for (let i = 0; i < text.length;) {
      const gap = /^[\s>+~]+/.exec(text.slice(i))
      if (gap) {
        i += gap[0].length
        const last = out[out.length - 1], join = gap[0].trim() || ' '
        if (last.simples.length) out.push({ join, simples: [] })
        else last.join = join
        continue
      }
      SIMPLE.lastIndex = i
      let end = text[i] === '[' ? closes(text, i) : SIMPLE.test(text) ? SIMPLE.lastIndex : i + 1
      if (text[i] !== '[' && text[end] === '(') end = closes(text, end)
      out[out.length - 1].simples.push(text.slice(i, end))
      i = end
    }
    return out
  }
  const joined = (compounds) => compounds.map(({ join, simples }, i) =>
    (i ? (join === ' ' ? ' ' : ` ${join} `) : join ? `${join} ` : '') + simples.join('')).join('')

  const ELEMENTS = /^(?:::|:(?:before|after|first-line|first-letter)$)/                    // a pseudo-element, the old way of writing too
  const STATES = /^:(?:hover|focus(?:-visible|-within)?|active|visited|enabled|disabled|checked|default|indeterminate|open|target|popover-open|modal|fullscreen|autofill|-webkit-autofill|user-valid|user-invalid|valid|invalid|in-range|out-of-range|placeholder-shown|picture-in-picture|state\()/
  const HOLDS = /^:(is|where|not|has|matches|-webkit-any|host|host-context|nth-child|nth-last-child)\(([^]*)\)$/
  const inner = (simple) => { const found = HOLDS.exec(simple); return found && { name: found[1], text: found[2] } }

  // The elements that have a part of this kind at all.
  const PARTS = [[/placeholder/, 'input, textarea'], [/file-selector-button/, 'input[type="file"]'], [/-webkit-(date|calendar)/, 'input[type^="date"], input[type="time"], input[type="month"], input[type="week"]'],
    [/-webkit-search/, 'input[type="search"]'], [/spin-button/, 'input[type="number"]'], [/slider|range/, 'input[type="range"]'], [/color-swatch/, 'input[type="color"]'],
    [/details-content/, 'details'], [/progress/, 'progress'], [/meter/, 'meter'], [/^::-(moz|ms)-/, 'x-none']]
  const parted = (test, pseudo) => { const found = PARTS.find(([part]) => part.test(pseudo)); return pseudo && found ? onto(test, `:is(${found[1]})`) : test }
  // A selector without the states that a page is only in for a moment, and without pseudo-elements: what it can ever reach.
  const strip = (selector) => cut(selector, ',').map((one) => joined(parse(one).map(({ join, simples }) => {
    const left = simples.flatMap((simple) => {
      if (ELEMENTS.test(simple) || STATES.test(simple)) return []
      const held = inner(simple)
      if (!held || /^(host|host-context|nth-child|nth-last-child)$/.test(held.name)) return [simple]
      const bare = strip(held.text)
      if (bare === held.text.trim() || cut(bare, ',').join() === cut(held.text, ',').join()) return [simple]
      return /^(is|where|matches|-webkit-any)$/.test(held.name) && !cut(bare, ',').includes('*') ? [`:${held.name}(${bare})`] : []
    })
    return { join, simples: left.length ? left : ['*'] }
  }))).join(', ')

  // How much a selector weighs in the cascade, as one number: ids, then classes, then names.
  const ID = 1e6, CLASS = 1e3
  const weigh = (selector) => Math.max(0, ...cut(selector, ',').map((one) => parse(one).reduce((sum, { simples }) => sum +
    simples.reduce((all, simple) => all + weight(simple), 0), 0)))
  const weight = (simple) => {
    if (simple === '*' || simple === '&') return 0
    if (simple[0] === '#') return ID
    if (simple[0] === '.' || simple[0] === '[') return CLASS
    if (ELEMENTS.test(simple)) return 1
    const held = inner(simple)
    if (held?.name === 'where') return 0
    if (held && /^nth/.test(held.name)) return CLASS + (/\sof\s/.test(held.text) ? weigh(held.text.split(/\sof\s/)[1]) : 0)
    if (held) return (/^host/.test(held.name) ? CLASS : 0) + weigh(held.text)
    return simple[0] === ':' ? CLASS : 1
  }

  // Put something at the end of the last compound, before its pseudo-element.
  const onto = (selector, more) => {
    const compounds = parse(selector), { simples } = compounds[compounds.length - 1]
    const at = simples.findIndex((simple) => ELEMENTS.test(simple))
    simples.splice(at < 0 ? simples.length : at, 0, more)
    return joined(compounds)
  }
  const pseudoOf = (selector) => parse(selector).pop().simples.filter((simple) => ELEMENTS.test(simple)).join('')
  // Every simple selector of a selector through `change`, also those inside :is() and the like.
  const every = (selector, change) => cut(selector, ',').map((one) => joined(parse(one).map(({ join, simples }) => ({
    join, simples: simples.map((simple) => {
      const held = inner(simple)
      return held && !/^nth/.test(held.name) ? change(`:${held.name}(${every(held.text, change)})`) : change(simple)
    }) })))).join(', ')

  // A rule inside another one: with what & stands for in its place.
  const under = (selector, parent) => {
    if (!parent) return selector
    const alone = cut(parent, ',').length === 1, single = alone && parse(parent).length === 1
    return cut(selector, ',').map((one) => {
      let compounds = parse(one)
      const uses = (list) => list.flatMap(({ simples }) => simples).filter((simple) => simple === '&' || (inner(simple) && /(^|[^\\])&/.test(simple))).length
      if (!uses(compounds)) compounds = [{ join: '', simples: ['&'] }, ...compounds.map((part, i) => (i ? part : { ...part, join: part.join || ' ' }))]
      if (alone && uses(compounds) === 1 && compounds[0].simples[0] === '&') {
        compounds[0].simples.shift()
        return parent + joined(compounds)
      }
      if (single) for (const part of compounds) if (part.simples[0] === '&') part.simples[0] = parent
      return every(joined(compounds), (simple) => (simple === '&' ? `:is(${parent})` : simple))
    }).join(', ')
  }

  // What is left of a media query once this window has answered all but its width and its colours: '' where it always
  // holds, null where it never does.
  const STAYS = /width|inline-size|prefers-color-scheme|prefers-contrast/
  const media = (text) => {
    if (!text || /^\s*all\s*$/i.test(text)) return ''
    const out = []
    for (const query of cut(text, ',')) {
      const bare = query.replace(/^only\s+/i, '')
      if (/^not\b/i.test(bare) || /\)\s+or\s+\(/i.test(bare)) {
        if (STAYS.test(bare)) out.push(bare)
        else if (matchMedia(bare).matches) return ''
        continue
      }
      const parts = bare.split(/\s+and\s+/i).filter((part) => !/^(all|screen)$/i.test(part))
      if (parts.some((part) => !STAYS.test(part) && !matchMedia(part).matches)) continue
      const left = parts.filter((part) => STAYS.test(part))
      if (!left.length) return ''
      out.push(left.join(' and '))
    }
    return out.length ? out.join(', ') : null
  }
  // Something that only a pointer can do: it says nothing of the page at rest, and belongs to the design all the same.
  const POINTS = /\(\s*(?:any-)?(?:hover(?:\s*:\s*hover)?|pointer\s*:\s*fine)\s*\)/

  const HEX = (n) => Number(n).toString(16).padStart(2, '0')
  const tidyValue = (value) => value.replace(/\brgb\((\d+), (\d+), (\d+)\)/g, (_, r, g, b) => `#${HEX(r)}${HEX(g)}${HEX(b)}`)
  const NOTED = /\s*\/\*[^]*?\*\//g
  // The declarations of a rule's text: [{name, value, important}].
  const declared = (text) => cut(text.replace(NOTED, ' '), ';').flatMap((one) => {
    const at = one.indexOf(':')
    if (at < 1) return []
    const name = one.slice(0, at).trim(), value = one.slice(at + 1).trim()
    const important = /!\s*important\s*$/i.test(value)
    return [{ name, value: important ? value.replace(/\s*!\s*important\s*$/i, '') : value, important }]
  })
  const URLS = /url\(\s*(?:"((?:[^"\\]|\\[^])*)"|'((?:[^'\\]|\\[^])*)'|((?:[^)\s\\]|\\[^])*))\s*\)/g
  const VARS = /var\(\s*(--[\w-]+)/g
  const names = (text, of) => [...text.matchAll(of)].map((found) => found[1])

  // --- elements ------------------------------------------------------------------------------------------------------

  const CODE = /^(head|script|style|link|meta|noscript|template|base|title|source|track|param)$/
  const BAR = 'forge-bar'
  const DRAWN = /^(img|svg|canvas|video|audio|iframe|embed|object|input|select|textarea|button|progress|meter|hr)$/
  const VOID = /^(area|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/
  const clear = (colour) => /^rgba\(.*, 0\)$|^transparent$/.test(colour)
  const px = (length) => parseFloat(length) || 0
  const blank = (text) => !/[^\s\u200b\ufeff]/.test(text)

  // Whether a box itself can be seen, without what is in it.
  const paints = (cs) => !clear(cs.backgroundColor) || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none' ||
    (cs.backdropFilter && cs.backdropFilter !== 'none') || (px(cs.outlineWidth) > 0 && cs.outlineStyle !== 'none') ||
    ['Top', 'Right', 'Bottom', 'Left'].some((side) => px(cs[`border${side}Width`]) > 0 && cs[`border${side}Style`] !== 'none' && !clear(cs[`border${side}Color`]))
  const said = (el, which) => {
    const cs = getComputedStyle(el, which)
    return !/^(none|normal)$/.test(cs.content) && cs.display !== 'none' ? cs : null
  }
  // Whether anything of an element can be seen, or read by a screen reader.
  const shows = (el) => {
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.opacity === '0' || el.localName === BAR) return false
    if (cs.visibility === 'visible') {
      if (DRAWN.test(el.localName) || paints(cs)) return true
      if ([...el.childNodes].some((kid) => kid.nodeType === 3 && !blank(kid.data))) return true
      if (['::before', '::after'].some((which) => { const own = said(el, which); return own && (paints(own) || !/^""$/.test(own.content)) })) return true
    }
    if (el.localName === 'slot' && el.assignedElements().some(shows)) return true
    return [...(el.shadowRoot || el).children].some(shows)
  }

  // --- what the page is ----------------------------------------------------------------------------------------------

  const tidy = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()
  const visible = (el) => !el.checkVisibility || el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  // Every element below a document or a shadow root, through open shadow roots and the frames of the same site.
  const all = function * (root, frames = false) {
    for (const el of root.querySelectorAll('*')) {
      yield el
      if (el.localName === BAR) continue
      if (el.shadowRoot) yield * all(el.shadowRoot, frames)
      if (frames && el.localName === 'iframe') {
        let inside = null
        try { inside = el.contentDocument } catch { /* another site's */ }
        if (inside?.documentElement) yield * all(inside, frames)
      }
    }
  }
  const routeOf = (href) => {
    try {
      const url = new URL(href, document.baseURI)
      if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) return null
      return url.pathname + url.search + (/^#!?\//.test(url.hash) ? url.hash : '')
    } catch { return null }
  }
  const linksOf = () => {
    const found = new Map()
    for (const el of all(document)) {
      if (el.localName !== 'a' || !el.hasAttribute('href') || el.hasAttribute('download')) continue
      const route = routeOf(el.getAttribute('href'))
      if (route === null || /^\s*#(?!!?\/)/.test(el.getAttribute('href'))) continue
      const text = tidy(el.innerText || el.getAttribute('aria-label') || el.title || el.querySelector('img')?.alt).slice(0, 80)
      if (!found.has(route) || (!found.get(route) && text)) found.set(route, text)
    }
    return [...found].map(([route, text]) => ({ text, route }))
  }
  // The error that a development server lays over the page.
  const trouble = () => {
    const read = (el) => tidy((el?.shadowRoot || el)?.textContent).slice(0, 300)
    const vite = document.querySelector('vite-error-overlay')
    if (vite) return tidy(vite.shadowRoot?.querySelector('.message')?.textContent).slice(0, 300) || 'an error'
    const next = document.querySelector('nextjs-portal')?.shadowRoot?.querySelector('[data-nextjs-dialog] h1, [data-nextjs-dialog-content], #nextjs__container_errors_desc')
    if (next) return read(next)
    const pack = document.querySelector('#webpack-dev-server-client-overlay')
    try { if (pack) return read(pack.contentDocument?.body) || 'an error' } catch { return 'an error' }
    return ''
  }
  // How the page is built, in a few words: two pages of one kind say the same.
  const shapeOf = () => {
    const seen = []
    const walk = (el, depth) => {
      if (depth > 9 || seen.length > 400 || CODE.test(el.localName) || !visible(el)) return
      const line = `${depth}${el.localName}.${(el.getAttribute('class') || '').slice(0, 80)}`
      if (!seen.includes(line)) seen.push(line)
      for (const kid of el.children) walk(kid, depth + 1)
    }
    if (document.body) walk(document.body, 0)
    let hash = 5381
    for (const c of seen.join('\n')) hash = (hash * 33 + c.codePointAt(0)) >>> 0
    return `${seen.length}-${hash}`
  }
  const facts = () => {
    const body = document.body
    const password = [...all(document)].some((el) => el.localName === 'input' && el.type === 'password' && visible(el))
    const words = tidy(body?.innerText)
    const busy = [...document.querySelectorAll('[aria-busy="true"], [data-loading="true"], .animate-pulse, [class*="skeleton" i]')].some((el) => visible(el) && el.getBoundingClientRect().height > 0)
    return { busy, title: tidy(document.title), heading: tidy([...document.querySelectorAll('h1')].find(visible)?.textContent).slice(0, 80),
      route: location.pathname + location.search + location.hash, origin: location.origin, links: linksOf(), password, trouble: trouble(),
      empty: !words && !(body && [...all(body)].some((el) => DRAWN.test(el.localName) && el.localName !== 'button' && visible(el))),
      words: words.slice(0, 200), shape: shapeOf() }
  }

  // What a person scrolls: the page, or the part of it that fills most of the window.
  const scroller = () => {
    const page = document.scrollingElement || document.documentElement
    if (page.scrollHeight > innerHeight + 2) return page
    return [...document.querySelectorAll('body *')].find((el) => el.clientHeight > innerHeight / 2 && el.clientWidth > innerWidth / 3 &&
      el.scrollHeight > el.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(el).overflowY)) || null
  }
  const roll = () => {
    for (const el of all(document)) if (el.localName === 'img' && el.loading === 'lazy') el.loading = 'eager'
    const el = scroller(), was = el?.scrollTop
    el?.scrollTo({ top: was + innerHeight * 0.8, behavior: 'instant' })
    return el && el.scrollTop > was ? el.scrollHeight : 0
  }
  const top = () => {
    for (const el of [document.scrollingElement, ...all(document, true)]) {
      if (el && (el.scrollTop || el.scrollLeft)) el.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    }
    return true
  }
  // Movements that end are at their end, those that go on for ever at their start; what a script has moved stays there.
  const still = () => {
    for (const move of document.getAnimations()) {
      try {
        const ends = Number.isFinite(move.effect?.getComputedTiming().endTime)
        if (!(move.timeline instanceof DocumentTimeline)) continue
        if (!ends) { move.pause(); move.currentTime = 0; continue }
        move.finish()
        if (!(move instanceof CSSAnimation) && !(move instanceof CSSTransition) && /forwards|both/.test(move.effect.getTiming().fill)) {
          move.commitStyles()
          move.cancel()
        }
      } catch { /* one that cannot be moved */ }
    }
  }
  const bars = (display) => { for (const el of document.querySelectorAll(BAR)) el.style.display = display }
  const rest = (keep = false) => {
    bars('none')
    if (!keep) document.activeElement?.blur?.()
    getSelection()?.removeAllRanges()
    top()
    still()
    return true
  }

  const hovered = () => [...all(document)].filter((el) => el.matches(':hover'))
  const says = (words) => tidy(document.body?.innerText).toLowerCase().includes(tidy(words).toLowerCase())
  // The field that has the focus takes a text: what was in it goes, and a list takes the choice of that name.
  const fill = (words) => {
    const el = document.activeElement
    if (el?.localName === 'select') {
      const one = [...el.options].find((option) => tidy(option.label).toLowerCase() === tidy(words).toLowerCase()) || [...el.options].find((option) => option.label.toLowerCase().includes(words.toLowerCase()))
      if (one) { el.value = one.value; for (const kind of ['input', 'change']) el.dispatchEvent(new Event(kind, { bubbles: true })) }
    } else el?.select?.()
    return true
  }
  const blob = async (address) => {
    const data = await (await fetch(address)).blob()
    return new Promise((done) => { const reader = new FileReader(); reader.onload = () => done(reader.result); reader.readAsDataURL(data) })
  }

  // --- light and dark ------------------------------------------------------------------------------------------------

  const sheetsOf = (root) => [...root.styleSheets, ...root.adoptedStyleSheets].filter((sheet) => !sheet.disabled)
  const rulesOf = (sheet) => { try { return sheet.cssRules } catch { return null } }
  const face = () => {
    const out = []
    for (const el of [document.documentElement, document.body, ...document.querySelectorAll('body *')].slice(0, 600)) {
      if (!el) continue
      const cs = getComputedStyle(el)
      out.push(cs.backgroundColor + cs.color)
    }
    return out.join('|')
  }
  // Whether the page stands on a dark ground: at most of a few places all over the window.
  const dark = () => {
    const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
    const light = (colour) => { pen.clearRect(0, 0, 1, 1); pen.fillStyle = colour; pen.fillRect(0, 0, 1, 1); const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data; return a < 128 ? null : (r * 0.3 + g * 0.6 + b * 0.1) / 255 }
    // The page's own ground goes all over the window, whatever its height is.
    const under = light(getComputedStyle(document.documentElement).backgroundColor) ?? light(getComputedStyle(document.body).backgroundColor)
    const bare = under ?? (/dark/.test(getComputedStyle(document.documentElement).colorScheme) && !/light/.test(getComputedStyle(document.documentElement).colorScheme) ? 0 : 1)
    const spots = [0.03, 0.25, 0.5, 0.75, 0.97].flatMap((x) => [0.1, 0.5, 0.9].map((y) => {
      for (const el of document.elementsFromPoint(innerWidth * x, innerHeight * y)) { const found = light(getComputedStyle(el).backgroundColor); if (found !== null) return found }
      return bare
    }))
    return spots.filter((one) => one < 0.42).length > spots.length / 2
  }
  const DARK = /\.(dark|theme-dark|dark-mode|dark-theme|darkmode|night)(?![\w-])|\[(data-[\w-]*(?:theme|mode|scheme|appearance)[\w-]*|theme|color-scheme)\s*[~|^*]?=\s*["']?(dark|night|black)["']?\s*\]/
  // The class or attribute that the page's own rules turn dark by, the one that most of them ask for.
  const switches = () => {
    const count = new Map()
    const walk = (rules) => {
      for (const rule of rules || []) {
        const found = rule.selectorText && DARK.exec(rule.selectorText)
        if (found) {
          const key = found[1] ? `.${found[1]}` : `${found[2]}=${found[3]}`
          const one = count.get(key) || { count: 0, body: 0, name: found[1], attribute: found[2], value: found[3] }
          one.count += 1
          one.body += /\bbody[.[]/.test(rule.selectorText) ? 1 : 0
          count.set(key, one)
        }
        if (rule.cssRules) walk(rule.cssRules)
      }
    }
    for (const sheet of sheetsOf(document)) walk(rulesOf(sheet))
    return [...count.values()].sort((a, b) => b.count - a.count)[0] || null
  }
  let worn = null
  const wear = (scheme) => {
    if (worn) { worn(); worn = null }
    const by = scheme && switches()
    if (!by) return false
    const root = document.documentElement, body = document.body
    const on = [root, body].find((el) => (by.name ? el?.classList.contains(by.name) || el?.classList.contains('light') : el?.hasAttribute(by.attribute))) ||
      (by.body > by.count / 2 ? body : root)
    const [klass, value] = [on.getAttribute('class'), by.attribute && on.getAttribute(by.attribute)]
    if (by.name) {
      on.classList.toggle(by.name, scheme === 'dark')
      if (scheme === 'dark') on.classList.remove('light')
    } else if (scheme === 'dark') on.setAttribute(by.attribute, by.value)
    else if (value === by.value) on.setAttribute(by.attribute, 'light')
    worn = () => {
      const back = (name, was) => (was === null ? on.removeAttribute(name) : on.setAttribute(name, was))
      back('class', klass)
      if (by.attribute) back(by.attribute, value)
    }
    return true
  }

  // --- personal data -------------------------------------------------------------------------------------------------

  let held = [], changed = []
  const ATTRIBUTES = ['title', 'alt', 'aria-label', 'aria-description', 'aria-valuetext', 'content', 'label']
  const PERSON = /avatar|profile|gravatar|pravatar|portrait|headshot|userpic|user-?(?:image|photo|pic)|people|member|author|(?:^|[/_-])faces?(?:[/_-]|\d)/i
  const NEUTRAL = (w, h) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="${w || 40}" height="${h || 40}" preserveAspectRatio="xMidYMid slice"><rect width="40" height="40" fill="#cfd4dc"/><circle cx="20" cy="15.5" r="7" fill="#8d95a3"/><path d="M5 40c0-9.500 6.700-15 15-15s15 5.500 15 15z" fill="#8d95a3"/></svg>`)
  const isPerson = (el, url) => {
    const box = el.getBoundingClientRect(), cs = getComputedStyle(el), cs2 = el.parentElement ? getComputedStyle(el.parentElement) : cs
    if (box.width < 12 || box.width > 260 || Math.abs(box.width - box.height) > box.width * 0.2) return false
    const words = `${el.getAttribute('class') || ''} ${el.parentElement?.getAttribute('class') || ''} ${el.getAttribute('alt') || ''} ${el.getAttribute('aria-label') || ''} ${/^data:/.test(url) ? '' : url}`
    if (PERSON.test(words)) return true
    const round = (style) => px(style.borderTopLeftRadius) >= (style.borderTopLeftRadius.includes('%') ? 45 : box.width * 0.45)
    return box.width <= 160 && (round(cs) || (round(cs2) && cs2.overflow !== 'visible')) && !/\.svg(?:$|\?)|^data:image\/svg|logo|flag|icon/i.test(`${url} ${words}`)
  }
  const labelOf = (el) => tidy([el.labels?.[0]?.innerText, el.getAttribute('aria-label'), el.getAttribute('name'), el.id, el.getAttribute('autocomplete'),
    el.getAttribute('placeholder')].filter(Boolean).join(' | ')).slice(0, 160)
  // The words over a cell of a table, or before a value.
  const headOf = (el) => {
    const cell = el.closest?.('td,[role=gridcell],[role=cell]')
    if (cell) {
      const row = cell.closest('tr,[role=row]'), table = cell.closest('table,[role=table],[role=grid],[role=treegrid]')
      const at = row ? [...row.children].filter((one) => one.matches('td,th,[role=gridcell],[role=cell],[role=rowheader]')).indexOf(cell) : -1
      const heads = table ? [...(table.querySelector('thead tr,tr,[role=row]')?.querySelectorAll('th,[role=columnheader]') || [])] : []
      const own = row?.querySelector('th,[role=rowheader]')
      return tidy(heads[at]?.textContent || (heads.length ? '' : own?.textContent)).slice(0, 60)
    }
    const says = el.closest?.('dd')
    if (says) {
      let term = says.previousElementSibling
      while (term && term.localName !== 'dt') term = term.previousElementSibling
      return tidy(term?.textContent).slice(0, 60)
    }
    return ''
  }
  // The smallest thing around an element that says more than it does: a row, a card, a line of a list.
  const groups = new Map()
  const groupOf = (el, text) => {
    let at = el
    for (let i = 0; i < 6 && at.parentElement && at.parentElement !== document.body; i++) {
      at = at.parentElement
      const words = tidy(at.textContent), row = at.matches('tr,[role=row]')
      if (words.length > (row ? 600 : 200)) return null
      if (words.length > text.length + 2 || row) break
    }
    if (!groups.has(at)) groups.set(at, groups.size + 1)
    return groups.get(at)
  }
  const gather = () => {
    held = []
    groups.clear()
    const items = [], links = new Set()
    const add = (item, put, take) => { held.push({ put, take }); items.push({ ...item, id: held.length - 1 }) }
    const texts = (root) => {
      for (const node of root.childNodes) {
        if (node.nodeType !== 3 || blank(node.data) || CODE.test(root.localName) || root.localName === 'textarea') continue
        const box = root.getBoundingClientRect?.(), cs = root.nodeType === 1 && getComputedStyle(root)
        const round = Boolean(cs) && box.width <= 96 && Math.abs(box.width - box.height) < 3 && node.data.trim().length <= 3 &&
          (px(cs.borderTopLeftRadius) >= box.width * 0.4 || /50%|9999/.test(cs.borderTopLeftRadius) || PERSON.test(root.getAttribute('class') || ''))
        const row = tidy(root.parentElement?.textContent).slice(0, 200)
        add({ kind: 'text', text: node.data, group: root.nodeType === 1 ? groupOf(root, tidy(node.data)) : null, head: root.nodeType === 1 ? headOf(root) : '',
          round, before: tidy(node.previousSibling?.textContent || root.previousElementSibling?.textContent).slice(-40),
          after: tidy(node.nextSibling?.textContent || root.nextElementSibling?.textContent).slice(0, 40), row },
        (to) => { node.data = to }, () => node.data)
      }
    }
    const roots = new Set()
    for (const el of all(document, true)) {
      const root = el.getRootNode()
      if (root instanceof ShadowRoot && !roots.has(root)) { roots.add(root); texts(root) }
      if (CODE.test(el.localName) || el.closest(BAR)) continue
      texts(el)
      if (el.localName === 'a' && el.hasAttribute('href')) links.add(routeOf(el.getAttribute('href')) ?? el.getAttribute('href').trim())
      for (const name of ATTRIBUTES) {
        if (el.getAttribute(name)?.trim()) add({ kind: 'attribute', name, text: el.getAttribute(name), group: groupOf(el, ''), head: '' }, (to) => el.setAttribute(name, to), () => el.getAttribute(name))
      }
      if (/^(input|textarea)$/.test(el.localName) && el.value && !/^(checkbox|radio|submit|button|reset|image|range|color|file|hidden)$/.test(el.type)) {
        const own = Object.getOwnPropertyDescriptor(el.localName === 'input' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype, 'value')
        add({ kind: 'value', type: el.type, text: el.value, label: labelOf(el), group: groupOf(el, '') }, (to) => own.set.call(el, to), () => el.value)
      }
      const style = getComputedStyle(el).backgroundImage
      if (el.localName === 'img' && isPerson(el, el.currentSrc || el.src)) {
        const was = ['src', 'srcset', 'sizes'].map((name) => [name, el.getAttribute(name)])
        const box = el.getBoundingClientRect(), sources = el.parentElement?.localName === 'picture' ? [...el.parentElement.querySelectorAll('source')].map((one) => [one, one.getAttribute('srcset')]) : []
        add({ kind: 'picture', text: el.alt || '', group: groupOf(el, '') }, (to) => {
          for (const [one, set] of sources) to === null ? one.setAttribute('srcset', set) : one.removeAttribute('srcset')
          for (const [name, value] of was) to === null && value !== null ? el.setAttribute(name, value) : el.removeAttribute(name)
          if (to !== null) el.src = NEUTRAL(Math.round(box.width), Math.round(box.height))
        }, () => null)
      } else if (/url\(/.test(style) && isPerson(el, style)) {
        const was = el.getAttribute('style')
        add({ kind: 'picture', text: '', group: groupOf(el, '') }, (to) => {
          if (to === null) was === null ? el.removeAttribute('style') : el.setAttribute('style', was)
          else el.style.setProperty('background-image', `url("${NEUTRAL(40, 40)}")`, 'important')
        }, () => null)
      }
    }
    return { items, links: [...links] }
  }
  let dressed = {}
  const dress = (put, links = {}) => {
    dressed = links
    for (const [id, to] of put) {
      const one = held[id], was = one.take()
      one.put(to)
      changed.push(() => { if (was === null || one.take() === to) one.put(was) })
    }
    return changed.length
  }
  const undress = () => {
    for (const back of changed.splice(0)) { try { back() } catch { /* the page has gone on */ } }
    dressed = {}
    bars('')
    return true
  }

  // --- the page's rules ----------------------------------------------------------------------------------------------

  const lost = (style) => [...style].some((name) => !name.startsWith('--') && style.getPropertyValue(name) === '')
  const eachRule = (rules, see) => {
    for (const rule of rules || []) {
      see(rule)
      if (rule.styleSheet) eachRule(rulesOf(rule.styleSheet), see)
      else if (rule.cssRules) eachRule(rule.cssRules, see)
    }
  }
  const HREF = (el) => el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || ''
  const needs = () => {
    const closed = new Set(), sprites = new Set()
    let gaps = false
    const look = (root) => {
      for (const sheet of sheetsOf(root)) {
        const rules = rulesOf(sheet)
        if (!rules) { if (sheet.href) closed.add(sheet.href); continue }
        eachRule(rules, (rule) => {
          if (rule instanceof CSSImportRule && rule.styleSheet && !rulesOf(rule.styleSheet)) closed.add(new URL(rule.href, rule.parentStyleSheet.href || document.baseURI).href)
          // `padding: var(--a); padding-left: 0`: the browser tells the first of the two as nothing. Only the sheet's text has it.
          if (rule.style && !gaps && lost(rule.style)) gaps = true
        })
      }
    }
    look(document)
    for (const el of all(document)) {
      if (el.shadowRoot) look(el.shadowRoot)
      if (el.localName === 'use' && HREF(el) && !HREF(el).startsWith('#')) sprites.add(new URL(HREF(el).split('#')[0], document.baseURI).href)
    }
    return { closed: [...closed], gaps, sprites: [...sprites] }
  }

  // The declarations that a sheet's own text has for each rule that the browser tells with gaps.
  const authored = (texts) => {
    const found = new Map(), probe = new CSSStyleSheet()
    for (const text of texts) {
      const open = []
      let quote = '', from = 0
      const say = () => { if (open.length) open[open.length - 1] += text.slice(from, at) }
      let at = 0
      for (; at < text.length; at++) {
        const c = text[at]
        if (c === '\\') { at++; continue }
        if (quote) { if (c === quote) quote = ''; continue }
        if (c === '"' || c === "'") quote = c
        else if (c === '/' && text[at + 1] === '*') { say(); at = text.indexOf('*/', at + 2); if (at < 0) break; at += 1; from = at + 1 }
        else if (c === '(') at = closes(text, at) - 1
        else if (c === '{') {
          say(); from = at + 1
          if (open.length) open[open.length - 1] = open[open.length - 1].replace(/[^;]*$/, '')       // the head of a rule inside this one
          open.push('')
        } else if (c === '}') {
          say(); from = at + 1
          const body = open.pop() || ''
          if (/var\(|env\(/.test(body)) {
            try {
              probe.replaceSync(`x{${body}}`)
              const style = probe.cssRules[0]?.style
              if (style && lost(style)) found.set(style.cssText, declared(body).filter(({ name, value }) => name.startsWith('--') || /var\(|env\(/.test(value) || CSS.supports(name, value)))
            } catch { /* not a rule */ }
          }
        }
      }
    }
    return found
  }

  // Every rule that may dress the page, in the order of the cascade without layers and shadow trees: what is written later wins.
  const rulesFor = (scopes, given) => {
    const rules = [], fonts = [], frames = {}, properties = {}, others = []
    const texts = authored(given.texts || [])
    let order = 0, unnamed = 0
    const layer = (above, name) => {
      for (const part of name === null ? [`(${++unnamed})`] : name.split('.')) {
        if (!above.kids.has(part)) above.kids.set(part, { kids: new Map(), above })
        above = above.kids.get(part)
      }
      return above
    }
    const told = (style) => {
      const text = style.cssText
      return (lost(style) && texts.get(text)) || declared(text).filter(({ name, value }) => value !== '' || name.startsWith('--'))
    }
    const keep = (selector, style, at) => {
      const list = told(style)
      if (!list.length) return
      order += 1
      const base = at.base
      rules.push({ selector: at.limit ? at.limit(selector) : selector, base, props: [...style], wrap: at.wrap, scope: at.scope, layer: at.layer, order, points: at.points,
        decls: list.map((one) => ({ ...one, value: one.name.startsWith('--') ? one.value : tidyValue(one.value) })) })
    }
    const walk = (list, at) => {
      for (const rule of list || []) {
        const kind = rule.constructor.name
        if (kind === 'CSSStyleRule') {
          const selector = under(rule.selectorText, at.parent)
          keep(selector, rule.style, at)
          if (rule.cssRules?.length) walk(rule.cssRules, { ...at, parent: selector })
        } else if (kind === 'CSSNestedDeclarations') { if (at.parent) keep(at.parent, rule.style, at) }
        else if (kind === 'CSSMediaRule') into(rule.cssRules, rule.conditionText ?? rule.media.mediaText, at)
        else if (kind === 'CSSSupportsRule') { if (CSS.supports(rule.conditionText)) walk(rule.cssRules, at) }
        else if (kind === 'CSSContainerRule') walk(rule.cssRules, { ...at, wrap: [...at.wrap, `@container ${rule.conditionText}`] })
        else if (kind === 'CSSLayerBlockRule') walk(rule.cssRules, { ...at, layer: layer(at.layer, rule.name || null) })
        else if (kind === 'CSSLayerStatementRule') { for (const name of rule.nameList) layer(at.layer, name) }
        else if (kind === 'CSSImportRule') {
          if (rule.supportsText && !CSS.supports(rule.supportsText) && !CSS.supports(`(${rule.supportsText})`)) continue
          const href = new URL(rule.href, at.base).href
          const inside = rule.layerName === null || rule.layerName === undefined ? at : { ...at, layer: layer(at.layer, rule.layerName || null) }
          into((rule.styleSheet && rulesOf(rule.styleSheet)) || closedRules(href), rule.media.mediaText, { ...inside, base: href })
        } else if (kind === 'CSSScopeRule') {
          const start = rule.start || at.parent || ':root', end = rule.end, root = /^[\w.#-]+$/.test(start) ? start : `:is(${start})`
          const limit = (selector) => cut(selector, ',').map((one) => {
            const own = /:scope\b/.test(one) ? every(one, (simple) => (simple === ':scope' ? root : simple)) : onto(one, `:where(${start}, ${root} *)`)
            return end ? onto(own, `:where(:not(${root} :is(${end}), ${root} :is(${end}) *))`) : own
          }).join(', ')
          walk(rule.cssRules, { ...at, parent: null, limit })
        } else if (kind === 'CSSFontFaceRule') fonts.push({ rule, base: at.base })
        else if (kind === 'CSSKeyframesRule') frames[rule.name] = { text: tidyValue(rule.cssText), base: at.base }
        else if (kind === 'CSSPropertyRule') properties[rule.name] = { value: rule.initialValue, inherits: rule.inherits }
        else if (/^CSS(CounterStyle|FontPaletteValues|FontFeatureValues)Rule$/.test(kind)) others.push({ name: rule.name || rule.fontFamily, text: rule.cssText })
      }
    }
    const into = (list, condition, at) => {
      const left = media(condition)
      if (left !== null) walk(list, left ? { ...at, wrap: [...at.wrap, `@media ${left}`] } : at)
      else if (POINTS.test(condition || '')) {
        const without = media(condition.replace(new RegExp(POINTS, 'g'), '(min-width: 0px)'))
        if (without !== null) walk(list, { ...at, points: true, wrap: without && without !== '(min-width: 0px)' ? [...at.wrap, `@media ${without.replace(/\(min-width: 0px\)( and )?/g, '').replace(/ and $/, '')}`] : at.wrap })
      }
    }
    const closedRules = (href) => {
      const text = given.sheets?.[href]
      if (text === undefined) return null
      const sheet = new CSSStyleSheet({ baseURL: href })
      sheet.replaceSync(text)
      const list = [...sheet.cssRules]
      for (const [, , address, tail] of text.replace(NOTED, '').matchAll(/@import\s+(?:url\()?\s*(["']?)([^"')\s;]+)\1\s*\)?([^;]*);/g)) {
        list.unshift(...(media(tail.trim()) === null ? [] : closedRules(new URL(address, href).href) || []))
      }
      return list
    }
    const tops = []
    for (const scope of scopes) {
      const root = { kids: new Map() }
      tops.push(root)
      for (const sheet of scope.sheets) {
        const base = sheet.href || document.baseURI
        into(rulesOf(sheet) || closedRules(sheet.href), sheet.media.mediaText, { base, layer: root, scope, wrap: [], parent: null, points: false })
      }
      let rank = 0
      const number = (one) => { for (const kid of one.kids.values()) number(kid); one.rank = rank++ }
      number(root)
      root.layered = root.kids.size > 0
    }
    return { rules, fonts, frames, properties, others }
  }

  // --- the page's elements -------------------------------------------------------------------------------------------

  const TALLEST = 20000      // pixels: as high as a frame of a board can be
  const OVER = '2147483001'
  const NOW = ['hover', 'focus', 'focus-visible', 'focus-within', 'active', 'target', 'popover-open', 'modal', 'indeterminate', 'user-invalid', 'user-valid', 'autofill']
  const is = (el, selector) => { try { return el.matches(selector) } catch { return false } }
  const SHAPES = /^(defs|symbol|clipPath|mask|marker|pattern|filter|linearGradient|radialGradient|title|desc|metadata)$/
  const KEPT = new Set(('class id lang dir alt title type name placeholder checked selected disabled readonly required multiple min max step rows cols wrap size open ' +
    'colspan rowspan span scope headers start reversed label width height datetime role for low high optimum shape coords usemap ismap ' +
    'align valign bgcolor border cellpadding cellspacing nowrap color face hspace vspace clear part').split(' '))
  const MADE = /[:«»]|^(radix|base-ui|headlessui|react-aria|react-select|mui|mantine|ember|floating-ui|downshift|cdk|ng|v|__|:r)[-_:]|\d{4,}|_r_/
  const nodes = new Map()                     // of the last take: number -> element

  // The part of an element's look that finish() compares and mends.
  const LOOK = ('color,background-color,font-family,font-size,font-weight,font-style,line-height,letter-spacing,text-align,text-transform,text-decoration-line,' +
    'white-space-collapse,text-wrap-mode,display,position,opacity,visibility,overflow-x,overflow-y,float,z-index,transform,' +
    'border-top-style,border-right-style,border-bottom-style,border-left-style,border-top-width,border-right-width,border-bottom-width,border-left-width,' +
    'border-top-color,border-right-color,border-bottom-color,border-left-color,border-top-left-radius,border-top-right-radius,border-bottom-right-radius,border-bottom-left-radius,' +
    'box-shadow,padding-top,padding-right,padding-bottom,padding-left,margin-top,margin-right,margin-bottom,margin-left,' +
    'flex-direction,flex-wrap,flex-grow,flex-shrink,align-items,justify-content,row-gap,column-gap,object-fit,fill,stroke,stroke-width,list-style-type,vertical-align').split(',')
  // Of an element as it is shown: its box in the page, and its look as numbers of a list of values.
  const measure = (el, values) => {
    const box = el.getBoundingClientRect(), cs = getComputedStyle(el)
    const row = [box.x + scrollX, box.y + scrollY, box.width, box.height].map((side) => Math.round(side * 100) / 100)
    for (const name of LOOK) {
      const value = cs.getPropertyValue(name)
      if (!values.has(value)) values.set(value, values.size)
      row.push(values.get(value))
    }
    return row
  }

  const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\u00a0/g, '&nbsp;')
  const attribute = (name, value) => (value === '' && /^(checked|selected|disabled|readonly|required|multiple|open|reversed|ismap|nowrap|data-[\w-]+)$/.test(name) ? ` ${name}` : ` ${name}="${escape(value).replace(/"/g, '&quot;')}"`)

  const take = (given) => {
    nodes.clear()
    const files = [], shots = [], problems = [], scopes = [], byRoot = new Map(), byKey = new Map(), byEl = new Map()
    const file = (address, base, kind) => {
      let url = address
      try { url = new URL(address, base).href } catch { return address }
      let at = files.findIndex((one) => one.url === url)
      if (at < 0) at = files.push({ url, kind }) - 1
      return `forge-file:${at}`
    }
    const addressed = (text, base, kind = 'image') => text.replace(URLS, (whole, a, b, c) => {
      const address = (a ?? b ?? c ?? '').replace(/\\([^0-9a-fA-F])/g, '$1')
      return !address || address[0] === '#' ? whole : `url("${file(address, base, kind)}")`
    })

    // A shadow tree's rules reach its own elements only. Trees of one kind, with the same rules, are one scope.
    const scopeOf = (root, depth) => {
      if (byRoot.has(root)) return byRoot.get(root)
      const sheets = sheetsOf(root)
      const key = root === document ? '' : `${root.host.localName} ${sheets.map((sheet) => {
        if (!byKey.has(sheet)) byKey.set(sheet, byKey.size)
        return sheet.ownerNode?.localName === 'style' ? sheet.ownerNode.textContent : sheet.href || byKey.get(sheet)
      }).join('\n')}`
      let scope = scopes.find((one) => one.key === key)
      if (!scope) {
        const name = root === document ? '' : root.host.localName, more = scopes.filter((one) => one.host === name).length
        scope = { key, host: name, name: name && more ? `${name}-${more + 1}` : name, sheets, depth, roots: [], slots: 0 }
        scopes.push(scope)
      }
      scope.roots.push(root)
      byRoot.set(root, scope)
      return scope
    }
    const lifted = []
    // Whether something around an element keeps it from lying over the whole page, as the browser's top layer does.
    const walled = (el) => {
      for (let at = el.parentElement; at && at !== document.body; at = at.parentElement) {
        const cs = getComputedStyle(at)
        if (cs.transform !== 'none' || cs.filter !== 'none' || cs.perspective !== 'none' || cs.contain !== 'none' || cs.opacity !== '1' || cs.isolation === 'isolate' ||
          (cs.backdropFilter && cs.backdropFilter !== 'none') || cs.containerType !== 'normal' || /transform|filter/.test(cs.willChange) || (cs.position !== 'static' && cs.zIndex !== 'auto')) return true
      }
      return false
    }
    const make = (el, scope, depth) => {
      const tag = el.namespaceURI === 'http://www.w3.org/1999/xhtml' ? el.localName : el.nodeName
      const node = { el, tag, scope, kids: [], gone: '', n: 0, more: {} }
      byEl.set(el, node)
      if (tag === BAR) return null
      const drawing = el.namespaceURI === 'http://www.w3.org/2000/svg'
      if (CODE.test(tag) && !drawing) { node.gone = 'code'; return node }
      if (drawing && /^(script|style|foreignObject)$/.test(tag) && tag !== 'foreignObject') { node.gone = 'code'; return node }
      const cs = getComputedStyle(el), shape = drawing && (SHAPES.test(tag) || el.closest('defs,symbol,clipPath,mask,marker,pattern'))
      if (cs.display === 'none' && !shape) { node.gone = 'hidden'; return node }
      const page = el === document.documentElement || el === document.body
      if (!drawing && !page && /^(absolute|fixed)$/.test(cs.position) && !shows(el)) { node.gone = 'empty'; return node }
      node.n = nodes.size
      nodes.set(node.n, el)
      node.flows = cs.whiteSpaceCollapse ? cs.whiteSpaceCollapse !== 'collapse' : /pre|break/.test(cs.whiteSpace)
      if (/^(canvas|video|audio|iframe|embed|object)$/.test(tag)) {
        const box = el.getBoundingClientRect()
        const shot = { n: node.n, tag, x: box.x + scrollX + el.clientLeft + px(cs.paddingLeft), y: box.y + scrollY + el.clientTop + px(cs.paddingTop),
          width: Math.max(1, el.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight)), height: Math.max(1, el.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom)), url: el.src || '' }
        if (tag === 'canvas' && el.width && el.height) {
          try {                                       // one that is drawn on the graphics card may come out empty
            const small = document.createElement('canvas')
            small.width = small.height = 16
            const pen = small.getContext('2d')
            pen.drawImage(el, 0, 0, 16, 16)
            if (pen.getImageData(0, 0, 16, 16).data.some((value) => value)) shot.data = el.toDataURL('image/png')
          } catch { /* it has another site's picture in it */ }
        }
        node.shot = shots.push(shot) - 1
        return node
      }
      if (is(el, ':modal') || is(el, ':popover-open')) {
        node.over = true
        const back = getComputedStyle(el, '::backdrop')
        if (back.display !== 'none' && (!clear(back.backgroundColor) || back.backgroundImage !== 'none' || (back.backdropFilter && back.backdropFilter !== 'none'))) {
          node.back = `position: fixed; inset: 0; z-index: 2147483000; background: ${back.backgroundImage === 'none' ? '' : `${addressed(back.backgroundImage, document.baseURI)} `}${tidyValue(back.backgroundColor)}` +
            (back.backdropFilter && back.backdropFilter !== 'none' ? `; backdrop-filter: ${back.backdropFilter}` : '')
        }
      }
      if (tag === 'textarea') { node.kids = el.value ? [{ text: el.value, flows: true }] : []; return node }
      const inside = el.shadowRoot && tag !== 'details' ? scopeOf(el.shadowRoot, depth + 1) : null
      if (inside) node.host = inside
      const slotted = tag === 'slot' && el.getRootNode() instanceof ShadowRoot && el.assignedNodes()
      const list = slotted?.length ? slotted : (inside ? el.shadowRoot : el).childNodes
      for (const kid of list) {
        if (kid.nodeType === 3) {
          const flat = node.flows ? kid.data : kid.data.replace(/[ \t\n\r\f]+/g, ' ')
          if (!flat) continue
          if (flat === ' ' && !node.flows) {          // between two blocks nobody sees it
            const range = document.createRange()
            range.selectNodeContents(kid)
            // At the end of a line it has no width either, and is still where the line may end.
            const flows = (one) => one && (one.nodeType === 3 ? !blank(one.data) : one.nodeType === 1 && /^inline|^contents/.test(getComputedStyle(one).display) && !/absolute|fixed/.test(getComputedStyle(one).position))
            if (![...range.getClientRects()].some((box) => box.width > 0) && !(flows(kid.previousSibling) && flows(kid.nextSibling) && !/flex|grid/.test(cs.display))) continue
          }
          node.kids.push({ text: flat, flows: node.flows })
        } else if (kid.nodeType === 1) {
          const of = slotted?.length ? scopeOf(kid.getRootNode(), 0) : inside || scope
          const made = make(kid, of, inside ? depth + 1 : depth)
          if (made) { made.above = node; node.kids.push(made) }
        }
      }
      if (node.over && walled(el)) { lifted.push(node); node.lifted = true }
      return node
    }
    const own = scopeOf(document, 0)
    const html = make(document.documentElement, own, 0), body = byEl.get(document.body)
    body.kids.push(...lifted.map((node) => { node.above = body; return { moved: node } }))
    // A script can put a <div> into a <p>, or a button into a button. Written down, the outer one would end there: it goes by
    // another name.
    const misfits = (copy) => {
      let any = false
      const seen = new Set()
      for (const el of copy.querySelectorAll('[data-n]')) {
        const node = byEl.get(nodes.get(Number(el.getAttribute('data-n')))), twice = seen.has(node)
        seen.add(node)
        const at = el.parentElement?.closest('[data-n]')
        if (!node.above || (!twice && at && Number(at.getAttribute('data-n')) === node.above.n)) continue
        for (let up = node.above; up; up = up.above) {
          const same = up.tag === node.tag || (/^h[1-6]$/.test(up.tag) && /^h[1-6]$/.test(node.tag))
          if (up.tag !== 'p' && !(same && /^(a|button|form|nobr|option|li|dd|dt|h[1-6]|select)$/.test(up.tag))) continue
          up.tag = /^(p|form|li|dd|dt|h[1-6])$/.test(up.tag) ? 'div' : 'span'
          any = true
          break
        }
      }
      return any
    }

    // Drawings that are only named (<use href="#icon">): theirs come along, wherever they are.
    const defs = [], ids = new Map()
    const bring = (id, target) => {
      if (!target || ids.has(id)) return
      ids.set(id, true)
      const at = byEl.get(target)
      for (let up = target; up; up = up.parentElement) if (byEl.get(up)?.gone) { defs.push(target); return }
      if (!at) defs.push(target)
    }
    for (const node of [...byEl.values()]) {
      if (node.gone || node.tag !== 'use') continue
      const [address, id] = HREF(node.el).split('#')
      if (!id) continue
      if (!address) bring(id, node.el.getRootNode().getElementById?.(id) || document.getElementById(id))
      else {
        const text = given.sprites?.[new URL(address, document.baseURI).href]
        const drawing = text && new DOMParser().parseFromString(text, 'image/svg+xml')
        const target = drawing?.getElementById(id)
        if (target) { bring(id, target); node.more.href = `#${id}` } else problems.push(`a drawing of ${address} is missing`)
      }
    }
    for (const node of [...byEl.values()]) {
      if (node.gone || node.el.namespaceURI !== 'http://www.w3.org/2000/svg') continue
      for (const { value } of node.el.attributes) for (const id of names(value, /url\(\s*["']?#([^"')]+)/g)) bring(id, document.getElementById(id))
    }

    const cssom = rulesFor(scopes, given)
    let units = unitsOf(cssom.rules, { byEl, scopes, problems })

    // Which attributes and variables the rules ask for.
    const inline = [...byEl.values()].filter((node) => !node.gone && node.el.hasAttribute('style')).map((node) => node.el.getAttribute('style'))
    const asks = () => {
      const text = units.map((unit) => `${unit.selector}{${unit.decls.map((one) => one.value).join(';')}}`).join('\n')
      return { attributes: new Set([...names(text, /\[\s*([\w-]+)/g), ...names(text, /attr\(\s*([\w-]+)/g)]), text,
        vars: new Set([...names(text, VARS), ...inline.flatMap((one) => names(one, VARS)), ...Object.values(cssom.frames).flatMap((one) => names(one.text, VARS))]) }
    }
    let asked = asks()
    const wanted = new Set()                    // ids that something names
    for (const node of byEl.values()) {
      if (node.gone) continue
      for (const name of ['for', 'aria-labelledby', 'aria-describedby', 'list', 'headers']) for (const id of (node.el.getAttribute(name) || '').split(/\s+/)) if (id) wanted.add(id)
      for (const { name, value } of node.el.attributes) {
        for (const id of names(value, /url\(\s*["']?#([^"')]+)/g)) wanted.add(id)
        if (/href$/.test(name) && value[0] === '#') wanted.add(value.slice(1))
      }
    }
    for (const id of names(asked.text, /url\(\s*["']?#([^"')]+)/g)) wanted.add(id)

    const attributesOf = (node) => {
      let written = ''
      const { el, tag } = node, out = [], drawing = el.namespaceURI === 'http://www.w3.org/2000/svg'
      const add = (name, value) => out.push(attribute(name, value))
      for (const { name, value } of el.attributes) {
        const mentioned = asked.attributes.has(name)
        if (/^on|^(srcset|sizes|src|value|checked|selected|open|autofocus|contenteditable|loading|nonce)$/.test(name) || (name === 'popover' && !mentioned)) continue
        if (name === 'style') {
          const text = declared(value).filter((one) => !one.name.startsWith('--') || asked.vars.has(one.name))
            .map((one) => `${one.name}: ${addressed(tidyValue(one.value), document.baseURI)}${one.important ? ' !important' : ''}`).join('; ')
          written = text
        } else if (name === 'class') {
          if (value.trim()) add(name, tidy(value))
        } else if (name === 'id') {
          if (mentioned || wanted.has(value) || asked.text.includes(`#${CSS.escape(value)}`) || !MADE.test(value)) add(name, value)
        } else if (name === 'href' && /^(a|area)$/.test(tag)) add('href', linkTo(value))
        else if (/href$/.test(name)) add(name, node.more.href ?? (drawing && tag === 'image' ? file(value, document.baseURI, 'image') : value))
        else if (drawing ? !/^data-/.test(name) || mentioned : KEPT.has(name) || mentioned || /^aria-(?!controls|owns|activedescendant|labelledby|describedby)/.test(name) ||
          (/^aria-(labelledby|describedby)$/.test(name) && value.split(/\s+/).some((id) => document.getElementById(id)))) add(name, value)
      }
      if (tag === 'img') {
        const address = el.currentSrc || el.src
        if (address && el.complete && !el.naturalWidth && !/\.svg|^data:image\/svg/.test(address)) problems.push(`the picture ${address.slice(0, 120)} did not load`)
        else if (address) add('src', file(address, document.baseURI, 'picture'))
        if (el.hasAttribute('srcset') || el.parentElement?.localName === 'picture') {        // of several, how large this one means to be
          if (!el.hasAttribute('width') && el.naturalWidth) add('width', String(el.naturalWidth))
          if (!el.hasAttribute('height') && el.naturalHeight) add('height', String(el.naturalHeight))
        }
      }
      if (tag === 'input') {
        if (/^(checkbox|radio)$/.test(el.type)) { if (el.checked) add('checked', ''); if (el.hasAttribute('value')) add('value', el.getAttribute('value')) }
        else if (el.type === 'image') add('src', file(el.src, document.baseURI, 'image'))
        else if (el.value && el.type !== 'file') add('value', el.type === 'password' ? 'xxxxxxxx'.slice(0, el.value.length) : el.value)
      }
      if (/^(button|option|data|meter|progress|li)$/.test(tag) && el.hasAttribute('value')) add('value', el.getAttribute('value'))
      if (tag === 'option' && el.selected && !(el.closest('select')?.selectedIndex === 0 && !el.hasAttribute('selected'))) add('selected', '')
      if (/^(details|dialog)$/.test(tag) && el.open) add('open', '')
      if (node.scope.name) add('data-in', node.scope.name)
      if (node.host) add('data-host', node.host.name)
      if (node.slotted) add('data-slotted', [...node.slotted].join(' '))
      if (node.now?.size) add('data-now', [...node.now].join(' '))
      const style = [written, node.over && `z-index: ${OVER}`].filter(Boolean).join('; ')
      if (style) add('style', style)
      return out.join('')
    }
    const linkTo = (value) => {
      const route = routeOf(value)
      if (/^\s*#/.test(value) && !/^\s*#!?\//.test(value)) return value.trim()
      if (route !== null) return dressed[route] ?? route
      return /^\s*(https?:|\/\/)/i.test(value) ? dressed[value] ?? value : dressed[value] ?? '#'
    }
    const write = (node, inPre) => {
      if (node.moved) return write({ ...node.moved, lifted: false }, false)
      if (node.text !== undefined) return escape(node.text)
      if (node.lifted) return ''
      if (node.gone) {
        if (!node.stays) return ''
        const table = /^(tr|td|th|tbody|thead|tfoot|li|option|input)$/.test(node.tag) ? node.tag : 'span'
        const like = [...node.el.attributes].filter(({ name }) => name === 'class' || asked.attributes.has(name)).map(({ name, value }) => attribute(name, value)).join('')
        return `<${node.gone === 'code' ? 'template' : table}${like}${node.el.checked && table === 'input' ? ' type="checkbox" checked' : ''}${node.gone === 'code' ? '' : ' style="display: none"'}>${table === 'input' ? '' : `</${node.gone === 'code' ? 'template' : table}>`}`
      }
      const drawing = node.el.namespaceURI === 'http://www.w3.org/2000/svg'
      const number = ` data-n="${node.n}"`
      if (node.shot !== undefined) {
        const shot = shots[node.shot], attrs = attributesOf(node).replace(/ (?:width|height|title|alt|type|name)="[^"]*"/g, '')
        const size = node.tag === 'canvas' ? [node.el.width, node.el.height] : [Math.round(shot.width), Math.round(shot.height)]
        return `<img${number} src="forge-shot:${node.shot}" alt="${escape(node.el.getAttribute('title') || node.el.getAttribute('aria-label') || '').replace(/"/g, '&quot;')}" width="${size[0]}" height="${size[1]}"${attrs} />`
      }
      const open = `<${node.tag}${number}${attributesOf(node)}`
      const kids = node.kids.map((kid) => write(kid, node.flows)).join('')
      const sheet = node === body && defs.length ? `<svg style="position: absolute; width: 0; height: 0; overflow: hidden" aria-hidden="true">${defs.map((one) => plain(one)).join('')}</svg>` : ''
      const back = node.back ? `<div data-backdrop style="${escape(node.back).replace(/"/g, '&quot;')}"></div>` : ''
      if (VOID.test(node.tag) && !drawing) return `${back}${open} />`
      if (drawing && !kids) return `${back}${open} />`
      return `${back}${open}>${/^(pre|textarea|listing)$/.test(node.tag) && kids[0] === '\n' ? '\n' : ''}${kids}${sheet}</${node.tag}>`
    }
    // A drawing as it is written, without anything that runs.
    const plain = (el) => {
      if (/^(script|foreignObject)$/.test(el.nodeName)) return ''
      const attrs = [...el.attributes].filter(({ name }) => !/^on|^xmlns/.test(name)).map(({ name, value }) => attribute(name, value)).join('')
      const kids = [...el.childNodes].map((kid) => (kid.nodeType === 1 ? plain(kid) : kid.nodeType === 3 ? escape(kid.data) : '')).join('')
      return `<${el.nodeName}${attrs}>${kids}</${el.nodeName}>`
    }

    // Where a rule counts brothers and sisters, one that is left out would be missed: it stays as an empty shell.
    let markup = '', copy = null, around = 0
    const COUNTS = /[+~]|:(?:first|last|only|nth)-|:empty|:has\(/
    for (let turn = 0; turn < 8; turn++) {
      markup = write(html)
      copy = new DOMParser().parseFromString(`<!doctype html>${markup}`, 'text/html')
      let again = misfits(copy)
      if (again) continue
      for (const unit of units) {
        if (unit.scope.name || !COUNTS.test(unit.test.replace(/\[[^\]]*\]/g, ''))) continue
        const live = new Set(), here = new Set()
        try {
          for (const el of document.querySelectorAll(unit.asked)) { const node = byEl.get(el); if (node && !node.gone && !node.scope.name) live.add(el) }
          for (const el of copy.querySelectorAll(unit.test)) if (el.hasAttribute('data-n') && !el.hasAttribute('data-in')) here.add(nodes.get(Number(el.getAttribute('data-n'))))
        } catch { continue }
        for (const el of [...live, ...here]) {
          if (live.has(el) && here.has(el)) continue
          for (let at = el, up = 0; at?.parentElement && up <= around; at = at.parentElement, up++) {
            for (const kid of at.parentElement.children) {
              const node = byEl.get(kid)
              if (node?.gone && !node.stays) node.stays = again = true
            }
          }
        }
      }
      if (!again) break
      around += 1
    }

    units = settle(units, copy)
    asked = asks()
    markup = write(html)                        // now without the attributes that only dropped rules asked for

    const rows = [], values = new Map()
    for (const [n, el] of nodes) if (!byEl.get(el).gone) rows[n] = measure(el, values)
    const wide = document.documentElement, scroll = document.scrollingElement || wide
    const covered = [...nodes.values()].some((el) => {
      if (is(el, ':modal')) return true
      const cs = getComputedStyle(el), box = cs.position === 'fixed' && el.getBoundingClientRect()
      return box && box.width * box.height > innerWidth * innerHeight * 0.6 && shows(el)
    })
    const fixed = covered || [wide, document.body].some((el) => /hidden|clip/.test(getComputedStyle(el).overflowY) && el.clientHeight <= innerHeight + 1)
    const story = given.fit && !fixed ? document.querySelector('#storybook-root, #root') : null, box = story?.getBoundingClientRect()
    const height = story && !/flex|grid/.test(getComputedStyle(document.body).display) ? Math.min(TALLEST, Math.max(16, Math.ceil(box.bottom + scrollY + Math.max(8, box.left)))) : fixed ? innerHeight : Math.max(innerHeight, Math.min(TALLEST, scroll.scrollHeight))
    if (scroll.scrollHeight > TALLEST && !fixed) problems.push(`it is ${scroll.scrollHeight} px high: a frame shows the first ${TALLEST}`)
    const faces = [...document.fonts].filter((one) => one.status === 'loaded')
    const plainName = (name) => name.replace(/^["']|["']$/g, '').toLowerCase()
    const known = new Set()
    const fonts = cssom.fonts.flatMap(({ rule, base }) => {
      const style = rule.style, says = (name, other) => (style.getPropertyValue(name) || other).replace(/\s+/g, '').toLowerCase()
      const face = faces.find((one) => plainName(one.family) === plainName(style.getPropertyValue('font-family')) &&
        says('font-weight', 'normal').replace('normal', '400').replace('bold', '700') === one.weight.replace(/\s+/g, '').replace('normal', '400').replace('bold', '700') &&
        says('font-style', 'normal') === one.style.replace(/\s+/g, '').toLowerCase() && says('unicode-range', 'u+0-10ffff') === one.unicodeRange.replace(/\s+/g, '').toLowerCase())
      if (!face) return []
      known.add(face)
      const from = cut(style.getPropertyValue('src'), ',').filter((one) => /url\(|local\(/.test(one))
      const best = from.find((one) => /local\(/.test(one)) || from.find((one) => /woff2/.test(one)) || from[0]
      if (!best) return []
      return [`@font-face {\n${declared(style.cssText).map((one) => `  ${one.name}: ${one.name === 'src' ? addressed(/url\(/.test(best) ? best : from.join(', '), base, 'font') : one.value};`).join('\n')}\n}`]
    })
    for (const face of faces) if (!known.has(face)) problems.push(`the font ${face.family} comes from a script, not from a file: it is left out`)
    return { markup, rows, values: [...values.keys()], width: innerWidth, height, window: innerHeight, files, shots, problems: [...new Set(problems)],
      units: units.map(({ selector, test, decls, wrap, rule, mode, base }) => ({ selector, test, wrap, rule, mode, important: rule.important,
        decls: decls.map((one) => `${one.name}: ${addressed(one.value, base)}${one.important ? ' !important' : ''}`) }))
        .map((unit) => ({ ...unit, rule: unit.rule.id })),
      fonts, frames: Object.fromEntries(Object.entries(cssom.frames).map(([name, one]) => [name, addressed(one.text, one.base)])), properties: cssom.properties, others: cssom.others,
      title: tidy(document.title), viewport: document.querySelector('meta[name=viewport]')?.content || '', doctype: document.compatMode === 'CSS1Compat', links: linksOf().map((one) => ({ ...one, route: dressed[one.route] ?? one.route })) }
  }

  // A mode of the page's tokens, such as its dark colours: kept as well while the page shows another one.
  const MODES = /dark|light|theme|mode|scheme|contrast|dim|night|density|dense|compact|comfortable|brand|palette|skin|accent|appearance/i
  const isMode = (selector, decls) => decls.every(({ name }) => name.startsWith('--') || name === 'color-scheme') && (() => {
    const compounds = parse(selector)
    if (compounds.length !== 1) return false
    const left = compounds[0].simples.filter((simple) => !/^(:root|html|body|:host|\*|:not\()/.test(simple)), rooted = left.length < compounds[0].simples.length
    return left.length <= 2 && left.every((simple) => /^[.[]/.test(simple) || /^:(is|where)\([.[][^\s>+~]*\)$/.test(simple)) && (rooted || (left.length > 0 && left.every((simple) => MODES.test(simple))))
  })()

  // What an element has to be, for a rule to ask whether it is in this state.
  const wearers = (selector, state) => cut(selector, ',').flatMap((one) => parse(one).flatMap(({ simples }) => [
    ...(simples.includes(state) ? [strip(simples.join(''))] : []),
    ...simples.flatMap((simple) => { const held = inner(simple); return held ? wearers(held.text, state) : [] })]))
  // Rules as units of one selector each, in the shape that they have on a page without layers and shadow trees.
  const unitsOf = (rules, { byEl, scopes, problems }) => {
    const units = []
    const now = new Map(NOW.map((name) => [name, [...byEl.values()].filter((node) => !node.gone && is(node.el, `:${name}`))]).filter(([, list]) => list.length))
    const shadows = scopes.length > 1
    let id = 0
    for (const rule of rules) {
      const { scope, layer } = rule
      let top = layer
      while (top.above) top = top.above
      const alone = layer === top && !scope.depth                             // no layer, no shadow tree: it can say all in one place
      const parts = alone ? [rule.decls] : [rule.decls.filter((one) => !one.important), rule.decls.filter((one) => one.important)]
      parts.forEach((decls, important) => {
        if (!decls.length) return
        const from = { id: ++id, important: Boolean(important) }
        for (const one of cut(rule.selector, ',')) {
          if (/::backdrop/.test(one)) continue
          if (rule.points && !/:(hover|active)\b/.test(one)) continue
          let selector = one, asked = strip(one)
          try {
            if (scope.name) selector = scoped(one, scope, byEl)
            else if (/::part\(/.test(one)) selector = every(one, (simple) => simple).replace(/::part\(([^)]*)\)/, (_, part) => part.trim().split(/\s+/).map((name) => ` [part~="${name}"]`).join(''))
          } catch (error) { problems.push(`the rule ${one.slice(0, 80)} could not be read: ${error.message}`); continue }
          if (!selector) continue
          for (const [name, list] of now) {
            if (!new RegExp(`:${name}(?![\\w-])`).test(selector)) continue
            const where = wearers(selector, `:${name}`)
            selector = every(selector, (simple) => (simple === `:${name}` ? `:is(:${name}, [data-now~="${name}"])` : simple))
            for (const node of list) if (where.some((one) => is(node.el, one))) (node.now ||= new Set()).add(name)
          }
          const test = parted(strip(selector), pseudoOf(selector))
          units.push({ selector, test, asked, decls, props: rule.props, wrap: rule.wrap, scope, rule: from, base: rule.base, order: rule.order, weight: weigh(selector), boost: 0,
            // Where it stands among all: the shadow trees before the page and the layers in their order; what is important the other way round.
            place: important ? [1, scope.depth, -layer.rank, rule.order] : [0, -scope.depth, layer.rank, rule.order], pseudo: pseudoOf(selector),
            mode: !scope.name && isMode(selector, rule.decls), shadows })
        }
      })
    }
    // The browser's own rules for what lies in its top layer, which a page without scripts does not have.
    if (now.has('modal') || now.has('popover-open')) {
      for (const [name, text] of [['modal', 'position: fixed; overflow: auto; inset-block: 0; max-width: calc(100% - 6px - 2em); max-height: calc(100% - 6px - 2em)'],
        ['popover-open', 'display: block; position: fixed; inset: 0; width: fit-content; height: fit-content; margin: auto; border: solid; padding: 0.25em; overflow: auto; color: CanvasText; background-color: Canvas']]) {
        if (!now.has(name)) continue
        for (const node of now.get(name)) (node.now ||= new Set()).add(name)
        const selector = `:where([data-now~="${name}"])`
        units.push({ selector, test: selector, asked: '*', decls: declared(text), props: [], wrap: [], scope: scopes[0], rule: { id: ++id, important: false }, base: document.baseURI, order: 0, weight: 0, boost: 0,
          place: [0, -Infinity, 0, 0], pseudo: '', mode: false, shadows })
      }
    }
    const before = (a, b) => { for (let i = 0; i < 4; i++) if (a.place[i] !== b.place[i]) return a.place[i] - b.place[i]; return 0 }
    return units.sort(before)
  }

  // A selector of a shadow tree as one for the page, which reaches the same elements.
  const scoped = (selector, scope, byEl) => {
    const compounds = parse(selector), last = compounds[compounds.length - 1]
    const at = last.simples.findIndex((simple) => /^::slotted\(/.test(simple))
    if (at >= 0) {
      const what = last.simples[at].slice(10, -1), rest = last.simples.slice(at + 1).join('')
      const slot = joined([...compounds.slice(0, -1), { ...last, simples: last.simples.slice(0, at).length ? last.simples.slice(0, at) : ['slot'] }])
      const key = `${scope.name}-${++scope.slots}`
      let any = false
      for (const root of scope.roots) {
        for (const one of root.querySelectorAll(strip(slot))) {
          for (const el of one.assignedElements?.() || []) {
            const node = is(el, strip(what)) && byEl.get(el)
            if (node) { (node.slotted ||= new Set()).add(key); any = true }
          }
        }
      }
      return any ? `${onto(what, `:where([data-slotted~="${key}"])`)}${rest}` : ''
    }
    let gone = false
    const part = /^::part\((.*)\)$/, out = compounds.map(({ join, simples }) => {
      let host = false
      const mapped = simples.map((simple) => {
        const held = inner(simple)
        if (simple === ':host') { host = true; return `[data-host="${scope.name}"]` }
        if (held?.name === 'host') { host = true; return `[data-host="${scope.name}"]:is(${held.text})` }
        if (held?.name === 'host-context') { host = true; if (!scope.roots.some((root) => root.host.closest(held.text))) gone = true; return `[data-host="${scope.name}"]` }
        if (simple === ':root') gone = true
        const named = part.exec(simple)
        return named ? ` [part~="${named[1].trim()}"]` : simple
      })
      if (!host) {
        const before = mapped.findIndex((simple) => ELEMENTS.test(simple) || simple[0] === ' ')
        mapped.splice(before < 0 ? mapped.length : before, 0, `:where([data-in="${scope.name}"])`)
      }
      return { join, simples: mapped }
    })
    return gone ? '' : joined(out)
  }

  // The units that reach something in the copy, each strong enough to win where it won in the page.
  const settle = (units, copy) => {
    const kept = [], tokens = new Set()
    const own = (unit) => unit.decls.filter(({ name }) => name.startsWith('--')).map(({ name }) => name)
    for (const unit of units) if (unit.mode && (is(copy.documentElement, unit.test) || is(copy.body, unit.test))) for (const name of own(unit)) tokens.add(name)
    // Another look of the same tokens, not of some part that has a look of its own.
    for (const unit of units) if (unit.mode && own(unit).filter((name) => tokens.has(name)).length * 2 < own(unit).length) unit.mode = false
    for (const unit of units) {
      let reached = []
      try { reached = [...copy.querySelectorAll(unit.test)] } catch { if (!unit.mode) continue }
      if (unit.shadows && !unit.scope.name && !/\[part~=/.test(unit.selector) && reached.some((el) => el.hasAttribute('data-in'))) {
        const out = ':where(:not([data-in]))'
        unit.selector = onto(unit.selector, out)
        unit.test = onto(unit.test, out)
        reached = reached.filter((el) => !el.hasAttribute('data-in'))
      }
      if (!reached.length && !unit.mode) continue
      unit.reached = reached
      kept.push(unit)
    }
    const places = new Set(kept.map((unit) => unit.place.slice(0, 3).join()))
    if (places.size < 2) return kept
    const byElement = new Map()
    kept.forEach((unit, at) => {
      unit.at = at
      for (const el of unit.reached) {
        if (!byElement.has(el)) byElement.set(el, [])
        byElement.get(el).push(unit)
      }
    })
    // In the order in which the layers mean it, no rule may weigh less than one before it that says the same thing.
    const same = (a, b) => { for (let i = 0; i < 3; i++) if (a.place[i] !== b.place[i]) return false; return true }
    for (let turn = 0, again = true; again && turn < 6; turn++) {
      again = false
      for (const list of byElement.values()) {
        if (list.length < 2) continue
        const best = new Map()
        const meant = [...list].sort((a, b) => (same(a, b) ? a.weight - b.weight || a.at - b.at : a.at - b.at))
        for (const unit of meant) {
          const important = unit.decls.length > 0 && unit.decls.every((one) => one.important)
          let need = 0
          for (const name of unit.props) {
            const key = `${unit.pseudo} ${important} ${name}`, one = best.get(key)
            if (one && (one.sum > unit.weight + unit.boost || (one.sum === unit.weight + unit.boost && one.at > unit.at))) need = Math.max(need, one.sum + (one.at > unit.at ? 1 : 0) - unit.weight)
          }
          if (need > unit.boost) { unit.boost = Math.ceil(need / ID) * ID; again = true }
          for (const name of unit.props) {
            const key = `${unit.pseudo} ${important} ${name}`, sum = unit.weight + unit.boost, one = best.get(key)
            if (!one || sum > one.sum || (sum === one.sum && unit.at > one.at)) best.set(key, { sum, at: unit.at })
          }
        }
      }
    }
    for (const unit of kept) if (unit.boost) unit.selector = onto(unit.selector, ':not(#_)'.repeat(unit.boost / ID))
    return kept
  }

  // Nothing but one element, for a picture of what no page can say in words: a film, a map, another site's frame.
  let hiding = null
  const only = (n) => {
    if (hiding) { hiding(); hiding = null }
    if (n === null) return true
    const el = nodes.get(n), style = document.createElement('style'), was = el.getAttribute('style')
    style.textContent = 'html, html *, html *::before, html *::after { visibility: hidden !important }'
    document.documentElement.append(style)
    el.style.setProperty('visibility', 'visible', 'important')
    hiding = () => { style.remove(); was === null ? el.removeAttribute('style') : el.setAttribute('style', was) }
    return true
  }

  // --- the source ----------------------------------------------------------------------------------------------------

  const hints = () => {
    const out = {}
    for (const [n, el] of nodes) {
      let got = ''
      const hear = (event) => { got = event.detail }
      el.addEventListener('forge-says', hear, { once: true })
      el.dispatchEvent(new CustomEvent('forge-asks', { bubbles: true, composed: true }))
      el.removeEventListener('forge-says', hear)
      if (got) out[n] = JSON.parse(got)
    }
    return out
  }
  const told = () => {
    const named = (type) => {
      const it = type && (type.displayName || type.name || type.render?.displayName || type.render?.name || type.type?.displayName || type.type?.name)
      return typeof it === 'string' && it.length > 2 && /^[A-Z]/.test(it) ? it.replace(/^.*\((\w+)\)$/, '$1') : ''
    }
    const fiberOf = (el) => { const key = Object.keys(el).find((name) => /^__react(Fiber|InternalInstance)\$/.test(name)); return key && el[key] }
    const place = (stack) => String(stack?.stack || stack || '').split('\n').slice(1).map((line) => /\(?((?:https?|file|webpack-internal|rsc|about):[^)\s]+?|\/[^)\s]+?):\d+:\d+\)?\s*$/.exec(line)?.[1])
      .find((address) => address && !/node_modules|\/deps\/|react-(dom|jsx)|jsx-(dev-)?runtime|\/chunk-/.test(address)) || ''
    const react = (el) => {
      const fiber = fiberOf(el)
      if (!fiber) return null
      const owner = (one) => one?._debugOwner
      let up = fiber.return
      const between = []
      for (; up && typeof up.type !== 'string' && up.tag !== 3 && up.tag !== 4; up = up.return) between.push(up)
      const makes = owner(fiber), name = named(makes?.type) || (typeof makes?.name === 'string' ? makes.name : '')
      // What somebody hands to a component is not made by it: `App` for a text inside its <Card>.
      let above = up
      while (above && !(typeof above.type === 'string' && owner(above) && (owner(above) === makes || owner(above) === makes?.alternate))) above = above.return
      if (name && !above) return { component: name, file: fiber._debugSource?.fileName || place(fiber._debugStack) }
      if (makes) return null
      // Built for its visitors: most names are two or three letters that a tool chose.
      const found = between.map((one) => named(one.type)).filter((it) => /^[A-Z][a-z]{2,}[A-Za-z]+$/.test(it))
      return found.length ? { component: found[0] } : null
    }
    const vue = (el) => {
      const one = el.__vueParentComponent
      if (one) {
        if (one.subTree?.el !== el && one.vnode?.el !== el) return null
        const file = one.type?.__file || '', name = one.type?.name || one.type?.__name || file.split('/').pop().replace(/\.vue$/, '')
        return name ? { component: name, file } : null
      }
      const old = el.__vue__
      return old && old.$el === el && old.$options?.name ? { component: old.$options.name, file: old.$options.__file || '' } : null
    }
    const svelte = (el) => {
      const file = el.__svelte_meta?.loc?.file, above = el.parentElement?.__svelte_meta?.loc?.file
      return file && file !== above ? { component: file.split('/').pop().replace(/\.svelte$/, ''), file } : null
    }
    const angular = (el) => { const one = window.ng?.getComponent?.(el); return one ? { component: one.constructor.name.replace(/^_/, '') } : null }
    const astro = (el) => { const file = el.getAttribute?.('data-astro-source-file'); return file && file !== el.parentElement?.getAttribute('data-astro-source-file') ? { component: file.split('/').pop().replace(/\.\w+$/, ''), file } : null }
    document.addEventListener('forge-asks', (event) => {
      event.stopImmediatePropagation()
      const el = event.composedPath()[0]
      try {
        const found = react(el) || vue(el) || svelte(el) || angular(el) || astro(el)
        if (found) el.dispatchEvent(new CustomEvent('forge-says', { detail: JSON.stringify(found) }))
      } catch { /* a build that keeps this to itself */ }
    }, true)
    const some = (test) => { let i = 0; for (const el of document.querySelectorAll('*')) { if (test(el)) return true; if (++i > 400) return false } return false }
    if (window.__NEXT_DATA__ || window.next) return 'next'
    if (window.__NUXT__) return 'nuxt'
    if (document.querySelector('astro-island, [data-astro-cid], meta[name=generator][content^=Astro]')) return 'astro'
    if (window.__remixContext || window.__reactRouterContext) return 'react-router'
    if (some((el) => el.__vue_app__ || el.__vue__ || el.__vueParentComponent)) return 'vue'
    if (document.querySelector('[ng-version]')) return 'angular'
    if (some((el) => el.__svelte_meta || /\bsvelte-\w{5,}/.test(el.getAttribute('class') || ''))) return 'svelte'
    if (some((el) => Object.keys(el).some((name) => /^__react/.test(name)))) return 'react'
    return ''
  }
  // The routes that the page's own router knows, without those that need something put in.
  const ways = () => {
    const out = new Set()
    const add = (path) => { if (typeof path === 'string' && !/[:*[$?(]/.test(path)) out.add(`/${path.replace(/^\/+|\/+$/g, '')}`) }
    const attempt = (what) => { try { what() } catch { /* not this router */ } }
    attempt(() => (window.__BUILD_MANIFEST?.sortedPages || []).filter((path) => !/^\/_/.test(path)).forEach(add))
    attempt(() => { for (const el of document.querySelectorAll('*')) { const router = el.__vue_app__?.config.globalProperties.$router; if (router) { router.getRoutes().forEach((one) => add(one.path)); break } } })
    attempt(() => Object.values(window.__reactRouterManifest?.routes || {}).forEach((one) => { if (one.path && !one.parentId?.includes('/')) add(one.path) }))
    attempt(() => Object.keys(window.__TSR_ROUTER__?.routesByPath || {}).forEach(add))
    return [...out]
  }

  // The bar that a person takes screens with, in a page that forge shows (--visible).
  const bar = () => {
    if (window !== window.top || globalThis.forgeBar) return
    const put = () => {
      if (document.querySelector(BAR)) return
      const el = document.createElement(BAR), root = el.attachShadow({ mode: 'open' })
      el.style.cssText = 'position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 2147483647; display: block'
      root.innerHTML = `<style>
        form { display: flex; gap: 8px; align-items: center; margin: 0; padding: 8px 10px; border-radius: 12px; background: #17191e; color: #f4f5f7; font: 13px/1.3 system-ui, sans-serif; box-shadow: 0 6px 28px #0007 }
        input, button { font: inherit; border-radius: 7px; padding: 6px 10px; border: 1px solid #4a4f5a; background: #24272e; color: inherit }
        input { width: 180px } button { cursor: pointer } button[type=submit] { background: #f4f5f7; color: #17191e; border-color: #f4f5f7 }
        :focus-visible { outline: 2px solid #7ab0ff; outline-offset: 2px } output { max-width: 260px; opacity: .8 } output:empty { display: none } button:disabled { opacity: .5; cursor: default }
      </style><form aria-label="forge"><input aria-label="Name of this screen" placeholder="Name of this screen" /><button type="submit">Take this screen</button><button type="button">Done</button><output></output></form>`
      const form = root.querySelector('form'), [take, done] = root.querySelectorAll('button'), input = root.querySelector('input')
      form.addEventListener('submit', (event) => {
        event.preventDefault()
        take.disabled = true
        root.querySelector('output').textContent = 'Taking it…'
        globalThis.forgeSays(JSON.stringify({ do: 'take', name: input.value.trim() }))
      })
      done.addEventListener('click', () => { root.querySelector('output').textContent = 'Done.'; globalThis.forgeSays(JSON.stringify({ do: 'done' })) })
      // What is typed here is not for the page.
      for (const kind of ['keydown', 'keyup', 'keypress', 'pointerdown', 'mousedown', 'focusin']) el.addEventListener(kind, (event) => event.stopPropagation())
      globalThis.forgeBar = (text) => { take.disabled = false; input.value = ''; root.querySelector('output').textContent = text; return true }
      document.documentElement.append(el)
    }
    document.body ? put() : document.addEventListener('DOMContentLoaded', put, { once: true })
    // A framework that takes over the whole document may throw it out again.
    setInterval(() => { if (document.body && !document.querySelector(BAR)) put() }, 1000)
  }

  // --- the copy ------------------------------------------------------------------------------------------------------

  const numbered = (n) => document.querySelector(`[data-n="${n}"]`)
  const numberOf = (el) => Number(el.getAttribute('data-n'))
  const theirs = () => [document.documentElement, ...document.documentElement.querySelectorAll('[data-n]')].filter((el) => el.hasAttribute('data-n'))
  const away = (a, b, by = 1) => [0, 1, 2, 3].some((i) => Math.abs(a[i] - b[i]) > by)
  const off = (live) => {
    still()
    const values = new Map(), out = []
    let all = 0
    for (const el of theirs()) {
      const was = live.rows[numberOf(el)]
      if (!was) continue
      all += 1
      const now = measure(el, values)
      if (away(was, now)) out.push([numberOf(el), el.localName, (el.getAttribute('class') || '').slice(0, 80), was.slice(0, 4), now.slice(0, 4)])
    }
    return { all, off: out.length, first: out.slice(0, 20) }
  }

  // Wrappers that a browser would draw the same without: those are taken out, all at once, and whatever moves, or is dressed
  // otherwise, gets its own back.
  const PLAIN = { backgroundImage: 'none', boxShadow: 'none', filter: 'none', opacity: '1', clipPath: 'none', transform: 'none', perspective: 'none', maxWidth: 'none', maxHeight: 'none',
    overflowX: 'visible', overflowY: 'visible', contain: 'none', containerType: 'normal', isolation: 'auto', mixBlendMode: 'normal', willChange: 'auto', float: 'none' }
  const flatten = (units) => {
    const mapped = new Map(), parents = new Map(), flat = new Set()
    for (const el of document.body.querySelectorAll('*')) mapped.set(el, [...el.childNodes])
    mapped.set(document.body, [...document.body.childNodes])
    for (const [el, kids] of mapped) for (const kid of kids) parents.set(kid, el)
    const reach = (unit) => { try { return [...document.querySelectorAll(unit.test)] } catch { return [] } }
    const bound = new Set(), tells = new Set()              // those that a rule for another width dresses, or that hand on variables
    for (const unit of units) {
      const says = !/^\*/.test(unit.test) && unit.decls.some((one) => one.startsWith('--') && !one.startsWith('--tw-'))
      if (unit.wrap.length || says) for (const el of reach(unit)) (unit.wrap.length ? bound : tells).add(el)
    }
    for (const el of mapped.keys()) {
      const parent = parents.get(el)
      if (!parent || el === document.body || bound.has(el) || tells.has(el)) continue
      if (!/^(div|span|slot|picture)$/.test(el.localName) && !el.localName.includes('-')) continue
      if ([...el.attributes].some(({ name, value }) => !/^(class|style|data-n|data-in)$/.test(name) && !(name === 'id' && !document.querySelector(`[for="${CSS.escape(value)}"]`))) || /--/.test(el.getAttribute('style') || '')) continue
      const kids = mapped.get(el), elements = kids.filter((kid) => kid.nodeType === 1), words = kids.some((kid) => kid.nodeType === 3 && !blank(kid.data))
      if (!kids.length) continue
      const cs = getComputedStyle(el)
      if (cs.display !== 'contents' && (words ? elements.length || mapped.get(parent).length > 1 : elements.length !== 1)) continue
      if (paints(cs) || said(el, '::before') || said(el, '::after') || Object.entries(PLAIN).some(([name, value]) => cs[name] !== value)) continue
      if (['Top', 'Right', 'Bottom', 'Left'].some((side) => px(cs[`border${side}Width`]) || px(cs[`padding${side}`]) || px(cs[`margin${side}`]))) continue
      flat.add(el)
    }
    if (!flat.size) return 0
    const spread = (el) => mapped.get(el).flatMap((kid) => (flat.has(kid) ? spread(kid) : [kid]))
    const lay = () => {
      for (const el of mapped.keys()) {
        if (flat.has(el)) continue
        const kids = spread(el)
        if (kids.length !== el.childNodes.length || kids.some((kid, i) => kid !== el.childNodes[i])) el.replaceChildren(...kids)
      }
      still()
    }
    const HANDED = ['color', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'textAlign', 'textTransform', 'whiteSpace', 'visibility', 'pointerEvents', 'cursor', 'fill', 'listStyleType']
    const read = () => new Map([...mapped.keys()].filter((el) => !flat.has(el)).map((el) => {
      const box = el.getBoundingClientRect(), cs = getComputedStyle(el), range = document.createRange()
      const text = spread(el).filter((kid) => kid.nodeType === 3 && parents.get(kid) !== el).map((kid) => { range.selectNodeContents(kid); const at = range.getBoundingClientRect(); return `${Math.round(at.x)} ${Math.round(at.y)} ${Math.round(at.width)}` }).join()
      return [el, { box: [box.x, box.y, box.width, box.height], look: HANDED.map((name) => cs[name]).join('|') + text }]
    }))
    const asks = [...new Set(units.map((unit) => unit.test))].map((test) => ({ test }))
    const sets = () => asks.map((one) => new Set(reach(one)))
    const were = read(), had = sets()
    // The wrappers around an element, and beside it, that are out: one of them held it.
    const around = (el) => {
      const found = []
      for (let at = el; at && at !== document.body; at = parents.get(at)) {
        const up = parents.get(at)
        if (flat.has(up)) found.push(up)
        else if (found.length) break
      }
      return found
    }
    const beside = (el) => {
      const found = []
      for (let at = el, up = 0; at && at !== document.body && up < 4; at = parents.get(at), up++) for (const kid of mapped.get(parents.get(at)) || []) if (flat.has(kid)) found.push(kid)
      return found
    }
    for (let turn = 0; turn < 14 && flat.size; turn++) {
      lay()
      const back = new Set(), now = read()
      const moved = [...now].filter(([el, one]) => { const was = were.get(el); return was && (was.look !== one.look || was.box.some((side, i) => Math.abs(side - one.box[i]) > 0.5)) }).map(([el]) => el)
      const wrong = new Set(moved.filter((el) => !moved.includes(parents.get(el))))
      sets().forEach((set, i) => {
        for (const el of set) if (!had[i].has(el)) wrong.add(el)
        for (const el of had[i]) if (!set.has(el) && !flat.has(el)) wrong.add(el)
      })
      if (!wrong.size && !moved.length) return flat.size
      for (const el of wrong) for (const one of around(el)) back.add(one)
      if (!back.size) for (const el of [...wrong, ...moved]) for (const one of [...around(el), ...beside(el)]) back.add(one)
      if (!back.size) for (const el of moved) for (const kid of flat) if (el.contains(parents.get(kid))) back.add(kid)
      if (!back.size) flat.clear()
      for (const el of back) flat.delete(el)
    }
    flat.clear()
    lay()
    return 0
  }

  // What is dressed otherwise than in the live page says so itself.
  const mend = (live) => {
    let mended = 0
    const values = new Map(), list = theirs()
    for (const el of list) {
      const was = live.rows[numberOf(el)]
      if (!was) continue
      const now = measure(el, values), all = [...values.keys()]
      const lies = el.style.zIndex === OVER                                    // where the browser's top layer would be
      const other = LOOK.filter((name, i) => live.values[was[4 + i]] !== all[now[4 + i]] && !(lies && name === 'z-index'))
      if (!other.length) continue
      if (++mended > 600) break
      const still = other.filter((name) => { const at = LOOK.indexOf(name); el.style.setProperty(name, live.values[was[4 + at]]); return getComputedStyle(el).getPropertyValue(name) !== live.values[was[4 + at]] })
      for (const name of still) if (!/^(display|position|float|z-index)$/.test(name)) el.style.setProperty(name, live.values[was[4 + LOOK.indexOf(name)]], 'important')
    }
    // One that still has another size, in a place that is right: it gets the size.
    for (const el of list) {
      const was = live.rows[numberOf(el)], cs = was && getComputedStyle(el)
      if (!was || cs.display === 'inline' || cs.display === 'contents' || (el instanceof SVGElement && el.localName !== 'svg') || /^(html|body)$/.test(el.localName)) continue
      const box = el.getBoundingClientRect()
      const [wide, high] = [Math.abs(box.width - was[2]) > 1, Math.abs(box.height - was[3]) > 1]
      if ((!wide && !high) || mended > 600 || cs.transform !== 'none') continue
      mended += 1
      el.style.setProperty('box-sizing', 'border-box')
      if (wide) for (const name of ['width', 'min-width', 'max-width']) el.style.setProperty(name, name === 'width' ? `${was[2]}px` : name === 'min-width' ? '0' : 'none')
      if (high) for (const name of ['height', 'min-height', 'max-height']) el.style.setProperty(name, name === 'height' ? `${was[3]}px` : name === 'min-height' ? '0' : 'none')
    }
    return mended
  }

  // The stylesheet, without what nothing on the page asks for.
  const sheet = (work, units, markup) => {
    const inlineText = markup, lines = []
    const reached = units.filter((unit) => { if (unit.mode) return true; try { return document.querySelector(unit.test) } catch { return true } })
    const last = new Map()
    reached.forEach((unit, i) => last.set(`${unit.wrap.join()}|${unit.selector}|${unit.decls.join()}`, i))       // said twice: the last one counts
    const rules = []
    reached.forEach((unit, i) => {
      if (last.get(`${unit.wrap.join()}|${unit.selector}|${unit.decls.join()}`) !== i) return
      const one = rules[rules.length - 1]
      if (one && one.rule === unit.rule && one.wrap.join() === unit.wrap.join()) one.selectors.push(unit.selector)
      else rules.push({ rule: unit.rule, wrap: unit.wrap, selectors: [unit.selector], decls: unit.decls })
    })
    const tall = work.height > work.window
    const vh = (text) => (tall ? text.replace(/(?<![\w.-])(\d*\.?\d+)[dsl]?v[hb]\b/g, (_, n) => `${Math.round(n * work.window) / 100}px`) : text)
    const text = rules.map((one) => one.decls.join(';')).join(';') + inlineText
    // A variable that nothing reads says nothing, but for the page's own tokens.
    const asked = new Set(names(text + Object.values(work.frames).join(), VARS))
    const root = (selectors) => selectors.some((one) => /^(:root|html|:host|\.|\[data-)/.test(one))
    for (const [name, { value, inherits }] of Object.entries(work.properties)) if (asked.has(name)) lines.push([inherits, `  ${name}: ${value ?? 'initial'};`])
    let out = ''
    const said = (which, head) => { const list = lines.filter(([inherits]) => inherits === which); if (list.length) out += `${head} {\n${list.map(([, line]) => line).join('\n')}\n}\n` }
    said(true, ':root')
    said(false, '*, ::before, ::after')
    let open = []
    for (const { wrap, selectors, decls } of rules) {
      const own = decls.filter((one) => !one.startsWith('--tw-') || asked.has(one.split(':')[0]) || root(selectors))
      if (!own.length) continue
      let shared = 0
      while (shared < open.length && shared < wrap.length && open[shared] === wrap[shared]) shared++
      while (open.length > shared) { open.pop(); out += `${'  '.repeat(open.length)}}\n` }
      while (open.length < wrap.length) { out += `${'  '.repeat(open.length)}${wrap[open.length]} {\n`; open.push(wrap[open.length]) }
      const pad = '  '.repeat(open.length)
      out += `${pad}${selectors.join(`,\n${pad}`)} {\n${own.map((one) => `${pad}  ${vh(one)};`).join('\n')}\n${pad}}\n`
    }
    while (open.length) { open.pop(); out += `${'  '.repeat(open.length)}}\n` }
    const named = (name) => new RegExp(`(?<![\\w-])${name.replace(/[^\w-]/g, '\\$&')}(?![\\w-])`).test(text)
    for (const [name, frames] of Object.entries(work.frames)) if (named(name)) out += `${vh(frames)}\n`
    for (const one of work.others) if (named(one.name)) out += `${one.text}\n`
    return (work.fonts.length ? `${work.fonts.join('\n')}\n` : '') + out
  }

  // The copy as text: one line for each thing that stands on a line of its own.
  const BLOCKS = /^(block|flex|grid|table|flow-root|list-item|table-row|table-row-group|table-header-group|table-footer-group|table-cell|none)$/
  const text = (el, numbers, depth) => {
    const drawing = el.namespaceURI === 'http://www.w3.org/2000/svg', tag = drawing ? el.nodeName : el.localName
    const attrs = [...el.attributes].filter(({ name }) => name !== 'data-n' || numbers).map(({ name, value }) => attribute(name, value)).join('')
    if (VOID.test(tag) && !drawing) return `<${tag}${attrs} />`
    const kids = [...el.childNodes].filter((kid) => kid.nodeType === 1 || kid.nodeType === 3)
    if (!kids.length) return drawing ? `<${tag}${attrs} />` : `<${tag}${attrs}></${tag}>`
    const cs = getComputedStyle(el), lines = !drawing && !kids.some((kid) => kid.nodeType === 3 && !blank(kid.data)) && kids.some((kid) => kid.nodeType === 1) && !/^(pre|textarea|select)$/.test(tag) &&
      (/flex|grid/.test(cs.display) || (/^collapse/.test(cs.whiteSpaceCollapse || 'collapse') && !/pre/.test(cs.whiteSpace) &&
        kids.every((kid) => kid.nodeType === 3 || BLOCKS.test(getComputedStyle(kid).display) || /absolute|fixed/.test(getComputedStyle(kid).position)))) &&
      !kids.some((kid) => kid.nodeType === 3 && kid.data.includes('\u00a0'))
    const pad = `\n${'  '.repeat(depth + 1)}`
    const inside = lines ? kids.filter((kid) => kid.nodeType === 1).map((kid) => pad + text(kid, numbers, depth + 1)).join('') + `\n${'  '.repeat(depth)}`
      : kids.map((kid) => (kid.nodeType === 3 ? escape(kid.data) : text(kid, numbers, depth + 1))).join('')
    return `<${tag}${attrs}>${/^(pre|textarea|listing)$/.test(tag) && inside[0] === '\n' ? '\n' : ''}${inside}</${tag}>`
  }
  const pathOf = (el) => {
    const parts = []
    for (let at = el; at && at !== document.documentElement; at = at.parentElement) {
      const same = at.parentElement ? [...at.parentElement.children].filter((one) => one.localName === at.localName) : []
      parts.unshift(at.localName + (same.length > 1 ? `:nth-of-type(${same.indexOf(at) + 1})` : ''))
    }
    return parts.join(' > ')
  }
  // The copy gets all of the rules first, and its files load.
  let work = null
  const begin = (given) => {
    work = given
    const style = document.createElement('style')
    style.textContent = sheet(work, work.units, document.documentElement.outerHTML)
    document.head.append(style)
    return true
  }
  // Once every font and picture of the copy is there, and it has been drawn.
  const ready = async () => {
    const wait = (what) => Promise.race([what, new Promise((done) => setTimeout(done, 4000))])
    document.body?.getBoundingClientRect()
    await wait(document.fonts.ready)
    await wait(Promise.all([...document.images].map((one) => one.decode().catch(() => null))))
    await wait(document.fonts.ready)
    await wait(new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    return true
  }
  const finish = () => {
    still()
    let mended = mend(work)
    const flat = work.tidy === false ? 0 : flatten(work.units)
    if (flat) mended += mend(work)
    const paths = theirs().map((el) => [numberOf(el), pathOf(el)])
    const markup = (numbers) => {
      const body = text(document.body, numbers, 1), html = document.documentElement
      const attrs = [...html.attributes].filter(({ name }) => name !== 'data-n' || numbers).map(({ name, value }) => attribute(name, value)).join('')
      return { attrs, body }
    }
    const plain = markup(false)
    return { ...plain, numbered: markup(true), css: sheet(work, work.units, plain.body + plain.attrs), flat, mended, elements: paths.length, paths }
  }

  // --- pictures ------------------------------------------------------------------------------------------------------

  const pictured = async (address) => { const image = new Image(); image.src = address; await image.decode(); return image }
  const drawn = (image, w, h) => {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const pen = canvas.getContext('2d', { willReadFrequently: true })
    pen.drawImage(image, 0, 0, w, h)
    return { canvas, pen }
  }
  const differ = async (one, two) => {
    const [a, b] = await Promise.all([pictured(one), pictured(two)])
    const w = Math.min(a.width, b.width), h = Math.min(a.height, b.height), whole = Math.max(a.width, b.width) * Math.max(a.height, b.height)
    const [x, y] = [a, b].map((image) => { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; const pen = canvas.getContext('2d', { willReadFrequently: true }); pen.drawImage(image, 0, 0); return pen.getImageData(0, 0, w, h).data })
    let other = whole - w * h
    for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 48) other += 1
    return other / whole
  }
  // Pictures of one page, one under the other, as one.
  const stitch = async (addresses, w, h) => {
    const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')
    canvas.width = w
    canvas.height = h
    let y = 0
    for (const image of await Promise.all(addresses.map(pictured))) { pen.drawImage(image, 0, y); y += image.height }
    return canvas.toDataURL('image/png')
  }
  const smaller = async (address, most) => {
    const image = await pictured(address)
    let side = Math.min(1, 2400 / Math.max(image.width, image.height))
    for (let i = 0; i < 6; i++, side *= 0.75) {
      const data = drawn(image, Math.max(1, Math.round(image.width * side)), Math.max(1, Math.round(image.height * side))).canvas.toDataURL('image/webp', 0.86)
      if (data.length * 0.75 < most) return data
    }
    return null
  }

  return { begin, blob, fill, only, bar, says, facts, roll, top, rest, face, dark, wear, gather, dress, undress, needs, ready, take, hints, told, ways, finish, off, differ, stitch, smaller, hovered, numbered: (n) => numbered(n)?.outerHTML }
})()
