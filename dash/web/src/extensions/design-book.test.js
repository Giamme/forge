// What the page of a design system says of it: the states of a component that rules are for, which colours stand on which, where
// copies are on a board, and what is still missing.
import { describe, expect, it } from 'vitest'
import { Board, SHARED } from '../../../internal/extensions/builtin/design/doc/board.js'
import { whole } from '../../../internal/extensions/builtin/design/doc/bits.js'
import { firstsOf } from '../../../internal/extensions/builtin/design/doc/firsts.js'
import { against, pairsOf } from '../../../internal/extensions/builtin/design/doc/grounds.js'
import { statesOf } from '../../../internal/extensions/builtin/design/doc/states.js'
import { looksIn } from '../../../internal/extensions/builtin/design/doc/switching.js'
import { tokensOf } from '../../../internal/extensions/builtin/design/doc/tokens.js'
import { copiesIn, placesOf, placesOfCopies } from '../../../internal/extensions/builtin/design/doc/uses.js'
import { fakeBridge } from './fake-bridge.js'

const page = (sheets, body, own = '') => `<!doctype html>\n<html lang="en">\n  <head>\n${sheets.map((sheet) => `    <link rel="stylesheet" href="${sheet}" />\n`).join('')}    <style>${own}</style>\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
const OWN = ['../tokens.css', '../components.css']
const THEIRS = ['../../../system/tokens.css', '../../../system/components.css', ...OWN]
const TOKENS = `:root {
  --paper: #ffffff;
  --ink: #111111; /* Words */
  --accent: #2f5fd0;
  --on-accent: #ffffff;
  --pale: #eeeeee;
}
@media (prefers-color-scheme: dark) {
  :root {
    --paper: #111111;
    --ink: #eeeeee;
  }
}
:root[data-density="compact"] {
  --pale: #dddddd;
}
body {
  background: var(--paper);
  color: var(--ink);
}
`
const COMPONENTS = `.button {
  background: var(--accent);
  color: var(--on-accent);
}
.button[data-kind="quiet"]:hover {
  background: var(--pale);
}
.button:is(:focus-visible, :active) {
  opacity: 0.9;
}
.button:disabled {
  opacity: 0.4;
}
.card a:hover {
  color: var(--accent);
}
.card:not(:hover) {
  margin: 0;
}
`
const FILES = {
  'design/system/board.json': JSON.stringify({ forge_design_board: 1, kind: 'system', name: 'Harbour', tokens: 'tokens.css', frames: [] }),
  'design/system/tokens.css': TOKENS,
  'design/system/components.css': COMPONENTS,
  'design/system/components/button.html': page(OWN, '<button class="button">Go</button>'),
  'design/system/components/card.html': page(OWN, '<section class="card"><p>Tea</p><a href="#">More</a><a href="#">Less</a><button class="button" data-component="button">Buy</button></section>'),
  'design/boards/shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', system: true, frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 390, height: 800 }] }),
  'design/boards/shop/tokens.css': '',
  'design/boards/shop/components.css': '',
  'design/boards/shop/frames/home.html': page(THEIRS, '<main><h1>Tea</h1><p class="note">Slow</p><p style="color: #333">Own</p><button class="button" data-component="button">Pay</button><button class="button" data-component="button">Go</button></main>', '.note { color: var(--accent); } .note:hover { color: var(--pale); }'),
}
const open = (name, files = {}) => Board.open(fakeBridge({ ...FILES, ...files }, { rooted: true }).bridge, name)

describe('the states of a component', () => {
  it('are those that a rule for it is for, whichever variant asks', async () => {
    const system = await open('design/system')
    expect(statesOf(system, 'button').map(({ state }) => state)).toEqual(['hover', 'focus', 'active', 'disabled'])
  })
  it('may be of the first thing in it that has one, and none is for what is not in a state', async () => {
    const system = await open('design/system')
    const card = system.page('components/card.html')
    const states = statesOf(system, 'card')
    // The button in it has its own.
    expect(states.map(({ state }) => state)).toEqual(['hover', 'focus', 'active', 'disabled'])
    expect(card.text.slice(card.node(states[0].key).start)).toMatch(/^<a href="#">More/)
  })
})

describe('which colours stand on which', () => {
  const said = (pairs) => pairs.map(({ ink, ground, n }) => `${ink} on ${ground} ${n}`)
  it('is counted by the words of the pages, as the rules and the elements say it', async () => {
    const shop = await open('shop')
    // The words of the components' own pages count, too, and what a page writes out is no token.
    expect(said(whole(pairsOf([shop]))).sort()).toEqual(['--accent on --paper 1', '--ink on --paper 4', '--on-accent on --accent 4'])
  })
  it('says how well each can be read, in the light and in the dark', async () => {
    const shop = await open('shop')
    const pairs = whole(pairsOf([shop], (_, file) => !file.includes('components/')))
    const of = (name, scheme) => against(shop, pairs, name, { scheme, modes: {} }).map((one) => [one.with, one.isInk, Math.round(one.by * 10) / 10])
    expect(of('--accent', 'light')).toEqual([['--on-accent', false, 5.7], ['--paper', true, 5.7]])
    expect(of('--accent', 'dark')).toEqual([['--on-accent', false, 5.7], ['--paper', true, 3.3]])
  })
})

describe('where things are on a board', () => {
  it('has the copies of a component by the frames and the components they stand in', async () => {
    const shop = await open('shop')
    const { frames, components, n } = placesOfCopies(shop, 'button')
    expect([frames.map(({ id, title, keys }) => [id, title, keys.length]), components, n]).toEqual([[['home', 'Home', 2]], [{ name: 'card', n: 1 }], 3])
    expect([...copiesIn(shop)]).toEqual([[`${SHARED}components/button.html`, 3]])
    expect([...copiesIn(shop, (file) => !file.startsWith(SHARED))]).toEqual([[`${SHARED}components/button.html`, 2]])
  })
  it('leaves out the files that are not to be told', async () => {
    const shop = await open('shop')
    expect([placesOf(shop, '--accent').n, placesOf(shop, '--accent', (file) => !file.startsWith(SHARED)).n]).toEqual([3, 1])
  })
})

describe('what is missing', () => {
  it('is told of the components and the colours that say nothing, by name', async () => {
    const all = Object.fromEntries(firstsOf(await open('design/system', { 'design/system/components.json': JSON.stringify({ forge_design_components: 1, components: { button: { about: 'The one thing to do' } } }) })).map((one) => [one.id, one]))
    expect(Object.keys(all)).toEqual(['about', 'colours', 'type'])
    expect([all.about.names, all.about.done, all.about.all]).toEqual([['card'], 1, 2])
    expect(all.colours.names).toEqual(['--paper', '--accent', '--on-accent', '--pale'])
  })
  it('is everything while nothing is there', async () => {
    const bare = Object.fromEntries(Object.entries(FILES).filter(([path]) => path === 'design/system/board.json'))
    const board = await Board.open(fakeBridge(bare, { rooted: true }).bridge, 'design/system')
    expect(firstsOf(board).map(({ id }) => id)).toEqual(['tokens', 'components'])
  })
})

it('lists the looks that the tokens have values for', async () => {
  expect(looksIn(tokensOf(await open('design/system'))).map(({ key, title }) => [key, title])).toEqual([['base', 'Light'], ['dark', 'Dark'], ['density=compact', 'Compact']])
})
