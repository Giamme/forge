// A ready part from Assets is a component of the board from its first use on; and a component can begin from nothing.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { studioOf } from './drawn-frame.js'
import { componentsOf, copiesOf, refreshAll } from '../../../internal/extensions/builtin/design/doc/components.js'
import { calledGuise } from '../../../internal/extensions/builtin/design/doc/guise.js'
import { newComponent } from '../../../internal/extensions/builtin/design/doc/ready.js'
import { tokensOf } from '../../../internal/extensions/builtin/design/doc/tokens.js'
import { guisesOf } from '../../../internal/extensions/builtin/design/doc/variants.js'
import { add } from '../../../internal/extensions/builtin/design/view/adding.js'
import { partsOf, thingOf } from '../../../internal/extensions/builtin/design/view/parts.js'

let on
const text = (path = 'frames/home.html') => on.board.text(path)
const part = (id) => partsOf(tokensOf(on.board)).find((one) => one.id === id)
const put = async (id, { loose = false } = {}) => {
  await add(on.studio, loose ? part(id) : thingOf(on.board, part(id)))
  await on.board.busy
}
const steps = () => on.board.steps.list.slice(0, on.board.steps.at).map((step) => step.title)
beforeEach(async () => {
  on = await studioOf({ home: ['<main id="main"><p id="p">Words</p></main>', ''] }, { home: { styles: { main: { display: 'grid' } } } }, { 'shop/tokens.css': ':root { --accent: #147; --space-2: 6px; --radius: 3px; }\n' })
  on.pick(['main'])
})
afterEach(() => on.studio.close())

describe('a ready part', () => {
  it('makes its component the first time, dressed in the tokens of the board, and copies of it from then on', async () => {
    await put('button')
    expect(text()).toContain('<button type="button" class="button" data-component="button">Go on</button>')
    expect(text()).toContain('href="../components.css"')
    expect(text('components/button.html')).toMatch(/href="\.\.\/tokens\.css"[\s\S]*href="\.\.\/components\.css"[\s\S]*<button type="button" class="button">Go on<\/button>/)
    expect(text('components.css')).toMatch(/^\.button \{[^}]*border-radius: var\(--radius\);[^}]*background: var\(--accent\);/)
    expect(steps()).toEqual(['Add button'])
    const sheet = text('components.css')
    on.pick(['main'])
    await put('button')
    expect(copiesOf(on.board, 'button')).toHaveLength(2)
    expect(text('components.css')).toBe(sheet)
  })

  it('is a variant of it where it is one, also of a button that the board had', async () => {
    await put('quiet')
    expect(text()).toContain('<button type="button" class="button" data-component="button" data-kind="quiet">Not now</button>')
    expect(guisesOf(on.board, 'button').map(calledGuise)).toEqual(['Quiet'])
    expect(text('components.css')).toMatch(/\.button\[data-kind="quiet"\] \{[^}]*background: transparent;/)
    await on.board.change('Another', 'You', (draft) => {
      draft.write('components/button.html', text('components/button.html').replace('Go on', '<b>Press</b>'))
      draft.write('components.css', '.button { color: red; }\n')
      refreshAll(draft)
    })
    on.pick(['main'])
    await put('quiet')
    expect(text()).toContain('data-kind="quiet"><b>Press</b></button>')
    expect(text('components.css')).toMatch(/^\.button \{ color: red; \}\s+\.button\[data-kind="quiet"\] \{/)
  })

  it('is loose where that is asked for, and where a screen has only one', async () => {
    await put('button', { loose: true })
    await put('heading')
    expect(componentsOf(on.board)).toEqual([])
    expect(text()).toMatch(/<button type="button" style="[\s\S]*<h2 style="/)
  })

  it('makes components of all of them that say all of their looks in the sheet, and a card that is to be filled in', async () => {
    for (const { id, own } of partsOf(tokensOf(on.board))) {
      if (!own) continue
      on.pick(['main'])
      await put(id)
    }
    expect(componentsOf(on.board).map(({ name }) => name)).toEqual(['avatar', 'badge', 'button', 'card', 'checkbox', 'choice', 'field', 'list', 'long-text', 'navigation', 'table'])
    for (const { file } of componentsOf(on.board)) expect(text(file)).not.toContain('style=')
    expect(text()).not.toContain('style="')
    expect(text('components/card.html')).toContain('data-slot="content"')
    expect(text('components/list.html').match(/class="list-item"/g)).toHaveLength(3)
  })

  it('gets a class of its own where the board wears that name for something else', async () => {
    await on.board.change('Another', 'You', (draft) => draft.write('frames/home.html', text().replace('<p id="p">', '<p id="p" class="button">')))
    on.pick(['main'])
    await put('button')
    expect(text()).toContain('class="button-2" data-component="button"')
    expect(text('components.css')).toMatch(/^\.button-2 \{/)
  })
})

it('begins a component from nothing: an empty box on a page of its own', async () => {
  const draft = on.board.draft()
  expect([newComponent(draft, 'Side bar'), newComponent(draft, 'Side bar')]).toEqual(['side-bar', 'side-bar-2'])
  expect(draft.text('components/side-bar.html')).toContain('<div class="side-bar"></div>')
  expect(draft.text('components.css')).toContain('.side-bar { display: grid; gap: 8px; padding: 24px; }'.replace('{ ', '{\n  ').replaceAll('; ', ';\n  ').replace(';\n  }', ';\n}'))
})
