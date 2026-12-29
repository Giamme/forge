// The app that forge dash ext new --template app starts with, from its own main.js, on a project in memory: what a person
// types is in the note's file, however long the disk takes, whatever else is read meanwhile.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../internal/extensions/kit/controls.js'
import { fakeBridge } from './fake-bridge.js'

const world = vi.hoisted(() => ({ heard: {}, app: { actions: [], title: null, dirty: false } }))
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => {
  // What the disk says is as it was when it was asked, also when the answer takes its time.
  const say = async (disk, area, method, ...of) => {
    const answer = await disk.bridge[area][method](...of)
    await world.slow?.[method]
    return answer
  }
  const area = (name, own = {}, disk = null) => new Proxy(own, { get: (mine, method) => mine[method] ?? ((...of) => say(disk ?? world.disk, name, method, ...of)) })
  return {
    forge: {
      hello: Promise.resolve({ read_only: false, context: null }),
      on: (event, does) => (world.heard[event] = does),
      files: area('files', { watch: async () => {} }),
      project: { get: async () => null },
      bus: area('bus'),
      ui: { prompt: async () => ({ value: world.answer }), toast: vi.fn(async () => {}) },
      panel: { set: async (now) => Object.assign(world.app, now), actions: async ({ actions }) => (world.app.actions = actions) },
      chat: { context: async () => {} },
      menu: (_at, items) => (world.menu = items),
      for: () => ({ files: area('files', {}, world.disk) }), // the disk of the project that is picked now
    },
  }
})

const template = join(import.meta.dirname, '../../../internal/extensions/templates/app')
const field = () => document.querySelector('textarea')
const status = () => [...document.querySelectorAll('footer span')].map((el) => el.textContent)
const names = () => document.querySelector('fd-tree').rows.map((row) => row.title)
const text = (name) => world.disk.text(`${name}.md`)
const quiet = async () => {
  for (let i = 0; i < 60; i++) await null
}
const type = (words) => {
  field().value = words
  field().dispatchEvent(new Event('input', { bubbles: true }))
}
const open = async (name) => {
  document.querySelector('fd-tree').dispatchEvent(new CustomEvent('select', { detail: { id: name } }))
  await quiet()
}
const rename = async (name, title) => {
  document.querySelector('fd-tree').dispatchEvent(new CustomEvent('rename', { detail: { id: name, title } }))
  await quiet()
}
const fromMenu = async (name, title) => {
  document.querySelector('fd-tree').dispatchEvent(new CustomEvent('menu', { detail: { id: name, x: 1, y: 1 } }))
  world.menu.find((one) => one?.title === title).run()
  await quiet()
}
const press = async (id) => {
  world.heard['panel.action']({ id })
  await quiet()
}
// slowly has the disk hold back its answers to a method until meanwhile is done.
async function slowly(method, meanwhile) {
  let answer
  world.slow = { [method]: new Promise((done) => (answer = done)) }
  await meanwhile()
  answer()
  world.slow = null
  await quiet()
}

let n = 0
beforeAll(async () => {
  document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(readFileSync(join(template, 'index.html'), 'utf8'))[1]
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  await import('../../../internal/extensions/templates/app/main.js')
})
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  world.disk = fakeBridge({ 'Plan.md': '# Plan\n', 'Ship.md': '# Ship\n' })
  world.heard['project.changed']({ id: `p${++n}`, name: 'Shop', root: `/work/${n}` })
  await quiet()
  return () => vi.useRealTimers()
})

describe('what is typed in a note', () => {
  it('is in its file a moment later', async () => {
    await open('Plan')
    type('# Plan\n\nOn Friday.\n')
    expect(status()).toEqual(['4 words', 'not saved yet'])
    vi.advanceTimersByTime(700)
    await quiet()
    expect(text('Plan')).toBe('# Plan\n\nOn Friday.\n')
    expect(status()).toEqual(['4 words', 'saved'])
  })

  it('stays when it is typed while the page reads the notes again', async () => {
    await open('Plan')
    for (const [method, words] of [['read', 'On Friday.'], ['list', 'On Monday.'], ['write', 'On Tuesday.']]) {
      await slowly(method, async () => {
        world.heard['files.changed']()
        await quiet()
        type(`# Plan\n\n${words}\n`)
        await quiet()
      })
      expect(field().value).toBe(`# Plan\n\n${words}\n`)
      vi.advanceTimersByTime(700)
      await quiet()
      expect(text('Plan')).toBe(`# Plan\n\n${words}\n`)
    }
  })

  it('is written before another note opens, down to the last word', async () => {
    await open('Plan')
    type('# Plan\n\nOn')
    await slowly('read', async () => {
      await open('Ship')
      type('# Plan\n\nOn Friday.\n')
    })
    expect(field().value).toBe('# Ship\n')
    expect(text('Plan')).toBe('# Plan\n\nOn Friday.\n')
    expect(text('Ship')).toBe('# Ship\n')
  })

  it('goes into a copy that is made right after it', async () => {
    await open('Plan')
    type('# Plan\n\nOn Friday.\n')
    document.querySelector('fd-tree').dispatchEvent(new CustomEvent('menu', { detail: { id: 'Plan', x: 1, y: 1 } }))
    await world.menu.find((one) => one?.title === 'Make a copy').run()
    await quiet()
    expect(text('Plan copy')).toBe('# Plan\n\nOn Friday.\n')
  })

  it('is one step to take back', async () => {
    await open('Plan')
    type('# Plan\n\nOn Friday.\n')
    await press('undo') // writes it first
    expect(text('Plan')).toBe('# Plan\n')
    expect(field().value).toBe('# Plan\n')
    await press('redo')
    expect(text('Plan')).toBe('# Plan\n\nOn Friday.\n')
  })

  it('stands when an AI changed the note meanwhile, whose text is then one step back', async () => {
    const { forge } = await import('../../../internal/extensions/kit/forge-kit.js')
    forge.ui.toast.mockClear()
    await open('Plan')
    type('# Plan\n\nOn Friday.\n')
    world.disk.put('Plan.md', '# Plan\n\nOn Sunday.\n')
    world.heard['files.changed']()
    await quiet()
    expect(field().value).toBe('# Plan\n\nOn Friday.\n')
    vi.advanceTimersByTime(700)
    await quiet()
    expect(text('Plan')).toBe('# Plan\n\nOn Friday.\n')
    expect(forge.ui.toast.mock.calls).toEqual([[expect.objectContaining({ title: 'Plan was changed while you typed' })]])
    await press('undo')
    expect([text('Plan'), field().value]).toEqual(['# Plan\n\nOn Sunday.\n', '# Plan\n\nOn Sunday.\n'])
    // Typed on, it says nothing: nobody else wrote.
    type('# Plan\n\nOn Monday.\n')
    vi.advanceTimersByTime(700)
    await quiet()
    expect(forge.ui.toast).toHaveBeenCalledTimes(1)
  })

  it('is not saved when the disk refuses it, says so, and goes with the next try', async () => {
    await open('Plan')
    const { write } = world.disk.bridge.files
    world.disk.bridge.files.write = async () => {
      throw new Error('the disk is full')
    }
    type('# Plan\n\nOn Monday.\n')
    vi.advanceTimersByTime(700)
    await quiet()
    world.heard['files.changed']()
    await quiet()
    expect(field().value).toBe('# Plan\n\nOn Monday.\n')
    expect(status()).toEqual(['4 words', 'not saved yet'])
    world.disk.bridge.files.write = write
    field().dispatchEvent(new Event('blur'))
    await quiet()
    expect(text('Plan')).toBe('# Plan\n\nOn Monday.\n')
    expect(status()).toEqual(['4 words', 'saved'])
  })
})

describe('a note that somebody presses', () => {
  it('is the one that opens, also when the disk takes longer over the one pressed before', async () => {
    const late = []
    world.slow = { get read() { return new Promise((done) => late.push(done)) } }
    await open('Plan')
    await open('Ship')
    world.slow = null
    late[1]()
    await quiet()
    expect(field().value).toBe('# Ship\n')
    type('# Ship\n\nOn Monday.\n')
    late[0]()
    await quiet()
    expect([world.app.title, field().value]).toEqual(['Ship', '# Ship\n\nOn Monday.\n'])
  })

  it('and deletes right after typing in it stays deleted, and Undo has what was typed', async () => {
    await open('Plan')
    type('# Plan\n\nOn Friday.\n')
    await fromMenu('Plan', 'Delete')
    vi.advanceTimersByTime(700)
    await quiet()
    expect([names(), field()]).toEqual([['Ship'], null])
    await press('undo')
    expect(text('Plan')).toBe('# Plan\n\nOn Friday.\n')
  })
})

describe('when another project is picked', () => {
  const NOTES = { 'Plan.md': '# Another plan\n' }
  const pickAnother = async () => {
    const { disk } = world
    world.disk = fakeBridge(NOTES)
    world.heard['project.changed']({ id: 'other', name: 'Other', root: '/work/other' })
    await quiet()
    return disk
  }

  it('what was typed a moment before goes to the project it was typed in', async () => {
    await open('Plan')
    type('# Plan\n\nOn Friday.\n')
    const before = await pickAnother()
    expect([before.text('Plan.md'), text('Plan')]).toEqual(['# Plan\n\nOn Friday.\n', NOTES['Plan.md']])
    expect([names(), world.app.dirty]).toEqual([['Plan'], false])
  })

  it('so does what is being written just then, and it is no step of the other one', async () => {
    await open('Plan')
    type('# Plan\n\nOn Friday.\n')
    let before
    await slowly('update', async () => {
      vi.advanceTimersByTime(700)
      await quiet()
      before = await pickAnother()
    })
    expect([before.text('Plan.md'), text('Plan')]).toEqual(['# Plan\n\nOn Friday.\n', NOTES['Plan.md']])
    expect(world.app.dirty).toBe(false)
    expect(world.app.actions.find(({ id }) => id === 'undo').disabled).toBe(true)
  })

  it('a note of the one before does not open in it, however late it is read', async () => {
    await slowly('read', async () => {
      await open('Ship')
      await pickAnother()
    })
    expect([names(), field(), world.app.title]).toEqual([['Plan'], null, null])
  })

  it.each([
    ['renamed', () => rename('Plan', 'Our plan'), ['Our plan.md', 'Ship.md']],
    ['copied', () => fromMenu('Plan', 'Make a copy'), ['Plan copy.md', 'Plan.md', 'Ship.md']],
  ])('a note that is being %s is so in the one before, and nothing here is touched', async (_, work, there) => {
    let before
    await slowly('read', async () => {
      await work()
      before = await pickAnother()
    })
    expect(before.paths()).toEqual(there)
    expect([names(), text('Plan'), field()]).toEqual([['Plan'], NOTES['Plan.md'], null])
    expect(world.app.actions.find(({ id }) => id === 'undo').disabled).toBe(true)
  })
})

describe('the list of notes', () => {
  it('is that of the project that is picked, not of the one whose answer comes late', async () => {
    expect(names()).toEqual(['Ship', 'Plan'])
    await slowly('list', async () => {
      world.heard['files.changed']()
      await quiet()
      world.slow = null
      world.disk = fakeBridge({ 'Other.md': '# Other\n' })
      world.heard['project.changed']({ id: 'other', name: 'Other', root: '/work/other' })
      await quiet()
    })
    expect(names()).toEqual(['Other'])
  })
})
