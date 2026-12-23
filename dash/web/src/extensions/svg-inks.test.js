// Which ground, light or dark, a drawing of SVG Studio lies on: that of all drawings, or the other where more of it is seen.
import { describe, expect, it } from 'vitest'
import { Draft, Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { betterOn, forGround } from '../../../internal/extensions/builtin/svg/doc/inks.js'
import { Gallery } from '../../../internal/extensions/builtin/svg/view/gallery.js'
import { fakeBridge } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

const svg = (inside, more = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 96"${more}>${inside}</svg>`
const on = (inside, more) => betterOn(new Drawing(svg(inside, more)))
const CUP = '<path fill="#1f7a5c" d="M16 40h52v38H16z"/>'
const WORD = '<g fill="none" stroke="#1d2b26" stroke-width="7.5"><path d="M116 26v44M142 40l-25 17M126 52l17 18"/><path d="M154 56h26a13 13 0 1 0-4 10"/></g>'

describe('the ground that more of a drawing is seen on', () => {
  it('is the light one for dark ink beside other colours, and the dark one for light ink', () => {
    expect(on(CUP + WORD)).toBe('light')
    expect(on(CUP + WORD.replace('#1d2b26', '#f7f3ea'))).toBe('dark')
    expect(on('<path d="M2 2h20v20H2z"/>')).toBe('light')
    expect(on('<path fill="none" stroke="#fdfdfd" stroke-width="4" d="M2 2h20"/>')).toBe('dark')
    expect(on('<linearGradient id="g"><stop stop-color="#111"/><stop offset="1" stop-color="#2a2a30"/></linearGradient><path fill="url(#g)" d="M2 2h20v20H2z"/>')).toBe('light')
  })

  it('is either for a drawing that shows on both, by its colour or by what lies on it', () => {
    expect(on(CUP)).toBeNull()
    // A yellow is hardly darker than white, and still seen on it; one that is nearly white is not.
    expect(on('<path fill="#f2b33d" d="M2 2h20v20H2z"/>')).toBeNull()
    expect(on('<path fill="#fffbe0" d="M2 2h20v20H2z"/>')).toBe('dark')
    expect(on('<rect width="96" height="96" fill="#111"/><path fill="#fff" d="M20 20h40v40H20z"/>')).toBeNull()
    expect(on('<rect width="96" height="96" fill="#111"/><path fill="#000" d="M20 20h40v40H20z"/>')).toBe('light')
    // One that is hardly there hides nothing beneath it.
    expect(on('<rect width="96" height="96" fill="#c33" opacity="0.1"/><path d="M20 20h60v60H20z"/>')).toBe('light')
  })

  it('is either where only a little of it fades, where it sees to it itself, or nothing is drawn', () => {
    expect(on('<path fill="#c33" d="M0 0h200v90H0z"/><path d="M300 80h8v8h-8z"/>')).toBeNull()
    expect(on('<path fill="currentColor" d="M2 2h20v20H2z"/>')).toBeNull()
    expect(on('<style>@media (prefers-color-scheme: dark) { path { fill: #fff } }</style><path d="M2 2h20v20H2z"/>')).toBeNull()
    expect(on('<path fill="none" d="M2 2h20v20H2z"/>')).toBeNull()
    expect(betterOn(new Drawing('<svg><g></svg>'))).toBeNull()
  })
})

describe('a drawing in the studio', () => {
  const FILES = { 'brand/logo.svg': svg(CUP + WORD), 'brand/cup.svg': svg(CUP) }
  const opened = async () => {
    const studio = studioOn(fakeBridge(FILES).bridge)
    await studio.start({ id: 'shop', name: 'Shop', root: '/shop' })
    studio.ground = 'dark'
    return studio
  }

  it('opens on the ground that shows all of it, and on the other once somebody turns it', async () => {
    const studio = await opened()
    const grounds = () => [studio.under.now, studio.ground]
    await studio.open('brand/logo.svg')
    expect(grounds()).toEqual(['light', 'dark'])
    studio.under.turn()
    expect(grounds()).toEqual(['dark', 'dark'])
    // While it is worked on, nothing turns it but a person.
    studio.under.turn()
    const draft = studio.doc.draft()
    draft.do((change, { elements }) => [...elements.values()].forEach((node) => node.name === 'g' && change.set(node, 'stroke', '#fff')))
    await studio.commit(draft, 'Paint it')
    expect(studio.doc.text).toContain('#fff')
    expect(grounds()).toEqual(['light', 'dark'])
    await studio.open('brand/cup.svg')
    expect(grounds()).toEqual(['dark', 'dark'])
    studio.under.turn()
    expect(grounds()).toEqual(['light', 'light'])
  })

  it('lies in the gallery where all of it is seen, whatever the others lie on', async () => {
    const studio = await opened()
    await studio.library.survey(studio.library.entries)
    const gallery = new Gallery(studio, document.createElement('div'), {})
    const ground = (path) => gallery.look({ kind: 'drawing', id: path, name: path, entry: studio.library.entries.find((entry) => entry.path === path) }).on
    expect(ground('brand/logo.svg')).toBe('light')
    expect(ground('brand/cup.svg')).toBeNull()
    expect(gallery.look({ kind: 'take', id: 't', name: 'A word', take: { id: 't', text: svg(WORD) } }).on).toBe('light')
  })
})

describe('a drawing for the other ground', () => {
  const made = (text, ground) => {
    const draft = new Draft(new Drawing(text))
    forGround(draft, ground)
    return draft.drawing.text
  }
  const hexes = (text) => [...new Set(text.match(/#[0-9a-f]{3,8}\b/gi))]

  it('has the parts that are lost there in other colours, wherever the drawing says them, and the rest as it was', () => {
    const dark = made(svg(CUP + WORD), 'dark')
    expect(betterOn(new Drawing(dark))).toBe('dark')
    expect(dark.replace(/stroke="#\w+"/, 'stroke="#1d2b26"')).toBe(svg(CUP + WORD))
    const ruled = svg(`<style>.ink { fill: #1d2b26 }</style><path class="ink" d="M116 26h44v40h-44z"/>${CUP}`)
    expect(hexes(made(ruled, 'dark'))).toHaveLength(2)
    expect(made(ruled, 'dark')).not.toContain('#1d2b26')
    const back = made(svg(CUP + WORD.replace('#1d2b26', '#f7f3ea')), 'light')
    expect(betterOn(new Drawing(back))).toBe('light')
    // Black that nobody wrote is written, and a gradient has other stops.
    expect(made(svg('<path d="M2 2h20v20H2z"/>'), 'dark')).toMatch(/^<svg [^>]*fill="#[a-f]\w+"/)
    expect(betterOn(new Drawing(made(svg('<linearGradient id="g"><stop stop-color="#111"/><stop offset="1" stop-color="#2a2a30"/></linearGradient><path fill="url(#g)" d="M2 2h20v20H2z"/>'), 'dark')))).toBe('dark')
  })

  it('leaves alone what lies on a part that is seen, also in the same colour, and what sees to it itself', () => {
    const badge = '<rect width="96" height="96" fill="#fff"/><path fill="#111" d="M20 20h40v40H20z"/>'
    const both = made(svg(`${badge}<path fill="#111" d="M120 20h160v40H120z"/>`), 'dark')
    expect(both).toContain(badge)
    expect(hexes(both)).toHaveLength(3)
    for (const same of [svg(badge), svg(CUP), svg('<path fill="currentColor" d="M2 2h20v20H2z"/>')]) expect(made(same, 'dark')).toBe(same)
  })
})
