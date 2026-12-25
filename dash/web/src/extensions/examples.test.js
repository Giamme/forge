// The worked examples of the forge-extension skill that read a project's repository, from their own files: an AI reads them
// before it writes an extension. git answers when it is done, which may be after another project was picked.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../internal/extensions/kit/elements.js'

const world = vi.hoisted(() => ({ heard: {}, asked: [], copied: null }))
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({
  forge: {
    on: (event, does) => (world.heard[event] = does),
    project: { get: async () => null },
    ui: { copy: ({ text }) => (world.copied = text), toast: vi.fn(async () => {}) },
    // What git says, once the test has it say so.
    act: (action, fields) => new Promise((done, fail) => world.asked.push({ action, fields, says: (stdout) => done({ stdout, stderr: '', code: 0 }), fail })),
  },
}))

const at = (id) => document.getElementById(id)
const quiet = async () => {
  for (let i = 0; i < 20; i++) await null
}
const pick = async (name) => {
  world.heard['project.changed']({ id: name, name, root: `/work/${name}` })
  await quiet()
}
const asked = (action) => world.asked.filter((one) => one.action === action).at(-1)
const titles = (list) => (list.hidden ? null : list.items.map(({ title }) => title))
const choose = (list, id) => list.dispatchEvent(new CustomEvent('select', { detail: { id } }))

// begin loads an example as a frame does: its page, then its script.
async function begin(name) {
  const folder = join(import.meta.dirname, '../../../skills/forge-extension/examples', name)
  document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(readFileSync(join(folder, 'index.html'), 'utf8'))[1]
  Object.assign(world, { heard: {}, asked: [], copied: null })
  vi.resetModules()
  await (name === 'tagger' ? import('../../../skills/forge-extension/examples/tagger/main.js') : import('../../../skills/forge-extension/examples/branches/main.js'))
}

describe('Branches', () => {
  beforeEach(() => begin('branches'))
  const said = (...names) => names.map((name) => `${name}\t2 days ago\tA change`).join('\n')

  it('shows those of the project that is picked, however late git answers for the one before', async () => {
    await pick('large')
    const large = asked('branches')
    await pick('small')
    asked('branches').says(said('main'))
    await quiet()
    large.says(said('main', 'v1', 'v2'))
    await quiet()
    expect([titles(at('branches')), at('count').textContent]).toEqual([['main'], '1'])
  })

  it('shows and copies nothing of the project before while the next one is read, nor when that fails', async () => {
    await pick('shop')
    asked('branches').says(said('main', 'cart'))
    await quiet()
    choose(at('branches'), 'cart')
    expect(at('copy').disabled).toBe(false)
    await pick('site')
    at('copy').click()
    expect([titles(at('branches')), at('copy').disabled, world.copied]).toEqual([null, true, null])
    asked('branches').fail(new Error('git is not here'))
    await quiet()
    expect([at('none').hidden, at('none').getAttribute('description')]).toEqual([false, 'git is not here'])
  })

  it('keeps what is picked when it reads again, as long as it is there', async () => {
    await pick('shop')
    asked('branches').says(said('main', 'cart'))
    await quiet()
    choose(at('branches'), 'cart')
    at('again').click()
    asked('branches').says(said('cart', 'main'))
    await quiet()
    expect([at('branches').current, at('copy').disabled]).toEqual(['cart', false])
    at('again').click()
    asked('branches').says(said('main'))
    await quiet()
    expect(at('copy').disabled).toBe(true)
  })
})

describe('Tagger', () => {
  beforeEach(() => begin('tagger'))
  const commits = async (text, tags = '') => {
    asked('commits').says(text)
    asked('tags').says(tags)
    await quiet()
  }

  it('offers no commit of the project before', async () => {
    await pick('large')
    const [large, tags] = [asked('commits'), asked('tags')]
    await pick('small')
    await commits('aaaaaaa Begin')
    large.says('bbbbbbb Release')
    tags.says('v9.9.9')
    await quiet()
    expect(titles(at('commits'))).toEqual(['Begin'])
    expect(at('tags').shadowRoot?.textContent ?? at('tags').textContent).not.toContain('v9.9.9')
  })

  it('says what it tagged, and keeps what is typed and picked while git works', async () => {
    const { forge } = await import('../../../internal/extensions/kit/forge-kit.js')
    forge.ui.toast.mockClear()
    await pick('shop')
    await commits('aaaaaaa Begin\nccccccc Cart')
    const type = (version) => {
      at('name').value = version
      at('name').dispatchEvent(new Event('input', { bubbles: true }))
    }
    type('v1.0.0')
    choose(at('commits'), 'aaaaaaa')
    at('form').dispatchEvent(new Event('submit', { cancelable: true }))
    const tag = asked('tag')
    expect(tag.fields).toEqual({ name: 'v1.0.0', commit: 'aaaaaaa' })
    type('v1.1.0')
    choose(at('commits'), 'ccccccc')
    tag.says('')
    await quiet()
    expect(forge.ui.toast.mock.calls).toEqual([[{ title: 'Tagged aaaaaaa as v1.0.0', lamp: 'green' }]])
    await commits('aaaaaaa Begin\nccccccc Cart', 'v1.0.0')
    expect([at('name').value, at('commits').current, at('tag').disabled]).toEqual(['v1.1.0', 'ccccccc', false])
  })
})
