// The icons of an app from one drawing, in the SVG studio: what of the drawing is its ground and what its mark, how it
// sits on the squares that places show, the files of each place with the words that name them, and how a person and an
// AI have them made. What the dots look like is for the pass in a browser.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Desk } from '../../../internal/extensions/builtin/svg/ai/desk.js'
import { toolsOf } from '../../../internal/extensions/builtin/svg/ai/tools.js'
import * as acts from '../../../internal/extensions/builtin/svg/doc/acts.js'
import { Aside } from '../../../internal/extensions/builtin/svg/doc/aside.js'
import { Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { boxOf, viewOf } from '../../../internal/extensions/builtin/svg/doc/measure.js'
import { filesFor, foldersIn, goalOf, ico, notesOf, remembered, wordsFor } from '../../../internal/extensions/builtin/svg/doc/pack.js'
import { partsOf } from '../../../internal/extensions/builtin/svg/doc/parts.js'
import { placesOf } from '../../../internal/extensions/builtin/svg/doc/places.js'
import { Source } from '../../../internal/extensions/builtin/svg/doc/tile.js'
import { Steps } from '../../../internal/extensions/kit/steps.js'
import { AppIcons } from '../../../internal/extensions/builtin/svg/view/pack.js'
import '../../../internal/extensions/kit/controls.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { fakeBridge } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

// This page draws no dots: a picture is the words of what it is.
vi.mock('../../../internal/extensions/builtin/svg/view/tile.js', async (whole) => ({
  ...(await whole()),
  contentOf: async ({ type, as, px, sizes }, source, plan) => (type === 'svg' ? source.file(plan) : new TextEncoder().encode(`${as} ${sizes ?? px} on ${plan.ground}`).buffer),
}))

const page = (body, { view = '0 0 24 24', more = '' } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}"${more}>${body}</svg>`
const of = (body, how) => new Source(new Drawing(page(body, how)))
const LINES = { more: ' fill="none" stroke="currentColor" stroke-width="2"' }
const BELL = '<path d="M6 8a6 6 0 0112 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21h4"/>'
const GLYPH = '<path d="M8 6h8v12H8z" fill="#fff"/>'
const LETTERS = [[34, 6], [44, 7], [55, 4], [63, 7]].map(([x, wide]) => `<path d="M${x} 6h${wide}v12h-${wide}z"/>`).join('')
const drawn = (source, name, said) => source.look(name, source.plan(said)).drawing.text
const share = (source, name, said) => Math.round(source.look(name, source.plan(said)).share * 1000) / 1000

describe('what of a drawing its icon is made of', () => {
  it('is what stands on its ground, which is a tile by its shape', () => {
    const tile = (ground) => of(`${ground}${GLYPH}`)
    expect(tile('<rect width="24" height="24" rx="6" fill="#1d4ed8"/>').own).toMatchObject({ color: '#1d4ed8', plain: true, round: 0.26 })
    expect(tile('<rect width="24" height="24" fill="#1d4ed8"/>').own.round).toBe(0)
    expect(tile('<circle cx="12" cy="12" r="12" fill="#1d4ed8"/>').own.round).toBe(0.5)
    expect(tile('<rect width="24" height="24" rx="6" fill="#1d4ed8"/>').rest.text).toBe(page(GLYPH))
    // A shield, one that is see-through, and one that others go beyond, are parts of the drawing.
    expect(tile('<path d="M12 0l12 4v9c0 6-12 11-12 11S0 19 0 13V4z" fill="#1d4ed8"/>').own).toBeNull()
    expect(tile('<rect width="24" height="24" fill="#1d4ed8" fill-opacity=".4"/>').own).toBeNull()
    expect(tile('<rect x="6" y="4" width="12" height="16" fill="#1d4ed8"/><path d="M1 1h22v2H1z"/>').own).toBeNull()
    // With nothing on it, it is the drawing.
    expect(of('<clipPath id="c"><circle cx="12" cy="12" r="12"/></clipPath><rect width="24" height="24" fill="#1d4ed8" clip-path="url(#c)"/>').own).toBeNull()
  })

  it('is as round as what cuts it, and square to the edges of an icon', () => {
    const clip = '<clipPath id="c"><rect width="24" height="24" rx="6"/></clipPath>'
    const shaded = '<linearGradient id="g"><stop stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>'
    const cut = of(`<defs>${clip}</defs><g clip-path="url(#c)"><rect width="24" height="24" fill="#dbeafe"/><circle cx="12" cy="24" r="14" fill="#166534"/></g>`)
    expect(cut.own).toMatchObject({ round: 0.26, plain: true })
    expect(cut.fills).toBe(true)
    // What goes beyond the tile ends where that did, and has its corners no more.
    expect(cut.rest.text).toBe(page('<clipPath id="page"><rect width="24" height="24"/></clipPath><g clip-path="url(#page)"><circle cx="12" cy="24" r="14" fill="#166534"/></g>'))
    const gradient = of(`<defs>${shaded}</defs><rect width="24" height="24" rx="6" fill="url(#g)"/>${GLYPH}`)
    expect(gradient.bleeds).toBe(true)
    expect(drawn(gradient, 'square')).toContain('<path fill="url(#g)" d="M0 0h24v24H0z"/>')
    // In a tab it stands as it was drawn.
    expect(gradient.file(gradient.plan())).toContain('<rect width="24" height="24" rx="6" fill="url(#g)"/>')
    expect(of(`<defs>${shaded}</defs><rect width="24" height="24" fill="url(#g)"/>${GLYPH}`).fades).toBe(false)
  })

  it('ends at the edge of its page where it goes beyond it by more than a line', () => {
    const over = of('<rect width="24" height="24" fill="#dbeafe"/><circle cx="12" cy="24" r="14" fill="#166534"/>')
    expect(over.box).toEqual({ x: 0, y: 0, width: 24, height: 24 })
    expect(over.own.color).toBe('#dbeafe')
    const slip = of('<path d="M0 12h24" fill="none" stroke="#c33" stroke-width="1"/><path d="M12 -.5v25" stroke="#c33"/>')
    expect(slip.whole.text).not.toContain('clipPath')
  })

  it('has what it draws once more, though the original of that stands in the name', () => {
    const logo = of(`<path d="M2 2h20v20H2z" fill="#c33"/><use href="#o" x="-25" fill="#fff"/>${LETTERS.replace('<path', '<path id="o"')}`, { view: '0 0 72 24' })
    expect(logo.part).toBe('mark')
    expect(logo.whole.text).toMatch(/<defs>\s*<path id="o"[^>]*>\s*<\/defs>/)
    expect(logo.whole.text).toContain('href="#o"')
  })

  it('is the mark of a logo, unless somebody wants more of it', () => {
    const logo = new Drawing(page(`<path d="M2 2h20v20H2z" fill="#c33"/>${LETTERS}`, { view: '0 0 72 24' }))
    const mark = new Source(logo)
    expect([mark.part, mark.box.width]).toEqual(['mark', 20])
    expect(new Source(logo, 'all').box.width).toBe(68)
    expect(new Source(logo, 'name').whole.text).toBe(page(LETTERS, { view: '0 0 72 24' }))
    expect(partsOf(new Drawing(page(LETTERS, { view: '0 0 72 24' })))).toBeNull()
    // A name in two lines is one, and so is one with a dot over a letter, and with a gap as wide as the one to the mark.
    const letters = (list) => list.map(([x, y, wide, high]) => `<path d="M${x} ${y}h${wide}v${high}h-${wide}z"/>`).join('')
    const beside = (list) => partsOf(new Drawing(page(`<path d="M2 2h20v20H2z" fill="#c33"/>${letters(list)}`, { view: '0 0 96 24' })))
    const names = {
      'two lines': [[32, 3, 6, 8], [40, 3, 4, 8], [46, 3, 7, 8], [55, 3, 5, 8], [62, 3, 6, 8], [32, 13, 7, 8], [41, 13, 5, 8], [48, 13, 6, 8]],
      'a dot': [[32, 8, 6, 12], [40, 8, 2, 12], [40, 4, 2, 2], [44, 8, 7, 12], [53, 8, 5, 12]],
      'two words': [[32, 6, 7, 12], [41, 6, 7, 12], [50, 6, 6, 12], [66, 6, 7, 12], [75, 6, 6, 12], [83, 6, 8, 12]],
    }
    for (const [name, list] of Object.entries(names)) expect(beside(list)?.words, name).toHaveLength(list.length)
    // A cup with its handle under a leaf, and three drops under a cloud, are no names.
    const cup = '<path d="M10 1c4 0 4 6 0 7c-2-2-2-5 0-7z" fill="#84cc16"/><path d="M3 11h11v7a4 4 0 01-4 4H7a4 4 0 01-4-4z" fill="#0f766e"/><path d="M15 12h3a3 3 0 010 6h-3v-2h3a1 1 0 000-2h-3z" fill="#0f766e"/>'
    const cloud = '<path d="M7 12a5 5 0 011-9 6 6 0 0111 3 3 3 0 01-1 6z" fill="#64748b"/>'
    const drops = [5, 11, 17].map((x) => `<path d="M${x} 15h2v5h-2z" fill="#3b82f6"/>`).join('')
    expect(partsOf(new Drawing(page(cup)))).toBeNull()
    expect(partsOf(new Drawing(page(cloud + drops)))).toBeNull()
    // Nor is a ring of leaves on a badge, one of which is drawn and the others are copies of it.
    const badge = of('<circle cx="12" cy="12" r="11" fill="#fbf6ea"/><g id="leaf"><path d="M12 2c2 2 2 4 0 6-2-2-2-4 0-6z" fill="#2f6b3a"/><path d="M12 3v4" stroke="#fbf6ea" stroke-width=".4"/></g><use href="#leaf" transform="rotate(90 12 12)"/><use href="#leaf" transform="rotate(180 12 12)"/><use href="#leaf" transform="rotate(270 12 12)"/><circle cx="12" cy="12" r="1.5" fill="#b4472e"/>')
    expect(badge.parts).toBeUndefined()
    // A sun over hills is one picture, though there is sky between them.
    expect(of('<rect width="24" height="24" fill="#dbeafe"/><circle cx="18" cy="6" r="3" fill="#fbbf24"/><circle cx="8" cy="26" r="12" fill="#166534"/><circle cx="20" cy="27" r="10" fill="#15803d"/>').parts).toBeUndefined()
  })
})

describe('how it sits on a square', () => {
  it('has the ground that it shows on, and room around it', () => {
    expect(of(BELL, LINES).plan()).toMatchObject({ ground: '#16181d', ink: '#f1f2f4', room: 0.18, round: 0.22, tab: 'bare', tint: null, adapts: false })
    expect(of('<circle cx="12" cy="12" r="9" fill="#fafafa"/>').plan().ground).toBe('#16181d')
    expect(of('<circle cx="12" cy="12" r="9" fill="#c33"/>').plan().ground).toBe('#ffffff')
    const tile = of(`<rect width="24" height="24" rx="6" fill="#1d4ed8"/>${GLYPH}`)
    // As much room as it had on its own tile.
    expect(tile.plan()).toMatchObject({ lifts: true, ground: '#1d4ed8', room: 0.25, round: 0.26, tab: 'ground', tint: '#1d4ed8' })
    expect(tile.plan({ lifts: false, ground: '#000000' })).toMatchObject({ lifts: false, ground: '#000000', room: 0.18, tab: 'bare' })
    expect(tile.plan({ room: -0.1, round: 0.5, tab: 'bare' })).toMatchObject({ room: -0.1, round: 0.5, tab: 'bare' })
  })

  it('stays where it was on its own tile, and else is in the middle', () => {
    const middle = (source, said) => {
      const { x, width } = viewOf(source.look('square', source.plan(said)).drawing)
      return x + width / 2
    }
    const right = '<path d="M10 6h8v12h-8z" fill="#fff"/>'
    expect(middle(of(`<rect width="24" height="24" rx="6" fill="#1d4ed8"/>${right}`))).toBe(12)
    expect(middle(of(right))).toBe(14)
  })

  it('stays within what a phone never cuts away, however round it is there', () => {
    const [disc, square] = [of('<circle cx="12" cy="12" r="10" fill="#c33"/>'), of('<path d="M2 2h20v20H2z" fill="#c33"/>')]
    expect([share(disc, 'mask'), share(square, 'mask')]).toEqual([0.64, 0.566])
    expect([share(disc, 'mask', { room: 0 }), share(square, 'mask', { room: 0 })]).toEqual([0.8, 0.566])
    // Of a layer people see the middle two thirds.
    expect([share(disc, 'layer'), share(disc, 'layer', { room: 0 }), share(square, 'layer', { room: 0 })]).toEqual([0.427, 0.611, 0.432])
    // A picture goes to the edges of both.
    const picture = of('<rect width="24" height="24" fill="#dbeafe"/><circle cx="12" cy="24" r="14" fill="#166534"/>')
    expect([share(picture, 'square'), share(picture, 'mask'), share(picture, 'layer')]).toEqual([1, 1, 0.667])
  })

  it('is told to be cut only where it goes beyond the corners', () => {
    const square = of('<path d="M2 2h20v20H2z" fill="#c33"/>')
    const cut = (name, said) => square.look(name, square.plan(said)).cut
    expect([cut('tile'), cut('tile', { room: 0 }), cut('tile', { room: 0, round: 0 }), cut('square', { room: 0 }), cut('square', { room: -0.1 })]).toEqual([false, true, false, false, true])
  })

  it('turns light on a dark ground where it would be lost, but not on its own', () => {
    const black = of('<path d="M2 22L12 2l10 20z" fill="#111"/><circle cx="12" cy="16" r="3" fill="#f60"/>')
    expect(black.plan().adapts).toBe(true)
    expect(drawn(black, 'square')).toContain('#111')
    expect(drawn(black, 'dark')).not.toContain('#111')
    expect(drawn(black, 'dark')).toContain('#f60')
    expect(drawn(black, 'square', { ground: '#101010' })).not.toContain('#111')
    const night = of('<rect width="24" height="24" fill="#0b1220"/><path d="M6 6h12v12H6z" fill="#1e3a8a"/>')
    expect(drawn(night, 'square')).toContain('#1e3a8a')
    // Nor are the colours of a picture that goes to its edges.
    const hills = of('<rect width="24" height="24" fill="#dbeafe"/><path d="M0 14h24v10H0z" fill="#14342b"/><path d="M0 20h24v4H0z" fill="#0f2a22"/>')
    expect(drawn(hills, 'dark')).toContain('#14342b')
    // A drawing with a single colour that is none takes that of the ground it had.
    const tile = of(`<rect width="24" height="24" rx="6" fill="#1d4ed8"/>${GLYPH}`)
    expect(drawn(tile, 'dark')).toContain('fill="#1d4ed8"')
    expect(drawn(tile, 'gray')).toContain('fill="#ffffff"')
  })

  it('is grey for a colour that people choose, light enough to be told from black', () => {
    const gray = (one, two) => {
      const source = of(`<path d="M2 2h9v20H2z" fill="${one}"/><path d="M13 2h9v20h-9z" fill="${two}"/>`)
      return source.look('gray', source.plan()).gray
    }
    // The lightest colour becomes white, or most of it light enough, but that by no more than two and a half times.
    expect(gray('#ccc', '#bbb')).toBeCloseTo(1.25, 2)
    expect(gray('#fff', '#ddd')).toBe(1)
    const spot = of('<path d="M2 2h9v20H2z" fill="#c00"/><path d="M13 2h2v2h-2z" fill="#fff"/>')
    expect(spot.look('gray', spot.plan()).gray).toBe(2.5)
    // A shape that only cuts others counts for nothing, and of a gradient each colour as far as it shows.
    const cut = of('<defs><path id="a" d="M0 0h24v24H0z"/><clipPath id="c"><use href="#a"/></clipPath><linearGradient id="g"><stop stop-color="#f00"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><g clip-path="url(#c)"><path d="M2 2h9v20H2z" fill="url(#g)"/><path d="M13 2h9v20h-9z" fill="#f00"/></g>')
    expect(cut.look('gray', cut.plan()).gray).toBeCloseTo(4.7, 1)
  })
})

describe('the picture in a tab', () => {
  const file = (source, said) => source.file(source.plan(said))

  it('takes the colour of the tab, or one that somebody chose', () => {
    const bell = of(BELL, LINES)
    expect(file(bell)).toContain('<style>:root { color: #16181d } @media (prefers-color-scheme: dark) { :root { color: #f1f2f4 } }</style>')
    // It touches the edges of a square page.
    expect(file(bell)).toContain('viewBox="-0.303 -0.803 24.606 24.606"')
    expect(file(bell, { tint: '#1d4ed8' })).toContain('stroke="#1d4ed8"')
    expect(file(bell, { tint: '#1d4ed8' })).not.toContain('<style>')
    expect(file(bell, { tab: 'ground', room: 0.1 })).toMatch(/<rect [^>]*fill="#16181d" stroke="none"\/>.*stroke="#f1f2f4"|stroke="#f1f2f4".*<rect [^>]*fill="#16181d" stroke="none"\/>/s)
  })

  it('turns only what would be lost in a dark one', () => {
    const two = of('<path d="M2 2h9v20H2z" fill="#111"/><path d="M13 2h9v20h-9z" fill="#f60"/>')
    expect(file(two)).toBe(page('<style>:root { color: #111111 } @media (prefers-color-scheme: dark) { :root { color: #e1e1e1 } }</style><path d="M2 2h9v20H2z" fill="currentColor"/><path d="M13 2h9v20h-9z" fill="#f60"/>', { view: '2 2 20 20' }) + '\n')
    expect(file(two, { adapts: false })).not.toContain('<style>')
    const minds = of('<style>@media (prefers-color-scheme: dark) { path { fill: #fff } }</style><path d="M2 2h20v20H2z" fill="#111"/>')
    expect(file(minds).match(/<style>/g)).toHaveLength(1)
  })

  it('stands on its tile, cut to its corners where it goes beyond them', () => {
    const tile = of(`<rect width="24" height="24" rx="6" fill="#1d4ed8"/>${GLYPH}`)
    expect(file(tile)).toBe(`${page(`<rect x="0" y="0" width="24" height="24" rx="6.24" fill="#1d4ed8"/>${GLYPH}`)}\n`)
    expect(file(tile, { room: -0.2 })).toMatch(/<clipPath id="tile"><rect [^>]*rx=/)
  })

  it('has lines that can be seen in 16 pixels, if one wants it', () => {
    const fine = of('<path d="M2 2h60v60H2z"/>', { view: '0 0 64 64', more: ' fill="none" stroke="#c00" stroke-width="2"' })
    expect(fine.thin).toBeCloseTo(0.52, 2)
    expect(notesOf(fine, fine.plan(), file(fine))).toEqual(['Its finest line is 0.5 pixels wide in a tab, and all but gone.'])
    expect(notesOf(fine, fine.plan({ thick: true }), '')).toEqual([])
    const thick = new Drawing(file(fine, { thick: true }))
    expect(Number(/<path[^>]* stroke-width="([\d.]+)"/.exec(thick.text)[1])).toBeCloseTo(6.2, 1)
    expect(boxOf(thick, thick.root, { ink: true }).width / Number(/viewBox="\S+ \S+ (\S+)/.exec(thick.text)[1])).toBeCloseTo(1, 2)
  })
})

describe('the files of it', () => {
  it('go where a project keeps such files, or would', () => {
    const in_ = (...paths) => foldersIn(['src/logo.svg', ...paths])
    expect(in_()).toEqual({ web: 'public', install: 'public', iphone: 'ios/Assets.xcassets/AppIcon.appiconset', android: 'android/app/src/main/res' })
    expect(in_('static/fonts/a.svg', 'static/hero.png')).toMatchObject({ web: 'static', install: 'static' })
    expect(in_('web/public/img/favicon.ico', 'web/public/icon-192.png', 'web/public/icon-512.png')).toMatchObject({ web: 'web/public/img' })
    // Next.js finds them beside its pages, and serves the rest from public.
    expect(in_('src/app/favicon.ico', 'public/next.svg')).toMatchObject({ web: 'src/app', install: 'public' })
    expect(in_('ios/Shop/Assets.xcassets/AccentColor.png', 'app/src/main/res/drawable/a.png')).toMatchObject({ iphone: 'ios/Shop/Assets.xcassets/AppIcon.appiconset', android: 'app/src/main/res' })
    expect(in_('ios/Shop/Images.xcassets/AppIcon.appiconset/40.png').iphone).toBe('ios/Shop/Images.xcassets/AppIcon.appiconset')
  })

  const names = (targets, paths, flat = false) => filesFor(targets, foldersIn(paths), paths, { flat }).map(({ path }) => path)

  it('keep the names that are there already', () => {
    expect(names(['web', 'install'], [])).toEqual(['favicon.ico', 'favicon.svg', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'].map((name) => `public/${name}`))
    const own = ['public/favicon.ico', 'public/icon.svg', 'public/apple-touch-icon-180x180.png', 'public/android-chrome-192x192.png', 'public/android-chrome-512x512.png', 'public/maskable-512.png']
    expect(names(['web', 'install'], own)).toEqual(own)
    expect(names(['web'], ['app/favicon.ico'])).toEqual(['app/favicon.ico', 'app/icon.svg', 'app/apple-icon.png'])
  })

  it('are for Android in layers, and whole at every size that is there', () => {
    const res = 'app/src/main/res'
    expect(names(['android'], [`${res}/mipmap-hdpi/ic_launcher.webp`, `${res}/mipmap-hdpi/ic_launcher_round.png`], true)).toEqual([
      `${res}/mipmap-xxxhdpi/ic_launcher_foreground.png`,
      `${res}/mipmap-xxxhdpi/ic_launcher_monochrome.png`,
      `${res}/mipmap-hdpi/ic_launcher.webp`,
      `${res}/mipmap-hdpi/ic_launcher_round.png`,
      `${res}/mipmap-xxxhdpi/ic_launcher.png`,
      `${res}/mipmap-xxxhdpi/ic_launcher_round.png`,
      'app/src/main/ic_launcher-playstore.png',
    ])
    expect(names(['android'], []).some((name) => /monochrome/.test(name))).toBe(false)
  })

  const words = (targets, paths = [], flat = false) => {
    const folders = foldersIn(paths)
    return Object.fromEntries(wordsFor(filesFor(targets, folders, paths, { flat }), folders, { ground: '#1d4ed8', name: 'The "Shop"' }).map((one) => [one.id, one]))
  }

  it('are named in the page’s head and in the manifest as a site serves them', () => {
    const { head, manifest } = words(['web', 'install'], ['web/public/brand/favicon.ico'])
    expect(head.text).toBe('<link rel="icon" href="/brand/favicon.ico" sizes="32x32">\n<link rel="icon" href="/brand/favicon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="/brand/apple-touch-icon.png">\n<link rel="manifest" href="/manifest.webmanifest">\n')
    expect(JSON.parse(manifest.text)).toEqual({
      name: 'The "Shop"',
      icons: [
        { src: '/brand/icon-192.png', type: 'image/png', sizes: '192x192' },
        { src: '/brand/icon-512.png', type: 'image/png', sizes: '512x512' },
        { src: '/brand/icon-maskable-512.png', type: 'image/png', sizes: '512x512', purpose: 'maskable' },
      ],
    })
    expect(words(['web']).head.text).not.toContain('manifest')
    expect(words(['web'], ['app/favicon.ico'])).toEqual({})
  })

  it('are named for Xcode and for Android', () => {
    const { contents } = words(['iphone'])
    expect(contents.path).toBe('ios/Assets.xcassets/AppIcon.appiconset/Contents.json')
    expect(JSON.parse(contents.text).images.map(({ filename, size, appearances }) => [filename, size, appearances?.[0].value])).toEqual([['AppIcon.png', '1024x1024', undefined], ['AppIcon-dark.png', '1024x1024', 'dark'], ['AppIcon-tinted.png', '1024x1024', 'tinted']])
    const { launcher, ground } = words(['android'], [], true)
    const xml = new DOMParser().parseFromString(launcher.text, 'application/xml')
    expect([...xml.documentElement.children].map((node) => [node.nodeName, node.getAttribute('android:drawable')])).toEqual([['background', '@color/ic_launcher_background'], ['foreground', '@mipmap/ic_launcher_foreground'], ['monochrome', '@mipmap/ic_launcher_monochrome']])
    expect(ground.text).toContain('<color name="ic_launcher_background">#1D4ED8</color>')
    expect(words(['android']).launcher.text).not.toContain('monochrome')
  })

  it('are what a run is told of, each with where it belongs', () => {
    const folders = foldersIn([])
    const files = filesFor(['web', 'iphone'], folders, [])
    const goal = goalOf(files, wordsFor(files, folders, { ground: '#fff' }), 'src/bell.svg')
    for (const { path } of files) expect(goal).toContain(`- ${path}`)
    expect(goal).toContain('public/favicon.ico (16, 32, 48 px)')
    expect(goal).toContain('Write ios/Assets.xcassets/AppIcon.appiconset/Contents.json:')
  })

  it('are one for old browsers, with each of its sizes', () => {
    const bytes = new DataView(ico([{ px: 16, bytes: new Uint8Array([1, 2, 3]).buffer }, { px: 256, bytes: new Uint8Array([4, 5]).buffer }]))
    expect([bytes.getUint16(0, true), bytes.getUint16(2, true), bytes.getUint16(4, true)]).toEqual([0, 1, 2])
    const entry = (i) => [bytes.getUint8(6 + 16 * i), bytes.getUint8(7 + 16 * i), bytes.getUint32(14 + 16 * i, true), bytes.getUint32(18 + 16 * i, true)]
    expect([entry(0), entry(1)]).toEqual([[16, 16, 3, 38], [0, 0, 2, 41]])
    expect([...new Uint8Array(bytes.buffer).slice(38)]).toEqual([1, 2, 3, 4, 5])
  })
})

describe('the places that show it', () => {
  it('are those that somebody has icons for', () => {
    const bell = of(BELL, LINES)
    const shown = (...targets) => placesOf(bell, bell.plan(), targets).map(({ id, screens }) => `${id} ${screens.length}`)
    expect(shown('web')).toEqual(['tab 2', 'iphone 1'])
    expect(shown('install')).toEqual(['desktop 2', 'android 3'])
    expect(shown('web', 'install', 'iphone', 'android')).toEqual(['tab 2', 'iphone 3', 'desktop 2', 'android 4'])
    // Of more than one colour a phone cannot take the shape alone.
    const two = of('<path d="M2 2h9v20H2z" fill="#0a0"/><path d="M13 2h9v20h-9z" fill="#f60"/>')
    expect(placesOf(two, two.plan(), ['android'])[0].screens).toHaveLength(3)
  })
})

const ICON = page(BELL, LINES)

describe('icons made in the project', () => {
  it('are one step, over what is there, and all of it comes back', async () => {
    const lab = fakeBridge({ 'public/favicon.svg': 'the old one', 'public/favicon.ico': new Uint8Array([7]) })
    const steps = new Steps(lab.bridge)
    await steps.load()
    const bytes = new Uint8Array([1, 2]).buffer
    const { paths } = await acts.put({ steps }, [{ path: 'public/favicon.svg', content: 'a new one' }, { path: 'public/favicon.ico', content: bytes }, { path: 'public/a.png', content: bytes }], { title: 'Icons', by: 'You' })
    expect(paths).toEqual(['public/favicon.svg', 'public/favicon.ico', 'public/a.png'])
    expect([lab.text('public/favicon.svg'), lab.text('public/favicon.ico'), lab.has('public/a.png')]).toEqual(['a new one', '\u0001\u0002', true])
    await steps.undo()
    expect([lab.text('public/favicon.svg'), lab.text('public/favicon.ico'), lab.has('public/a.png')]).toEqual(['the old one', '\u0007', false])
    await steps.redo()
    expect([lab.text('public/favicon.svg'), lab.text('public/favicon.ico'), lab.has('public/a.png')]).toEqual(['a new one', '\u0001\u0002', true])
  })

  const studio = (files) => {
    const lab = fakeBridge(files)
    const tools = toolsOf(new Desk(new Aside(null)), { picture: vi.fn(async () => 'a picture'), tracing: null })
    return { ...lab, make: (input = {}) => tools.app_icons({ look: false, ...input }, { ...lab.bridge, by: 'Claude Code' }), undo: () => tools.undo({}, { ...lab.bridge, by: 'Claude Code' }) }
  }

  it('by an AI, which is told what it made, and what is left to write', async () => {
    const lab = studio({ 'src/bell.svg': ICON, 'public/favicon.ico': new Uint8Array([7]) })
    const would = await lab.make({ drawing: 'bell', make: false, ground: 'rebeccapurple' })
    expect(would).toMatch(/^Nothing is written yet\./)
    expect(would).toContain('Ground #663399, currentColor on it #f1f2f4. Space 18%, corners 22%. In a tab bare')
    expect(lab.paths()).toEqual(['public/favicon.ico', 'src/bell.svg'])
    const told = await lab.make({ drawing: 'bell', ground: '#1d4ed8', space: 10 })
    expect(told).toMatch(/^6 files made of src\/bell\.svg, as one step:\n- public\/favicon\.ico \(16, 32, 48 px\)/)
    expect(told).toContain('1 file took the place of what was there: public/favicon.ico. undo brings that back.')
    expect(told).toContain('<link rel="icon" href="/favicon.svg" type="image/svg+xml">')
    expect(told).toContain('"purpose": "maskable"')
    expect(lab.text('public/icon-192.png')).toBe('tile 192 on #1d4ed8')
    expect(lab.told.at(-1).data).toMatchObject({ by: 'Claude Code', title: 'Make the app’s icons from bell', icons: 'src/bell.svg' })
    await lab.undo()
    expect(lab.paths()).toEqual(['public/favicon.ico', 'src/bell.svg'])
    expect(lab.text('public/favicon.ico')).toBe('\u0007')
  })

  it('again as they were made last, but for what is said', async () => {
    const lab = studio({ 'src/bell.svg': ICON })
    await lab.make({ drawing: 'bell', for: ['web'], ground: '#1d4ed8', tab_color: '#1d4ed8', folders: { web: 'site' } })
    const [last] = await remembered(lab.bridge)
    expect(last).toMatchObject({ path: 'src/bell.svg', on: ['web'], folders: { web: 'site' }, said: { ground: '#1d4ed8', tint: '#1d4ed8' } })
    const told = await lab.make({ drawing: 'bell', tab_color: 'none', corners: 50 })
    expect(told).toMatch(/^3 files made/)
    expect(told).toContain('Ground #1d4ed8, currentColor on it #f1f2f4. Space 18%, corners 50%. In a tab bare.')
    expect(await remembered(lab.bridge)).toHaveLength(1)
  })

  it('and not of what is no icon', async () => {
    const lab = studio({ 'src/bell.svg': ICON, 'src/none.svg': page('<g/>') })
    await expect(lab.make()).rejects.toThrow('Say which drawing: the user has none open.')
    await expect(lab.make({ drawing: 'none' })).rejects.toThrow('Nothing is drawn in src/none.svg.')
    await expect(lab.make({ drawing: 'bell', part: 'name' })).rejects.toThrow('is no mark with a name beside it')
    await expect(lab.make({ drawing: 'bell', ground: 'none' })).rejects.toThrow('ground: none is no colour.')
    await expect(lab.make({ drawing: 'bell', folders: { web: '../up' } })).rejects.toThrow('is not in the project')
    expect(lab.paths()).toHaveLength(2)
  })
})

describe('the page that makes them', () => {
  let lab
  let studio
  let icons
  beforeEach(async () => {
    lab = fakeBridge({ 'src/bell.svg': ICON, 'src/disc.svg': page('<circle cx="12" cy="12" r="9" fill="#c33"/>'), 'src/none.svg': page('') })
    studio = studioOn({ ...lab.bridge, ui: { ...lab.bridge.ui, toast: vi.fn(async () => {}) } })
    await studio.start({ id: 'shop', name: 'Shop', root: '/' })
    icons = new AppIcons(studio)
  })

  it('begins with the drawing that is marked, and asks where none is', async () => {
    await icons.begin()
    expect(icons.of).toBeNull()
    studio.mark(['src/disc.svg'])
    await icons.begin()
    expect(icons.of).toMatchObject({ path: 'src/disc.svg', name: 'disc' })
    await expect(icons.begin({ path: 'src/none.svg' })).rejects.toThrow('Nothing is drawn in it yet')
    // One that is no file yet can be made into icons too.
    await icons.begin({ drawing: new Drawing(ICON), path: 'sun.svg' })
    expect(icons.of).toMatchObject({ path: null, name: 'sun' })
  })

  it('has its colours to pick from in the picker of the ground, and white and black', async () => {
    // jsdom draws no picture, reads no colour and opens no popover.
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:look', revokeObjectURL: () => {} }))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, getImageData: () => ({ data: [204, 51, 51, 255] }) })
    Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {} })
    await icons.begin({ path: 'src/disc.svg' })
    const left = document.body.appendChild(document.createElement('div'))
    render(icons.left(), left)
    left.querySelector('fd-color[label^="Ground"] button').click()
    const offered = [...document.querySelectorAll('.fd-swatches > button')]
    expect(offered.map((el) => el.getAttribute('aria-label'))).toEqual(['#cc3333', '#ffffff', '#16181d'])
    offered[1].click()
    expect(icons.plan.ground).toBe('#ffffff')
    document.body.replaceChildren()
  })

  // late has what the store keeps come only once the test says so, as on a computer that has much to do.
  const late = () => {
    const { store } = studio.bridge
    let answer
    const then = new Promise((done) => (answer = done))
    studio.bridge.store = { ...store, get: async (what) => (await then, store.get(what)) }
    return answer
  }
  const pick = (path) => icons.pick(studio.library.entry(path))
  const aim = (target) => (icons.on.add(target), icons.touch())

  it('leaves a person what they said when the list of what was made last comes late', async () => {
    const answer = late()
    const begun = icons.begin()
    await pick('src/disc.svg')
    aim('iphone')
    answer()
    await begun
    expect([icons.of.path, ...icons.on]).toEqual(['src/disc.svg', 'web', 'install', 'iphone'])
  })

  it('has them as they were made last, also when it learns of that late, unless a person said something since', async () => {
    await icons.begin({ path: 'src/bell.svg' })
    icons.set({ ground: '#1d4ed8' })
    await icons.put()
    for (const [said, ground] of [[null, '#1d4ed8'], [{ ground: '#c33' }, '#c33']]) {
      icons = new AppIcons(studio)
      const answer = late()
      const begun = icons.begin()
      await pick('src/bell.svg')
      if (said) icons.set(said)
      answer()
      await begun
      expect(icons.plan.ground).toBe(ground)
    }
  })

  it('is as a person left it when they come back to it, and takes in what they drew meanwhile', async () => {
    await icons.begin()
    await pick('src/disc.svg')
    icons.set({ room: 0.1 })
    aim('android')
    studio.place = 'gallery'
    await icons.begin()
    expect([icons.plan.room, icons.on.has('android')]).toEqual([0.1, true])
    await icons.begin({ drawing: new Drawing(page('<circle cx="12" cy="12" r="9" fill="#2f7de1"/>')), path: 'src/disc.svg' })
    expect([icons.plan.room, icons.on.has('android'), icons.of.drawing.text.includes('#2f7de1'), icons.source.whole.text.includes('#2f7de1')]).toEqual([0.1, true, true, true])
    // Another drawing begins anew, and the first one is as it was left still.
    await icons.begin({ path: 'src/bell.svg' })
    expect([icons.plan.room, icons.on.has('android')]).toEqual([0.18, false])
    studio.mark(['src/disc.svg'])
    await icons.begin()
    expect([icons.plan.room, icons.on.has('android')]).toEqual([0.1, true])
  })

  it('goes on with the drawing that was asked for last, whichever is read first', async () => {
    const { library } = studio
    const read = library.drawing.bind(library)
    let slow
    library.drawing = async (entry) => (entry.path === 'src/bell.svg' && (await new Promise((done) => (slow = done))), read(entry))
    const first = icons.begin({ path: 'src/bell.svg' })
    await icons.begin({ path: 'src/disc.svg' })
    slow()
    await first
    expect(icons.of.path).toBe('src/disc.svg')
  })

  it('keeps with a drawing how its own were made, when a person goes on to another one meanwhile', async () => {
    await icons.begin({ path: 'src/bell.svg' })
    icons.set({ ground: '#1d4ed8' })
    const { act } = studio
    let write
    studio.act = async (run) => (await new Promise((done) => (write = done)), act.call(studio, run))
    const made = icons.put()
    await vi.waitFor(() => expect(write).toBeTruthy())
    await icons.begin({ path: 'src/disc.svg' })
    icons.set({ room: 0.1 })
    write()
    await made
    expect((await remembered(studio.bridge)).map(({ path, said }) => [path, said])).toEqual([['src/bell.svg', { ground: '#1d4ed8' }]])
    expect([icons.of.path, icons.plan.room, icons.done, icons.touched]).toEqual(['src/disc.svg', 0.1, null, true])
  })

  it('puts them into the project and knows that they are there, until something is another', async () => {
    await icons.begin({ path: 'src/bell.svg' })
    icons.set({ ground: '#1d4ed8' })
    expect(icons.done).toBeNull()
    await icons.put()
    expect(lab.has('public/apple-touch-icon.png')).toBe(true)
    expect(icons.done).toBe(icons.key)
    icons.set({ room: 0.1 })
    expect(icons.done).not.toBe(icons.key)
    // Another page, or the same one tomorrow, has them as they were made.
    const other = new AppIcons(studio)
    await other.begin({ path: 'src/bell.svg' })
    expect([other.plan.ground, other.plan.room, other.done === other.key]).toEqual(['#1d4ed8', 0.18, true])
    other.reset()
    expect(other.plan.ground).toBe('#16181d')
  })

  it('follows an AI that makes them, unless a person has a hand in it', async () => {
    const tools = toolsOf(new Desk(new Aside(null)), { picture: vi.fn(), tracing: null })
    const make = (input) => tools.app_icons({ look: false, drawing: 'bell', ...input }, { ...lab.bridge, by: 'Claude Code' })
    await icons.begin({ path: 'src/bell.svg' })
    await make({ ground: '#1d4ed8', for: ['web', 'iphone'] })
    await studio.reload()
    await icons.load()
    expect([icons.plan.ground, [...icons.on], icons.done === icons.key]).toEqual(['#1d4ed8', ['web', 'iphone'], true])
    icons.set({ room: 0.3 })
    await make({ ground: '#c33' })
    await icons.load()
    expect([icons.plan.ground, icons.plan.room]).toEqual(['#1d4ed8', 0.3])
    // Whoever asks to see them has them as the AI made them.
    await icons.begin({ path: 'src/bell.svg', anew: true })
    expect([icons.plan.ground, icons.plan.room, icons.done === icons.key]).toEqual(['#cc3333', 0.18, true])
  })
})
