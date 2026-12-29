// The search within a page (kit/find.js), which the app's own window has for its panels and for an extension's page.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerFind, Finder, findIn, fold, markedWords, MOST_FOUND, rangeOf, readPage } from '../../../internal/extensions/kit/find.js'

const page = (html) => {
  document.body.innerHTML = html
  return document.body
}
const textOf = (html) => readPage([page(html)]).text
const place = { left: 40, right: 80, top: 100, bottom: 120, width: 40, height: 20 }

beforeEach(() => {
  Range.prototype.getBoundingClientRect = () => place // jsdom measures nothing
})
afterEach(() => {
  delete Range.prototype.getBoundingClientRect
  delete Range.prototype.getClientRects
  document.getSelection().removeAllRanges()
  document.body.replaceChildren()
  vi.useRealTimers()
})

describe('what a search takes for the same', () => {
  it('is small and large letters, accents, quotes and dashes, each in its place', () => {
    for (const [text, folded] of [
      ['Ship It', 'ship it'],
      ['Perché È così', 'perche e cosi'],
      ['Straße, Ørsted, naïve', 'straße, ørsted, naive'],
      ['“quoted” isn’t 3–4', '"quoted" isn\'t 3-4'],
      ['İstanbul ﬁne 日本 🙂', 'istanbul ﬁne 日本 🙂'],
    ]) {
      expect(fold(text)).toBe(folded)
      expect(fold(text)).toHaveLength(text.length)
    }
  })
})

describe('what a page says', () => {
  it('is what shows: a line for each block, its blanks as one, and its parts together', () => {
    expect(textOf('<h1>The  run</h1><p>add <b>au</b>th:\n  <a href="#">routes</a></p><ul><li>one</li><li>two<br>three</li></ul>')).toBe('the run\nadd auth: routes\none\ntwo\nthree\n')
    expect(textOf('<pre style="white-space: pre">first\n  second</pre>')).toBe('first\nsecond\n')
  })

  it('has nothing of what is hidden, of fields, of drawings, of a terminal and of another page', () => {
    const hidden = [
      '<p hidden>no</p>',
      '<p style="display: none">no</p>',
      '<p style="visibility: hidden">no</p>',
      '<span class="sr-only">no</span>',
      '<i aria-hidden="true">no</i>',
      '<textarea>no</textarea>',
      '<select><option>no</option></select>',
      '<svg><text>no</text></svg>',
      '<style>no {}</style>',
      '<script type="none">no</script>',
      '<div data-terminal>no</div>',
      '<div data-unfound>no</div>',
      '<details><summary>More</summary><p>no</p></details>',
    ]
    expect(textOf(`<p>yes</p>${hidden.join('')}<details open><summary>Open</summary><p>shown</p></details>`)).toBe('yes\nmore\nopen\nshown\n')
  })

  it('has what stands in open shadow roots, where it shows', () => {
    page('<p>before <x-card><b slot="name">the name</b>left out</x-card> after</p>')
    const root = document.querySelector('x-card').attachShadow({ mode: 'open' })
    root.innerHTML = '<style>b {}</style><div>card of <slot name="name"></slot><slot name="more">nothing more</slot></div>'
    const read = readPage([document.body])
    expect(read.text).toBe('before \ncard of \nthe name\nnothing more\nafter\n')
    expect(read.roots).toEqual([root])
  })
})

describe('the places that have the words', () => {
  const found = (html, words, most) => {
    const read = readPage([page(html)])
    return findIn(read, words, most).map((match) => rangeOf(read, match).toString())
  }

  it('may go over the parts of a line and its blanks, and not from one block into the next', () => {
    expect(found('<p>Router(<b>pre</b><i>fix</i>="/auth")</p>', 'prefix=')).toEqual(['prefix='])
    expect(found('<p>two\n   words, two <b>words</b></p>', ' two  words ')).toEqual([])
    expect(found('<p>two\n   words, two <b>words</b></p>', 'two  words')).toEqual(['two\n   words', 'two words'])
    expect(found('<p>one</p><p>two</p>', 'one two')).toEqual([])
    expect(found('<p>L’été</p>', "l'ete")).toEqual(['L’été'])
  })

  it('are none for nothing, and as many as are asked for', () => {
    expect(found('<p>a b</p>', ' ')).toEqual([])
    expect(found('<p>aaaaa</p>', 'aa')).toEqual(['aa', 'aa'])
    expect(found(`<p>${'x '.repeat(20)}</p>`, 'x', 7)).toHaveLength(7)
    expect(MOST_FOUND).toBe(1000)
  })
})

describe('going from one to the next', () => {
  const rows = (...words) => words.map((word) => `<p>${word}</p>`).join('')
  const at = (finder) => [finder.at, finder.count]

  it('goes on from where one is, and says when there is none after it', () => {
    const finder = new Finder(page(rows('a run', 'a plan', 'a run', 'the last run')))
    finder.look('run')
    expect(at(finder)).toEqual([-1, 3])
    expect(finder.go('here')).toBe(true)
    expect(at(finder)).toEqual([0, 3])
    expect(finder.spot).toBe(place)
    expect([finder.go('next'), finder.go('next'), finder.go('next')]).toEqual([true, true, false])
    expect(at(finder)).toEqual([2, 3])
    expect(finder.go('before')).toBe(true)
    expect(at(finder)).toEqual([1, 3])
    finder.go('first')
    expect(finder.go('before')).toBe(false)
    finder.go('last')
    expect(at(finder)).toEqual([2, 3])
    // More letters of the same words: one stays where one is.
    finder.look('run ')
    finder.look('last')
    finder.go('here')
    expect(at(finder)).toEqual([0, 1])
    finder.leave()
    expect(at(finder)).toEqual([-1, 1])
    finder.look('nothing')
    expect([finder.go('here'), finder.go('next'), finder.go('before'), ...at(finder)]).toEqual([false, false, false, -1, 0])
    finder.close()
  })

  it('begins at the words that are marked, and leaves those that one was at marked', () => {
    page(rows('one', 'two', 'one', 'one'))
    const third = document.querySelectorAll('p')[2].firstChild
    document.getSelection().setBaseAndExtent(third, 0, third, 3)
    const marked = markedWords()
    expect(marked).toEqual({ words: 'one', node: third, offset: 0 })
    const finder = new Finder(document.body)
    finder.from(marked)
    finder.look('one')
    finder.go('here')
    expect(at(finder)).toEqual([1, 3])
    finder.go('next')
    finder.close()
    expect(document.getSelection().toString()).toBe('one')
    expect(document.getSelection().anchorNode).toBe(document.querySelectorAll('p')[3].firstChild)
    expect(at(finder)).toEqual([-1, 0])
    document.getSelection().selectAllChildren(document.body)
    expect(markedWords()).toBeNull() // more than a line
  })

  it('reads the page again as it changes, stays at its place, and at none when that is gone', async () => {
    vi.useFakeTimers()
    const changed = vi.fn()
    const finder = new Finder(page(rows('a run', 'a run')), undefined, changed)
    finder.look('run')
    finder.go('last')
    document.body.prepend(Object.assign(document.createElement('p'), { textContent: 'a new run' }))
    await vi.advanceTimersByTimeAsync(249)
    expect(at(finder)).toEqual([1, 2])
    await vi.advanceTimersByTimeAsync(1)
    expect(at(finder)).toEqual([2, 3])
    expect(changed).toHaveBeenCalledOnce()
    document.body.lastChild.remove()
    await vi.advanceTimersByTimeAsync(5000)
    expect(at(finder)).toEqual([-1, 2])
    expect(finder.go('next')).toBe(true)
    // What says that it is no part of the page changes nothing.
    changed.mockClear()
    const bar = Object.assign(document.createElement('div'), { textContent: 'run' })
    bar.setAttribute('data-unfound', '')
    document.body.append(bar)
    await vi.advanceTimersByTimeAsync(5000)
    changed.mockClear()
    bar.append('1 of 2')
    await vi.advanceTimersByTimeAsync(5000)
    expect(changed).not.toHaveBeenCalled()
    finder.close()
  })

  it('goes on, and ends, in a page whose words are gone by then', () => {
    const finder = new Finder(page(rows('a long line of a run', 'a run')))
    const [first, last] = [...document.querySelectorAll('p')].map((row) => row.firstChild)
    finder.look('run')
    finder.go('here')
    first.data = 'run'
    expect(finder.go('next')).toBe(true)
    expect([...at(finder), document.getSelection().anchorNode]).toEqual([1, 2, last])
    last.data = 'a'
    finder.close()
    expect(at(finder)).toEqual([-1, 0])
  })

  it('scrolls to a place out of sight, and shows words behind their "…" for as long as one is there', () => {
    page(`
      <p style="overflow: hidden; text-overflow: ellipsis">a long title of a run</p>
      <p style="overflow: hidden; -webkit-line-clamp: 2; height: 40px; line-height: 20px">many lines about a run</p>
      <section style="overflow-y: auto"><p>a run</p></section>`)
    const [title, lines, list, last] = document.querySelectorAll('p, section')
    const box = (el, [left, top, width, height], inside = {}) => {
      el.getBoundingClientRect = () => new DOMRect(left, top, width, height)
      for (const [name, value] of Object.entries({ offsetHeight: height, clientWidth: width, clientHeight: height, scrollWidth: width, scrollHeight: height, ...inside })) Object.defineProperty(el, name, { value })
    }
    box(title, [0, 0, 100, 20], { scrollWidth: 300 })
    box(lines, [0, 20, 100, 40], { scrollHeight: 120 })
    box(list, [0, 60, 100, 200], { scrollHeight: 900 })
    // What is behind the "…" stands where that begins, with no width, until it is gone: as in WebKit.
    let line = new DOMRect(10, 82, 20, 16)
    const words = new Map([
      [title, () => (title.style.textOverflow === 'clip' ? new DOMRect(240, 2, 20, 16) : new DOMRect(78, 2, 0, 16))],
      [lines, () => line],
      [last, () => new DOMRect(10, 700, 20, 16)],
    ])
    Range.prototype.getBoundingClientRect = function () {
      return words.get(this.startContainer.parentElement)()
    }
    Range.prototype.getClientRects = function () {
      return [this.getBoundingClientRect()]
    }
    const stands = () => [title.style.textOverflow, title.scrollLeft, lines.style.webkitLineClamp, lines.scrollTop, list.scrollTop]
    const finder = new Finder(document.body)
    finder.look('run')
    finder.go('first')
    expect(stands()).toEqual(['clip', 200, '2', 0, 0]) // in the middle of its line
    finder.go('next')
    expect(stands()).toEqual(['ellipsis', 0, 'none', 40, 0]) // two lines on, on the last that shows
    expect(lines.style.maxHeight).toBe('40px') // no higher than it was
    finder.go('next')
    expect(stands()).toEqual(['ellipsis', 0, '2', 0, 548])
    expect(lines.style.maxHeight).toBe('')
    line = new DOMRect(94, 42, 0, 16) // at the end of the last line that shows
    finder.go('before')
    expect(stands()).toEqual(['ellipsis', 0, 'none', 0, 548])
    line = new DOMRect(10, 42, 20, 16) // at its beginning, and it is seen
    finder.go('first')
    finder.go('next')
    expect(stands()).toEqual(['ellipsis', 0, '2', 0, 548])
    finder.go('first')
    finder.look('about')
    expect(stands()).toEqual(['ellipsis', 0, '2', 0, 548])
    finder.go('here')
    finder.close()
    expect(stands()).toEqual(['ellipsis', 0, '2', 0, 548])
  })

  it('hears what changes in a shadow root', async () => {
    vi.useFakeTimers()
    page('<x-card></x-card>')
    const root = document.querySelector('x-card').attachShadow({ mode: 'open' })
    root.innerHTML = '<p>a run</p>'
    const finder = new Finder(document.body)
    finder.look('run')
    root.append(Object.assign(document.createElement('p'), { textContent: 'a run' }))
    await vi.advanceTimersByTimeAsync(300)
    expect(finder.count).toBe(2)
    finder.close()
  })

  it('looks for other words in the page as it is now, not as it was read last', () => {
    const finder = new Finder(page(rows('one')))
    finder.look('o')
    document.body.insertAdjacentHTML('beforeend', rows('on', 'one'))
    finder.look('on')
    expect(finder.count).toBe(3)
    finder.close()
  })
})

describe('what is lit', () => {
  const lit = () => [...CSS.highlights].map(([name, ranges]) => [name, [...ranges].map(String), ranges.priority ?? 0])
  const takesSheets = (root) => Object.defineProperty(root, 'adoptedStyleSheets', { value: [], writable: true, configurable: true })
  // The module makes its rule and its sets once, for the page that it is in: each test has a page of its own.
  const finderIn = async (vendor) => {
    vi.spyOn(navigator, 'vendor', 'get').mockReturnValue(vendor)
    vi.resetModules()
    return new (await import('../../../internal/extensions/kit/find.js')).Finder(document.body)
  }

  beforeEach(() => {
    vi.stubGlobal('CSS', { highlights: new Map() })
    vi.stubGlobal('Highlight', Set)
    vi.stubGlobal('CSSStyleSheet', class {
      replaceSync = (rules) => (this.rules = rules)
    })
    takesSheets(document)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    delete document.adoptedStyleSheets
  })

  it('is every match, and above them the one that one is at, by a rule in each root that was read', async () => {
    page('<p>a run</p><x-card></x-card>')
    const root = takesSheets(document.querySelector('x-card').attachShadow({ mode: 'open' }))
    root.innerHTML = '<p>its run</p>'
    const finder = await finderIn('Apple Computer, Inc.')
    finder.look('run')
    finder.go('last')
    expect(lit()).toEqual([['found', ['run', 'run'], 0], ['found-here', ['run'], 1]])
    expect(document.adoptedStyleSheets).toHaveLength(1)
    expect(document.adoptedStyleSheets[0].rules).toContain('::highlight(found-here)')
    expect(root.adoptedStyleSheets).toEqual(document.adoptedStyleSheets)
    // The sets stay: WebKit leaves on the screen what was in one that another takes the place of.
    const sets = [...CSS.highlights.values()]
    finder.look('a run')
    expect(lit()).toEqual([['found', ['a run'], 0], ['found-here', [], 1]])
    finder.close()
    expect(lit()).toEqual([['found', [], 0], ['found-here', [], 1]])
    expect([...CSS.highlights.values()]).toEqual(sets)
  })

  // WebKit draws no ground for words whose box is no element's own: the element that they stand in does (kit/found.js).
  describe('where words have a box of their own', () => {
    const STANDS = `
      <p>a run</p><button>a run in a key</button><div style="display: flex;">a run in a row</div>
      <div style="display: -webkit-box;">a run cut off</div><section>a run beside <div>a run, a block</div></section>
      <button><span>a run in a span</span></button><nav>a run beside <b>words</b><i style="position: absolute">and a lamp</i></nav>`
    const grounds = () => [...document.body.querySelectorAll('[style*="--fd-"]')].map((el) => [el.localName, el.style.backgroundImage.match(/--[a-z-]+(?=\), )/g).join(' ')])
    const byBrowser = () => [...CSS.highlights.get('found')].map((range) => range.startContainer.parentElement.localName)

    beforeEach(() => {
      Range.prototype.getClientRects = () => [place]
    })
    afterEach(() => {
      delete Range.prototype.getClientRects
    })

    it('has the element draw it in WebKit, the browser all others, and nothing stays of it', async () => {
      const before = page(STANDS).innerHTML
      const finder = await finderIn('Apple Computer, Inc.')
      finder.look('run')
      expect(finder.count).toBe(8)
      expect(grounds()).toEqual([['button', '--fd-found'], ['div', '--fd-found'], ['div', '--fd-found'], ['section', '--fd-found']])
      expect(byBrowser()).toEqual(['p', 'div', 'span', 'nav'])
      const key = document.querySelector('button')
      expect(key.style).toMatchObject({ backgroundPosition: '40px 100px', backgroundSize: '40px 20px', backgroundRepeat: 'no-repeat', backgroundAttachment: 'local' })
      finder.go('first')
      expect(byBrowser()).toHaveLength(4)
      expect([...CSS.highlights.get('found-here')]).toHaveLength(1)
      finder.go('next')
      expect(grounds()[0]).toEqual(['button', '--fd-found-veil --fd-term-yellow'])
      expect([...CSS.highlights.get('found-here')]).toHaveLength(0)
      finder.go('next')
      expect(grounds().slice(0, 2)).toEqual([['button', '--fd-found'], ['div', '--fd-found-veil --fd-term-yellow']])
      finder.close()
      expect(document.body.innerHTML.replaceAll(' style=""', '')).toBe(before)
    })

    it('leaves the element what it draws itself, and makes words that nobody can mark ones that can be', async () => {
      const picture = 'linear-gradient(rgb(0, 0, 0), rgb(255, 255, 255))'
      page(`<button style="background-image: ${picture} !important">a run</button><p style="-webkit-user-select: none">a run</p>`)
      const finder = await finderIn('Apple Computer, Inc.')
      const [key, words] = document.body.children
      finder.look('run')
      expect(key.style.backgroundImage).toBe(`linear-gradient(var(--fd-found), var(--fd-found)), ${picture}`)
      expect(words.style.webkitUserSelect).toBe('text')
      finder.look('nothing')
      expect(key.getAttribute('style')).toBe(`background-image: ${picture} !important;`)
      expect(words.style.webkitUserSelect).toBe('none')
      finder.close()
    })

    it('leaves it all to a browser that can', async () => {
      const before = page(STANDS).innerHTML
      const finder = await finderIn('Google Inc.')
      finder.look('run')
      expect(byBrowser()).toHaveLength(8)
      expect(document.body.innerHTML).toBe(before)
      finder.close()
    })
  })
})

describe('the answer of an extension’s page', () => {
  it('is a count, where one is, whether there was somewhere to go, and where that stands as shares of the page', () => {
    page('<p>a run</p><p>a plan</p><p>a run</p>')
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(400)
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(200)
    const spot = { left: 0.1, right: 0.2, top: 0.5, bottom: 0.6 }
    expect(answerFind({ words: 'run' })).toEqual({ count: 2, at: -1, went: false, spot: null })
    expect(answerFind({ words: 'run', to: 'here' })).toEqual({ count: 2, at: 0, went: true, spot })
    expect(answerFind({ words: 'run', to: 'next' })).toMatchObject({ at: 1, went: true })
    expect(answerFind({ words: 'run', to: 'next' })).toMatchObject({ at: 1, went: false })
    expect(answerFind({ words: 'run' })).toMatchObject({ at: 1, went: false }) // the app asks what became of it
    expect(answerFind({ words: 'run', to: 'none' })).toEqual({ count: 2, at: -1, went: false, spot: null })
    expect(answerFind({ words: 'plan', to: 'here' })).toMatchObject({ count: 1, at: 0, went: true })
    expect(answerFind({ over: true })).toEqual({})
    expect(document.getSelection().toString()).toBe('plan')
    expect(answerFind({ over: true })).toEqual({})
  })
})
