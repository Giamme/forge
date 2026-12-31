// The design tool's HTML module (dash/internal/extensions/builtin/design/doc/markup.js): where each element
// is, changes that leave the rest of the file alone, and keys that elements keep.
import { describe, expect, it } from 'vitest'
import * as m from '../../../internal/extensions/builtin/design/doc/markup.js'

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Cart & more</title>
    <style>
      a > b { color: red }
    </style>
  </head>
  <body>
    <!-- the list -->
    <main class="cart">
      <h1>Cart</h1>
      <ul>
        <li>Tea<li>Milk &amp; honey
        <li><b>Bread</b></li>
      </ul>
      <p>One<p>Two
      <img src="a.png" alt=pot>
      <svg viewBox="0 0 24 24"><path d="M0 0"/><linearGradient id="g"/></svg>
      <a class="button" href='pay.html'>Pay</a>
    </main>
  </body>
</html>
`
const page = (text = PAGE) => m.Page.of(text)
const tag = (p, name, n = 0) => [...m.walk(p.root)].filter((node) => node.tag === name)[n]
const shape = (node) => (m.elements(node).length ? `${node.tag}(${m.elements(node).map(shape).join(' ')})` : node.tag)

describe('parse', () => {
  it('ends a tag of a drawing that has capitals where it ends', () => {
    const page = m.Page.of('<svg><linearGradient id="a"><stop /></linearGradient><path id="b" /></svg>')
    expect(m.elements(m.elements(page.root)[0]).map(({ tag }) => tag)).toEqual(['linearGradient', 'path'])
  })

  it('reads a page as a browser does, with end tags left out', () => {
    const p = page()
    expect(shape(p.body)).toBe('body(main(h1 ul(li li li(b)) p p(img svg(path linearGradient) a)))')
    // The browser's own parser agrees.
    const doc = new DOMParser().parseFromString(PAGE, 'text/html')
    const theirs = (el) => (el.children.length ? `${el.localName}(${[...el.children].map(theirs).join(' ')})` : el.localName)
    expect(shape(p.body)).toBe(theirs(doc.body))
  })
  it('knows where everything is', () => {
    const p = page()
    const a = tag(p, 'a')
    expect(m.outer(PAGE, a)).toBe(`<a class="button" href='pay.html'>Pay</a>`)
    expect(PAGE.slice(a.open, a.close)).toBe('Pay')
    const href = m.attr(a, 'href')
    expect([PAGE.slice(href.start, href.end), PAGE.slice(href.from, href.to), href.value]).toEqual([`href='pay.html'`, 'pay.html', 'pay.html'])
    expect(PAGE.slice(m.attr(tag(p, 'img'), 'alt').from, m.attr(tag(p, 'img'), 'alt').to)).toBe('pot')
    expect(m.texts(PAGE, tag(p, 'li', 1))).toBe('Milk & honey')
    expect(m.texts(PAGE, tag(p, 'style'))).toBe('')
  })
  it('takes a text with no tags, a tag that never ends and an end tag nobody opened', () => {
    expect(m.parse('a < b').children).toMatchObject([{ type: 'text', start: 0, end: 5 }])
    expect(shape(m.parse('<div><p>x</span></p><b'))).toBe('(div(p))')
    expect(m.elements(m.parse('<div>one'))[0]).toMatchObject({ tag: 'div', close: 8, end: 8 })
  })
  it('tells words from boxes', () => {
    const text = '<div><p>a <b>b</b></p><div>x<span class="y">z</span></div><i></i></div>'
    const p = page(text)
    const div = tag(p, 'div')
    expect(m.elements(div).map((n) => m.isText(text, n))).toEqual([true, false, false])
    expect([m.takes(text, div), m.takes(text, tag(p, 'p')), m.takes(text, tag(p, 'i'))]).toEqual([true, false, true])
  })
  it('takes a menu, a row of labels and a list of links for boxes, each word in them for a text', () => {
    const isText = (html) => {
      const p = page(html)
      return m.isText(p.text, m.elements(p.root)[0])
    }
    for (const box of ['<nav><a>Teas</a> <a>Bag</a></nav>', '<div><b>12</b><span>teas</span></div>', '<li><a href="x">First</a></li>', '<td><b>12</b></td>', '<span><b>a</b><b>c</b></span>', '<p><a href="x">Forgot it?</a></p>']) expect([box, isText(box)]).toEqual([box, false])
    for (const one of ['<h1><em>Fresh</em></h1>', '<p><b>Note</b></p>', '<p>See <a href="x">it</a></p>', '<li><b>1</b> tea</li>', '<b><i>x</i></b>', '<a>Teas <b>3</b></a>']) expect([one, isText(one)]).toEqual([one, true])
  })
})

describe('changes', () => {
  const change = (text, name, edits) => {
    const p = page(text)
    return p.edit(edits(p.text, tag(p, name), p)).text
  }
  it('writes an attribute where it is, or after the last one', () => {
    expect(change('<a id="x" href=\'y\'>z</a>', 'a', (t, n) => m.setAttr(t, n, 'href', 'a"b&c'))).toBe('<a id="x" href="a&quot;b&amp;c">z</a>')
    expect(change('<br/>', 'br', (t, n) => m.setAttr(t, n, 'class', 'gap'))).toBe('<br class="gap"/>')
    expect(change('<input disabled value=1>', 'input', (t, n) => m.setAttr(t, n, 'disabled', null))).toBe('<input value=1>')
    expect(change('<p>x</p>', 'p', (t, n) => m.setAttr(t, n, 'hidden', true))).toBe('<p hidden>x</p>')
    expect(change('<p id="x">x</p>', 'p', (t, n) => m.setAttr(t, n, 'id', 'x'))).toBe('<p id="x">x</p>')
  })
  it('gives an element another tag and other words', () => {
    expect(change('<h1 class="a">x</h1>', 'h1', (t, n) => m.setTag(t, n, 'h2'))).toBe('<h2 class="a">x</h2>')
    expect(change('<li>x', 'li', (t, n) => m.setTag(t, n, 'dt'))).toBe('<dt>x')
    expect(change('<p>x</p>', 'p', (t, n) => m.setInner(t, n, m.escapeText('1 < 2')))).toBe('<p>1 &lt; 2</p>')
  })
  const LIST = '<ul>\n  <li>\n    <b>a</b>\n  </li>\n  <li>b</li>\n</ul>\n'
  it('puts an element on a line of its own, as deep as its neighbours', () => {
    const at = (index, html) => change(LIST, 'ul', (t, n) => m.insert(t, n, index, html))
    expect(at(0, '<li>new</li>')).toBe('<ul>\n  <li>new</li>\n  <li>\n    <b>a</b>\n  </li>\n  <li>b</li>\n</ul>\n')
    expect(at(2, '<li>\n        <i>c</i>\n      </li>')).toBe('<ul>\n  <li>\n    <b>a</b>\n  </li>\n  <li>b</li>\n  <li>\n    <i>c</i>\n  </li>\n</ul>\n')
    expect(change('<main>\n  <div></div>\n</main>', 'div', (t, n) => m.insert(t, n, 0, '<p>x</p>'))).toBe('<main>\n  <div>\n    <p>x</p>\n  </div>\n</main>')
    expect(change('<p>Hi <b>you</b></p>', 'p', (t, n) => m.insert(t, n, 1, '<i>!</i>'))).toBe('<p>Hi <b>you</b><i>!</i></p>')
    expect(change('<p>Hi</p>', 'p', (t, n) => m.insert(t, n, 0, '<i>!</i>'))).toBe('<p>Hi<i>!</i></p>')
  })
  it('takes an element out with its line', () => {
    expect(change(LIST, 'li', (t, n) => m.cut(t, n))).toBe('<ul>\n  <li>b</li>\n</ul>\n')
    expect(change('<p>a <b>b</b> c</p>', 'b', (t, n) => m.cut(t, n))).toBe('<p>a  c</p>')
  })
  it('moves an element, in its parent and into another', () => {
    const p = page(LIST)
    const [a, b] = m.elements(tag(p, 'ul'))
    expect(p.edit(m.place(LIST, b, tag(p, 'ul'), 0)).text).toBe('<ul>\n  <li>b</li>\n  <li>\n    <b>a</b>\n  </li>\n</ul>\n')
    expect(p.edit(m.place(LIST, a, tag(p, 'ul'), 2)).text).toBe('<ul>\n  <li>b</li>\n  <li>\n    <b>a</b>\n  </li>\n</ul>\n')
    expect(m.place(LIST, a, tag(p, 'ul'), 1)).toBeNull()
    expect(m.place(LIST, a, tag(p, 'b'), 0)).toBeNull()
    const deep = '<main>\n  <div>\n    <p>x</p>\n  </div>\n  <section></section>\n</main>\n'
    const q = page(deep)
    expect(q.edit(m.place(deep, tag(q, 'p'), tag(q, 'section'), 0)).text).toBe('<main>\n  <div>\n  </div>\n  <section>\n    <p>x</p>\n  </section>\n</main>\n')
    expect(q.edit(m.place(deep, tag(q, 'p'), tag(q, 'main'), 1)).text).toBe('<main>\n  <div>\n  </div>\n  <p>x</p>\n  <section></section>\n</main>\n')
  })
  it('wraps elements that stand side by side, and takes a wrapper away again', () => {
    const p = page(LIST)
    const wrapped = p.edit(m.wrap(LIST, m.elements(tag(p, 'ul')), '<div class="row">', '</div>'))
    expect(wrapped.text).toBe('<ul>\n  <div class="row">\n    <li>\n      <b>a</b>\n    </li>\n    <li>b</li>\n  </div>\n</ul>\n')
    expect(wrapped.edit(m.unwrap(wrapped.text, tag(wrapped, 'div'))).text).toBe(LIST)
  })
  it('leaves the spaces of a pre alone', () => {
    const text = '<main>\n  <p>x</p>\n</main>'
    expect(change(text, 'main', (t, n) => m.insert(t, n, 1, '<pre>a\n  b\nc</pre>'))).toBe('<main>\n  <p>x</p>\n  <pre>a\n  b\nc</pre>\n</main>')
  })
  it('refuses two changes of one place', () => {
    expect(() => m.apply('abc', [{ start: 0, end: 2, text: '' }, { start: 1, end: 3, text: '' }])).toThrow()
  })
})

describe('keys', () => {
  const keys = (p, ...names) => names.map((name) => (typeof name === 'string' ? tag(p, name) : tag(p, ...name)).key)
  const all = [['li', 0], ['li', 1], ['li', 2], 'b', 'img', 'path', 'a', 'main', 'h1']
  it('stay through changes around an element', () => {
    const p = page()
    const before = keys(p, ...all)
    expect(new Set(before).size).toBe(all.length)
    let q = p.edit(m.setAttr(p.text, tag(p, 'main'), 'class', 'cart wide'))
    q = q.edit(m.insert(q.text, tag(q, 'main'), 0, '<h2>New</h2>'))
    q = q.edit(m.setInner(q.text, tag(q, 'h1'), 'Your cart'))
    expect(keys(q, ...all)).toEqual(before)
    expect(before).not.toContain(tag(q, 'h2').key)
    q = q.edit(m.cut(q.text, tag(q, 'li', 0)))
    expect(keys(q, ['li', 0], ['li', 1], 'b')).toEqual(before.slice(1, 4))
  })
  it('go with an element that moves, is wrapped or is written again', () => {
    const p = page()
    const [, , li, b] = keys(p, ...all)
    let q = p.edit(m.place(p.text, tag(p, 'li', 2), tag(p, 'ul'), 0))
    expect(keys(q, ['li', 0], 'b')).toEqual([li, b])
    q = q.edit(m.wrap(q.text, [tag(q, 'li', 0)], '<div>', '</div>'))
    expect(keys(q, 'li', 'b')).toEqual([li, b])
    q = q.edit(m.unwrap(q.text, tag(q, 'div')))
    expect(keys(q, 'li', 'b')).toEqual([li, b])
    q = q.edit(m.replace(q.text, tag(q, 'li', 0), '<li class="x"><b>Rye</b><i>!</i></li>'))
    expect(keys(q, 'li', 'b')).toEqual([li, b])
    expect(q.node(b).start).toBe(q.text.indexOf('<b>Rye'))
  })
  it('stay when somebody else writes the file', () => {
    const p = page()
    const before = keys(p, ...all)
    // Two changes far apart, and an element gone.
    const text = PAGE.replace('Cart & more', 'Basket').replace('<li>Tea', '').replace('>Pay<', '>Pay now<').replace('<h1>', '<h2>Hello</h2>\n      <h1>')
    const q = p.follow(text)
    expect(keys(q, ['li', 1], 'b', 'img', 'path', 'a', 'main', 'h1')).toEqual(before.slice(2))
    expect(p.follow(PAGE)).toBe(p)
  })
})
