// The components of the design system on the boards that use it: their copies keep what is their own there as on any board, slots
// and what is said of a component stand in the system's files, and ready parts go there.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Board, SHARED } from '../../../internal/extensions/builtin/design/doc/board.js'
import { duplicateComponent } from '../../../internal/extensions/builtin/design/doc/apart.js'
import { componentOf, copiesOf, detach, lostIn, refreshAll, renameComponent } from '../../../internal/extensions/builtin/design/doc/components.js'
import { contractOf, setContract } from '../../../internal/extensions/builtin/design/doc/contract.js'
import { besideOf } from '../../../internal/extensions/builtin/design/doc/copy.js'
import { differencesOf, matchTo } from '../../../internal/extensions/builtin/design/doc/differs.js'
import { calledGuise } from '../../../internal/extensions/builtin/design/doc/guise.js'
import { find, outer, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { propertiesOf, propertyBy, saidOf, setProperties, setProperty } from '../../../internal/extensions/builtin/design/doc/properties.js'
import { calledLost } from '../../../internal/extensions/builtin/design/doc/says.js'
import { slotsOf } from '../../../internal/extensions/builtin/design/doc/slots.js'
import { tellComponent } from '../../../internal/extensions/builtin/design/doc/telling.js'
import { tokensOf } from '../../../internal/extensions/builtin/design/doc/tokens.js'
import { guisesOf } from '../../../internal/extensions/builtin/design/doc/variants.js'
import { merging } from '../../../internal/extensions/builtin/design/view/copies.js'
import { sayAway } from '../../../internal/extensions/builtin/design/view/lost.js'
import { partsOf, thingOf } from '../../../internal/extensions/builtin/design/view/parts.js'
import { fakeBridge } from './fake-bridge.js'

const page = (sheets, body) => `<!doctype html>\n<html lang="en">\n  <head>\n${sheets.map((sheet) => `    <link rel="stylesheet" href="${sheet}" />\n`).join('')}  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
const OWN = ['../tokens.css', '../components.css']
const THEIRS = ['../../../system/tokens.css', '../../../system/components.css', ...OWN]
const BUTTON = `${SHARED}components/button.html`
const CARD = `${SHARED}components/card.html`
const HOME = 'frames/home.html'
const buttons = `<a class="button" data-component="button">Save</a><a class="button" data-component="button" data-kind="quiet">Cancel</a><a class="button" data-component="button">Delete</a>`
const card = (id, title, inner = '') => `<section class="card" id="${id}" data-component="card"><img src="../../../system/assets/logo.svg" alt="" /><h3>${title}</h3><div data-slot="content">${inner}</div></section>`
const uses = (name, title, body) => ({
  [`design/boards/${name}/board.json`]: JSON.stringify({ forge_design_board: 1, name: title, system: true, tokens: 'tokens.css', frames: [{ id: 'home', title: 'Home', file: HOME, x: 0, y: 0, width: 390, height: 844 }] }),
  [`design/boards/${name}/tokens.css`]: ':root {\n  --accent: #a00;\n}\n',
  [`design/boards/${name}/components.css`]: '',
  [`design/boards/${name}/${HOME}`]: page(THEIRS, body),
})

let project
let shop
const open = (name) => Board.open(project.bridge, name)
const say = (path) => project.text(`design/${path}`)
const home = (id, on = shop) => outer(on.text(HOME), find(on.page(HOME).root, (node) => value(node, 'id') === id))
const change = async (work) => {
  const draft = shop.draft()
  const got = work(draft)
  refreshAll(draft)
  await shop.commit(draft, { title: 'Change it', by: 'You' })?.saved
  return { got, lost: lostIn(draft).map(calledLost), away: await shop.spread }
}
const build = (file, html) => change((draft) => draft.write(file, page(OWN, html)))

beforeEach(async () => {
  project = fakeBridge(
    {
      'design/system/board.json': JSON.stringify({ forge_design_board: 1, kind: 'system', name: 'Harbour', tokens: 'tokens.css', frames: [] }),
      'design/system/tokens.css': ':root {\n  --accent: #2f5fd0;\n  --radius: 5px;\n}\n',
      'design/system/components.css': '.button { color: var(--accent); }\n.button[data-kind="quiet"] { color: gray; }\n.card { padding: 8px; background: url("assets/logo.svg"); }\n.card h3 { margin: 0; }\n',
      'design/system/components/button.html': page(OWN, '<a class="button">Go</a>'),
      'design/system/components/card.html': page(OWN, '<section class="card"><img src="../assets/logo.svg" alt="" /><h3>Title</h3><div data-slot="content"></div></section>'),
      'design/system/assets/logo.svg': '<svg/>',
      ...uses('shop', 'Shop', `<main id="main">${buttons}${card('one', 'Tea', '<p>Green</p>')}${card('two', 'Title')}</main>`),
      ...uses('cart', 'Cart', `${buttons.replace('Delete', 'Pay')}${card('one', 'Milk', '<i>Cold</i>')}`),
    },
    { rooted: true },
  )
  shop = await open('shop')
})

describe('a component of the design system that is built another way', () => {
  it('leaves the copies on every board their words, and what is in their slots', async () => {
    const { lost, away } = await build(BUTTON, '<a class="button"><svg data-icon="plus" viewBox="0 0 24 24"><path d="M1 1" /></svg><span>Go</span></a>')
    expect([lost, away]).toEqual([[], []])
    await build(CARD, '<section class="card"><header><h3>Title</h3></header><div class="in"><div data-slot="content"></div></div><img src="../assets/logo.svg" alt="" /></section>')
    for (const [name, words, title, inner] of [['shop', ['Save', 'Cancel', 'Delete'], 'Tea', '<p>Green</p>'], ['cart', ['Save', 'Cancel', 'Pay'], 'Milk', '<i>Cold</i>']]) {
      const text = say(`boards/${name}/${HOME}`)
      for (const word of words) expect(text).toContain(`<span>${word}</span></a>`)
      expect(text).toContain(`<header><h3>${title}</h3></header><div class="in"><div data-slot="content">${inner}</div></div><img src="../../../system/assets/logo.svg" alt="" />`)
      expect(text).toContain('data-kind="quiet"')
    }
  })

  it('tells what was lost, here and on the other boards', async () => {
    const { lost, away } = await build(CARD, '<section class="card"><div data-slot="content"></div></section>')
    expect(lost).toEqual(['“Tea”'])
    expect(away.map(({ title, lost: all }) => [title, all.map(calledLost)])).toEqual([['Cart', ['“Milk”']]])
    const toast = vi.fn(async () => {})
    sayAway({ bridge: { ui: { toast } } }, away)
    expect(toast.mock.calls[0][0].title).toBe('“Milk” had no place on the board Cart')
  })
})

describe('what can be set of its copies', () => {
  const key = (name, n = 0) => copiesOf(shop, name).filter(({ file }) => file === HOME)[n].key

  it('is named in the file of the design system, and set on the board', async () => {
    await change((draft) => {
      setContract(draft, 'card', { about: 'One thing of a list', status: 'ready' })
      setProperties(draft, 'card', [{ ...propertyBy(propertiesOf(draft, 'card'), 'Title'), label: 'Name', isSaid: true }])
    })
    expect(JSON.parse(say('system/components.json')).components.card).toEqual({ about: 'One thing of a list', status: 'ready', properties: { Name: { kind: 'text', element: 'h3' } } })
    expect(say('boards/shop/components.json')).toBe(null)
    const name = propertiesOf(shop, 'card')[0]
    expect([name.label, saidOf(besideOf(shop, HOME, key('card')), name).value]).toEqual(['Name', 'Tea'])
    await change((draft) => setProperty(draft, HOME, key('card'), name, 'Coffee'))
    expect(home('one')).toContain('<h3>Coffee</h3>')
    expect(tellComponent(shop, 'card')).toContain('- Name: a text, "Title" by itself')
    // Another board reads the same of it.
    expect(contractOf(await open('cart'), 'card').about).toBe('One thing of a list')
    await change((draft) => renameComponent(draft, 'card', 'Panel'))
    expect(contractOf(shop, 'panel').about).toBe('One thing of a list')
    expect(Object.keys(JSON.parse(say('system/components.json')).components)).toEqual(['panel'])
  })

  it('goes from one copy to the component, and so to those on the other boards', async () => {
    await change((draft) => matchTo(draft, HOME, key('button', 2), 'Label'))
    expect(say('system/components/button.html')).toContain('>Delete</a>')
    expect(differencesOf(shop, HOME, key('button', 2))).toEqual([])
    expect(say(`boards/cart/${HOME}`)).toContain('>Pay</a>')
    expect(slotsOf(shop.page(HOME).node(key('card'))).size).toBe(1)
  })
})

describe('a copy of one that is detached', () => {
  it('has what dressed it on its page, and is reached by nothing of the design system', async () => {
    const [{ key }] = copiesOf(shop, 'card').filter(({ file }) => file === HOME)
    await change((draft) => detach(draft, HOME, key))
    expect(home('one')).toContain('<section class="card-own" id="one"><img src="../../../system/assets/logo.svg" alt="" /><h3>Tea</h3><div><p>Green</p></div></section>')
    expect(shop.text(HOME)).toMatch(/\.card-own \{\s*padding: 8px;\s*background: url\("\.\.\/\.\.\/\.\.\/system\/assets\/logo\.svg"\);/)
    expect(say('system/components.css')).toContain('.card { padding: 8px;')
  })
})

describe('components that come and go', () => {
  it('are of the design system where they are ready parts, in its tokens, and not once more where it has one', async () => {
    const parts = partsOf(tokensOf(shop))
    const put = (id) => change((draft) => thingOf(shop, parts.find((part) => part.id === id)).unpack(draft, HOME, find(draft.page(HOME).root, (node) => value(node, 'id') === 'main').key, Infinity))
    await put('field')
    expect(componentOf(shop, 'field')).toMatchObject({ file: `${SHARED}components/field.html`, system: true })
    expect(say('system/components/field.html')).toMatch(/href="\.\.\/tokens\.css"[\s\S]*href="\.\.\/components\.css"/)
    expect(say('system/components.css')).toMatch(/\.field-input \{[^}]*border-radius: var\(--radius\)/)
    expect([say('boards/shop/components.css'), shop.text(HOME).includes('data-component="field"')]).toEqual(['', true])
    await put('quiet')
    expect(shop.text(HOME)).toMatch(/<a class="button" data-component="button" data-kind="quiet">Go<\/a>/)
    expect(guisesOf(shop, 'button').map(calledGuise)).toEqual(['Quiet'])
    // The other board has it, too.
    expect(componentOf(await open('cart'), 'field')?.system).toBe(true)
  })

  it('stand beside the one that they are made of', async () => {
    const { got } = await change((draft) => duplicateComponent(draft, 'button', 'Big button'))
    expect([got, componentOf(shop, got).file]).toEqual(['big-button', `${SHARED}components/big-button.html`])
    expect(say('system/components.css')).toContain('.big-button[data-kind="quiet"]')
  })

  it('give way to another one on every board that uses the design system', async () => {
    await change((draft) => draft.write(`${SHARED}components/key.html`, page(OWN, '<a class="key"><b>Press</b></a>')))
    await change((draft) => draft.write('components/mine.html', page(THEIRS, '<a class="mine">Mine</a>')))
    const studio = {
      board: shop,
      bridge: { ui: { confirm: async () => ({ confirmed: true }), toast: async () => {} } },
      attempt: (work) => work(),
      act(title, work) {
        this.done = change(work)
      },
    }
    const entry = merging(studio, 'button')
    // The board's own is on no other board.
    expect(entry.items.map(({ title }) => title)).toEqual(['card', 'key'])
    await entry.items[1].run()
    await studio.done
    for (const [name, word] of [['shop', 'Delete'], ['cart', 'Pay']]) {
      expect(say(`boards/${name}/${HOME}`)).toContain(`<b>${word}</b></a>`)
      expect(say(`boards/${name}/${HOME}`)).not.toContain('data-component="button"')
    }
    expect(componentOf(shop, 'button')).toBe(null)
  })
})
