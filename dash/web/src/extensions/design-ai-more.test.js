// What one call of an AI does that a person does in many: several frames, a list of copies with their words, a hand's actions,
// the history, and a try of all that.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { deskOf, drawsInJsdom } from './design-desk.js'
import { serveFiles } from './fake-bridge.js'

const page = (body, css = '') => `<!doctype html>\n<html>\n  <head>\n    <title>Page</title>\n    <link rel="stylesheet" href="../tokens.css" />\n    <link rel="stylesheet" href="../components.css" />\n${css ? `    <style>\n      ${css}\n    </style>\n` : ''}  </head>\n  <body>\n${body}\n  </body>\n</html>\n`
const HOME = page('    <main class="list"><h1 class="title">Teas</h1><p class="lead">Pick one</p></main>', '.title { color: #0f766e; }')
const CART = page('    <main><h1 class="title">Bag</h1><button class="pay">Pay</button></main>', '.title { color: #0f766e; }')
const TEA = page('    <article class="tea"><h3 class="tea-name">Name</h3><p class="tea-price">0</p><div class="tea-more" data-slot="more"></div></article>')
const BOARD = { forge_design_board: 1, name: 'Shop', frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 390, height: 844 }, { id: 'cart', title: 'Bag', file: 'frames/cart.html', x: 510, y: 0, width: 390, height: 844 }, { id: 'paid', title: 'Paid', file: 'frames/paid.html', x: 1100, y: 40, width: 390, height: 844 }] }

let at
let use
let text
beforeAll(drawsInJsdom)
beforeEach(() => {
  at = deskOf({
    'shop/board.json': `${JSON.stringify(BOARD, null, 2)}\n`,
    'shop/tokens.css': ':root {\n  --ink: #222;\n  --accent: #0f766e;\n}\n',
    'shop/components.css': '.tea {\n  padding: 16px;\n}\n.tea[data-kind="quiet"] {\n  padding: 8px;\n}\n',
    'shop/components/tea.html': TEA,
    'shop/frames/home.html': HOME,
    'shop/frames/cart.html': CART,
    'shop/frames/paid.html': page('    <main><h1 class="title">Thanks</h1></main>'),
  })
  ;({ use, text } = at)
})
// by has somebody do a step on the board, as the page of the app does in the person's name.
const byHand = (title, change) => {
  const { by } = at.call
  at.call.by = 'You'
  return Promise.resolve(change()).finally(() => (at.call.by = by)).then(() => title)
}

describe('a component that is drawn anew', () => {
  it('is one element with whatever stands in it, copies of others too, and not two', async () => {
    const said = await use('component', { do: 'new', name: 'offer', html: '<section class="offer"><h2>This week</h2><p>All green teas</p><article class="tea" data-component="tea"><h3 class="tea-name">Sencha</h3><p class="tea-price">9 €</p><div class="tea-more" data-slot="more"></div></article></section>' })
    expect(said).toContain('This week')
    expect(text('components/offer.html')).toContain('data-component="tea"')
    expect(text('components.css')).not.toContain('.offer') // it brought no look, and has none that nobody asked for
    await expect(use('component', { do: 'new', name: 'pair', html: '<p>One</p><p>Two</p>' })).rejects.toThrow('one element')
    expect(at.project.has('shop/components/pair.html')).toBe(false)
  })
})

describe('what a component is for', () => {
  it('is said though something that it does not have is named as well', async () => {
    const said = await use('component', { do: 'describe', name: 'tea', about: 'One tea on the shelf', properties: [{ name: 'Price', about: 'With its currency' }, { name: 'isSoldOut', about: 'No button' }] })
    expect(said).toMatch(/tea has nothing called isSoldOut, so nothing is said of that\. It has .*Price/)
    expect(text('components.json')).toMatch(/One tea on the shelf[\s\S]*With its currency/)
    await expect(use('component', { do: 'describe', name: 'tea', properties: [{ name: 'isSoldOut', about: 'No button' }] })).rejects.toThrow('tea has nothing called isSoldOut')
  })
  it('is not to be seen where a web component would have a slot', async () => {
    await expect(use('component', { do: 'new', name: 'key', html: '<button class="key"><slot></slot></button>' })).rejects.toThrow('A page shows nothing for <slot>')
    expect(at.project.has('shop/components/key.html')).toBe(false)
  })
})

describe('an element that is to be a copy of a component', () => {
  it('becomes one with its words, its link and its name, as the variant that is asked for', async () => {
    await use('write', { frame: 'home', element: '.list', html: '<a class="mine" href="cart.html" aria-label="Sencha, 12 €"><h3>Sencha</h3><p>12 €</p></a><div class="mine other"><h3>Assam</h3><p>9 €</p><p>Strong</p></div>' })
    const said = await use('change', { frame: 'home', changes: [{ element: 'a.mine', component: 'tea', variant: 'quiet' }] })
    expect(said).not.toContain('no place')
    const [first] = /<article class="tea"[\s\S]*?<\/article>/.exec(text('frames/home.html')) ?? []
    expect(first).toMatch(/data-component="tea"/)
    expect(first).toMatch(/data-kind="quiet"/)
    expect(first).toMatch(/aria-label="Sencha, 12 €"/)
    expect(first).toMatch(/class="tea-name">Sencha<\/h3>\s*<p class="tea-price">12 €<\/p>/)
    expect(text('frames/home.html')).toMatch(/<a href="cart\.html"[^>]*>\s*<article class="tea"/)
    // What the component has no place for is told.
    expect(await use('change', { frame: 'home', changes: [{ element: '.other', component: 'tea' }] })).toMatch(/Strong/)
    await expect(use('change', { frame: 'home', changes: [{ element: 'body', component: 'tea' }] })).rejects.toThrow('The page itself is no copy')
  })
})

describe('which component is meant', () => {
  it('is said by its name or by the frame of its page, and has to be said', async () => {
    await use('component', { do: 'slot', frame: 'component:tea', element: '.tea-name', slot: 'title' })
    expect(text('components/tea.html')).toMatch(/class="tea-name"[^>]*data-slot="title"/)
    await expect(use('component', { do: 'describe', frame: 'home', about: 'A tea' })).rejects.toThrow('Say in name which component.')
    await expect(use('change', { frame: 'component:tea', changes: [{ element: '.tea[data-kind="quiet"]', style: { color: 'red' } }] })).rejects.toThrow('How a variant of it looks is a rule in css')
  })
})

describe('which board is meant', () => {
  it('is said by its name or by its folder', async () => {
    for (const board of ['design/boards/shop', 'design/shop']) expect(await use('read', { board, of: 'tokens' })).toContain('--accent')
    await expect(use('read', { board: 'design/boards/nowhere', of: 'tokens' })).rejects.toThrow('nowhere')
  })
})

describe('many in one step', () => {
  it('puts a copy for each row, filled in by the names of its things', async () => {
    const said = await use('write', { frame: 'home', element: '.list', component: 'tea', rows: [{ Name: 'Sencha', Price: '12 €', More: '<b>New</b>' }, { Name: 'Assam', Price: '9 €', variant: 'quiet', leads_to: 'cart' }] })
    expect(said).not.toContain('has no place')
    const html = text('frames/home.html')
    expect(html.match(/data-component="tea"/g)).toHaveLength(2)
    expect(html).toMatch(/Sencha<\/h3><p class="tea-price">12 €<\/p><div class="tea-more" data-slot="more"><b>New<\/b><\/div>/)
    expect(html).toMatch(/data-kind="quiet"[^>]*>[\s\S]*Assam/)
    expect(html).toContain('cart.html')
    expect(await at.steps()).toEqual(['Claude Code: Add 2 tea'])
  })
  it('names what a copy can say when a row says something else, and writes nothing', async () => {
    await expect(use('write', { frame: 'home', component: 'tea', rows: [{ Name: 'Sencha' }, { colour: 'red' }] })).rejects.toThrow(/tea has nothing called colour, in row 2\. It takes .*(variant|leads_to)/)
    expect(text('frames/home.html')).toBe(HOME)
  })
  it('adds several frames, which may name one another', async () => {
    const said = await use('add_frame', { frames: [{ title: 'Sign in', html: '<h1>Hello</h1>', size: 'phone' }, { title: 'Sent', html: '<h1>Look in your mail</h1>', size: 'phone', beside: 'sign-in' }], title: 'Sign in flow' })
    expect(said).toContain('The frame sign-in is on the board')
    const { frames } = JSON.parse(text('board.json'))
    const [one, other] = frames.slice(3)
    expect([one.id, other.id, other.y]).toEqual(['sign-in', 'sent', one.y])
    expect(other.x).toBeGreaterThanOrEqual(one.x + one.width)
    expect(await at.steps()).toEqual(['Claude Code: Sign in flow'])
  })
  it('changes a thing on each frame that has it, and refuses one that none has', async () => {
    await use('change', { frames: ['home', 'cart', 'paid'], changes: [{ element: '.lead', text: 'Choose' }, { element: '.title', style: { color: 'var(--ink)' } }] })
    expect(text('frames/home.html')).toContain('Choose')
    expect([text('frames/home.html'), text('frames/cart.html')].every((html) => html.includes('color: var(--ink)'))).toBe(true)
    expect(await at.steps()).toHaveLength(1)
    await expect(use('change', { frames: ['home', 'cart'], changes: [{ element: '.nowhere', text: 'x' }] })).rejects.toThrow('Nothing in home, cart fits .nowhere')
  })
  it('sets what a copy says by its name, and only of a copy', async () => {
    await use('write', { frame: 'home', element: '.list', component: 'tea' })
    await use('change', { frame: 'home', changes: [{ element: '.tea', set: { Name: 'Oolong' } }] })
    expect(text('frames/home.html')).toContain('Oolong')
    await expect(use('change', { frame: 'home', changes: [{ element: '.title', set: { title: 'x' } }] })).rejects.toThrow('is no copy of a component')
  })
  it('gives elements classes, and takes some off', async () => {
    await use('change', { frame: 'cart', changes: [{ element: '.pay', classes: { add: ['wide', 'strong'], remove: ['pay'] } }] })
    expect(text('frames/cart.html')).toContain('<button class="wide strong">')
    await expect(use('change', { frame: 'cart', changes: [{ element: 'button', classes: { remove: ['pay'] } }] })).rejects.toThrow('It does not wear pay')
  })
})

describe('a try', () => {
  it('says how it would be and shows it, and writes nothing', async () => {
    const before = at.project.text('shop/frames/home.html')
    const answer = await use('change', { frame: 'home', changes: [{ element: '.title', text: 'Our teas' }], try: true })
    const [said] = [answer.content?.[0] ?? answer]
    expect(said).toMatch(/^Only tried: nothing is written\./)
    expect(said).toContain('"Our teas"')
    expect(text('frames/home.html')).toBe(before)
    // The next call sees the board as it is.
    expect(await use('read', { frame: 'home' })).toContain('"Teas"')
    expect(await at.steps()).toEqual([])
  })
})

describe('the history', () => {
  it('says who did what, and what the user changed since, thing by thing', async () => {
    await use('change', { frame: 'home', changes: [{ element: '.title', text: 'Our teas' }] })
    await byHand('Change title', () => use('change', { frame: 'home', changes: [{ element: '.lead', text: 'Choose one', style: { color: 'red' } }], title: 'By hand' }))
    // The next answer of any tool says that there was something.
    expect(await use('read', { of: 'tokens' })).toContain('Meanwhile the user changed the board: “By hand”.')
    expect(await use('read', { of: 'tokens' })).not.toContain('Meanwhile')
    const list = await use('history')
    expect(list).toMatch(/"By hand", the user, .*: home\n- \w+ ".*", you, /)
    const since = await use('history', { since: 'mine' })
    expect(since).toContain('1 step by the user')
    expect(since).toMatch(/\.lead: .*words "Pick one" → "Choose one"/)
    expect(since).not.toContain('.title')
  })
  it('takes back its own steps, and asks for those of the user', async () => {
    await use('change', { frame: 'home', changes: [{ element: '.title', text: 'Our teas' }] })
    await byHand('Hand', () => use('change', { frame: 'home', changes: [{ element: '.lead', text: 'Choose' }], title: 'By hand' }))
    await expect(use('history', { do: 'undo' })).rejects.toThrow("The last step, \"By hand\", is the user's, not yours")
    const [, first] = (await use('history')).match(/- (\w+) "Change/)
    // Nobody has Design open, then the user says no, then yes.
    await expect(use('history', { do: 'to', step: first })).rejects.toThrow('Nobody could be asked')
    at.page.says = false
    expect(await use('history', { do: 'to', step: first })).toContain('The user said no')
    expect(text('frames/home.html')).toContain('Choose')
    at.page.says = true
    expect(await use('history', { do: 'to', step: first })).toContain('1 step taken back')
    expect(at.page.asked[1].text).toContain('“By hand”')
    expect(text('frames/home.html')).toContain('Pick one')
  })
  it('has one frame be as it was, and leaves what came after elsewhere', async () => {
    await use('change', { frame: 'home', changes: [{ element: '.title', text: 'One' }] })
    const [, step] = (await use('history')).match(/- (\w+) /)
    await use('change', { frames: ['home', 'cart'], changes: [{ element: '.title', text: 'Two' }] })
    await use('history', { do: 'restore', step, frames: ['home'] })
    expect(text('frames/home.html')).toContain('One')
    expect(text('frames/cart.html')).toContain('Two')
    expect(await at.steps()).toHaveLength(3)
  })
})

describe('a hand', () => {
  // jsdom lays nothing out, and what has no place is not grouped.
  let rects
  beforeEach(() => {
    rects = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 390, 20))
  })
  afterEach(() => rects.mockRestore())
  it('puts things into a group and out of it, as one step each', async () => {
    await use('layout', { frame: 'home', elements: ['.title', '.lead'], do: 'group' })
    expect(text('frames/home.html')).toMatch(/<main class="list">\s*<div[^>]*>\s*<h1/)
    await use('layout', { frame: 'home', elements: ['.list > div'], do: 'ungroup' })
    expect(text('frames/home.html')).toMatch(/<main class="list">\s*<h1/)
    expect(await at.steps()).toHaveLength(2)
  })
  it('hides, and says when it is so already', async () => {
    await use('layout', { frame: 'home', elements: ['.lead'], do: 'hide' })
    expect(text('frames/home.html')).toMatch(/class="lead"[^>]*display: none/)
  })
  it('lines up frames on the canvas', async () => {
    await use('layout', { frames: ['home', 'cart', 'paid'], do: 'align_top' })
    expect(JSON.parse(text('board.json')).frames.map(({ y }) => y)).toEqual([0, 0, 0])
  })
  it('leaves what the user locked', async () => {
    at.project.put('shop/frames/home.html', HOME.replace('class="lead"', 'class="lead" data-locked'))
    await expect(use('layout', { frame: 'home', elements: ['.lead'], do: 'hide' })).rejects.toThrow('is locked')
  })
})

describe('components', () => {
  beforeEach(() => use('write', { frame: 'home', element: '.list', component: 'tea', rows: [{ Name: 'Sencha' }] }))
  const kinds = () => text('frames/home.html')
  it('are told what they are for, and say so again', async () => {
    await use('component', { do: 'describe', name: 'tea', about: 'One tea of the shop', use: 'In lists', status: 'ready', source: { file: 'src/Tea.jsx' } })
    expect(JSON.parse(text('components.json')).components.tea).toMatchObject({ about: 'One tea of the shop', status: 'ready' })
    expect(await use('read', { of: 'components' })).toContain('- tea (1 copy; ready): One tea of the shop')
    await expect(use('component', { do: 'describe', name: 'tea', status: 'done' })).rejects.toThrow('status is')
  })
  it('get a variant of how a copy looks, and a copy goes back or away', async () => {
    await use('change', { frame: 'home', changes: [{ element: '.tea', style: { padding: '40px' } }] })
    await use('component', { do: 'variant', frame: 'home', element: '.tea', variant: 'roomy' })
    expect(text('components.css')).toContain('40px')
    expect(kinds()).not.toContain('40px')
    await use('component', { do: 'reset', frame: 'home', element: '.tea' })
    expect(kinds()).not.toContain('Sencha')
    await use('component', { do: 'detach', frame: 'home', element: '.tea' })
    expect(kinds()).not.toContain('data-component="tea"')
  })
  it('change to match a copy', async () => {
    await use('change', { frame: 'home', changes: [{ element: '.tea .tea-price', style: { color: 'red' } }] })
    await use('component', { do: 'match', frame: 'home', element: '.tea', things: undefined })
    expect(`${text('components.css')}${text('components/tea.html')}`).toContain('red')
  })
  it('are made of HTML alone, copied, and shown on the canvas', async () => {
    expect(await use('component', { do: 'new', name: 'Badge', html: '<span class="badge">New</span>', css: '.badge { color: red; }' })).toContain('badge')
    expect(text('components/badge.html')).toContain('<span class="badge">New</span>')
    await use('component', { do: 'duplicate', name: 'badge', title: 'Label' })
    expect(text('components/label.html')).not.toBeNull()
    await use('component', { do: 'show', name: 'badge' })
    expect(JSON.parse(text('board.json')).frames.at(-1).file).toBe('components/badge.html')
    // What is about its frame works from there on, and before: a note puts one there.
    await use('note', { frame: 'component:label', text: 'Is this one needed?' })
    expect(JSON.parse(text('board.json')).frames.at(-1).file).toBe('components/label.html')
  })
  it('take the place of one another', async () => {
    await use('component', { do: 'duplicate', name: 'tea', title: 'Card' })
    expect(await use('component', { do: 'merge', name: 'tea', into: 'card' })).toContain('card stands wherever tea did')
    expect(text('components/tea.html')).toBeNull()
    expect(kinds()).toContain('data-component="card"')
  })
})

describe('a board', () => {
  beforeEach(() => serveFiles())
  it('that an AI made is its own to delete, and to bring back', async () => {
    await use('board', { do: 'new', title: 'Check out' })
    expect(await use('board', { do: 'delete', board: 'check-out' })).toContain('is gone')
    expect(at.project.text('check-out/board.json')).toBeNull()
    expect(await use('board', { do: 'restore' })).toContain('check-out is back')
    expect(at.project.text('check-out/board.json')).not.toBeNull()
  })
  it('of the user goes only when they say yes', async () => {
    await expect(use('board', { do: 'delete', board: 'shop' })).rejects.toThrow('Nobody could be asked')
    at.page.says = false
    expect(await use('board', { do: 'delete', board: 'shop' })).toContain('The user said no')
    expect(text('board.json')).not.toBeNull()
  })
  it('takes things over from another one', async () => {
    const other = { ...BOARD, name: 'Second', frames: BOARD.frames.slice(1, 2) }
    at.project.put('second/board.json', JSON.stringify(other))
    at.project.put('second/frames/cart.html', CART)
    await use('copy', { board: 'second', from_board: 'shop', frame: 'home', elements: ['.lead'], to_frame: 'cart', to: 'main' })
    expect(at.project.text('second/frames/cart.html')).toContain('Pick one')
    await use('copy', { board: 'second', from_board: 'shop', frames: ['paid'] })
    expect(JSON.parse(at.project.text('second/board.json')).frames.map(({ id }) => id)).toEqual(['cart', 'paid'])
  })
  it('gets drawings, and no scripts in them', async () => {
    await use('board', { do: 'pictures', pictures: { 'Wave.svg': '<svg viewBox="0 0 1 1" onload="x()"><script>x()</script><path d="M0 0"/></svg>' } })
    expect(text('assets/wave.svg')).toBe('<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>')
    await expect(use('board', { do: 'pictures', pictures: { 'a.svg': 'hello' } })).rejects.toThrow('no SVG')
    await use('remove', { pictures: ['assets/wave.svg'] })
    expect(text('assets/wave.svg')).toBeNull()
  })
})

describe('the user', () => {
  it('is given the goal of a run, which is not begun', async () => {
    expect(await use('hand_off', { frames: ['home'], words: 'Mind the phone.' })).toContain('nothing runs yet')
    const [[{ goal }]] = at.call.ui.startRun.mock.calls
    expect(goal).toContain('frames/home.html')
    expect(goal).not.toContain('frames/cart.html')
    expect(goal).toContain('Mind the phone.')
  })
  it('hears of dead ends and of screens that nobody reaches', async () => {
    await use('change', { frame: 'home', changes: [{ element: '.title', leads_to: 'cart' }] })
    const flow = await use('read', { of: 'flow' })
    expect(flow).toMatch(/home.*cart/)
    expect(flow).toContain('paid')
  })
})

describe('the tokens', () => {
  it('take modes and text styles, each with its own words', async () => {
    await use('set_tokens', { set: { '--gap': { value: '16px', about: 'Between things' } }, modes: { 'density=compact': true }, styles: { Title: { size: '28px', weight: 700 } } })
    await use('set_tokens', { set: { '--gap': { modes: { 'density=compact': '8px' } } } })
    const css = text('tokens.css')
    expect(css).toMatch(/\[data-density="compact"\][^}]*--gap: 8px/)
    expect(css).toMatch(/--type-title: 700 28px/)
    expect(await use('read', { of: 'tokens' })).toMatch(/--gap: 16px.*density=compact: 8px.*Between things/)
    expect(await use('set_frame', { frame: 'home', modes: { density: 'compact' } })).toContain('shown in density compact')
    await use('set_tokens', { modes: { 'density=compact': null } })
    expect(text('tokens.css')).not.toContain('compact')
    expect(JSON.parse(text('board.json')).frames[0].modes).toBeUndefined()
  })
  it('come from the text of a file, told in a few lines, and go out as one', async () => {
    const said = await use('set_tokens', { bring: { 'theme.css': ':root { --ink: #222; --accent: #ff0000; --paper: #ffffff; }' } })
    expect(said).toContain('1 new, 1 changed, 1 the same')
    expect(text('tokens.css')).toMatch(/--accent: #ff0000;[\s\S]*--paper: #ffffff;/)
    expect(await use('read', { of: 'tokens', form: 'dtcg' })).toContain('"$value"')
    await expect(use('set_tokens', { bring: { 'x.txt': 'hello' } })).rejects.toThrow('holds no tokens')
  })
  it('give way to one another wherever they are used', async () => {
    await use('set_tokens', { name_colors: { '#0f766e': '--accent' } })
    await use('set_tokens', { replace: { accent: 'ink' } })
    expect(text('frames/home.html')).toContain('var(--ink)')
  })
})
