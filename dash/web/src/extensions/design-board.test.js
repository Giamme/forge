// The design tool's document: a board's folder read, changed, written, followed and taken back.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Board, boardsOf, slug } from '../../../internal/extensions/builtin/design/doc/board.js'
import { setAttr, setInner, texts } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { drop, notesOf, pin, reply, update } from '../../../internal/extensions/builtin/design/doc/notes.js'
import { dropToken, renameToken, resolve, setToken, tokensOf, usesOf } from '../../../internal/extensions/builtin/design/doc/tokens.js'
import { fakeBridge } from './fake-bridge.js'

const HOME = `<!doctype html>
<html>
  <head>
    <link rel="stylesheet" href="../tokens.css" />
    <style>
      h1 { color: var(--accent); }
    </style>
  </head>
  <body>
    <h1>Home</h1>
    <p class="lead">Hello</p>
  </body>
</html>
`
const TOKENS = `/* The tokens. */
:root {
  --accent: #2f5fd0;
  --accent-text: white;
  --space-2: 8px;
  --gap: var(--space-2);
  --text-lg: 20px;
}

@media (prefers-color-scheme: dark) {
  :root {
    --accent: #88aaff;
  }
}
`
const BOARD = `{
  "forge_design_board": 1,
  "name": "The shop",
  "tokens": "tokens.css",
  "start": "home",
  "frames": [
    { "id": "home", "title": "Home", "file": "frames/home.html", "x": 0, "y": 0, "width": 1280, "height": 800 },
    { "id": "phone", "title": "Home, phone", "file": "frames/home.html", "x": 1400, "y": 0, "width": 390, "height": 844 }
  ]
}
`

let project
let board
const h1 = (from) => [...from.page('frames/home.html').keys.values()].find((n) => n.tag === 'h1')
const say = (words) => (draft) => draft.edit('frames/home.html', setInner(draft.text('frames/home.html'), h1(draft), words))
const title = () => texts(board.text('frames/home.html'), h1(board))

beforeEach(async () => {
  vi.useRealTimers()
  project = fakeBridge({ 'shop/board.json': BOARD, 'shop/tokens.css': TOKENS, 'shop/frames/home.html': HOME, 'shop/assets/logo.png': new Uint8Array(3), 'old/notes.txt': 'x' })
  board = await Board.open(project.bridge, 'shop')
})

describe('a board', () => {
  it('is a folder with a board.json', async () => {
    expect(await boardsOf(project.bridge)).toEqual([{ name: 'shop', title: 'The shop', about: '', frames: 2, modified: expect.any(Number) }])
    expect(board.title).toBe('The shop')
    expect(board.start.id).toBe('home')
    expect(board.assets.map((a) => a.path)).toEqual(['assets/logo.png'])
    expect(board.address('assets/logo.png')).toMatch(/^~project\/design\/boards\/shop\/assets\/logo\.png\?v=\d+$/)
    await expect(Board.open(project.bridge, 'old')).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('has its files from where they are told to load, whatever its name holds', async () => {
    // An AI at work in another project: its files have an address of their own.
    const { list } = project.bridge.files
    project.bridge.files.list = async (asked) => {
      const { entries } = await list(asked)
      return { entries: entries.map((entry) => (entry.href ? { ...entry, href: `~projects/0a1b/design/boards/${entry.href}` } : entry)) }
    }
    project.put('Shop #2 50%/board.json', BOARD)
    project.put('Shop #2 50%/assets/logo.png', new Uint8Array(3))
    expect((await Board.open(project.bridge, 'Shop #2 50%')).address('assets/logo.png')).toMatch(/^~projects\/0a1b\/design\/boards\/Shop%20%232%2050%25\/assets\/logo\.png\?v=\d+$/)
  })

  it('says what it cannot draw and draws the rest', async () => {
    project.put('shop/board.json', BOARD.replace('frames/home.html", "x": 0', '../../etc/x.html", "x": 0'))
    expect(await board.follow()).toEqual(new Set(['board.json']))
    expect(board.frames.map((f) => f.id)).toEqual(['phone'])
    expect(board.problem).toContain('"home"')
    project.put('shop/board.json', '{')
    await board.follow()
    expect(board.problem).toContain('does not read')
  })

  it('writes a change where it belongs and nowhere else', async () => {
    const key = h1(board).key
    await board.change('Rename', 'person', say('Welcome'))
    expect(project.text('shop/frames/home.html')).toBe(HOME.replace('>Home<', '>Welcome<'))
    expect(h1(board).key).toBe(key)
    await board.change('Move', 'person', (d) => d.set('phone', { x: 1500 }))
    expect(project.text('shop/board.json')).toBe(BOARD.replace('1400', '1500'))
    expect(project.log.filter((l) => l.startsWith('write'))).toEqual(['write shop/frames/home.html', 'write shop/board.json'])
    expect(await board.change('Nothing', 'person', (d) => d.set('phone', { x: 1500 }))).toBeNull()
  })

  it('shows a draft without writing it', () => {
    const draft = board.draft()
    say('Draft')(draft)
    board.show(draft)
    expect(title()).toBe('Draft')
    board.show(null)
    expect(title()).toBe('Home')
    expect(project.log.some((l) => l.startsWith('write'))).toBe(false)
  })

  it('takes a frame out with its file, unless another frame shows it too', async () => {
    await board.change('Delete', 'person', (d) => d.dropFrame('home'))
    expect(JSON.parse(project.text('shop/board.json'))).not.toHaveProperty('start')
    expect(project.has('shop/frames/home.html')).toBe(true)
    await board.change('Delete', 'person', (d) => d.dropFrame('phone'))
    expect(project.has('shop/frames/home.html')).toBe(false)
    await board.undo()
    expect(project.text('shop/frames/home.html')).toBe(HOME)
    await board.undo()
    expect(project.text('shop/board.json')).toBe(BOARD)
  })
})

describe('following the folder', () => {
  it('reads what somebody else wrote, once', async () => {
    const key = h1(board).key
    project.put('shop/frames/home.html', HOME.replace('Hello', 'Hello there'))
    expect(await board.follow()).toEqual(new Set(['frames/home.html']))
    expect(h1(board).key).toBe(key)
    project.log.length = 0
    expect(await board.follow()).toEqual(new Set())
    expect(project.log).toEqual([])
  })

  it('keeps what both changed when they wrote in different places', async () => {
    project.put('shop/frames/home.html', HOME.replace('Hello', 'Hello there'))
    await board.change('Rename', 'person', say('Welcome'))
    expect(project.text('shop/frames/home.html')).toBe(HOME.replace('Hello', 'Hello there').replace('>Home<', '>Welcome<'))
    await board.undo()
    expect(project.text('shop/frames/home.html')).toBe(HOME.replace('Hello', 'Hello there'))
  })

  it('keeps what two pages write in it at the same moment, and every step of both', async () => {
    const other = await Board.open(project.bridge, 'shop')
    const at = (id, x) => (draft) => draft.set(id, { x })
    await Promise.all([board.change('Move Home', 'you', at('home', 10)), other.change('Move the phone', 'Claude', at('phone', 1500)), board.change('Say hi', 'you', say('Hi')), other.change('Rename', 'Claude', (draft) => draft.set(null, { name: 'Shop' }))])
    await Promise.all([board.follow(), other.follow()])
    for (const one of [board, other]) {
      expect(one.frames.map((frame) => frame.x)).toEqual([10, 1500])
      expect(one.title).toBe('Shop')
    }
    expect(project.text('shop/board.json')).toBe(board.text('board.json'))
    await board.loadSteps()
    expect(board.steps.list.map((step) => step.title).sort()).toEqual(['Move Home', 'Move the phone', 'Rename', 'Say hi'])
    const all = ['shop/board.json', 'shop/frames/home.html'].map(project.text)
    for (let n = 0; n < 4; n++) await board.undo()
    expect(['shop/board.json', 'shop/frames/home.html'].map(project.text)).toEqual([BOARD, HOME])
    for (let n = 0; n < 4; n++) await other.redo()
    expect(['shop/board.json', 'shop/frames/home.html'].map(project.text)).toEqual(all)
  })

  it('has a step that goes on hold only what was done here, whatever others wrote in between', async () => {
    const to = (x) => board.change('Move Home', 'you', (draft) => draft.set('home', { x }), { join: 'move home' })
    await to(10)
    project.put('shop/board.json', project.text('shop/board.json').replace('"name": "The shop"', '"name": "Shop"'))
    project.put('shop/frames/home.html', HOME.replace('Hello', 'Good day'))
    await board.follow()
    await to(20)
    expect(board.steps.list).toHaveLength(1)
    await board.undo()
    expect(project.text('shop/board.json')).toBe(BOARD.replace('"name": "The shop"', '"name": "Shop"'))
    expect(project.text('shop/frames/home.html')).toBe(HOME.replace('Hello', 'Good day'))
  })

  it('loses only the change that is at the same place as theirs, and not those after it', async () => {
    const save = (title, work) => {
      const draft = board.draft()
      work(draft)
      return board.commit(draft, { title, by: 'you' }).saved
    }
    const [first, second] = [save('Say hi', say('Hi')), save('Move Home', (draft) => draft.set('home', { x: 10 }))]
    const third = save('Lead', (draft) => draft.edit('frames/home.html', [{ start: draft.text('frames/home.html').indexOf('Hello'), end: draft.text('frames/home.html').indexOf('Hello') + 5, text: 'Good day' }]))
    project.put('shop/frames/home.html', HOME.replace('>Home<', '>Ours<'))
    await expect(first).rejects.toThrow('what they wrote stays')
    await Promise.all([second, third])
    expect(project.text('shop/frames/home.html')).toBe(HOME.replace('>Home<', '>Ours<').replace('Hello', 'Good day'))
    expect(board.steps.list.map((step) => step.title)).toEqual(['Move Home', 'Lead'])
    await board.undo()
    expect(project.text('shop/frames/home.html')).toBe(HOME.replace('>Home<', '>Ours<'))
  })

  it('keeps what came into it while a change was made ready', async () => {
    const wait = () => new Promise((done) => setTimeout(done, 5))
    const slow = (title, work) => board.change(title, 'you', async (draft) => (await wait(), work(draft)))
    const made = slow('Say hi', say('Hi'))
    await board.change('Lead', 'you', (draft) => draft.edit('frames/home.html', [{ start: HOME.indexOf('Hello'), end: HOME.indexOf('Hello') + 5, text: 'Good day' }]))
    await made
    expect(project.text('shop/frames/home.html')).toBe(HOME.replace('Home', 'Hi').replace('Hello', 'Good day'))
    // Its elements are the ones they were.
    expect(title()).toBe('Hi')
    const late = slow('Say ho', say('Ho'))
    await board.change('Say hey', 'you', say('Hey'))
    await expect(late).rejects.toThrow('frames/home.html was changed at the same place meanwhile: what is there now stays')
    expect(title()).toBe('Hey')
  })

  it('leaves theirs when it is the same place, and says so', async () => {
    project.put('shop/frames/home.html', HOME.replace('<h1>Home</h1>', '<h2>Our home</h2>'))
    await expect(board.change('Rename', 'person', say('Welcome'))).rejects.toThrow('Somebody else')
    expect(project.text('shop/frames/home.html')).toContain('<h2>Our home</h2>')
    expect(board.text('frames/home.html')).toContain('<h2>Our home</h2>')
  })

  it('takes changes made while others are still being written', async () => {
    const all = ['One', 'Two', 'Three'].map((words) => {
      const draft = board.draft()
      say(words)(draft)
      const { saved } = board.commit(draft, { title: words, by: 'person' })
      expect(title()).toBe(words)
      return saved
    })
    await Promise.all([...all, board.follow()])
    expect(project.text('shop/frames/home.html')).toBe(HOME.replace('>Home<', '>Three<'))
    expect(board.steps.list.map((s) => s.title)).toEqual(['One', 'Two', 'Three'])
  })
})

describe('a change that the files do not get', () => {
  const FULL = Object.assign(new Error('it could not be written: the disk is full'), { kind: 'unavailable' })
  const cart = (draft) => {
    draft.write('frames/cart.html', HOME.replace('Home', 'Cart'))
    draft.addFrame({ id: 'cart', title: 'Cart', file: 'frames/cart.html', x: 0, y: 900, width: 1280, height: 800 })
  }
  const move = (draft) => draft.set('home', { x: 40 })
  const ids = () => board.frames.map(({ id }) => id)
  let write
  // refuse has the disk refuse the files whose path fits.
  const refuse = (which) => {
    ;({ write } = project.bridge.files)
    project.bridge.files.write = async (what) => {
      if (which.test(what.path)) throw FULL
      return write(what)
    }
  }
  const room = () => (project.bridge.files.write = write)

  it('is taken back: the board says what its files say, and the same change can be made again', async () => {
    refuse(/./)
    await expect(board.change('Say it', 'Claude', say('Bags'))).rejects.toThrow('the disk is full')
    expect([title(), board.steps.list]).toEqual(['Home', []])
    await expect(board.change('New frame', 'Claude', cart)).rejects.toThrow('the disk is full')
    expect([ids(), board.text('frames/cart.html')]).toEqual([['home', 'phone'], null])
    room()
    await board.change('Move it', 'You', move)
    expect(project.text('shop/board.json')).not.toContain('cart')
    await board.change('Say it', 'Claude', say('Bags'))
    expect(project.text('shop/frames/home.html')).toContain('<h1>Bags</h1>')
    await board.change('New frame', 'Claude', cart)
    expect(ids()).toEqual(['home', 'phone', 'cart'])
    expect(board.steps.list.map((step) => step.title)).toEqual(['Move it', 'Say it', 'New frame'])
  })

  it('keeps what did get there, as a step that can be taken back', async () => {
    refuse(/board\.json/)
    await expect(board.change('New frame', 'You', cart)).rejects.toThrow('the disk is full')
    room()
    expect([ids(), project.text('shop/frames/cart.html')]).toEqual([['home', 'phone'], HOME.replace('Home', 'Cart')])
    await board.undo()
    expect(project.text('shop/frames/cart.html')).toBeNull()
  })

  it('takes along only what was made at the same place on top of it', async () => {
    refuse(/./)
    const all = [['Say it', say('Bags')], ['Say more', say('Bags and more')], ['Move it', move]].map(([name, work]) => {
      const draft = board.draft()
      work(draft)
      return board.commit(draft, { title: name, by: 'You' }).saved
    })
    const first = all[0].catch((error) => {
      room()
      throw error
    })
    expect((await Promise.allSettled([first, ...all.slice(1)])).map(({ status, reason }) => reason?.message ?? status)).toEqual([FULL.message, FULL.message, 'fulfilled'])
    expect([title(), board.frames[0].x]).toEqual(['Home', 40])
    expect(project.text('shop/frames/home.html')).toBe(HOME)
  })

  it('stays undone, or done, as it was', async () => {
    await board.change('Say it', 'You', say('Bags'))
    refuse(/./)
    await expect(board.undo()).rejects.toThrow('the disk is full')
    expect([title(), board.undoes?.title]).toEqual(['Bags', 'Say it'])
    room()
    await board.undo()
    expect([title(), project.text('shop/frames/home.html')]).toEqual(['Home', HOME])
  })

  it('brings a picture back that was to leave with it', async () => {
    refuse(/./)
    const leaves = (draft) => {
      say('No logo')(draft)
      draft.gone.push('assets/logo.png')
    }
    await expect(board.change('Take the logo away', 'You', leaves)).rejects.toThrow('the disk is full')
    expect([board.assets.map(({ path }) => path), board.steps.list]).toEqual([['assets/logo.png'], []])
    expect(project.paths()).toContain('shop/assets/logo.png')
  })
})

describe('a hand on the board', () => {
  const lead = HOME.replace('Hello', 'Hello there')
  const both = lead.replace('>Home<', '>Welcome<')
  const pause = (ms = 120) => new Promise((done) => setTimeout(done, ms))

  it('finishes first: what it moves began with the board as it was', async () => {
    const draft = board.draft()
    say('Welcome')(draft)
    board.show(draft)
    project.put('shop/frames/home.html', lead)
    const followed = board.follow()
    await pause()
    expect(board.texts.get('frames/home.html')).toBe(HOME)
    const { saved } = board.commit(draft, { title: 'Rename', by: 'person' })
    expect(await followed).toEqual(new Set(['frames/home.html']))
    await saved
    expect([board.text('frames/home.html'), project.text('shop/frames/home.html')]).toEqual([both, both])
  })

  it('finishes first when the change before it is still being written as well', async () => {
    const draft = board.draft()
    say('Welcome')(draft)
    const { saved } = board.commit(draft, { title: 'Rename', by: 'person' })
    project.put('shop/frames/home.html', lead)
    board.hand = true
    const { turns } = board
    await pause()
    expect([board.turns, title()]).toEqual([turns, 'Welcome'])
    board.hand = false
    await saved
    expect([board.text('frames/home.html'), project.text('shop/frames/home.html')]).toEqual([both, both])
  })

  it('does not keep its own change waiting when nobody else wrote', async () => {
    const draft = board.draft()
    say('Welcome')(draft)
    const { saved } = board.commit(draft, { title: 'Rename', by: 'person' })
    board.hand = true
    await saved
    expect(project.text('shop/frames/home.html')).toBe(HOME.replace('>Home<', '>Welcome<'))
  })
})

describe('steps', () => {
  it('go back and forth, and outlive the page', async () => {
    for (let i = 1; i <= 50; i++) await board.change(`Say ${i}`, i % 2 ? 'person' : 'claude', say(`Home ${i}`))
    const again = await Board.open(project.bridge, 'shop')
    expect(again.steps.at).toBe(50)
    for (let i = 50; i >= 1; i--) expect((await again.undo()).title).toBe(`Say ${i}`)
    expect(await again.undo()).toBeNull()
    expect(project.text('shop/frames/home.html')).toBe(HOME)
    for (let i = 0; i < 50; i++) await again.redo()
    expect(project.text('shop/frames/home.html')).toBe(HOME.replace('>Home<', '>Home 50<'))
    expect(await again.redo()).toBeNull()
    // The size of what is kept is that of the changes, not of the files.
    expect(JSON.stringify(again.steps).length).toBeLessThan(50 * 400)
  })

  it('are one for a thing changed again and again', async () => {
    for (const x of [1410, 1420, 1430]) await board.change('Move', 'person', (d) => d.set('phone', { x }), { join: 'move phone' })
    expect(board.steps.list).toHaveLength(1)
    await board.undo()
    expect(project.text('shop/board.json')).toBe(BOARD)
    // Back where it started, there is nothing to take back.
    await board.change('Move', 'person', (d) => d.set('phone', { x: 1410 }), { join: 'move phone' })
    await board.change('Move', 'person', (d) => d.set('phone', { x: 1400 }), { join: 'move phone' })
    expect(board.undoes).toBeNull()
  })

  it('forget what was undone once something else is done', async () => {
    await board.change('One', 'person', say('One'))
    await board.change('Two', 'person', say('Two'))
    await board.undo()
    await board.change('Three', 'person', say('Three'))
    expect(board.steps.list.map((s) => s.title)).toEqual(['One', 'Three'])
    expect(board.redoes).toBeNull()
  })

  it('are all there when another page has them read again while one is being kept', async () => {
    const { store } = project.bridge
    const { get, set } = store
    let again
    // What was asked for just before the step is kept is answered after that, and does not know of it.
    store.set = async (what) => {
      Object.assign(store, { set, get: async (place) => [await get(place), await kept][0] })
      again = board.loadSteps()
      store.get = get
      return set(what)
    }
    const kept = board.change('One', 'person', say('One'))
    await kept
    await again
    expect(board.undoes?.title).toBe('One')
  })

  it('keep their order when another page does something while one is taken back or done again', async () => {
    const other = await Board.open(project.bridge, 'shop')
    const moved = (page, title, id, x) => page.change(title, 'you', (draft) => draft.set(id, { x }))
    const list = async () => {
      await board.loadSteps()
      return [board.steps.list.map((step) => step.title).join(), board.steps.at]
    }
    await moved(board, 'One', 'home', 10)
    await moved(board, 'Two', 'phone', 1500)
    // Another page adds one while this one's undo writes the file: what was undone cannot be done again on top of it.
    const { write } = project.bridge.files
    const during = (work) => (project.bridge.files.write = async (what) => {
      project.bridge.files.write = write
      const done = await write(what)
      await work()
      return done
    })
    during(() => other.change('Three', 'Claude', say('Hi')))
    await board.undo()
    expect(await list()).toEqual(['One,Three', 2])
    await board.undo()
    await board.undo()
    expect(await list()).toEqual(['One,Three', 0])
    expect([project.text('shop/board.json'), project.text('shop/frames/home.html')]).toEqual([BOARD, HOME])
    // And while a redo does: that step is done, so it is on the list.
    await other.follow()
    during(() => other.change('Four', 'Claude', say('Ho')))
    await board.redo()
    expect(await list()).toEqual(['Four,One', 2])
    // One that goes on with a step before the last stays where that one is.
    await board.keep({ ...board.steps.list[0], title: 'Four, longer' })
    expect(await list()).toEqual(['Four, longer,One', 2])
  })

  it('leave when they cannot be taken back, and let those before them', async () => {
    await board.change('Move', 'person', (d) => d.set('phone', { x: 1500 }))
    await board.change('Rename', 'person', say('Welcome'))
    project.put('shop/frames/home.html', '<p>Another page altogether</p>')
    await board.follow()
    await expect(board.undo()).rejects.toThrow('"Rename" cannot be undone')
    expect((await board.undo()).title).toBe('Move')
  })

  it('take no page away, and bring none back, that somebody else wrote since', async () => {
    const page = 'shop/frames/terms.html'
    await board.change('Add a page', 'person', (d) => d.write('frames/terms.html', '<p>All</p>'))
    project.put(page, '<p>All that a lawyer wrote</p>')
    await board.follow()
    await expect(board.undo()).rejects.toThrow('"Add a page" cannot be undone: frames/terms.html was changed since')
    expect(project.text(page)).toBe('<p>All that a lawyer wrote</p>')
    await board.change('Delete a page', 'person', (d) => d.write('frames/terms.html', null))
    project.put(page, '<p>Another</p>')
    await board.follow()
    await expect(board.undo()).rejects.toThrow('was changed since')
    expect(project.text(page)).toBe('<p>Another</p>')
  })

  it('bring a picture back with the page it was put on', async () => {
    await project.bridge.files.put({ path: 'shop/assets/cat.png', data: new Uint8Array(9) })
    await board.change('Paste a picture', 'person', (d) => {
      d.assets.push('assets/cat.png')
      d.edit('frames/home.html', setInner(d.text('frames/home.html'), h1(d), '<img src="../assets/cat.png" />'))
    })
    await board.undo()
    expect(project.has('shop/assets/cat.png')).toBe(false)
    await board.redo()
    expect(project.has('shop/assets/cat.png')).toBe(true)
    await board.undo()
    expect(project.has('shop/assets/cat.png')).toBe(false)
  })
})

describe('notes', () => {
  it('are pinned, answered, replied to and taken away', async () => {
    let id
    await board.change('Pin a note', 'person', (d) => (id = pin(d, { frame: 'home', x: 12.4, y: -3, text: 'Bigger' })))
    expect(notesOf(board)).toMatchObject([{ id, frame: 'home', x: 12, y: 0, text: 'Bigger', by: 'person' }])
    await board.change('Answer', 'claude', (d) => update(d, id, { done: true, answer: 'It is 32 px now' }))
    await board.change('Reply', 'person', (d) => reply(d, id, { by: 'person', text: 'Thanks' }))
    await board.change('Reply', 'person', (d) => reply(d, id, { by: 'claude', text: 'Sure' }))
    expect(notesOf(board)[0]).toMatchObject({ done: true, answer: 'It is 32 px now', replies: [{ text: 'Thanks' }, { text: 'Sure' }] })
    await board.change('Open again', 'person', (d) => update(d, id, { done: undefined }))
    expect(notesOf(board)[0]).not.toHaveProperty('done')
    await board.change('Delete', 'person', (d) => drop(d, id))
    expect(notesOf(board)).toEqual([])
    project.put('shop/comments.json', 'not json')
    await board.follow()
    expect(notesOf(board)).toEqual([])
    await board.change('Pin', 'person', (d) => pin(d, { frame: 'home', x: 0, y: 0, text: 'x' }))
    expect(notesOf(board)).toHaveLength(1)
  })
})

describe('tokens', () => {
  const token = (name) => tokensOf(board).list.find((t) => t.name === name)
  it('are read with their kind and their value in the dark', () => {
    expect(tokensOf(board)).toMatchObject({ path: 'tokens.css', dark: 'media' })
    expect(tokensOf(board).list.map((t) => [t.name, t.kind, t.dark])).toEqual([
      ['--accent', 'color', '#88aaff'],
      ['--accent-text', 'color', null],
      ['--space-2', 'space', null],
      ['--gap', 'space', null],
      ['--text-lg', 'size', null],
    ])
    expect(token('--gap').shows).toBe('8px')
    expect(resolve(tokensOf(board), 'calc(var(--gap) + var(--none, 2px))')).toBe('calc(8px + 2px)')
    expect(resolve(tokensOf(board), 'var(--accent)', 'dark')).toBe('#88aaff')
  })

  it('are set, added, renamed and dropped', async () => {
    await board.change('Set', 'person', (d) => setToken(d, 'tokens.css', '--accent', 'red'))
    expect(project.text('shop/tokens.css')).toBe(TOKENS.replace('#2f5fd0', 'red'))
    await board.change('Set', 'person', (d) => setToken(d, 'tokens.css', '--accent-text', 'black', 'dark'))
    expect(token('--accent-text')).toMatchObject({ value: 'white', dark: 'black' })
    await board.change('Add', 'person', (d) => setToken(d, 'tokens.css', '--radius', '4px'))
    expect(token('--radius')).toMatchObject({ value: '4px', kind: 'radius' })
    expect(usesOf(board).get('--accent')).toBe(1)
    await board.change('Rename', 'person', (d) => renameToken(d, 'tokens.css', '--accent', '--brand'))
    expect(project.text('shop/frames/home.html')).toBe(HOME.replace('--accent', '--brand'))
    expect(token('--accent-text').value).toBe('white')
    expect(token('--brand')).toMatchObject({ value: 'red', dark: '#88aaff' })
    await board.change('Drop', 'person', (d) => dropToken(d, 'tokens.css', '--brand'))
    expect(token('--brand')).toBeUndefined()
    await expect(board.change('Bad', 'person', (d) => setToken(d, 'tokens.css', 'x;y', '1'))).rejects.toThrow('not a token')
  })
  it('are not made of themselves, not by a way around either', async () => {
    const set = (name, value, mode) => board.change('Set', 'person', (d) => setToken(d, 'tokens.css', name, value, mode))
    await expect(set('--accent', 'var(--accent)')).rejects.toThrow('--accent cannot be made of itself')
    await set('--one', 'var(--accent)')
    await set('--two', 'color-mix(in srgb, var(--one) 50%, white)', 'dark')
    await expect(set('--accent', 'var( --two, red)')).rejects.toThrow('--accent cannot be made of --two, which is made of it')
    await set('--accent', 'var(--elsewhere)')
  })

  it('get a dark of their own where the file has none', async () => {
    project.put('shop/tokens.css', ':root {\n  --ink: #111;\n}\n')
    await board.follow()
    expect(tokensOf(board).dark).toBeNull()
    await board.change('Dark', 'person', (d) => setToken(d, 'tokens.css', '--ink', '#eee', 'dark'))
    expect(tokensOf(board)).toMatchObject({ dark: 'media', list: [{ name: '--ink', value: '#111', dark: '#eee' }] })
  })
})

it('names a file for what a person says', () => {
  expect(slug('  Città & Co: "Home" ')).toBe('citta-co-home')
  expect(slug('???')).toBe('')
  expect(slug('Große Øre')).toBe('grosse-ore')
})
