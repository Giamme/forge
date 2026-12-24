// The SVG studio's checks: what is wrong with a drawing, said in words, and gone after its fix.
import { describe, expect, it } from 'vitest'
import { check, lostOn, setTitle, titleOf } from '../../../internal/extensions/builtin/svg/doc/check.js'
import { Draft, Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'

const of = (inside, more = ' viewBox="0 0 24 24"') => new Drawing(`<svg xmlns="http://www.w3.org/2000/svg"${more}>${inside}</svg>`)
const FULL = '<path fill="#c33" d="M2 2h20v20H2z"/>' // fills its page, in the middle
const ids = (drawing, name) => check(drawing, { name }).map((one) => one.id)
// fixed runs the fix of one problem and answers the file, in which that problem is gone.
const fixed = (drawing, id, name) => {
  const draft = new Draft(drawing)
  check(drawing, { name }).find((one) => one.id === id).fix.run(draft)
  expect(ids(draft.drawing, name)).not.toContain(id)
  return draft.drawing.text
}
const say = (drawing, id) => check(drawing).find((one) => one.id === id)?.say

describe('a drawing that is fine', () => {
  it('has nothing said of it', () => {
    expect(check(of(FULL))).toEqual([])
    expect(check(of('<path stroke="currentColor" fill="none" stroke-width="2" d="M3 12h18M12 3v18"/>'))).toEqual([])
  })
})

describe('what does not work', () => {
  it('is a file that does not read', () => {
    const [one, more] = check(new Drawing('<svg>\n<g>\n</svg>'))
    expect(one).toMatchObject({ id: 'reads', lamp: 'fail' })
    expect(one.say).toMatch(/^The file does not read. Line \d/)
    expect(more).toBeUndefined()
  })

  it('is one that does not say it is an SVG, or uses a prefix it never names', () => {
    const plain = new Drawing(`<svg viewBox="0 0 24 24">${FULL}</svg>`)
    expect(fixed(plain, 'names')).toContain('<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">')
    const prefix = of(`<defs><path id="a" d="M1 1h2v2z"/></defs><use xlink:href="#a"/><g inkscape:label="x">${FULL}</g>`)
    expect(say(prefix, 'prefix')).toContain('“xlink:” and “inkscape:”')
    const text = fixed(prefix, 'prefix')
    expect(text).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"')
    expect(text).not.toContain('inkscape')
  })

  it('is a path that does not read to its end, which is drawn only so far', () => {
    const drawing = of(`${FULL}<path id="torn" fill="#fff" d="M4 4h16v16z M6 6 l4 oops 4"/><path fill="none" d=""/>`)
    expect(say(drawing, 'path')).toBe('1 path is drawn only so far: it does not read from “l4 oops 4” on.')
    expect(fixed(drawing, 'path')).toContain('d="M4 4h16v16z M6 6"')
    expect(ids(of('<path fill="#c33" d="M2,2L22 2-2.5e-1.5 M2-.5 3.5.5h20v20H2z"/>'))).not.toContain('path')
  })

  it('is one that draws nothing', () => {
    expect(check(of('<defs/>')).map((one) => [one.id, one.lamp])).toEqual([['empty', 'fail']])
  })
})

describe('its page', () => {
  it('has a viewBox', () => {
    expect(fixed(of(FULL, ' width="24" height="24"'), 'view')).toContain('viewBox="0 0 24 24"')
    expect(fixed(of('<path d="M4 6h10v5H4z"/>', ''), 'view')).toContain('viewBox="4 6 10 5"')
  })

  it('shows all of the drawing, large and in the middle', () => {
    const cut = of('<path fill="#c33" d="M-4 2h20v20H-4z"/>')
    expect(say(cut, 'cut')).toBe('It is cut off at the left: 4 of it stands outside the page.')
    // It goes back to where it has room; an icon by half pixels, so that its edges stay on them.
    expect(fixed(cut, 'cut')).toBe(of('<path fill="#c33" d="M2 2h20v20H2z"/>').text)
    expect(fixed(of('<path fill="#c33" d="M4 4h16v20.4H4z"/>'), 'cut')).toContain('d="M4 2h16v20.4H4z"')
    const wide = of('<path fill="#c33" d="M-4 2h30v20H-4z"/>')
    expect(fixed(wide, 'cut')).toContain('viewBox="-4 2 30 20"')
    // What a clip path cuts is meant to be cut.
    expect(ids(of(`<clipPath id="c"><path d="M2 2h20v20H2z"/></clipPath><g clip-path="url(#c)"><path fill="#c33" d="M-40 2h80v20h-80z"/></g>`))).not.toContain('cut')
    const small = of('<path fill="#c33" d="M9 9h6v6H9z"/>')
    expect(say(small, 'room')).toBe('It fills only 25 % of its page: it looks small where it is used.')
    fixed(small, 'room')
    const aside = of('<path fill="#c33" d="M6 1h16v18H6z"/>')
    expect(say(aside, 'middle')).toBe('It is not in the middle: 2 too far to the right and 2 too high.')
    expect(fixed(aside, 'middle')).toContain('d="M4 3h16v18H4z"')
  })
})

describe('what shows only somewhere', () => {
  it('is scripts, things from other places, pixels, letters and colours of a page', () => {
    const scripts = of(`<script>go()</script><a href="javascript:go()"><g onclick="go()">${FULL}</g></a>`)
    expect(fixed(scripts, 'script')).toBe(of(`<a><g>${FULL}</g></a>`).text)
    // All that the app refuses to have brought into a project, however it is written.
    const more = of(`<foreignObject><iframe src="a.html"><script>go()</script></iframe></foreignObject><animate attributeName="onclick" to="go()"/><a xlink:href="java&#10;script:go()">${FULL}</a><image href="data:text/html,x"/><handler type="text/ecmascript"/>`)
    expect(fixed(more, 'script')).toBe(of(`<foreignObject></foreignObject><a>${FULL}</a><image/>`).text)
    expect(say(of(`<style>@import url(https://fonts.example.com/a.css);</style>${FULL}<image href="https://cdn.example.net/a.png" width="4" height="4"/>`), 'loads')).toBe('It takes something from cdn.example.net and fonts.example.com: shown as a picture, it loads nothing.')
    expect(ids(of(`${FULL}<image href="data:image/png;base64,AA" width="4" height="4"/>`))).toContain('pixels')
    expect(say(of(`${FULL}<text x="4" y="12" font-family="'Inter Tight', sans-serif">Hi</text>`), 'font')).toContain('“Inter Tight”')
    expect(ids(of(`${FULL}<text x="4" y="12" font-family="sans-serif">Hi</text>`))).not.toContain('font')
    expect(say(of('<path fill="var(--brand)" d="M2 2h20v20H2z"/>'), 'vars')).toContain('--brand')
    expect(ids(of('<path fill="var(--brand, #c33)" d="M2 2h20v20H2z"/>'))).not.toContain('vars')
  })
})

describe('what could be better', () => {
  it('is two parts with one name', () => {
    expect(fixed(of(`${FULL}<g id="a"/><g id="a"/><g id="a-2"/>`), 'twice')).toContain('<g id="a"/><g id="a-3"/><g id="a-2"/>')
  })

  it('is points nobody needs, and parts that draw nothing', () => {
    const round = Array.from({ length: 240 }, (_, i) => `${i ? 'L' : 'M'}${(12 + 10 * Math.cos((i / 120) * Math.PI)).toFixed(3)} ${(12 + 10 * Math.sin((i / 120) * Math.PI)).toFixed(3)}`).join('')
    const many = of(`<path fill="#c33" d="${round}z"/>`)
    expect(say(many, 'points')).toMatch(/^A shape has 240 points: about \d draw the same\.$/)
    expect(fixed(many, 'points').length).toBeLessThan(400)
    expect(fixed(of(`${FULL}<path fill="none" d="M0 0h24v24H0z"/><g/>`), 'unseen')).toBe(of(FULL).text)
  })

  it('is a line that is not as wide as the others, or falls between two pixels', () => {
    const lines = (last) => of(`<g fill="none" stroke="#c33" stroke-width="2"><path d="M3 4h18"/><path d="M3 12h18"/>${last}</g>`)
    expect(fixed(lines('<path stroke-width="1.5" d="M3 20h18"/>'), 'widths')).toContain('<path d="M3 20h18"/></g>')
    const loose = of('<path fill="none" stroke="#c33" stroke-width="2" d="M3 4h18"/><path fill="none" stroke="#c33" stroke-width="2" d="M3 12h18"/><path fill="none" stroke="#c33" stroke-width="1.5" d="M3 20h18"/>')
    expect(fixed(loose, 'widths')).toContain('stroke-width="2" d="M3 20h18"/>')
    const soft = lines('<path d="M3 19.7h18"/>')
    expect(say(soft, 'edges')).toBe('At 24 pixels 1 straight edge falls between two pixels, and looks soft.')
    expect(fixed(soft, 'edges')).toContain('d="M3 20h18"')
    expect(fixed(of('<path fill="#c33" d="M2 2h20v20H2z"/><rect x="4.3" y="5" width="7.5" height="4"/>'), 'edges')).toContain('<rect x="4" y="5" width="8" height="4"/>')
  })

  it('is one colour that vanishes on a dark ground, and a picture that does not say of what', () => {
    expect(fixed(of('<path d="M2 2h20v20H2z"/>'), 'ground')).toContain('fill="currentColor"')
    const mute = of(FULL, ' viewBox="0 0 24 24" role="img"')
    expect(fixed(mute, 'title', 'arrow-left.svg')).toContain('<title>arrow left</title>')
  })

  it('is said to be lost on the ground that is as light or as dark as all of it', () => {
    expect(lostOn(of('<path fill="#111827" d="M2 2h20v20H2z"/>'))).toBe('dark')
    expect(lostOn(of('<path fill="none" stroke="#fdfdfd" d="M2 2h20"/>'))).toBe('light')
    expect(lostOn(of(FULL))).toBeNull()
    expect(lostOn(of('<path fill="#111827" d="M2 2h20v20H2z"/><path fill="#fff" d="M6 6h12v12H6z"/>'))).toBeNull()
    expect(lostOn(of('<path fill="currentColor" d="M2 2h20v20H2z"/>'))).toBeNull()
    expect(lostOn(of('<style>@media (prefers-color-scheme: dark) { path { fill: #fff } }</style><path d="M2 2h20v20H2z"/>'))).toBeNull()
  })

  it('takes a title in and out', () => {
    const draft = new Draft(of(FULL))
    setTitle(draft, 'Ships & boats')
    expect(titleOf(draft.drawing)).toBe('Ships & boats')
    expect(draft.drawing.text).toContain('<title>Ships &amp; boats</title>')
    setTitle(draft, '')
    expect(titleOf(draft.drawing)).toBe('')
  })
})
