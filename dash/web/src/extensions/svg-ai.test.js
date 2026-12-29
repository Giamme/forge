// What an AI does with a project's drawings, through the SVG studio's tools: what each answers, what it leaves in the
// files as one step in the AI's name, and what it refuses. How a drawing looks to it is for the pass in a browser.
import { describe, expect, it, vi } from 'vitest'
import { Desk } from '../../../internal/extensions/builtin/svg/ai/desk.js'
import { toolsOf } from '../../../internal/extensions/builtin/svg/ai/tools.js'
import { Aside } from '../../../internal/extensions/builtin/svg/doc/aside.js'
import { Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { Theirs } from '../../../internal/extensions/builtin/svg/view/theirs.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'

// This page draws no pictures to compare: a tidy-up counts as looking the same.
vi.mock('../../../internal/extensions/builtin/svg/view/picture.js', async (whole) => ({ ...(await whole()), alike: async () => true }))

const icon = (body, more = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${more}>\n  ${body}\n</svg>\n`
const SET = {
  'src/icons/check.svg': icon('<path d="M20 6L9 17l-5-5"/>'),
  'src/icons/x.svg': icon('<path d="M18 6L6 18M6 6l12 12"/>'),
  'src/icons/plus.svg': icon('<path d="M5 12h14M12 5v14"/>'),
  'src/icons/bell.svg': icon('<path id="cup" d="M6 8a6 6 0 0112 0c0 7 3 9 3 9H3s3-2 3-9"/>\n  <path id="clapper" d="M10 21h4"/>'),
}
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle id="disc" cx="32" cy="32" r="30" fill="#c33"/><rect id="bar" x="12" y="28" width="40" height="8" fill="#fff"/></svg>'

function studio(files = { ...SET, 'art/logo.svg': LOGO }) {
  const lab = fakeBridge(files)
  const page = { open: false } // whether the studio's page is before the person
  const shown = async (_call, data) => (lab.told.push({ topic: 'show', data }), page.open)
  const tools = toolsOf(new Desk(new Aside(null)), { picture: vi.fn(async () => 'a picture'), tracing: null, shown })
  // Without a picture: this page draws none.
  const call = (name, input = {}, as = 'Claude Code') => tools[name]({ look: false, ...input }, { ...lab.bridge, by: as })
  const has = (value) => lab.bridge.store.set({ key: 'picked', scope: 'project', value })
  return { ...lab, page, call, has, done: () => lab.told.filter((one) => one.topic === 'done').map((one) => one.data) }
}

describe('an AI and a person at the same drawing', () => {
  it('both keep what they did, also when they write at the same moment', async () => {
    const { bridge, call, put, text } = studio()
    const { read } = bridge.files
    const BELL = 'src/icons/bell.svg'
    // The person moves the clapper after the AI's tool read the drawing.
    const meanwhile = (from, to) => (bridge.files.read = async (what) => {
      const said = await read(what)
      if (what.path === BELL) {
        bridge.files.read = read
        put(BELL, said.text.replace(from, to))
      }
      return said
    })
    meanwhile('M10 21h4', 'M9 21h6')
    await call('change', { drawing: 'bell', changes: [{ element: '#cup', set: { stroke: '#c00' } }] })
    expect(text(BELL)).toContain('M9 21h6')
    expect(text(BELL)).toContain('#c00')
    // What the AI undoes is its own.
    await call('undo', { drawing: 'bell' })
    expect(text(BELL)).toBe(SET[BELL].replace('M10 21h4', 'M9 21h6'))
    // At the same place the person's stays, and the AI is told.
    meanwhile('id="cup" d="M6 8a', 'id="cup" d="M7 8a')
    await expect(call('change', { drawing: 'bell', changes: [{ element: '#cup', set: { d: 'M1 1h2' } }] })).rejects.toThrow('Somebody else changed the same place meanwhile')
    expect(text(BELL)).toContain('M7 8a')
  })
})

describe('an AI finds its way', () => {
  it('to the project’s drawings, what each folder has in common, and what stands out', async () => {
    const { call } = studio({ ...SET, 'src/icons/odd.svg': icon('<path d="M4 4h16"/>').replace('width="2"', 'width="1"'), 'art/logo.svg': LOGO, 'art/photo.png': new Uint8Array(9) })
    const told = await call('drawings')
    expect(told).toContain('6 drawings in the project. A new one goes to src/icons unless you say a folder.')
    expect(told).toContain('src/icons (5), most of them 24 × 24, lines 2, round ends, round corners, text colour')
    expect(told).toContain('Unlike the others there: odd')
    expect(told).toContain('1 picture that trace can draw from, such as: art/photo.png')
    expect(await call('drawings', { find: 'BE' })).toMatch(/^1 drawing\..*\nsrc\/icons \(1\).*\n {2}bell/)
    expect(await call('drawings', { find: 'nothing like it' })).toContain('No drawing is called "nothing like it".')
  })

  it('and hears when they may not be all, so that it does not draw one again that is there', async () => {
    const { bridge, call } = studio({})
    expect(await call('drawings')).toMatch(/^This project has no SVG files yet\./)
    bridge.files.list = async () => ({ entries: [], truncated: true, late: true })
    expect(await call('drawings')).toMatch(/^No SVG files were found\. .*\nThis project takes long to look through: some of its files may be missing here\.$/)
  })

  it('to one of them, by its name, its path or the disk’s, and to what is in it', async () => {
    const { call } = studio({ ...SET, 'art/x.svg': LOGO, 'art/logo.svg': LOGO })
    for (const said of ['bell', 'Bell', 'src/icons/bell.svg', '/src/icons/bell', '/home/ada/shop/src/icons/bell.svg']) expect(await call('read', { drawing: said }), said).toMatch(/^src\/icons\/bell\.svg: 24 × 24, 2 shapes, \d+ bytes, in currentColor\n/)
    expect(await call('read', { drawing: 'bell' })).toContain('#clapper: path, 4×0 at 10,21, stroke currentColor 2, d M10 21h4')
    expect(await call('read', { drawing: 'bell', element: '#clapper', as: 'svg' })).toBe('<path id="clapper" d="M10 21h4"/>')
    expect(await call('read', { drawing: 'logo', as: 'colors' })).toContain('#c33')
    await expect(call('read', { drawing: 'x' })).rejects.toThrow('2 drawings are called x: art/x.svg, src/icons/x.svg. Say which one, by its path.')
    await expect(call('read', { drawing: 'doorbell' })).rejects.toThrow('There is no drawing doorbell. Near it: src/icons/bell.svg.')
    await expect(call('read', { drawing: '/home/ada/other/bell.svg' })).rejects.toThrow('is not in the project, whose folder is /home/ada/shop')
    await expect(call('read', { drawing: 'bell', element: '#rope' })).rejects.toThrow('Nothing in it fits #rope. It has #cup, #clapper.')
    await expect(call('read', { drawing: 'bell', element: 'path:::' })).rejects.toThrow('is not a CSS selector that is understood here')
  })

  it('to what the user has before them, which is meant where nothing is said', async () => {
    const { call, has } = studio()
    expect(await call('selection')).toBe('The user has no drawing open and none marked.')
    await expect(call('read')).rejects.toThrow('Say which drawing: the user has none open.')
    await has({ open: 'src/icons/bell.svg', picked: ['#clapper'], many: 1 })
    expect(await call('selection')).toMatch(/^The user has a drawing open\. src\/icons\/bell\.svg.*\nPicked in it:\n#clapper: path.*\n<path id="clapper" d="M10 21h4"\/>$/)
    expect(await call('read')).toContain('src/icons/bell.svg')
    await has({ marked: ['src/icons/x.svg', 'art/logo.svg'], many: 2 })
    expect(await call('selection')).toBe('Marked in the gallery:\n- src/icons/x.svg\n- art/logo.svg')
    expect(await call('recolor', { colors: [{ from: 'all', to: '#0a0' }] })).toContain('2 drawings coloured.')
    await has({ marked: ['src/icons/x.svg'], many: 400 })
    await expect(call('tidy')).rejects.toThrow('The user has 400 drawings marked: say which, or their folder.')
  })
})

describe('an AI draws', () => {
  const svg = '<svg viewBox="0 0 48 48"><path fill="none" stroke="#000" stroke-width="3" d="M8 24h32"/></svg>'

  it('files, one element a line, under names nobody has, or over the one that is there', async () => {
    const { call, text, paths, done } = studio()
    const told = await call('draw', { drawings: [{ name: 'line', svg: `Here it is:\n\`\`\`svg\n${svg}\n\`\`\`` }, { name: 'bell', svg: icon('<path d="M4 4h4"/>') }] })
    expect(told).toContain('Now in the project: src/icons/line.svg, src/icons/bell-2.svg')
    expect(told).toContain('bell: there was one of that name already, so the new one has a number. replace true writes over it.')
    expect(told).toContain('The others here are 24 × 24, and it is 48 × 48. mend "set-size" does: Make it 24 × 24.')
    expect(text('src/icons/line.svg')).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">\n  <path fill="none" stroke="#000" stroke-width="3" d="M8 24h32"/>\n</svg>\n')
    expect(done()).toEqual([{ project: 'shop', by: 'Claude Code', title: 'Add line and 1 more', takes: [], marks: ['src/icons/line.svg', 'src/icons/bell-2.svg'].map((path) => ({ path, refs: [] })) }])
    await call('draw', { drawings: [{ name: 'bell.svg', svg: icon('<path d="M6 6h6"/>') }], replace: true })
    expect(text('src/icons/bell.svg')).toBe(icon('<path d="M6 6h6"/>'))
    await call('undo', { steps: 2 })
    expect(text('src/icons/bell.svg')).toBe(SET['src/icons/bell.svg'])
    expect(paths()).toEqual(['art/logo.svg', ...Object.keys(SET).sort()])
  })

  it('like the others there, when it says so', async () => {
    const { call, text } = studio()
    await call('draw', { drawings: [{ name: 'line', svg }], match: true })
    expect(text('src/icons/line.svg')).toMatch(/viewBox="0 0 24 24"[^>]*>\n {2}<path fill="none" stroke="currentColor" stroke-width="2" d="M3 12h18"\/>/)
    await expect(call('draw', { drawings: [{ name: 'line', svg }], folder: 'art', match: true })).rejects.toThrow('There is no set in art to match')
  })

  it('results, which wait for the user, and says what they were asked for', async () => {
    const { call, bridge, paths, done } = studio()
    await bridge.store.set({ key: 'asks', scope: 'project', value: [{ id: 'q1', words: 'a line, calm' }] })
    const told = await call('draw', { drawings: [{ name: 'calm', svg }, { name: 'calmer', svg }], request: 'q1' })
    const { value } = await bridge.store.get({ key: 'takes', scope: 'project' })
    expect(value).toMatchObject([{ title: 'calm', engine: 'ai', by: 'Claude Code', about: 'a line, calm', request: 'q1' }, { title: 'calmer' }])
    for (const take of value) expect(told).toContain(`- ${take.id} ${take.title}: 48 × 48, 1 shape`)
    expect(paths()).toHaveLength(5)
    expect(done()).toMatchObject([{ marks: [], takes: value.map((take) => take.id) }])
    expect(await call('keep', { results: [value[1].id], names: ['Still line'] })).toBe('In the project now: src/icons/still-line.svg')
    expect(await call('results')).toContain('Kept as src/icons/still-line.svg')
    // Once that is taken back it waits again.
    await call('undo', {})
    expect(await call('results')).not.toContain('Kept as')
    expect(await call('drawings')).toContain('wait to be kept')
    expect(await call('keep', { results: [value[1].id], names: ['web/ways/line'] })).toBe('In the project now: web/ways/line.svg')
    expect(await call('remove', { results: [value[0].id] })).toBe('1 result is gone.')
    await expect(call('look', { results: ['no such'] })).rejects.toThrow('There is no result no such. They are')
  })

  it('nothing at all, when one of them does not read or has no place in the project', async () => {
    const { call, paths, log } = studio()
    await expect(call('draw', { drawings: [{ name: 'one', svg }, { name: 'two', svg: '<svg viewBox="0 0 4 4"><g></svg>' }] })).rejects.toThrow('two does not read. Line 1: ')
    await expect(call('draw', { drawings: [{ name: 'one', svg: 'I cannot draw that.' }] })).rejects.toThrow('There is no <svg> in what you gave for one.')
    await expect(call('draw', { drawings: [{ name: '../one', svg }] })).rejects.toThrow('../one is not in the project')
    expect(paths()).toHaveLength(5)
    expect(log.filter((line) => /^(write|put)/.test(line))).toEqual([])
  })

  it('icons of the set, as the folder’s others are, and hears of near ones', async () => {
    serveFiles()
    const { call, text } = studio()
    expect(await call('find_icons', { find: ['shopping', 'xyzzy'], each: 3 })).toMatch(/^shopping: shopping-\w+ \(.*\n?xyzzy: nothing$/)
    await call('add_icons', { icons: ['anchor', { icon: 'plane', name: 'Air mail' }] })
    expect(text('src/icons/anchor.svg')).toMatch(/^<!-- .*lucide.* -->\n<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" .*viewBox="0 0 24 24".* stroke="currentColor" stroke-width="2"/i)
    expect(text('src/icons/air-mail.svg')).toContain('<path')
    await expect(call('add_icons', { icons: ['arrow-lefft'] })).rejects.toThrow(/The set has no icon arrow-lefft\. Near it: .*arrow/)
    vi.unstubAllGlobals()
  })
})

describe('an AI changes a drawing', () => {
  it('element by element, as one step, and is told what is there now', async () => {
    const { call, text, done } = studio()
    const told = await call('change', {
      drawing: 'logo',
      title: 'Greener, with a dot',
      changes: [{ element: '#disc', set: { fill: '#0a0', 'stroke-width': 2, r: 28 } }, { element: '#bar', add: '<circle id="dot" cx="32" cy="12" r="4" fill="#fff"/>', where: 'after' }, { element: '#bar', name: 'beam' }, { words: 'A sign' }],
    })
    expect(text('art/logo.svg')).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img"><title>A sign</title><circle id="disc" cx="32" cy="32" r="28" fill="#0a0" stroke-width="2"/><rect id="beam" x="12" y="28" width="40" height="8" fill="#fff"/><circle id="dot" cx="32" cy="12" r="4" fill="#fff"/></svg>')
    expect(told).toMatch(/^art\/logo\.svg: 64 × 64, 3 shapes.*\n#disc: circle, 56×56 at 4,4.*\n#dot: circle/)
    expect(done()).toEqual([{ project: 'shop', by: 'Claude Code', title: 'Greener, with a dot', takes: [], marks: [{ path: 'art/logo.svg', refs: ['#disc', '#dot', '#beam'] }] }])
    expect(await call('change', { drawing: 'logo', changes: [{ element: '#disc', set: { r: 28 } }] })).toBe('Nothing changed: it was so already.')
    await call('change', { drawing: 'logo', changes: [{ element: '#dot', svg: '<path id="dot" d="M30 10h4v4z"/>' }, { element: '#beam', remove: true }, { element: '#disc', set: { 'stroke-width': null } }] })
    expect(text('art/logo.svg')).toContain('r="28" fill="#0a0"/><path id="dot" d="M30 10h4v4z"/></svg>')
    expect(await call('undo', { steps: 9 })).toMatch(/^Undone: "Change logo", "Greener, with a dot"\.$/)
    expect(text('art/logo.svg')).toBe(LOGO)
  })

  it('and is told why not', async () => {
    const { call } = studio({ ...SET, 'art/bad.svg': '<svg>\n<g>\n</svg>' })
    await expect(call('change', { drawing: 'bad', changes: [{ words: 'x' }] })).rejects.toThrow('art/bad.svg does not read. Line 3: ')
    await expect(call('change', { drawing: 'bell', changes: [{ element: 'path', add: '<path d="M0 0h1"/>' }] })).rejects.toThrow('path fits 2 elements. Say which one: #cup, #clapper.')
    await expect(call('change', { drawing: 'bell', changes: [{ element: '#cup', add: '<path d="M0 0h1"/>' }] })).rejects.toThrow('Nothing goes into <path>')
    await expect(call('change', { drawing: 'bell', changes: [{ remove: true }] })).rejects.toThrow('Say which element to remove')
    await expect(call('change', { drawing: 'bell', changes: [{ element: '#cup' }] })).rejects.toThrow('Say what to change')
  })

  it('where things lie: rays around a sun, a size that leaves lines as they are, one that takes them along', async () => {
    const { call, text } = studio({ 'sun.svg': icon('<circle id="core" cx="12" cy="12" r="4"/>\n  <path id="ray" d="M12 2v2"/>') })
    await call('arrange', { drawing: 'sun', elements: ['#ray'], copy: { times: 3, rotate: 90 } })
    expect([...text('sun.svg').matchAll(/ d="([^"]*)"/g)].map(([, d]) => d)).toEqual(['M12 2v2', 'M22 12h-2', 'M12 22v-2', 'M2 12h2'])
    await call('arrange', { drawing: 'sun', elements: ['#core'], to: { x: 6, y: 6, width: 12 } })
    expect(text('sun.svg')).toContain('<circle id="core" cx="12" cy="12" r="6"/>')
    await call('arrange', { drawing: 'sun', elements: ['#core'], scale: 0.5 })
    expect(text('sun.svg')).toContain('<circle id="core" cx="12" cy="12" r="3" stroke-width="1"/>')
    await call('arrange', { drawing: 'sun', elements: ['#core'], scale: 2, keep_lines: true })
    expect(text('sun.svg')).toContain('<circle id="core" cx="12" cy="12" r="6" stroke-width="1"/>')
    expect(await call('arrange', { drawing: 'sun', elements: ['#core'], align: ['center', 'middle'] })).toBe('Nothing changed: it lies there already.')
    await expect(call('arrange', { drawing: 'sun', elements: ['#core', '#ray'], spread: 'x' })).rejects.toThrow('spread is for three elements or more.')
  })

  it('the other half of what is the same on both sides', async () => {
    const { call, text } = studio({ 'owl.svg': icon('<path id="ear" d="M4 8l1-5 5 2"/>') })
    await call('arrange', { drawing: 'owl', elements: ['#ear'], copy: { mirror: 'x' } })
    expect(text('owl.svg')).toContain(' d="M20 8 19 3 14 5"/>')
    await call('arrange', { drawing: 'owl', elements: ['#ear'], copy: { mirror: 'y', about: [0, 10] } })
    expect(text('owl.svg')).toContain(' d="M4 12l1 5 5-2"/>')
  })

  it('what shapes make together', async () => {
    const { call, text } = studio({ 'art/a.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12"><rect id="a" width="8" height="8"/><g id="g"><rect x="4" y="4" width="8" height="8"/></g><rect id="far" x="10" width="2" height="2"/></svg>' })
    expect(await call('combine', { drawing: 'a', elements: ['#a', '#far'], how: 'overlap' })).toContain('Nothing was left of them')
    await call('undo')
    expect(await call('combine', { drawing: 'a', elements: ['#a', '#g'], how: 'join' })).toMatch(/12×12 at 0,0/)
    expect(text('art/a.svg').match(/<(rect|path)/g)).toHaveLength(2)
    await expect(call('combine', { drawing: 'a', elements: ['#far'], how: 'cut' })).rejects.toThrow('cut takes two shapes or more.')
  })
})

describe('an AI looks after many', () => {
  const ODD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#111" stroke-width="1.5"><path d="M4 12h16"/></svg>'

  it('checks them, mends them, and makes them one set', async () => {
    const { call, text, done } = studio({ ...SET, 'src/icons/odd.svg': ODD, 'src/icons/loose.svg': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h4"/></svg>' })
    expect(await call('check', { drawings: ['check', 'x'] })).toBe('All 2 are fine: it finds nothing.')
    expect(await call('mend', { drawings: ['check'] })).toBe('Nothing to mend: the check finds nothing.')
    const told = await call('check', { folder: 'src/icons' })
    expect(told).toContain('2 of 6 drawings have something:')
    expect(told).toMatch(/- broken: .*\n {2}src\/icons\/loose\.svg/)
    expect(await call('mend', { folder: 'src/icons' })).toContain('1 drawing mended.')
    expect(text('src/icons/loose.svg')).toContain('xmlns="http://www.w3.org/2000/svg"')
    // The step is about what it changed, not about all that it looked at.
    expect(done().at(-1)).toMatchObject({ title: 'Mend loose', marks: [{ path: 'src/icons/loose.svg' }] })
    expect(text('src/icons/odd.svg')).toBe(ODD)
    expect(await call('mend', { drawings: ['odd'], what: ['names'] })).toMatch(/^Nothing changed: the check finds none of names there that has a fix\. It says:\n- could be better/)
    expect(await call('match', { folder: 'src/icons' })).toMatch(/^1 drawing matched\. To be like: 24 × 24, lines 2, round ends, round corners, text colour\. /)
    expect(text('src/icons/odd.svg')).toContain('fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"')
    expect(await call('match', { folder: 'src/icons' })).toContain('Nothing changed: they are so already.')
  })

  it('colours, sizes and tidies them', async () => {
    const { call, text } = studio({ 'a.svg': LOGO, 'b.svg': LOGO.replace('#fff', '#00f'), 'c.svg': `<!-- made by hand -->\n${LOGO.replace('cx="32"', 'cx="32.0000"')}` })
    expect(await call('recolor', { folder: '', colors: [{ from: 'white', to: '#000' }] })).toMatch(/^2 drawings coloured\. b\.svg: nothing to change\./)
    expect(text('a.svg')).toContain('height="8" fill="#000"')
    expect(await call('recolor', { drawings: ['b'], colors: [{ from: '#abc', to: '#000' }] })).toBe('Nothing changed: no such colour is in it. There are #c33, #00f.')
    await expect(call('recolor', { drawings: ['b'], colors: [{ from: 'greenish', to: '#000' }] })).rejects.toThrow('“greenish” is no colour that a drawing could have')
    // A word that is no colour would leave it black.
    for (const [name, input] of [['recolor', { drawings: ['b'], colors: [{ from: '#c33', to: 'brand' }] }], ['match', { drawings: ['b'], color: 'brand' }], ['change', { drawing: 'b', changes: [{ element: 'rect', set: { fill: 'brand' } }] }], ['add_icons', { icons: ['truck'], color: 'brand' }]]) await expect(call(name, input)).rejects.toThrow('“brand” is no colour. Say one as CSS does')
    expect(await call('recolor', { drawings: ['b'], colors: [{ from: '#c33', to: '#c34' }, { from: 'green', to: 'red' }] })).toMatch(/^1 drawing coloured\. No green was in it\./)
    await call('undo', {})
    await call('resize', { drawings: ['a', 'b'], width: 32 })
    expect(text('b.svg')).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle id="disc" cx="16" cy="16" r="15" fill="#c33"/><rect id="bar" x="6" y="14" width="20" height="4" fill="#00f"/></svg>')
    expect(await call('tidy', { drawings: ['c'] })).toMatch(/^1 drawing tidied, and it looks the same: \d+ bytes are now \d+ bytes\.$/)
    expect(text('c.svg')).not.toContain('32.0000')
    expect(await call('tidy', { drawings: ['c'] })).toBe('Tidy already.')
  })

  it('writes no file again for a character or two', async () => {
    const many = Array.from({ length: 60 }, (_, i) => `<circle id="dot-${i}" cx="${1 + (i % 30)}" cy="${1 + (i % 7)}" r="1" fill="#c33"/>`).join('')
    const { call, text } = studio({ 'dots.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${many}<circle id="last" cx="9.00" cy="9" r="1" fill="#c33"/></svg>` })
    expect(await call('tidy', { drawings: ['dots'] })).toBe('Tidy already.')
    expect(text('dots.svg')).toContain('9.00')
  })

  it('moves, copies and deletes files, and gives them as code', async () => {
    const { call, paths } = studio()
    expect(await call('copy', { drawing: 'logo' })).toBe('The copy is art/logo-copy.svg.')
    expect(await call('move', { drawings: ['logo-copy'], folder: 'brand', name: 'sign.svg' })).toBe('Now brand/sign.svg. Code that names the old file is not changed.')
    expect(await call('remove', { drawings: ['sign'] })).toBe('Deleted: brand/sign.svg. undo brings it back.')
    await call('undo')
    expect(paths()).toContain('brand/sign.svg')
    expect(await call('export', { drawings: ['check'], as: 'react' })).toContain('export function Check(')
    expect(await call('export', { drawings: ['check', 'x'], as: 'svg' })).toMatch(/^==== src\/icons\/check\.svg\n<svg.*\n\n==== src\/icons\/x\.svg\n<svg/)
    expect(await call('export', { folder: 'src/icons', as: 'sprite' })).toContain('<symbol id="check"')
  })

  it('brings a drawing or a folder before the person: in the studio where that is open, or by a key of the app', async () => {
    const { call, page, opened, told } = studio()
    expect(await call('show', { drawing: 'check' })).toBe('The user has a key in the app that brings it before them.')
    await call('show', { folder: 'art' })
    await expect(call('show', { folder: 'nowhere' })).rejects.toThrow('There is no drawing in nowhere. The tool drawings lists the folders.')
    expect(opened).toEqual([
      { panel: 'studio', document: 'src/icons/check.svg', tab: false, context: { file: 'src/icons/check.svg' } },
      { panel: 'studio', context: { folder: 'art' } },
    ])
    page.open = true
    expect(await call('show', { drawing: 'check' })).toBe('The user has check before them now.')
    expect(await call('show', { folder: '' })).toBe('The user has all drawings before them now.')
    expect(told.at(-1).data).toEqual({ project: 'shop', by: 'Claude Code', title: 'shows all drawings', folder: '' })
    expect(opened).toHaveLength(2)
  })

  it('makes one of a drawing for another ground, where something of it is lost there', async () => {
    const sign = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 30"><path fill="#1f7a5c" d="M0 0h30v30H0z"/><path fill="#1d2b26" d="M36 0h54v30H36z"/></svg>'
    const { call, text } = studio({ ...SET, 'brand/sign.svg': sign, 'brand/logo.svg': LOGO })
    expect(await call('check', { drawings: ['sign'] })).toContain('On a dark ground part of it can hardly be seen. copy with ground dark makes one that is seen there.')
    expect(await call('copy', { drawing: 'sign', ground: 'dark' })).toBe('The copy is brand/sign-on-dark.svg.')
    expect(text('brand/sign-on-dark.svg')).not.toContain('#1d2b26')
    expect(text('brand/sign.svg')).toBe(sign)
    expect(await call('check', { drawings: ['sign', 'sign-on-dark'] })).not.toContain('ground')
    expect(await call('copy', { drawing: 'sign', ground: 'dark', name: 'web/night' })).toBe('The copy is web/night.svg.')
    await expect(call('copy', { drawing: 'logo', ground: 'dark' })).rejects.toThrow('Nothing of logo is lost on a dark ground: it needs no other one there.')
  })

  it('takes a name with its folder before it', async () => {
    const { call, paths } = studio()
    expect(await call('copy', { drawing: 'logo', name: 'web/marks/sign' })).toBe('The copy is web/marks/sign.svg.')
    expect(await call('move', { drawings: ['sign'], name: 'brand/seal.svg' })).toBe('Now brand/seal.svg. Code that names the old file is not changed.')
    await expect(call('move', { drawings: ['seal'], name: '../../elsewhere' })).rejects.toThrow('../../elsewhere is not in the project')
    expect(paths()).toContain('brand/seal.svg')
    // As in every tool, the folder in the name counts before the one beside it.
    expect(await call('copy', { drawing: 'seal', name: 'web/other', folder: 'art' })).toBe('The copy is web/other.svg.')
    expect(await call('add_icons', { icons: [{ icon: 'truck', name: 'web/shop/van' }, 'sun'], folder: 'art', look: false })).toContain('Now in the project: web/shop/van.svg, art/sun.svg')
  })

  it('takes back its own steps, never the user’s or another’s', async () => {
    const { call, text } = studio()
    await call('recolor', { drawings: ['logo'], colors: [{ from: '#c33', to: '#0a0' }] })
    await call('recolor', { drawings: ['logo'], colors: [{ from: '#fff', to: '#ff0' }] }, 'Codex')
    await call('undo')
    expect(text('art/logo.svg')).toContain('fill="#c33"')
    expect(text('art/logo.svg')).toContain('fill="#ff0"')
    await expect(call('undo')).rejects.toThrow('You have no step to undo. What the user did, only they take back.')
  })
})

describe('what the user sees of it', () => {
  // A studio as its page has it, with one drawing open.
  function open(path = 'src/icons/bell.svg') {
    const drawing = new Drawing(SET['src/icons/bell.svg'])
    const page = { project: { id: 'shop' }, loaded: true, place: path ? 'edit' : 'gallery', shelf: { kind: 'all' }, marked: new Set(), follows: true, marks: [], doc: path && { path, drawing }, library: { entry: (one) => (one.startsWith('gone') ? undefined : { path: one }) }, takes: { load: vi.fn(async () => {}) }, canvas: { fit: vi.fn(), show: vi.fn() }, shows: () => page.shelf.kind === 'all' }
    for (const one of ['reload', 'draw', 'pick', 'show', 'showTakes', 'open']) page[one] = vi.fn(async () => {})
    return { page, theirs: new Theirs(page), drawing }
  }
  const done = (what) => ({ project: 'shop', by: 'Codex', title: 'Raise the clapper', ...what })

  it('is where it changed the open drawing, for a while, and a key that brings it there', async () => {
    vi.useFakeTimers()
    const { page, theirs, drawing } = open()
    await theirs.take(done({ marks: [{ path: 'src/icons/bell.svg', refs: ['#clapper', '#no-more'] }] }))
    const [clapper] = drawing.root.kids.filter((node) => node.name === 'path').slice(1)
    expect(page.marks).toEqual([{ id: 1, keys: [clapper.key], by: 'Codex' }])
    expect(theirs.has('src/icons/bell.svg')).toBe(true)
    theirs.more().run()
    expect(page.pick).toHaveBeenCalledWith([clapper.key])
    expect(page.canvas.fit).toHaveBeenCalledWith({ picked: true })
    vi.advanceTimersByTime(8000)
    expect(theirs.told).not.toBeNull()
    vi.advanceTimersByTime(1001)
    expect([theirs.told, page.marks]).toEqual([null, []])
    vi.useRealTimers()
  })

  it('is at once what it wants them to see: a drawing, all of the open one, or a folder', async () => {
    const { page, theirs } = open()
    page.lookIn = vi.fn()
    const shows = (what) => theirs.show({ project: 'shop', by: 'Codex', title: 'shows it', ...what })
    await shows({ file: 'src/icons/bell.svg' })
    expect([page.open.mock.calls, page.canvas.fit.mock.calls.length]).toEqual([[], 1])
    await shows({ file: 'art/logo.svg' })
    expect(page.open).toHaveBeenCalledWith('art/logo.svg')
    await shows({ folder: 'art' })
    expect(page.lookIn).toHaveBeenCalledWith('art')
    expect([theirs.told.title, theirs.more(), page.marks]).toEqual(['shows it', null, []]) // it is there: nothing more to press for
    theirs.done()
    // Who is in the middle of something is left there.
    expect(theirs.busy).toBe(false)
    page.gesture = {}
    expect(theirs.busy).toBe(true)
  })

  it('is a way to what lies elsewhere: another drawing, several, results', async () => {
    const { page, theirs } = open()
    const goes = async (what) => {
      await theirs.take(done(what))
      const more = theirs.more()
      await more?.run()
      return more?.title
    }
    expect(await goes({ marks: [{ path: 'art/logo.svg', refs: ['#disc'] }, { path: 'gone.svg', refs: [] }] })).toBe('Open')
    expect(page.open).toHaveBeenCalledWith('art/logo.svg')
    expect(await goes({ marks: [{ path: 'a.svg', refs: [] }, { path: 'b.svg', refs: [] }] })).toBe('Show')
    expect(page.show).toHaveBeenCalledWith(['a.svg', 'b.svg'])
    expect(await goes({ takes: ['t1'] })).toBe('Show')
    expect(page.takes.load).toHaveBeenCalledOnce()
    expect(page.showTakes).toHaveBeenCalledWith(['t1'])
    expect(await goes({ marks: [{ path: 'gone.svg', refs: [] }] })).toBeUndefined()
    expect(await goes({ marks: [{ path: 'src/icons/bell.svg', refs: [] }] })).toBeUndefined() // it is all there to be seen
    expect(page.pick).not.toHaveBeenCalled()
  })

  it('comes into view, unless the person is at work there', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0)
    const edit = open()
    const bell = done({ marks: [{ path: 'src/icons/bell.svg', refs: ['#clapper'] }] })
    await edit.theirs.take(bell)
    expect(edit.page.canvas.show).toHaveBeenCalledWith(edit.theirs.told.keys)
    await edit.theirs.take(done({ takes: ['t1'] }))
    expect(edit.page.showTakes).not.toHaveBeenCalled() // an open drawing stays open

    const { page, theirs } = open(null)
    await theirs.take(done({ takes: ['t1', 't2'] }))
    expect(page.showTakes).toHaveBeenLastCalledWith(['t1', 't2'], { mark: false })
    page.shelf = { kind: 'takes' }
    await theirs.take(done({ takes: ['t3'] }))
    expect([page.reveal, page.showTakes.mock.calls.length]).toEqual(['t3', 1])
    await theirs.take(bell)
    expect(page.show).toHaveBeenLastCalledWith(['src/icons/bell.svg'], { mark: false })

    const stays = async (more) => {
      Object.assign(page, { shelf: { kind: 'all' }, marked: new Set(), find: '', follows: true, reveal: null, ...more })
      await theirs.take(done({ takes: ['t1'] }))
      return page.showTakes.mock.calls.length === 1 && page.reveal === null
    }
    expect(await stays({ marked: new Set(['art/logo.svg']) })).toBe(true)
    expect(await stays({ find: 'be' })).toBe(true)
    expect(await stays({ follows: false })).toBe(true)
    document.dispatchEvent(new Event('pointerdown'))
    now.mockReturnValue(3999)
    expect(await stays()).toBe(true)
    now.mockReturnValue(4001)
    const field = document.body.appendChild(document.createElement('input'))
    field.dispatchEvent(new Event('input', { bubbles: true })) // the words in it are not kept yet
    expect(await stays()).toBe(true)
    field.remove()
    expect(await stays()).toBe(false)
    now.mockRestore()
  })

  it('is nothing of what it does in another project', async () => {
    const { page, theirs } = open()
    await theirs.take({ ...done({ takes: ['t1'] }), project: 'other' })
    expect([theirs.told, page.draw.mock.calls.length]).toEqual([null, 0])
  })
})
