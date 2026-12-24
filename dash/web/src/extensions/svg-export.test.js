// The SVG studio's ways out and in: a drawing as code, many as one file, a folder as a set.
import { describe, expect, it } from 'vitest'
import { Draft, Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import * as edit from '../../../internal/extensions/builtin/svg/doc/edit.js'
import { address, android, CODES, idOf, nameOf, own, sprite, svgIn } from '../../../internal/extensions/builtin/svg/doc/export.js'
import { apart, differs, family, joined, said, traits } from '../../../internal/extensions/builtin/svg/doc/family.js'
import { alone } from '../../../internal/extensions/builtin/svg/view/picture.js'

const of = (inside, more = '') => new Drawing(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"${more}>${inside}</svg>`)
const code = (id, drawing, path = 'icons/arrow-left.svg') => CODES.find((one) => one.id === id).write(drawing, path)
const ARROW = of('<path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/>', ' width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" class="icon"')

describe('names', () => {
  it('are made of the file’s', () => {
    expect(['a/arrow-left.svg', '24px.svg', 'é_tage 2.svg'].map(nameOf)).toEqual(['ArrowLeft', 'Icon24px', 'ÉTage2'])
    expect(['a/arrow-left.svg', '24px.svg', 'a b (1).svg'].map(idOf)).toEqual(['arrow-left', 'i24px', 'a-b-1'])
  })
})

describe('a drawing as code', () => {
  it('is a component', () => {
    expect(code('react', ARROW)).toBe(`import type { SVGProps } from 'react'

export function ArrowLeft(props: SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon" {...props}>
      <path d="M19 12H5" />
      <path d="M12 19l-7-7 7-7" />
    </svg>
  )
}
`)
    expect(code('jsx', ARROW)).toMatch(/^export function ArrowLeft\(props\) \{/)
    expect(code('vue', ARROW)).toMatch(/^<template>\n {2}<svg [^>]*stroke-width="2"[^>]*>\n/)
    expect(code('svelte', ARROW)).toContain('class="icon" {...props}>')
  })

  it('keeps styles, words with braces and the names of its parts', () => {
    const jsx = code('jsx', of('<defs><linearGradient id="g"><stop stop-color="red"/></linearGradient></defs><path fill="url(#g)" style="--on: 1; mix-blend-mode: multiply" d="M0 0h4v4z"/><text x="2" y="9">{a}</text>'))
    expect(jsx).toContain('id="arrow-left-g"')
    expect(jsx).toContain('fill="url(#arrow-left-g)"')
    expect(jsx).toContain(`style={{ "--on": "1", mixBlendMode: "multiply" }}`)
    expect(jsx).toContain('{"{a}"}')
  })

  it('is the address of a picture, and a class', () => {
    const text = code('address', of(`<text font-family="'Inter'" x="1" y="9" fill="#123456">50%</text>`))
    expect(text).toBe("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Ctext font-family='&%2339;Inter&%2339;' x='1' y='9' fill='%23123456'%3E50%25%3C/text%3E%3C/svg%3E")
    expect(new Drawing(decodeURIComponent(text.slice(text.indexOf(',') + 1))).problem).toBeNull()
    expect(address('<a>\n  <b/>\n</a>')).toBe('data:image/svg+xml,%3Ca%3E%3Cb/%3E%3C/a%3E')
    expect(code('css', ARROW)).toMatch(/^\.arrow-left \{\n {2}width: 1em;\n {2}aspect-ratio: 24 \/ 24;\n {2}background: currentColor;\n {2}mask: url\("data:/)
    expect(code('css', of('<path fill="#c33" d="M0 0h4v4z"/>'))).toContain('background: url("data:')
  })

  it('is Android’s, with what that cannot say', () => {
    const { text, left } = android(new Drawing('<svg viewBox="0 0 24 24"><g transform="translate(2 2)" fill="#f00"><rect width="4" height="4" fill-opacity=".5"/></g><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><text>Hi</text></svg>'))
    expect(text).toContain('android:pathData="M2 2h4v4H2z"')
    expect(text).toContain('android:fillColor="#FF0000"\n        android:fillAlpha="0.5"')
    expect(text).toContain('android:strokeColor="#000000"\n        android:strokeWidth="2"\n        android:strokeLineCap="round"')
    expect(left).toEqual(['words'])
    expect(text).toMatch(/^<!-- Without its words: Android draws none in a vector -->\n<vector /)
  })

  it('is Android’s with its gradients, and with what is drawn again', () => {
    const { text, left } = android(of('<defs><linearGradient id="g" x2="0" y2="1" spreadMethod="reflect"><stop stop-color="#f00"/><stop offset="50%" stop-color="#00f" stop-opacity=".5"/></linearGradient><radialGradient id="r"><stop stop-color="red"/><stop offset="1" stop-color="currentColor"/></radialGradient></defs><rect id="a" x="2" y="4" width="8" height="8" fill="url(#g)"/><use href="#a" x="10"/><circle cx="6" cy="18" r="4" fill="none" stroke="url(#r)"/>'))
    expect(left).toEqual([])
    expect(text).toContain('xmlns:aapt="http://schemas.android.com/aapt"')
    expect(text).toContain(`        android:pathData="M2 4h8v8H2z">
        <aapt:attr name="android:fillColor">
            <gradient android:type="linear" android:startX="2" android:startY="4" android:endX="2" android:endY="12" android:tileMode="mirror">
                <item android:offset="0" android:color="#FFFF0000" />
                <item android:offset="0.5" android:color="#800000FF" />
            </gradient>
        </aapt:attr>
    </path>`)
    // The copy stands in its own place, and its gradient there with it.
    expect(text).toContain('android:pathData="M12 4h8v8h-8z"')
    expect(text).toContain('android:startX="12" android:startY="4" android:endX="12" android:endY="12"')
    expect(text).toMatch(/<aapt:attr name="android:strokeColor">\n +<gradient android:type="radial" android:centerX="6" android:centerY="18" android:gradientRadius="4">/)
    expect(new Drawing(text.replace(/vector/g, 'svg')).problem).toBeNull()
    expect(android(of('<path d="M2 2h9v9H2z" fill="url(#none)" clip-path="url(#c)" filter="blur(2px)"/>')).left).toEqual(['clip paths', 'filters', 'patterns'])
  })

  it('is one symbol of many, whose names keep apart', () => {
    const text = sprite([{ path: 'a/up.svg', drawing: of('<clipPath id="c"><path d="M0 0h2v2z"/></clipPath><path stroke="red" clip-path="url(#c)" d="M0 0h4v4z"/>', ' fill="none"') }, { path: 'b/up.svg', drawing: ARROW }])
    expect(text).toContain('<symbol id="up" viewBox="0 0 24 24" fill="none"><clipPath id="up-c">')
    expect(text).toContain('clip-path="url(#up-c)"')
    expect(text).toContain('<symbol id="up-2" viewBox="0 0 24 24" fill="none" stroke="currentColor"')
    expect(new Drawing(text).problem).toBeNull()
  })

  it('names what its rules and its moves name', () => {
    const next = own(of('<style>#a{fill:url(#b)} .c #a:hover{fill:red}</style><path id="a"/><g id="b"/><use href="#a"/><animate begin="a.click+1s"/>'), 'x').text
    expect(next).toContain('#x-a{fill:url(#x-b)} .c #x-a:hover{fill:red}')
    expect(next).toContain('<use href="#x-a"/><animate begin="x-a.click+1s"/>')
  })
})

describe('a drawing in some text', () => {
  it('is found in a page and in an answer', () => {
    expect(svgIn('Here it is:\n```svg\n<svg viewBox="0 0 2 2"><svg x="1"/><path d="M0 0h2"/></svg>\n```\nDone.')).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><svg x="1"/><path d="M0 0h2"/></svg>')
    expect(svgIn('no drawing here <svgfoo>')).toBeNull()
    expect(svgIn('<svg><path></svg>')).toBeNull()
  })

  it('is written back from a component', () => {
    const text = svgIn(code('react', of('<path strokeWidth="1" style="fill:red;stroke-width:2" clip-path="url(#a)" d="M0 0h4v4z"/><linearGradient id="a" gradientUnits="userSpaceOnUse"/>', ' stroke-linecap="round" class="b"')).replace('viewBox="0 0 24 24"', 'viewBox="0 0 24 24" width={size} strokeWidth={1.5} onClick={() => { go({ a: 1 }) }}'))
    const drawing = new Drawing(text)
    expect(drawing.problem).toBeNull()
    expect(text).toContain('stroke-width="1.5"')
    expect(text).toContain('stroke-linecap="round" class="b"')
    expect(text).toContain('gradientUnits="userSpaceOnUse"')
    expect(text).not.toMatch(/size|onClick|props|strokeWidth|className/)
  })
})

describe('a drawing that gives texts names of its own', () => {
  // As Illustrator wrote them for years.
  const OLD = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.0//EN" "http://www.w3.org/TR/2001/REC-SVG-20010904/DTD/svg10.dtd" [
\t<!ENTITY ns_svg "http://www.w3.org/2000/svg">
\t<!ENTITY st0 'fill:#8A2432;font-family:"Inter";'>
]>
<svg xmlns="&ns_svg;" viewBox="0 0 24 24">
  <path id="a" style="&st0;" d="M2 2h9v9H2z"/>
  <text>Tea &amp; &#233;clair</text>
</svg>
`

  it('has the texts themselves where it goes elsewhere', () => {
    const drawing = new Drawing(OLD)
    for (const text of [sprite([{ path: 'a.svg', drawing }]), code('svg', drawing), code('react', drawing), code('vue', drawing), svgIn(OLD)]) {
      expect(text).not.toMatch(/&st0;|&ns_svg;|DOCTYPE/)
      expect(text).toMatch(/8A2432/i)
    }
    expect(edit.copyOf(drawing, [drawing.byId('a')]).markup).toEqual(['<path id="a" style="fill:#8A2432;font-family:&quot;Inter&quot;;" d="M2 2h9v9H2z"/>'])
    const read = new Drawing(svgIn(OLD))
    expect(read.problem).toBeNull()
    expect(read.text).toContain('<text>Tea &amp; &#233;clair</text>')
  })

  it('is a picture with them', () => {
    expect(alone(OLD)).toMatch(/^<!DOCTYPE svg \[<!ENTITY ns_svg "[^"]+"><!ENTITY st0 '[^']+'>\]><svg color="#\w+" xmlns="&ns_svg;"/)
    expect(new Drawing(alone(OLD)).problem).toBeNull()
    expect(alone('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>')).toMatch(/^<svg /)
  })
})

describe('a folder as a set', () => {
  const line = (size, width, more = '') => new Drawing(`<svg viewBox="0 0 ${size} ${size}" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round"${more}><path d="M${size / 8} ${size / 2}h${size / 2}"/></svg>`)

  it('is what most of them share, and what sets one apart', () => {
    const odd = new Drawing('<svg viewBox="0 0 48 48"><path fill="none" stroke="#c33" stroke-width="6" d="M6 24h24"/></svg>')
    const set = family([line(24, 2), line(24, 2), line(24, 2), line(24, 2), odd].map(traits))
    expect(said(set)).toBe('24 × 24, lines 2, round ends, sharp corners, text colour')
    const found = apart(traits(odd), set)
    expect(found.map((one) => one.say)).toEqual(['The others here are 24 × 24, and it is 48 × 48.', 'The others here have lines 2 wide, and it has 6.', 'The lines of the others here end round, and its lines flat.', 'The others here take the colour of the text around them, and it does not.'])
    const draft = new Draft(odd)
    for (;;) {
      const [one] = apart(traits(draft.drawing), set)
      if (!one) break
      one.fix.run(draft)
    }
    expect(draft.drawing.text).toBe('<svg viewBox="0 0 24 24" stroke-linecap="round"><path fill="none" stroke="currentColor" stroke-width="2" d="M3 12h12"/></svg>')
    expect(apart(traits(line(24, 2)), set)).toEqual([])
  })

  it('has lines set where they are said: once at a group, in its rule, or on the drawing', () => {
    const set = family([line(24, 2), line(24, 2), line(24, 2), line(24, 2)].map(traits))
    const mended = (text) => {
      const draft = new Draft(new Drawing(text))
      for (const id of ['set-lines', 'set-ends']) apart(traits(draft.drawing), set).find((one) => one.id === id)?.fix.run(draft)
      return draft.drawing.text
    }
    expect(mended('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="butt"><path d="M3 4h9"/><path d="M3 9h9"/><g stroke-width=".9"><path d="M3 14h9"/></g></svg>')).toBe('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 4h9"/><path d="M3 9h9"/><g stroke-width="1"><path d="M3 14h9"/></g></svg>')
    expect(mended('<svg viewBox="0 0 24 24"><style>.l { fill: none; stroke: currentColor; stroke-width: 1px }</style><path class="l" d="M3 4h9"/><path class="l" d="M3 9h9"/></svg>')).toBe('<svg viewBox="0 0 24 24" stroke-linecap="round"><style>.l { fill: none; stroke: currentColor; stroke-width: 2 }</style><path class="l" d="M3 4h9"/><path class="l" d="M3 9h9"/></svg>')
  })

  it('leaves a drawing of another shape alone, unless somebody asks for it', () => {
    const set = family([line(24, 2), line(24, 2), line(24, 2), line(24, 2)].map(traits))
    const logo = (width, height) => new Drawing(`<svg viewBox="0 0 ${width} ${height}"><path fill="#1f7a5c" d="M0 0h${width}v${height}H0z"/></svg>`)
    for (const [width, height] of [[80, 24], [24, 80], [320, 96]]) expect(apart(traits(logo(width, height)), set)).toEqual([])
    // Nor is one told of the lines of the others where all of them have sizes of their own.
    const some = family([line(24, 2), line(32, 2), line(48, 2), line(96, 2)].map(traits))
    expect(some.shared).toMatchObject({ lines: { value: '2' }, ends: { value: 'round' } })
    expect(apart(traits(logo(40, 40)), some)).toEqual([])
    // One that is a little wider is an icon that was cut too close.
    expect(apart(traits(logo(24, 20)), set).map((one) => one.id)).toEqual(['set-size', 'set-lines', 'set-paint'])
    expect(differs(traits(logo(80, 24)), set).map((one) => one.id)).toEqual(['set-size', 'set-lines', 'set-paint'])
    const draft = new Draft(logo(80, 24))
    joined(draft, set)
    expect(traits(draft.drawing)).toMatchObject({ size: '24 × 24', paint: 'currentcolor' })
  })

  it('is none with too few, or with nothing in common', () => {
    expect(family([line(24, 2), line(24, 2), line(24, 2)].map(traits))).toBeNull()
    expect(family([line(24, 2), line(32, 1), line(16, 3), line(48, 4)].map(traits).map((one, i) => ({ ...one, ends: `${i}`, corners: `${i}`, paint: 'many' })))).toBeNull()
    expect(traits(new Drawing('<svg>'))).toBeNull()
  })
})
