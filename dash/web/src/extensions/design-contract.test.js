// What is said of a component beside how it looks, in components.json.
import { beforeEach, describe, expect, it } from 'vitest'
import { fakeBridge } from './fake-bridge.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { dropComponent, renameComponent } from '../../../internal/extensions/builtin/design/doc/components.js'
import { contractOf, isOutdated, moveContract, setContract } from '../../../internal/extensions/builtin/design/doc/contract.js'

const page = (body) => `<!doctype html>\n<html>\n  <head></head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
let shop
const open = async (files = {}) =>
  (shop = await Board.open(
    fakeBridge({
      'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: [] }),
      'shop/components/button.html': page('<a class="button">Go</a>'),
      'shop/components/key.html': page('<a class="key">Go</a>'),
      ...files,
    }).bridge,
    'shop',
  ))
const change = async (work) => {
  const draft = shop.draft()
  work(draft)
  await shop.commit(draft, { title: 'Say it', by: 'You' })?.saved
}
const say = (name, fields) => change((draft) => setContract(draft, name, fields))
const file = () => shop.text('components.json')
beforeEach(() => open())

describe('what is said of a component', () => {
  it('is nothing at first, and gets a file of its own', async () => {
    expect(contractOf(shop, 'button')).toEqual({ about: '', use: '', avoid: '', status: null, instead: '', properties: {}, source: {} })
    await say('button', { about: 'What can be pressed', status: 'ready', source: { file: 'src/Button.tsx', export: 'Button' } })
    expect(file()).toBe(`{
  "forge_design_components": 1,
  "components": {
    "button": {
      "about": "What can be pressed",
      "status": "ready",
      "source": {
        "file": "src/Button.tsx",
        "export": "Button"
      }
    }
  }
}
`)
    await say('key', { use: 'One in a row' })
    expect(file()).toContain('    },\n    "key": {\n      "use": "One in a row"\n    }\n  }')
    expect(contractOf(shop, 'button')).toMatchObject({ about: 'What can be pressed', status: 'ready', source: { file: 'src/Button.tsx', export: 'Button' } })
  })

  it('changes a word at a time, and goes with the last one', async () => {
    await say('button', { about: 'One', avoid: 'Two', source: { file: 'a.tsx' } })
    await say('button', { about: '', source: { import: "import { B } from 'b'" } })
    expect(contractOf(shop, 'button')).toMatchObject({ about: '', avoid: 'Two', source: { file: 'a.tsx', import: "import { B } from 'b'" } })
    await say('button', { avoid: null, source: { file: null, import: null } })
    expect(file()).toBe(null)
  })

  it('says what to use instead only while it is outdated', async () => {
    await say('button', { status: 'outdated', instead: 'key' })
    expect([isOutdated(shop, 'button'), isOutdated(shop, 'key'), contractOf(shop, 'button').instead]).toEqual([true, false, 'key'])
    await say('button', { status: 'draft' })
    expect(contractOf(shop, 'button')).toMatchObject({ status: 'draft', instead: '' })
    expect(() => setContract(shop.draft(), 'button', { status: 'old' })).toThrow('A component is draft, ready, outdated, and not old')
    expect(() => setContract(shop.draft(), 'button', { colour: 'red' })).toThrow('Nothing of a component is called colour')
  })

  it('leaves alone what others wrote there, and does not write over a file that does not read', async () => {
    await open({ 'shop/components.json': '{\n  "forge_design_components": 1,\n  "owner": "Ada",\n  "components": { "button": { "about": "One", "since": 2 }, "gone": {} }\n}\n' })
    await say('button', { about: 'Two' })
    expect(JSON.parse(file())).toEqual({ forge_design_components: 1, owner: 'Ada', components: { button: { about: 'Two', since: 2 }, gone: {} } })
    await open({ 'shop/components.json': '<<<<<<<' })
    expect(contractOf(shop, 'button').about).toBe('')
    expect(() => setContract(shop.draft(), 'button', { about: 'Two' })).toThrow('components.json does not read')
  })
})

describe('a component that goes elsewhere', () => {
  it('takes along what is said of it: to another name, to another folder, or away', async () => {
    await say('button', { about: 'Presses' })
    await say('key', { status: 'outdated', instead: 'button' })
    await change((draft) => renameComponent(draft, 'button', 'Big button'))
    expect(contractOf(shop, 'big-button').about).toBe('Presses')
    expect([Object.keys(JSON.parse(file()).components), contractOf(shop, 'key').instead]).toEqual([['key', 'big-button'], 'big-button'])
    const draft = shop.draft()
    moveContract(draft, 'components/big-button.html', '../../system/components/big-button.html')
    expect(JSON.parse(draft.text('../../system/components.json')).components).toEqual({ 'big-button': { about: 'Presses' } })
    expect(JSON.parse(draft.text('components.json')).components).toEqual({ key: { status: 'outdated', instead: 'big-button' } })
    await change((last) => dropComponent(last, 'big-button'))
    expect(JSON.parse(file()).components).toEqual({ key: { status: 'outdated' } })
  })
})
