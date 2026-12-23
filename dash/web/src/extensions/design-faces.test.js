// A part of what an element says, in another colour or as a link: written among its other words, and taken back.
import { describe, expect, it } from 'vitest'
import { fakeBridge } from './fake-bridge.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { refreshAll } from '../../../internal/extensions/builtin/design/doc/components.js'
import { apartWords, colorWords, faceOf, lineLink, linkWords, plainWords, wordsAt } from '../../../internal/extensions/builtin/design/doc/faces.js'
import { decode, elements, find, isText, outer, Page } from '../../../internal/extensions/builtin/design/doc/markup.js'

const FILE = 'frames/home.html'
// draftOf is a page with a <p> in it, as a draft has one.
function draftOf(inner) {
  let page = Page.of(`<body>\n  <p>${inner}</p>\n</body>\n`)
  const root = () => elements(elements(page.root)[0])[0]
  return { page: () => page, edit: (_, edits) => (page = page.edit(edits)), key: root().key, root, inner: () => page.text.slice(root().open, root().close) }
}
// of is the part that some words are of what is said, by their letters.
function of(draft, words) {
  const bare = (text) => text.replace(/[ \t\r\n\f]/g, '')
  const from = bare(decode(draft.inner().replace(/<!--.*?-->|<[^>]*>/g, ''))).indexOf(bare(words))
  if (from < 0) throw new Error(`${words} is not said`)
  return { from, to: from + bare(words).length }
}
const work = (how) => (inner, words, to) => {
  const draft = draftOf(inner)
  how(draft, FILE, draft.key, of(draft, words), to)
  expect(isText(draft.page().text, draft.root())).toBe(true)
  return draft.inner()
}
const color = work(colorWords)
const link = work(linkWords)
const plainLink = work((...of) => linkWords(...of, { isPlain: true }))
const line = work(lineLink)
const plain = work(plainWords)
const face = (inner, words) => {
  const draft = draftOf(inner)
  return faceOf(draft.page(), draft.root(), of(draft, words))
}
const RED = '<span style="color: var(--red)">'

describe('a colour for some words', () => {
  it('stands around them alone, without the spaces beside them', () => {
    expect(color('Teas from the harbour', 'from', 'var(--red)')).toBe(`Teas ${RED}from</span> the harbour`)
    expect(color('Teas from the harbour', 'from the harbour', 'var(--red)')).toBe(`Teas ${RED}from the harbour</span>`)
    expect(color('Teas from the harbour', 'as fr', 'var(--red)')).toBe(`Te${RED}as fr</span>om the harbour`)
  })
  it('leaves the lines of the file as they are, and reads signs as they are written', () => {
    expect(color('\n    Teas &amp; coffee\n    from the harbour\n  ', '& coffee from', 'var(--red)')).toBe(`\n    Teas ${RED}&amp; coffee\n    from</span> the harbour\n  `)
    expect(color('12&nbsp;€ or 😀 more', '😀', 'var(--red)')).toBe(`12&nbsp;€ or ${RED}😀</span> more`)
    expect(color('One<br />two<!-- soon -->, three', 'two, three', 'var(--red)')).toBe(`One<br />${RED}two<!-- soon -->, three</span>`)
  })
  it('stands within a word in bold, and around several faces', () => {
    expect(color('Your <b>big bag</b> today', 'bag', 'var(--red)')).toBe(`Your <b>big ${RED}bag</span></b> today`)
    expect(color('Your <b>big bag</b> today', 'Your big bag', 'var(--red)')).toBe(`${RED}Your <b>big bag</b></span> today`)
    expect(color('Your <b id="b">big bag</b> today', 'bag today', 'var(--red)')).toBe(`Your <b id="b">big </b>${RED}<b>bag</b> today</span>`)
  })
  it('is a link’s own where all of it is chosen, so that its line has it too, and stands within it for a part', () => {
    expect(color('See <a href="bag.html">your bag</a> now', 'your bag now', 'var(--red)')).toBe(`See <a href="bag.html" style="color: var(--red)">your bag</a>${RED} now</span>`)
    expect(color('See <a href="bag.html" style="color: inherit; text-decoration: none"><b>your</b> bag</a>', 'your bag', 'var(--red)')).toBe('See <a href="bag.html" style="text-decoration: none; color: var(--red)"><b>your</b> bag</a>')
    expect(color('See <a href="bag.html">your bag</a> now', 'bag now', 'var(--red)')).toBe(`See <a href="bag.html">your ${RED}bag</span></a>${RED} now</span>`)
    expect(color('See <a href="bag.html">your <code>bag</code></a>', 'bag', 'var(--red)')).toBe('See <a href="bag.html">your <code style="color: var(--red)">bag</code></a>')
    expect(color('See <a href="bag.html" style="color: red">your bag</a>', 'your bag', null)).toBe('See <a href="bag.html">your bag</a>')
  })
  it('takes the place of the one before, and goes', () => {
    const inner = 'Teas <span style="color: blue">from the</span> harbour'
    expect(color(inner, 'from the', 'var(--red)')).toBe(`Teas ${RED}from the</span> harbour`)
    expect(color(inner, 'the harbour', 'var(--red)')).toBe(`Teas <span style="color: blue">from </span>${RED}the harbour</span>`)
    expect(color(inner, 'from the', null)).toBe('Teas from the harbour')
    expect(color(inner, 'from', null)).toBe('Teas from<span style="color: blue"> the</span> harbour')
    expect(color('Teas <span style="color: blue; font-weight: 600">from</span>', 'from', null)).toBe('Teas <span style="font-weight: 600">from</span>')
    expect(color('Teas <span style="color: blue">from the big harbour</span>', 'the big', 'var(--red)')).toBe(`Teas <span style="color: blue">from </span>${RED}the big</span><span style="color: blue"> harbour</span>`)
  })
  it('changes nothing where it is so already', () => {
    expect(color('Teas from', 'from', null)).toBe('Teas from')
    const draft = draftOf('Teas')
    colorWords(draft, FILE, draft.key, { from: 9, to: 12 }, 'red')
    expect(draft.inner()).toBe('Teas')
  })
})

describe('a link on some words', () => {
  it('is one link, whatever faces they are in', () => {
    expect(link('See your <b>bag</b> today', 'your bag', 'bag.html')).toBe('See <a href="bag.html">your <b>bag</b></a> today')
    expect(link('See <b>your bag</b> today', 'bag', 'a.html?b=1&c="2"')).toBe('See <b>your <a href="a.html?b=1&amp;c=&quot;2&quot;">bag</a></b> today')
  })
  it('takes the place of others in it, and goes', () => {
    expect(link('See <a href="a.html">your</a> <a href="b.html">bag</a> today', 'your bag today', 'bag.html')).toBe('See <a href="bag.html">your bag today</a>')
    expect(link('See <a href="a.html">your bag</a> today', 'your bag', null)).toBe('See your bag today')
    expect(link(`See <a href="a.html">your ${RED}bag</span></a> today`, 'bag', null)).toBe(`See <a href="a.html">your </a>${RED}bag</span> today`)
  })
})

describe('how a link looks', () => {
  it('is as its words are, where a page has no colour for links or the words were given one', () => {
    expect(plainLink('See your bag', 'bag', 'bag.html')).toBe('See your <a href="bag.html" style="color: inherit">bag</a>')
    expect(link(`See your ${RED}bag</span>`, 'bag', 'bag.html')).toBe(`See your ${RED}<a href="bag.html" style="color: inherit">bag</a></span>`)
  })
  it('stays when it leads elsewhere', () => {
    expect(plainLink('See <a href="a.html" title="Yours" style="color: red">your <b>bag</b></a>', 'your bag', 'bag.html')).toBe('See <a href="bag.html" title="Yours" style="color: red">your <b>bag</b></a>')
  })
  it('goes with the link, but for a colour that somebody gave it', () => {
    expect(link('See <a href="a.html" style="color: inherit; text-decoration: none">your bag</a>', 'your bag', null)).toBe('See your bag')
    expect(link('See <a href="a.html" style="color: red">your bag</a>', 'your bag', null)).toBe('See <span style="color: red">your bag</span>')
  })
  it('is without a line, and with one again', () => {
    expect(line('See <a href="a.html" style="color: inherit">your bag</a>', 'bag', false)).toBe('See <a href="a.html" style="color: inherit; text-decoration: none">your bag</a>')
    expect(line('See <a href="a.html" style="text-decoration: none">your bag</a>', 'your bag', true)).toBe('See <a href="a.html">your bag</a>')
    expect(line('See your bag', 'bag', false)).toBe('See your bag')
  })
})

describe('plain words', () => {
  it('have no face left, and those around them keep theirs', () => {
    expect(plain(`See <a href="a.html">your ${RED}<b>big</b></span> bag</a> today`, 'big')).toBe('See <a href="a.html">your </a>big<a href="a.html"> bag</a> today')
    expect(plain('See <i>your</i> <s>bag</s>', 'your bag')).toBe('See your bag')
  })
})

describe('what is said of some words', () => {
  it('is their colour, none, or several', () => {
    const inner = `Teas ${RED}from <b style="color: blue">the</b></span> harbour`
    expect(['Teas', 'from', 'the', 'from the', 'harbour'].map((words) => face(inner, words).color)).toEqual([null, 'var(--red)', 'blue', undefined, null])
  })
  it('is the link that they are all in, with all of its letters', () => {
    const inner = 'See <a href="bag.html">your <b>big</b> bag</a> today'
    expect(face(inner, 'big').link).toMatchObject({ address: 'bag.html', from: 3, to: 13 })
    expect([face(inner, 'bag today').link, face(inner, 'See').link]).toEqual([null, null])
  })
})

describe('words beside other things', () => {
  const ICON = '<svg viewBox="0 0 24 24"><title>Cart</title><path d="M8 8" /></svg>'
  // apart gives a part of what an element says a colour, as the canvas does it: words that are nobody's get an element first.
  const apart = (html, words, isRow) => {
    let page = Page.of(html)
    const key = elements(page.root)[0].key
    const draft = { page: () => page, edit: (_, edits) => (page = page.edit(edits)) }
    const bare = decode(html.replace(/<[^>]*>/g, '')).replace(/\s/g, '')
    const from = bare.indexOf(words.replace(/\s/g, ''))
    const at = apartWords(draft, FILE, key, { from, to: from + words.replace(/\s/g, '').length }, isRow)
    if (at) colorWords(draft, FILE, at.key, at.part, 'red')
    return page.text
  }

  it('get an element of their own, for a face among them', () => {
    expect(apart(`<button>${ICON} Buy the tea </button>`, 'the')).toBe(`<button>${ICON} <span>Buy <span style="color: red">the</span> tea</span> </button>`)
    expect(apart(`<button>${ICON} <span>Buy <b>the</b> tea</span></button>`, 'tea')).toBe(`<button>${ICON} <span>Buy <b>the</b> <span style="color: red">tea</span></span></button>`)
  })
  it('and so do those of an element that puts what is in it in a row', () => {
    expect(apart('<a class="button">Go on</a>', 'Go', true)).toBe('<a class="button"><span><span style="color: red">Go</span> on</span></a>')
    expect(apart('<a class="button"><span>Go on</span></a>', 'on', true)).toBe('<a class="button"><span>Go <span style="color: red">on</span></span></a>')
    expect(apart('<a class="button">Go <b>on</b></a>', 'Go', true)).toBe('<a class="button"><span style="color: red">Go</span> <b>on</b></a>')
    expect(apart('<p>Go on</p>', 'Go', false)).toBe('<p><span style="color: red">Go</span> on</p>')
  })
  it('are nobody’s where a part of them goes over an icon', () => {
    const page = Page.of(`<div>One ${ICON} two</div>`)
    const root = elements(page.root)[0]
    expect(wordsAt(page, root, { from: 0, to: 10 })).toBe(null)
    expect(wordsAt(page, root, { from: 7, to: 10 })).toMatchObject({ part: { from: 0, to: 3 } })
    expect(wordsAt(page, root, { from: 40, to: 41 })).toBe(null)
  })

  describe('in a copy of a component', () => {
    const page = (body) => `<!doctype html>\n<html>\n  <body>\n    ${body}\n  </body>\n</html>\n`
    // changed is what a copy says once its component has changed, and has changed again.
    const changed = async (was, copy, ...to) => {
      const files = { [FILE]: page(copy.replace(/^<\w+/, '$& data-component="part"')), 'components/part.html': page(was) }
      const frames = [{ id: 'home', title: 'Home', file: FILE, x: 0, y: 0, width: 390, height: 844 }]
      const shop = await Board.open(fakeBridge({ 'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames }), ...Object.fromEntries(Object.entries(files).map(([path, text]) => [`shop/${path}`, text])) }).bridge, 'shop')
      const said = []
      for (const html of to) {
        const draft = shop.draft()
        draft.write('components/part.html', page(html))
        refreshAll(draft)
        await shop.commit(draft, { title: 'Change it', by: 'You' }).saved
        const now = shop.page(FILE)
        said.push(outer(now.text, elements(find(now.root, ({ tag }) => tag === 'body'))[0]).replace(' data-component="part"', ''))
      }
      return said
    }
    const GO = '<span><b>Go</b> on</span>'

    it('stay when it gets another look, and an icon', async () => {
      expect(await changed('<button class="a">Label</button>', `<button class="a">${GO}</button>`, '<button class="b">Label</button>', `<button class="b">${ICON} Label</button>`)).toEqual([
        `<button class="b">${GO}</button>`,
        `<button class="b">${ICON} ${GO}</button>`,
      ])
    })
    it('stay when its own words get a face, and later', async () => {
      const own = '<span>A <i>label</i></span>'
      expect(await changed('<button class="a">Label</button>', '<button class="a">Go on</button>', `<button class="a">${own}</button>`, `<button class="b">${own}</button>`)).toEqual(['<button class="a">Go on</button>', '<button class="b">Go on</button>'])
      expect(await changed('<button class="a">Label</button>', '<button class="a">Label</button>', `<button class="a">${own}</button>`)).toEqual([`<button class="a">${own}</button>`])
    })
    it('do not take the place of what else stands there', async () => {
      const row = (words, n, name) => `<div class="${name}">${words} <span class="n">${n}</span></div>`
      expect(await changed(row('Label', 0, 'row'), row(GO, 3, 'row'), row('Label', 0, 'line'), row('Name', 0, 'line'))).toEqual([row(GO, 3, 'line'), row(GO, 3, 'line')])
    })
    it('are the element’s own where the component has one there too', async () => {
      expect(await changed('<div class="a"><span>What</span><b>€0</b></div>', '<div class="a"><span>Tea</span><b>€3</b></div>', '<div class="b"><span class="name">What</span><b>€0</b></div>')).toEqual(['<div class="b"><span class="name">Tea</span><b>€3</b></div>'])
    })
  })
})
