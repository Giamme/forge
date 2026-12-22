// The SVG studio's tidy-up: less in the file, the same on the page, and a second one finds nothing left to do.
import { describe, expect, it } from 'vitest'
import { decimalsOf } from '../../../internal/extensions/builtin/svg/doc/decimals.js'
import { Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { layout, PARTS, referred, tidy, unseen } from '../../../internal/extensions/builtin/svg/doc/tidy.js'
import { attr } from '../../../internal/extensions/builtin/svg/doc/xml.js'
import { flat, halfway, read, write } from '../../../internal/extensions/builtin/svg/geo/path.js'
import { clean, pointsIn, simplify } from '../../../internal/extensions/builtin/svg/geo/simple.js'

const svg = (inside, more = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"${more}>${inside}</svg>`
const tidied = (inside, options, more) => {
  const { drawing } = tidy(new Drawing(svg(inside, more)), options)
  expect(tidy(drawing, options).drawing.text).toBe(drawing.text)
  return drawing.text.slice(svg('', more).length - 6, -6)
}
const only = (...ids) => ({ skip: PARTS.map((part) => part.id).filter((id) => !ids.includes(id)) })
// far is how far a path strays from another at most.
const far = (d, other) => {
  const sides = flat(read(other), 0.001).flatMap((line) => line.slice(1).map((p, i) => [line[i], p]))
  const off = ([x, y], [[a, b], [c, e]]) => {
    const long = (c - a) ** 2 + (e - b) ** 2
    const t = long ? Math.min(1, Math.max(0, ((x - a) * (c - a) + (y - b) * (e - b)) / long)) : 0
    return Math.hypot(a + (c - a) * t - x, b + (e - b) * t - y)
  }
  return Math.max(...flat(read(d), 0.01).flat().map((p) => Math.min(...sides.map((side) => off(p, side)))))
}

describe('a path with less in it', () => {
  it('leaves out what draws nothing', () => {
    expect(write(clean(read('M0 0L5 0L5 0L10 0L10 10L0 10L0 0Z')))).toBe('M0 0h10v10H0z')
    expect(write(clean(read('M0 0C2 0 4 0 6 0L6 6')))).toBe('M0 0h6v6')
    expect(write(clean(read('M1 1M2 2h4M9 9')))).toBe('M2 2h4')
  })

  it('keeps a dot, a turn back and a whole circle that ends a hair from its start', () => {
    expect(write(clean(read('M12 17h0')))).toBe('M12 17v0')
    expect(write(clean(read('M0 0h10h-5')))).toBe('M0 0h10-5')
    expect(write(clean(read('M12 2a10 10 0 1 1-.0001 0z')))).toMatch(/^M12 2a10 10 0 \d1/)
  })

  it('takes points off a long line that bends a little only as far as the line stays where it was', () => {
    const bent = `M0 0${Array.from({ length: 60 }, (_, i) => `L${i + 1} ${((i + 1) / 60) ** 2}`).join('')}`
    const less = write(clean(read(bent), 0.02))
    expect(read(less).length).toBeLessThan(20)
    expect(far(bent, less)).toBeLessThan(0.03)
  })

  it('draws with fewer points and keeps the corners', () => {
    const many = `M0 0H20V20${Array.from({ length: 40 }, (_, i) => `L${20 - (i + 1) / 2} ${20 - 4 * Math.sin(((i + 1) / 40) * Math.PI)}`).join('')}Z`
    const few = simplify(read(many), 0.05)
    expect(pointsIn(read(many))).toBeGreaterThan(40)
    expect(pointsIn(few)).toBeLessThan(9)
    expect(write(few, 1)).toMatch(/^M0 0h20v20/)
    expect(far(many, write(few))).toBeLessThan(0.08)
  })
})

describe('an arc with fewer decimals', () => {
  // The middle of nearly half a circle moves by a tenth when its radius does by a thousandth.
  it('stays where it was', () => {
    for (const d of ['M12.0005 19.826a7.8265 7.8265 0 1 0-.001-15.652', 'M8.0004 3a3.8402 3.8402 0 1 1 0-7.6803', 'M1 1a4.4926 2.1 30 0 1 7.3 5.21', 'M43.8086 40.4866A8.992 8.992 0 0 1 28.1286 31.6796']) {
      const short = write(read(d), 2)
      const middle = (text) => halfway(read(text)[0].slice(1), read(text)[1])
      const [a, b] = [middle(d), middle(short)]
      expect(Math.hypot(a[0] - b[0], a[1] - b[1]), `${d} ${short}`).toBeLessThan(0.013)
    }
  })

  it('is two halves when it is nearly a whole circle', () => {
    const short = write(read('M36.3446 16.6341a4.7677 4.7677 0 1 1 0-.0006z'), 2)
    expect(short.match(/4\.77/g) ?? short.match(/a/gi)).toBeTruthy()
    const all = flat(read(short), 0.01).flat()
    expect(Math.max(...all.map((p) => p[0])) - Math.min(...all.map((p) => p[0]))).toBeCloseTo(9.54, 1)
  })

  it('keeps its middle when a step before it goes', () => {
    const d = 'M43.8056 40.4848l.003.0018a8.992 8.992 0 0 1-15.68-8.807z'
    expect(far(d, write(clean(read(d), 0.005), 2))).toBeLessThan(0.02)
  })
})

describe('decimals', () => {
  const need = (text, find, name) => {
    const drawing = new Drawing(text)
    return decimalsOf(drawing).own([...drawing.elements.values()].find(find), name)
  }
  const id = (one) => (node) => attr(node, 'id') === one
  const big = (inside) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480">${inside}</svg>`

  it('go by how large a thing is drawn', () => {
    expect(need(big('<path id="a" d=""/>'), id('a'), 'd')).toBe(1)
    expect(need(svg('<path id="a" d=""/>'), id('a'), 'd')).toBe(3)
    const small = big('<g id="g" transform="translate(3.6 26.2) scale(.15)"><path id="a" d=""/></g>')
    expect([need(small, id('a'), 'd'), need(small, id('g'), 'transform')]).toEqual([0, 1])
    expect(need(big('<defs><path id="a" d=""/></defs><use href="#a" transform="scale(20)"/>'), id('a'), 'd')).toBe(3)
  })

  it('count shares of a box, and a symbol in its own units', () => {
    expect(need(big('<linearGradient id="a" x1=".12345"/>'), id('a'), 'x1')).toBe(4)
    expect(need(big('<linearGradient id="a" href="#b"/><linearGradient id="b" gradientUnits="userSpaceOnUse"/>'), id('a'), 'x1')).toBe(1)
    expect(need(big('<clipPath clipPathUnits="objectBoundingBox"><circle id="a"/></clipPath>'), id('a'), 'r')).toBe(4)
    expect(need(big('<symbol viewBox="0 0 10 10"><path id="a"/></symbol>'), id('a'), 'd')).toBe(3)
  })
})

describe('tidying', () => {
  it('takes out what editors leave', () => {
    const text = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generator: Adobe Illustrator -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg xmlns="http://www.w3.org/2000/svg" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" version="1.1" id="Layer_1" viewBox="0 0 24 24" xml:space="preserve">
  <sodipodi:namedview id="base"/>
  <metadata><rdf xmlns="x"/></metadata>
  <!--! Font Awesome Free: its licence stays -->
  <path d="M1 1h4" sodipodi:nodetypes="cc" stroke="red"/>
</svg>`
    const { drawing, saved, did } = tidy(new Drawing(text))
    expect(drawing.text).toBe(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <!--! Font Awesome Free: its licence stays -->
  <path d="M1 1h4" stroke="red"/>
</svg>`)
    expect(saved).toBe(text.length - drawing.text.length)
    expect(did.map((one) => one.id)).toEqual(['leftovers', 'ids'])
  })

  it('leaves what says whose a drawing is', () => {
    const whose = ['<!-- @license lucide 1.94.0 - ISC -->', '<!-- Copyright 2026 Someone -->', '<!-- SPDX-License-Identifier: MIT -->', '<!-- (c) 2026 Someone -->']
    const text = `${whose.join('\n')}\n<!-- (c) is where the curve ends -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1 1h4" stroke="red"/></svg>`
    expect(tidy(new Drawing(text)).drawing.text.split('\n').slice(0, -1)).toEqual(whose)
  })

  it('says styles as attributes, and a rule that is for one shape', () => {
    expect(tidied('<path style="fill:#f00;stroke:none" d="M0 0h4v4z"/>')).toBe('<path d="M0 0h4v4z" fill="#f00"/>')
    expect(tidied('<style>.a{fill:#123456}.b{fill:#654321}</style><path class="a" d="M0 0h4v4z"/><path class="b" d="M4 4h4v4z"/>')).toBe('<path d="M0 0h4v4z" fill="#123456"/><path d="M4 4h4v4z" fill="#654321"/>')
  })

  it('leaves a sheet whose rules hang on more than one class', () => {
    const inside = '<style>.a{fill:#123456}.b .a{fill:#654321}</style><g class="b"><path class="a" d="M0 0h4v4z"/></g><path class="a" d="M4 4h4v4z"/>'
    expect(tidied(inside)).toBe(inside)
  })

  it('drops what is so anyway, and nothing that a child needs said', () => {
    expect(tidied('<path fill="#000" stroke-width="3" opacity="1" d="M0 0h4v4z"/>')).toBe('<path d="M0 0h4v4z"/>')
    expect(tidied('<g fill="red" stroke="none"><path fill="black" d="M0 0h4v4z"/><path d="M4 4h4v4z"/></g>')).toBe('<g fill="red"><path fill="#000" d="M0 0h4v4z"/><path d="M4 4h4v4z"/></g>')
    // The stroke's width is for the one inside that has a stroke.
    expect(tidied('<g stroke-width="2"><path stroke="red" d="M0 0h4"/><path d="M4 4h4v4z"/></g>')).toContain('stroke-width="2"')
  })

  it('takes out what draws nothing and what nobody names', () => {
    expect(tidied('<defs><linearGradient id="a"/><linearGradient id="b"><stop/></linearGradient></defs><path fill="none" d="M0 0h24v24H0z"/><path fill="url(#b)" d="M0 0h4v4z"/><g/>')).toBe('<defs><linearGradient id="b"><stop/></linearGradient></defs><path fill="url(#b)" d="M0 0h4v4z"/>')
  })

  it('takes groups apart that say nothing, but none that others draw again', () => {
    expect(tidied('<g id="Layer_1"><g transform="translate(2 2)"><path d="M0 0h4v4z"/></g></g>')).toBe('<path d="M2 2h4v4z"/>')
    const again = '<g transform="translate(2 2)"><path id="a" d="M0 0h4v4z"/></g><use href="#a"/>'
    expect(tidied(again)).toBe(again)
  })

  it('puts a transform into the numbers where they can say it', () => {
    expect(tidied('<path transform="translate(-10.001 -2) scale(2)" d="M5.0004 1h6v6h-6z"/>')).toBe('<path d="M0 0h12v12H0z"/>')
    expect(tidied('<circle transform="rotate(30)" cx="4" cy="4" r="2"/>')).toMatch(/^<circle cx="1\.464" cy="5\.464" r="2"\/>$/)
    // A stroke that would be drawn wider one way than the other stays under its transform.
    expect(tidied('<path transform="scale(2 1)" stroke="red" d="M1 1h4v4"/>')).toContain('transform="scale(2 1)"')
  })

  it('writes colours short, and does only what it is asked', () => {
    const inside = '<g><path fill="rgb(255, 0, 0)" d="M0.00001 0h4v4z"/></g>'
    expect(tidied(inside, only('colors'))).toBe('<g><path fill="#f00" d="M0.00001 0h4v4z"/></g>')
    expect(tidied(inside, only('groups'))).toBe('<path fill="rgb(255, 0, 0)" d="M0.00001 0h4v4z"/>')
    expect(tidied('<path d="M1.23456 2.34567h4v4z"/>', { digits: 1 })).toBe('<path d="M1.2 2.3h4v4z"/>')
  })

  it('keeps each element’s key, and lays a drawing out in lines', () => {
    const drawing = new Drawing(svg('<g><path d="M0 0h4v4z"/></g><rect width="3" height="3"/>'))
    const [rect] = [...drawing.elements].find(([, node]) => node.name === 'rect')
    const next = tidy(drawing, { lines: true }).drawing
    expect(next.get(rect).name).toBe('rect')
    expect(next.text).toBe(svg('\n  <path d="M0 0h4v4z"/>\n  <rect width="3" height="3"/>\n'))
    expect(layout(next, { lines: false })).toBe(svg('<path d="M0 0h4v4z"/><rect width="3" height="3"/>'))
  })

  it('says why something is not seen', () => {
    const drawing = new Drawing(svg('<path fill="none" d="M0 0h4v4z"/><path/><g display="none"><path d="M0 0h4v4z"/></g><g/><path opacity="0" d="M0 0h4v4z"/><use href="#gone"/><line x2="4"/><path d="M0 0h4v4z"/>'))
    expect(drawing.root.kids.map((node) => unseen(drawing, node))).toEqual(['no paint', 'empty', 'hidden', 'empty', 'clear', 'leads nowhere', 'no paint', ''])
    expect([...referred(new Drawing(svg('<style>#a{fill:url(#b)}</style><use href="#c"/><path clip-path="url(#d)" aria-labelledby="e f"/>')))].sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
  })
})
