// The kit's steps.js with whole folders, and for an extension whose files lie in two places. What it does with single files
// is in the tests of the SVG studio (svg-steps.test.js).
import { describe, expect, it } from 'vitest'
import { Steps, touches } from '../../../internal/extensions/kit/steps.js'
import { fakeBridge } from './fake-bridge.js'

// Boats are the extension's own folder, and pictures are files of the project wherever they are.
const at = (path) => (path.startsWith('boats/') ? { folder: 'boats', path: path.slice('boats/'.length) } : { folder: '.', path })
const FILES = { 'boats/tug/boat.json': '{ "name": "tug" }\n', 'boats/tug/sail.txt': 'none\n', 'boats/tugboat/boat.json': '{}\n', 'pictures/tug.svg': '<svg/>\n' }
const start = async (files = FILES) => {
  const lab = fakeBridge(files, { rooted: true })
  return { ...lab, steps: await Steps.open(lab.bridge, { at }) }
}

describe('steps over folders', () => {
  it('give a folder another name and take it back, with what was written in it before and after', async () => {
    const { steps, text, paths } = await start()
    await steps.run({ title: 'Paint', by: 'you' }, (work) => work.write('boats/tug/boat.json', '{ "name": "tug", "red": true }\n'))
    await steps.run({ title: 'Rename', by: 'you' }, async (work) => {
      await work.move('boats/tug', 'boats/ferry')
      await work.write('boats/ferry/sail.txt', 'two\n')
    })
    expect(paths()).toEqual(['boats/ferry/boat.json', 'boats/ferry/sail.txt', 'boats/tugboat/boat.json', 'pictures/tug.svg'])
    // The step before knows the folder by its new name, and the boat whose name only begins alike is another one.
    expect(steps.list[0].files[0].path).toBe('boats/ferry/boat.json')
    expect([steps.undoes(touches('boats/ferry')).title, steps.undoes(touches('boats/tugboat'))]).toEqual(['Rename', null])
    await steps.undo()
    await steps.undo()
    expect(paths()).toEqual(Object.keys(FILES).sort())
    expect(Object.fromEntries(paths().map((path) => [path, text(path)]))).toEqual(FILES)
    await steps.redo()
    await steps.redo()
    expect([text('boats/ferry/boat.json'), text('boats/ferry/sail.txt')]).toEqual(['{ "name": "tug", "red": true }\n', 'two\n'])
  })

  it('take a folder away and bring it back whole, and forget what was undone in it', async () => {
    const { steps, paths } = await start()
    await steps.run({ title: 'Paint', by: 'you' }, (work) => work.write('boats/tug/boat.json', '{}\n'))
    await steps.undo()
    await steps.run({ title: 'Sink', by: 'you' }, (work) => work.remove('boats/tug'))
    expect(paths()).toEqual(['boats/tugboat/boat.json', 'pictures/tug.svg'])
    await steps.undo()
    expect(paths()).toEqual(Object.keys(FILES).sort())
    expect(steps.redoes(touches('boats/tug')).title).toBe('Sink') // and no more the paint, which lay beneath it
    expect(steps.list).toHaveLength(1)
  })

  it('tell the name that a file has by now, by itself or with its folder, back and forth', async () => {
    const { steps, bridge, has } = await start()
    const other = await Steps.open(bridge, { at }) // another page of the extension
    const move = (title, from, to) => other.run({ title, by: 'you' }, (work) => work.move(from, to))
    await move('Rename', 'boats/tug', 'boats/ferry')
    await move('Rename again', 'boats/ferry/sail.txt', 'boats/ferry/sheet.txt')
    expect(await steps.nowNamed('boats/tug/sail.txt', has)).toBe('boats/ferry/sheet.txt')
    expect(await steps.nowNamed('boats/tug/boat.json', has)).toBe('boats/ferry/boat.json')
    expect(await steps.nowNamed('pictures/tug.svg', (path) => path === 'elsewhere')).toBeNull()
    await move('Rename the folder again', 'boats/ferry', 'boats/tugboat/ferry')
    expect(await steps.nowNamed('boats/tug/sail.txt', has)).toBe('boats/tugboat/ferry/sheet.txt')
    expect(await steps.nowNamed('boats/ferry/sail.txt', has)).toBe('boats/tugboat/ferry/sheet.txt')
    for (const wanted of ['boats/ferry/sheet.txt', 'boats/ferry/sail.txt', 'boats/tug/sail.txt']) {
      await other.undo()
      expect(await steps.nowNamed('boats/tugboat/ferry/sheet.txt', has)).toBe(wanted)
    }
  })

  it('tell no end of names where a folder went into another that then got its name', async () => {
    const { steps, has } = await start()
    const move = (from, to) => steps.run({ title: 'Move', by: 'you' }, (work) => work.move(from, to))
    await move('boats/tug', 'boats/tugboat/tug')
    await move('boats/tugboat', 'boats/tug')
    expect(await steps.nowNamed('boats/tug/sail.txt', has)).toBe('boats/tug/tug/sail.txt')
  })

  it('look again for a name that is noted only after the file has it', async () => {
    const { steps, bridge, has } = await start()
    const other = await Steps.open(bridge, { at })
    const now = steps.nowNamed('pictures/tug.svg', has)
    const own = steps.nowNamed('pictures/tug.svg', has, { once: true }) // which the page itself did, and noted
    await other.run({ title: 'Rename', by: 'you' }, (work) => work.move('pictures/tug.svg', 'pictures/ferry.svg'))
    expect(await now).toBe('pictures/ferry.svg')
    expect(await own).toBeNull()
  })

  it('are read again by what waits its turn, and by what does not, also while a step is being kept', async () => {
    const { bridge, steps } = await start()
    const other = await Steps.open(bridge, { at })
    const kept = steps.run({ title: 'Paint', by: 'you' }, (work) => work.write('boats/tug/sail.txt', 'red\n'))
    await Promise.all([kept, steps.load(), steps.queue(() => steps.load())])
    await Promise.all([other.queue(() => other.load()), other.load()])
    expect([steps, other].map((page) => page.undoes()?.title)).toEqual(['Paint', 'Paint'])
  })

  it('make and name files under the next name that is free, where a path is a function that gives one', async () => {
    const { steps, bridge, text, paths } = await start()
    const next = (name, ending) => (taken) => [name, `${name}-2`, `${name}-3`].map((one) => `${one}.${ending}`).find((one) => !taken(one))
    const made = []
    await steps.run({ title: 'More', by: 'you' }, async (work) => {
      made.push(await work.create(next('pictures/tug', 'svg'), (path) => `<svg id="${path}"/>\n`))
      made.push(await work.create(next('pictures/tug', 'svg'), new Uint8Array([1])))
      made.push(await work.move('boats/tug/sail.txt', next('boats/tugboat/boat', 'json')))
      // Another program's word is no reason to try another name.
      const { write } = bridge.files
      bridge.files.write = async () => Promise.reject(Object.assign(new Error('the disk is full'), { kind: 'unavailable' }))
      await expect(work.create(next('pictures/sail', 'svg'), '')).rejects.toThrow('the disk is full')
      bridge.files.write = write
      await expect(work.create(() => 'pictures/tug.svg', '')).rejects.toThrow('is there already')
    })
    expect(made).toEqual(['pictures/tug-2.svg', 'pictures/tug-3.svg', 'boats/tugboat/boat-2.json'])
    expect(text('pictures/tug-2.svg')).toBe('<svg id="pictures/tug-2.svg"/>\n')
    await steps.undo()
    expect(paths()).toEqual(Object.keys(FILES).sort())
  })

  it('are one list for files in both places, texts and bytes', async () => {
    const { steps, log, text, paths } = await start()
    await steps.run({ title: 'Both', by: 'you' }, async (work) => {
      await work.write('pictures/tug.svg', '<svg id="tug"/>\n')
      await work.create('boats/tug/tug.png', new Uint8Array([1, 2, 3]))
      await expect(work.create('boats/tug/sail.txt', 'x')).rejects.toThrow('is there already')
    })
    expect(log.filter((line) => /^(write|put)/.test(line))).toEqual(['write pictures/tug.svg', 'put tug/tug.png'])
    await steps.undo()
    expect([text('pictures/tug.svg'), paths()]).toEqual(['<svg/>\n', Object.keys(FILES).sort()])
  })
})
