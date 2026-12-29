// A drawing as live elements on SVG Studio's canvas: what of its text is shown, what is left out of it, and that an
// element stays the same one while its text changes.
import { beforeEach, describe, expect, it } from 'vitest'
import { Change, Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { Scene } from '../../../internal/extensions/builtin/svg/view/scene.js'

const drawn = (body, more = '') => new Drawing(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 24 24"${more}>${body}</svg>`)

let scene
beforeEach(() => {
  document.body.innerHTML = '<div id="host"></div>'
  scene = new Scene(document.getElementById('host'))
})
const all = (what) => [...scene.shadow.querySelectorAll(what)]
const one = (what) => scene.shadow.querySelector(what)

describe('a drawing on the canvas', () => {
  it('runs nothing that it brings, and leads nowhere', () => {
    scene.show(
      drawn(
        `<script>1</script><rect id="a" width="4" height="4" onclick="run()" onpointerdown="run()" tabindex="0"/>
        <a href="javascript:run()" xlink:href="https://example.invalid/"><circle id="b" r="2"/><set attributeName="href" to="javascript:run()"/><animate attributeName="xlink:href" values="https://example.invalid/"/></a>
        <foreignObject><iframe xmlns="http://www.w3.org/1999/xhtml" src="https://example.invalid/"></iframe><p xmlns="http://www.w3.org/1999/xhtml" onclick="run()">words</p></foreignObject>`,
        ' onload="run()"',
      ),
      { moves: true },
    )
    expect(all('script, iframe, set, animate')).toEqual([])
    expect(all('*').flatMap((el) => [...el.attributes]).map(({ name }) => name).filter((name) => /^on|href$|^tabindex$/.test(name))).toEqual([])
    expect(all('rect, circle, p').map((el) => el.localName)).toEqual(['rect', 'circle', 'p'])
  })

  it('plays what is animated only when somebody wants to see that', () => {
    const drawing = drawn('<style>.a { animation: turn 1s infinite }</style><rect class="a" width="4" height="4"><animate attributeName="x" values="0;4" dur="1s"/></rect>')
    scene.show(drawing, { moves: true })
    expect(all('animate')).toHaveLength(1)
    expect(scene.sheet.textContent).not.toMatch(/animation: none/)
    scene.show(drawing, { moves: false })
    expect(all('animate')).toEqual([])
    expect(scene.sheet.textContent).toMatch(/animation: none/)
  })

  it('has its styles mean the drawing, for the ground it stands on, and load nothing', () => {
    const css = '@import url("https://example.invalid/a.css"); :root { fill: red } @media (prefers-color-scheme: dark) { :root { fill: white } }'
    scene.show(drawn(`<style>${css}</style>`), { scheme: 'dark' })
    const text = one('svg style').textContent
    expect(text).not.toMatch(/@import|:root|prefers-color-scheme/)
    expect(text).toMatch(/\[data-root\] \{ fill: red \}.*\(min-width: 0\)/)
    scene.show(scene.drawing, { scheme: 'light' })
    expect(one('svg style').textContent).toMatch(/\(max-width: 0\)/)
  })

  it('takes the pictures beside it from the project', () => {
    const images = ['cat.png', '../art/my cat.png?v=2', '/ext/x.png', 'data:image/png;base64,AA', '#a'].map((href) => `<image href="${href}"/>`).join('')
    scene.show(drawn(images), { path: 'brand/logo.svg' })
    expect(all('image').map((el) => el.getAttribute('href'))).toEqual(['./~project/brand/cat.png', './~project/art/my%20cat.png', '/ext/x.png', 'data:image/png;base64,AA', '#a'])
  })

  it('keeps an element that only changes, and knows which one it is', () => {
    const before = drawn('<g id="g"><rect id="a" width="4" height="4"/><text id="t">one <tspan>two</tspan></text></g>')
    scene.show(before)
    const [a, t] = [one('#a'), one('#t')]
    const node = [...before.elements.values()].find((each) => each.attrs.some(({ name, value }) => name === 'id' && value === 'a'))
    expect(scene.el(node.key)).toBe(a)
    scene.show(new Change(before).set(node, 'width', 9).done())
    expect(one('#a')).toBe(a)
    expect(a.getAttribute('width')).toBe('9')
    expect(one('#t')).toBe(t)
    expect(t.textContent).toBe('one two')
    scene.show(new Drawing(''))
    expect(all('svg')).toEqual([])
  })

  it('leaves out what is hidden for now, with all that is in it', () => {
    const drawing = drawn('<g id="g"><rect id="a"/></g><rect id="b"/>')
    const g = [...drawing.elements.values()].find((each) => each.name === 'g')
    scene.show(drawing, { hidden: [g.key] })
    expect(all('rect').map((el) => el.id)).toEqual(['b'])
    scene.show(drawing)
    expect(all('rect').map((el) => el.id)).toEqual(['a', 'b'])
  })
})
