// The SVG studio's steps: every change of a project's drawings, taken back by whoever made it, with others writing in
// the same files meanwhile.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Doc } from '../../../internal/extensions/builtin/svg/doc/doc.js'
import * as edit from '../../../internal/extensions/builtin/svg/doc/edit.js'
import { Steps, touches } from '../../../internal/extensions/kit/steps.js'
import { fakeBridge } from './fake-bridge.js'

const A = '<svg viewBox="0 0 24 24">\n  <rect id="a" width="4" height="4"/>\n  <circle id="b" r="3"/>\n</svg>\n'
const start = async (files = { 'icons/a.svg': A, 'icons/b.svg': '<svg/>' }) => {
  const lab = fakeBridge(files)
  return { ...lab, steps: await Steps.open(lab.bridge) }
}
const key = (doc, id) => doc.drawing.byId(id).key
const nudge = (doc, id, dx, how = {}) => doc.change('Move', 'you', (draft) => edit.move(draft, [key(doc, id)], dx, 0), how)

describe('steps', () => {
  it('take back and do again what was written, made, taken away and renamed', async () => {
    const { steps, text, paths } = await start()
    const step = await steps.run({ title: 'Many at once', by: 'you' }, async (work) => {
      await work.write('icons/a.svg', A.replace('4', '5'))
      await work.create('icons/c.svg', '<svg id="c"/>')
      await work.remove('icons/b.svg')
      await work.move('icons/a.svg', 'icons/z.svg')
    })
    expect(step.files.map((file) => Object.keys(file).join())).toEqual(['path,hunks', 'path,made,trash', 'path,made,trash', 'path,from'])
    expect(paths()).toEqual(['icons/c.svg', 'icons/z.svg'])
    await steps.undo()
    expect(paths()).toEqual(['icons/a.svg', 'icons/b.svg'])
    expect(text('icons/a.svg')).toBe(A)
    expect(steps.undoes()).toBeNull()
    await steps.redo()
    expect(paths()).toEqual(['icons/c.svg', 'icons/z.svg'])
    expect(text('icons/z.svg')).toBe(A.replace('4', '5'))
    expect(text('icons/c.svg')).toBe('<svg id="c"/>')
  })

  it('are one list for every page of the extension', async () => {
    const { bridge, steps, text } = await start()
    const other = await Steps.open(bridge)
    await steps.run({ title: 'Mine', by: 'you' }, (work) => work.write('icons/a.svg', A.replace('4', '5')))
    await other.run({ title: 'Theirs', by: 'Claude' }, (work) => work.write('icons/b.svg', '<svg id="x"/>'))
    await steps.load()
    expect(steps.list.map((step) => step.title)).toEqual(['Mine', 'Theirs'])
    // Each takes back its own, whatever came after it.
    await steps.undo((step) => step.by === 'you')
    expect([text('icons/a.svg'), text('icons/b.svg')]).toEqual([A, '<svg id="x"/>'])
    await other.load()
    expect(other.redoes((step) => step.by === 'Claude')).toBeNull()
    expect(other.undoes(touches('icons/b.svg')).title).toBe('Theirs')
  })

  it('keep as many as the store takes at once, and the newest whatever it is', async () => {
    const { bridge, steps, text } = await start()
    const { update } = bridge.store
    const sizes = []
    bridge.store.update = (place, work) => update(place, (value) => ((value) => (sizes.push(JSON.stringify(value).length), value))(work(value)))
    const long = (letter, many) => `<svg id="${letter.repeat(many)}"/>`
    for (const [letter, many] of [['a', 250_000], ['b', 250_000], ['c', 250_000]]) await steps.run({ title: letter, by: 'you' }, (work) => work.write('icons/b.svg', long(letter, many)))
    await steps.load()
    expect(steps.list.map((step) => step.title)).toEqual(['c'])
    await steps.run({ title: 'small', by: 'you' }, (work) => work.write('icons/a.svg', A.replace('4', '5')))
    // One that is larger than the store takes is done like any other, and says why it stays when it is to be taken back.
    await steps.run({ title: 'huge', by: 'you' }, (work) => work.write('icons/b.svg', long('d', 800_000)))
    expect(text('icons/b.svg')).toBe(long('d', 800_000))
    await steps.load()
    expect(steps.list.map((step) => step.title)).toEqual(['c', 'small', 'huge'])
    expect(Math.max(...sizes)).toBeLessThan(1_000_000)
    await expect(steps.undo()).rejects.toThrow('“huge” cannot be undone: it changed more of icons/b.svg than the app keeps of a step')
    await steps.undo()
    expect(text('icons/a.svg')).toBe(A)
  }) // prettier-ignore

  it('are all on the list when another page has it read again while one is being kept', async () => {
    const { bridge, steps } = await start()
    const { get, set } = bridge.store
    let again
    // What was asked for just before the step is kept is answered after that, and does not know of it.
    bridge.store.set = async (what) => {
      Object.assign(bridge.store, { set, get: async (place) => [await get(place), await kept][0] })
      again = steps.load()
      bridge.store.get = get
      return set(what)
    }
    const kept = steps.run({ title: 'Mine', by: 'you' }, (work) => work.write('icons/a.svg', A.replace('4', '5')))
    await kept
    await again
    expect(steps.undoes()?.title).toBe('Mine')
  })

  it('are those that read, whatever else the store has among them', async () => {
    const { bridge, steps, text } = await start()
    await steps.run({ title: 'Mine', by: 'you' }, (work) => work.write('icons/a.svg', A.replace('4', '5')))
    await bridge.store.update({ key: 'steps', scope: 'project' }, ({ list }) => ({ list: [null, 5, {}, ...list] }))
    await steps.load()
    expect(steps.undoes().title).toBe('Mine')
    await steps.undo()
    expect(text('icons/a.svg')).toBe(A)
  })

  it('are all kept when two pages write them at the same moment', async () => {
    const { bridge, steps, paths } = await start({})
    const other = await Steps.open(bridge)
    const names = ['a', 'b', 'c', 'd']
    const many = (page, by) => Promise.all(names.map((name) => page.run({ title: `${by} ${name}`, by }, (work) => work.create(`${by}/${name}.svg`, '<svg/>'))))
    await Promise.all([many(steps, 'you'), many(other, 'Claude')])
    const titles = async () => {
      await steps.load()
      return steps.list.map((step) => `${step.title}${step.undone ? ' undone' : ''}`).sort()
    }
    expect(await titles()).toEqual(['Claude a', 'Claude b', 'Claude c', 'Claude d', 'you a', 'you b', 'you c', 'you d'])
    // So are the marks of those that both take back at once, and each takes back its own.
    const own = (by) => (step) => step.by === by
    await Promise.all([steps.undo(own('you')), other.undo(own('Claude'))])
    await Promise.all([steps.undo(own('you')), other.run({ title: 'Claude e', by: 'Claude' }, (work) => work.create('Claude/e.svg', '<svg/>'))])
    expect(await titles()).toEqual(['Claude a', 'Claude b', 'Claude c', 'Claude d undone', 'Claude e', 'you a', 'you b', 'you c undone', 'you d undone'])
    expect(paths()).toEqual(['Claude/a.svg', 'Claude/b.svg', 'Claude/c.svg', 'Claude/e.svg', 'you/a.svg', 'you/b.svg'])
  })

  it('change a text that others write in at the same moment, or since it was read', async () => {
    const { bridge, steps, put, text } = await start()
    const { read } = bridge.files
    // Somebody writes in the file right after it was read, once.
    const after = (line) => (bridge.files.read = async (what) => {
      const said = await read(what)
      bridge.files.read = read
      put('icons/a.svg', said.text.replace('</svg>', `${line}\n</svg>`))
      return said
    })
    after('  <path id="c"/>')
    await steps.run({ title: 'Edit', by: 'you' }, (work) => work.write('icons/a.svg', A.replace('4', '5'), A))
    const [mine, theirs] = [A.replace('4', '5').replace('</svg>', '  <path id="c"/>\n</svg>'), A.replace('</svg>', '  <path id="c"/>\n</svg>')]
    expect(text('icons/a.svg')).toBe(mine)
    after('  <path id="d"/>')
    await steps.undo()
    expect(text('icons/a.svg')).toBe(theirs.replace('</svg>', '  <path id="d"/>\n</svg>'))
    // A text that was made from what is at the same place no more is not written.
    put('icons/a.svg', A.replace('width="4"', 'width="77"'))
    await expect(steps.run({ title: 'Late', by: 'Claude' }, (work) => work.write('icons/a.svg', A.replace('width="4"', 'width="5"'), A))).rejects.toThrow('what they wrote stays')
    expect(text('icons/a.svg')).toContain('width="77"')
    // One that somebody deleted meanwhile does not come back.
    bridge.files.read = async (what) => {
      const said = await read(what)
      bridge.files.read = read
      await bridge.files.remove(what)
      return said
    }
    await expect(steps.run({ title: 'Gone', by: 'Claude' }, (work) => work.write('icons/a.svg', '<svg/>'))).rejects.toThrow('is not there any more')
    expect(text('icons/a.svg')).toBeNull()
  })

  it('know a file by the name it has now', async () => {
    const { steps, text } = await start()
    await steps.run({ title: 'Edit', by: 'you' }, (work) => work.write('icons/a.svg', A.replace('4', '5')))
    await steps.run({ title: 'Rename', by: 'you' }, (work) => work.move('icons/a.svg', 'icons/box.svg'))
    await steps.undo((step) => step.title === 'Edit')
    expect(text('icons/box.svg')).toBe(A)
    await steps.undo()
    await steps.redo((step) => step.title === 'Edit')
    expect(text('icons/a.svg')).toBe(A.replace('4', '5'))
  })

  it('that cannot be kept, as on a full disk, say that the rest is done', async () => {
    const { bridge, steps, text } = await start()
    const { set } = bridge.store
    bridge.store.set = async () => Promise.reject(Object.assign(new Error('the extension’s data cannot be written: the disk is full'), { kind: 'unavailable' }))
    const write = (then = () => {}) => steps.run({ title: 'Write', by: 'you' }, async (work) => (await work.write('icons/b.svg', '<svg id="b"/>'), then()))
    await expect(write()).rejects.toMatchObject({ kind: 'unavailable', message: 'This is done, but undo will not know of it: the extension’s data cannot be written: the disk is full' })
    expect(text('icons/b.svg')).toBe('<svg id="b"/>')
    // Where something went wrong before that, it is what is said.
    const wrong = () => {
      throw new Error('icons/c.svg could not be written')
    }
    await expect(write(wrong)).rejects.toThrow(/^icons\/c.svg could not be written$/)
    bridge.store.set = set
    await steps.run({ title: 'Write', by: 'you' }, (work) => work.write('icons/b.svg', '<svg id="c"/>'))
    expect(steps.list.map(({ title }) => title)).toEqual(['Write'])
  })

  it('that no longer fit go, and say why', async () => {
    const { steps, put } = await start()
    await steps.run({ title: 'Edit', by: 'you' }, (work) => work.write('icons/a.svg', A.replace('4', '5')))
    put('icons/a.svg', A.replace('width="4"', 'width="77"'))
    await expect(steps.undo()).rejects.toThrow('“Edit” cannot be undone: icons/a.svg was changed since at the same place')
    expect(await steps.undo()).toBeNull()
    await expect(steps.run({ title: 'Make', by: 'you' }, (work) => work.create('icons/b.svg', ''))).rejects.toThrow('is there already')
  })

  it('that failed half way keep what they did', async () => {
    const { steps, paths } = await start()
    await expect(
      steps.run({ title: 'Two', by: 'you' }, async (work) => {
        await work.remove('icons/a.svg')
        await work.remove('icons/none.svg')
      }),
    ).rejects.toThrow('there is no')
    expect(paths()).toEqual(['icons/b.svg'])
    await steps.undo()
    expect(paths()).toEqual(['icons/a.svg', 'icons/b.svg'])
  })
})

describe('an open drawing', () => {
  it('says a change at once and writes it', async () => {
    const { steps, text } = await start()
    const doc = await Doc.open(steps, 'icons/a.svg')
    const b = key(doc, 'b')
    const done = nudge(doc, 'b', 3)
    await done
    expect(text('icons/a.svg')).toBe(A.replace('<circle id="b" r="3"/>', '<circle id="b" r="3" cx="3"/>'))
    expect(doc.undoes.title).toBe('Move')
    await doc.undo()
    expect(doc.text).toBe(A)
    expect(key(doc, 'b')).toBe(b)
    await doc.redo()
    expect(doc.text).toContain('cx="3"')
    await expect(Doc.open(steps, 'icons/none.svg')).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('has quick changes of one thing as one step', async () => {
    const { steps, text } = await start()
    const doc = await Doc.open(steps, 'icons/a.svg')
    const all = [1, 1, 1].map((by) => {
      const draft = doc.draft()
      edit.move(draft, [key(doc, 'b')], by, 0)
      return doc.commit(draft, { title: 'Move', by: 'you', join: 'nudge b' })
    })
    await Promise.all(all)
    expect(text('icons/a.svg')).toContain('cx="3"')
    expect(steps.list.length).toBe(1)
    await nudge(doc, 'a', 1, { join: 'nudge a' })
    expect(steps.list.length).toBe(2)
    await doc.undo()
    await doc.undo()
    expect(text('icons/a.svg')).toBe(A)
  })

  it('writes a change too that comes while the one before it is being written', async () => {
    const { bridge, steps, text } = await start()
    const doc = await Doc.open(steps, 'icons/a.svg')
    const { write } = bridge.files
    let late = null
    bridge.files.write = async (what) => {
      if (what.path === 'icons/a.svg') late ??= nudge(doc, 'b', 2)
      return write(what)
    }
    await nudge(doc, 'a', 1)
    await late
    expect(text('icons/a.svg')).toBe(doc.text)
    expect(text('icons/a.svg')).toContain(' x="1"')
    expect(text('icons/a.svg')).toContain(' cx="2"')
  })

  it('has what two pages change in it at the same moment', async () => {
    const { bridge, steps, text } = await start()
    const mine = await Doc.open(steps, 'icons/a.svg')
    const theirs = await Doc.open(await Steps.open(bridge), 'icons/a.svg')
    await Promise.all([nudge(mine, 'a', 1), nudge(theirs, 'b', 2)])
    await Promise.all([mine.follow(), theirs.follow()])
    expect(text('icons/a.svg')).toContain('<rect id="a" width="4" height="4" x="1"/>')
    expect(text('icons/a.svg')).toContain('<circle id="b" r="3" cx="2"/>')
    expect([mine.text, theirs.text]).toEqual([text('icons/a.svg'), text('icons/a.svg')])
    await mine.undo()
    await theirs.undo()
    expect(text('icons/a.svg')).toBe(A)
  })

  it('can have all of it taken back and done again, whichever page asks', async () => {
    const { bridge, steps, text } = await start()
    const mine = await Doc.open(steps, 'icons/a.svg')
    const theirs = await Doc.open(await Steps.open(bridge), 'icons/a.svg')
    const add = (doc, id) => doc.change(`Add ${id}`, 'you', (draft) => draft.do((change, { root }) => change.insert(root, root.kids.length, `<path id="${id}"/>`)))
    // Both add at the end, where each has not seen yet what the other did.
    for (const n of [1, 2, 3]) await Promise.all([add(mine, `m${n}`), add(theirs, `t${n}`), nudge(mine, 'b', n)])
    const all = text('icons/a.svg')
    for (const id of ['m1', 'm2', 'm3', 't1', 't2', 't3']) expect(all.split(`"${id}"`), id).toHaveLength(2)
    for (let n = 0; n < 9; n++) expect(await theirs.undo()).not.toBeNull()
    expect(await theirs.undo()).toBeNull()
    expect(text('icons/a.svg')).toBe(A)
    for (let n = 0; n < 9; n++) expect(await mine.redo()).not.toBeNull()
    expect(text('icons/a.svg')).toBe(all)
  })

  it('has a step that goes on hold only what was done here, whatever others wrote in between', async () => {
    const { steps, put, text } = await start()
    const doc = await Doc.open(steps, 'icons/a.svg')
    await nudge(doc, 'b', 1, { join: 'arrows' })
    put('icons/a.svg', text('icons/a.svg').replace('<rect id="a"', '<rect id="a" fill="red"'))
    await doc.follow()
    await nudge(doc, 'b', 1, { join: 'arrows' })
    expect(steps.list).toHaveLength(1)
    await doc.undo()
    expect(text('icons/a.svg')).toBe(A.replace('<rect id="a"', '<rect id="a" fill="red"'))
    // Nothing goes on with a step whose place somebody else changed since.
    await nudge(doc, 'b', 1, { join: 'arrows' })
    put('icons/a.svg', text('icons/a.svg').replace('cx="1"', 'cx="20"'))
    await doc.follow()
    await nudge(doc, 'b', 1, { join: 'arrows' })
    await doc.undo()
    expect(text('icons/a.svg')).toContain('cx="20"')
  })

  it('loses only the change that is at the same place as theirs, and not those after it', async () => {
    const { steps, put, text } = await start()
    const doc = await Doc.open(steps, 'icons/a.svg')
    const first = nudge(doc, 'b', 1)
    const second = doc.change('Paint', 'you', (draft) => draft.do((change, drawing) => change.set(drawing.byId('a'), 'fill', 'red')))
    put('icons/a.svg', A.replace('r="3"', 'r="3" cx="7"'))
    await expect(first).rejects.toThrow('what they wrote stays')
    expect((await second).title).toBe('Paint')
    expect(text('icons/a.svg')).toBe(A.replace('r="3"', 'r="3" cx="7"').replace('height="4"', 'height="4" fill="red"'))
    expect(doc.text).toBe(text('icons/a.svg'))
    await doc.undo()
    expect(text('icons/a.svg')).toBe(A.replace('r="3"', 'r="3" cx="7"'))
  })

  it('keeps what came into it while a change was made ready', async () => {
    const { steps, text } = await start()
    const doc = await Doc.open(steps, 'icons/a.svg')
    const later = (work) => doc.change('Slow', 'you', (draft) => new Promise((done) => setTimeout(() => done(work(draft)), 5)))
    const made = later((draft) => draft.do((change, drawing) => change.insert(drawing.root, 1, '<path id="c"/>')))
    await nudge(doc, 'b', 2)
    await made
    expect(text('icons/a.svg')).toContain(' cx="2"')
    expect(text('icons/a.svg')).toContain('<path id="c"/>')
    expect(doc.text).toBe(text('icons/a.svg'))
    const late = later((draft) => draft.do((change, drawing) => change.set(drawing.byId('b'), 'cx', '50')))
    await nudge(doc, 'b', 1)
    await expect(late).rejects.toThrow('what they wrote stays')
    expect(text('icons/a.svg')).toContain(' cx="3"')
  })

  it('takes in what somebody else writes, and keeps its own', async () => {
    const { steps, put, text } = await start()
    const doc = await Doc.open(steps, 'icons/a.svg')
    put('icons/a.svg', A.replace('<rect id="a"', '<rect id="a" fill="red"'))
    await nudge(doc, 'b', 3)
    expect(text('icons/a.svg')).toContain('<rect id="a" fill="red"')
    expect(text('icons/a.svg')).toContain('cx="3"')
    await doc.undo()
    expect(text('icons/a.svg')).toBe(A.replace('<rect id="a"', '<rect id="a" fill="red"'))
    // At the same place theirs stays.
    put('icons/a.svg', text('icons/a.svg').replace('r="3"', 'r="9"'))
    await expect(doc.change('Size', 'you', (draft) => draft.do((change, drawing) => change.set(drawing.byId('b'), 'r', '5')))).rejects.toThrow('what they wrote stays')
    expect(doc.text).toContain('r="9"')
  })

  it('lets a hand finish first: what it moves began with the drawing as it was', async () => {
    const { steps, put, text } = await start()
    const doc = await Doc.open(steps, 'icons/a.svg')
    const red = A.replace('<rect id="a"', '<rect id="a" fill="red"')
    const pause = () => new Promise((done) => setTimeout(done, 120))
    const draft = doc.draft()
    edit.move(draft, [key(doc, 'b')], 3, 0)
    doc.show(draft.drawing)
    put('icons/a.svg', red)
    const followed = doc.follow()
    await pause()
    expect(doc.text).toBe(A)
    const saved = doc.commit(draft, { title: 'Move', by: 'you' })
    doc.hand = true // the next one is on its way
    await pause()
    expect(doc.text).not.toContain('red')
    doc.hand = false
    await Promise.all([followed, saved])
    expect(doc.text).toBe(red.replace('r="3"/>', 'r="3" cx="3"/>'))
    expect(text('icons/a.svg')).toBe(doc.text)
  })

  describe('while the disk is full', () => {
    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())
    // full has the disk be full until it is let go.
    function full(bridge) {
      const { write } = bridge.files
      bridge.files.write = async ({ path }) => Promise.reject(Object.assign(new Error(`${path} could not be written: the disk is full`), { kind: 'unavailable' }))
      return () => (bridge.files.write = write)
    }

    it('keeps what was drawn, says so once, and writes it as one step when it can', async () => {
      const { bridge, steps, text } = await start()
      const tell = vi.fn()
      const doc = await Doc.open(steps, 'icons/a.svg', tell)
      const room = full(bridge)
      for (const [id, dx] of [['b', 3], ['a', 2]]) await expect(nudge(doc, id, dx)).rejects.toThrow('the disk is full')
      await vi.advanceTimersByTimeAsync(11_000)
      expect(tell.mock.calls).toEqual([[]])
      expect([steps.owing, doc.owed.why.message, text('icons/a.svg'), steps.list]).toEqual([[doc], 'icons/a.svg could not be written: the disk is full', A, []])
      expect(await Doc.open(steps, 'icons/a.svg', tell)).toBe(doc)
      room()
      await vi.advanceTimersByTimeAsync(5000)
      expect(text('icons/a.svg')).toBe(A.replace('height="4"/>', 'height="4" x="2"/>').replace('r="3"/>', 'r="3" cx="3"/>'))
      expect([steps.owing, doc.owed.why, tell.mock.calls, steps.list.length]).toEqual([[], null, [[], []], 1])
      await doc.undo()
      expect([doc.text, text('icons/a.svg')]).toEqual([A, A])
    })

    it('takes back what the file did not get, and then what it has', async () => {
      const { bridge, steps, text } = await start()
      const doc = await Doc.open(steps, 'icons/a.svg', () => {})
      const b = key(doc, 'b')
      await nudge(doc, 'b', 1)
      const room = full(bridge)
      await expect(nudge(doc, 'b', 2)).rejects.toThrow('the disk is full')
      nudge(doc, 'a', 2).catch(() => {})
      expect([await doc.undo(), doc.redoes, await doc.redo()]).toEqual([{ title: 'Move', files: [{ path: 'icons/a.svg', hunks: [] }] }, null, null])
      expect([doc.text.includes('cx="3"'), doc.text.includes(' x=')]).toEqual([true, false])
      await doc.undo()
      expect([doc.text, steps.owing]).toEqual([text('icons/a.svg'), []])
      room()
      await doc.undo()
      expect([text('icons/a.svg'), key(doc, 'b')]).toEqual([A, b])
    })

    it('says so when what it kept is lost to somebody else, and tries nothing again for an AI', async () => {
      const { bridge, steps, text, put } = await start()
      const tell = vi.fn()
      const doc = await Doc.open(steps, 'icons/a.svg', tell)
      const room = full(bridge)
      const size = (one, r) => one.change('Size', 'you', (draft) => draft.do((change, drawing) => change.set(drawing.byId('b'), 'r', r)))
      await expect(size(doc, '5')).rejects.toThrow('the disk is full')
      room()
      put('icons/a.svg', A.replace('r="3"', 'r="9"'))
      await vi.advanceTimersByTimeAsync(5000)
      expect(tell.mock.calls).toEqual([[], [], [expect.objectContaining({ message: expect.stringContaining('what they wrote stays') })]])
      expect(doc.text).toBe(text('icons/a.svg'))
      const theirs = await Doc.open(steps, 'icons/a.svg')
      full(bridge)
      await expect(size(theirs, '7')).rejects.toThrow('the disk is full')
      room()
      await vi.advanceTimersByTimeAsync(20_000)
      expect([text('icons/a.svg').includes('r="9"'), steps.owing]).toEqual([true, []])
    })
  })

  it('is followed from its file', async () => {
    const { steps, put, bridge } = await start()
    const doc = await Doc.open(steps, 'icons/a.svg')
    expect([await doc.follow(), doc.changed]).toEqual([true, false])
    put('icons/a.svg', '<svg id="new"/>')
    expect([await doc.follow(), doc.changed, doc.text]).toEqual([true, true, '<svg id="new"/>'])
    vi.spyOn(bridge.files, 'read').mockRejectedValue(Object.assign(new Error('gone'), { kind: 'unavailable' }))
    expect(await doc.follow()).toBe(false)
  })
})
