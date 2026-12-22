// What a person does with the project's drawings in SVG Studio, and where the page is then: what is made shows, but an
// answer that comes late takes nobody away from where they went since.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { add, keep } from '../../../internal/extensions/builtin/svg/view/files.js'
import { fakeBridge } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

const page = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>\n`
const LINE = page('<path d="M2 12h20"/>')

let studio
let disk
let toast
let slow // what the disk waits for before it answers

beforeEach(async () => {
  slow = null
  toast = vi.fn(async () => {})
  disk = fakeBridge({ 'icons/a.svg': LINE, 'icons/b.svg': page('<circle cx="12" cy="12" r="4"/>') })
  const { bridge } = disk
  const held = (method) => async (...of) => {
    const wait = slow
    const answer = await method(...of)
    await wait
    return answer
  }
  const { read, write, move } = bridge.files
  studio = studioOn({ ...bridge, files: { ...bridge.files, read: held(read), write: held(write), move: held(move) }, ui: { ...bridge.ui, toast } })
  await studio.start({ id: 'p', name: 'Shop', root: '/' })
})

// late has the disk take its time over work, while the person does something else, for which it is quick.
async function late(work, meanwhile) {
  let answer
  slow = new Promise((done) => (answer = done))
  const done = work()
  for (let i = 0; i < 20; i++) await null // it is on its way
  slow = null
  await meanwhile()
  answer()
  return done
}

describe('what is made', () => {
  it('shows in its folder, marked', async () => {
    studio.go('make')
    await add(studio, [{ name: 'c', text: LINE }], { folder: 'icons' })
    expect(disk.has('icons/c.svg')).toBe(true)
    expect(studio.place).toBe('gallery')
    expect(studio.marked).toEqual(new Set(['icons/c.svg']))
    expect(toast).not.toHaveBeenCalled()
  })

  it('leaves a person where they went before it was there, and says that it is', async () => {
    studio.go('make')
    await late(() => add(studio, [{ name: 'c', text: LINE }], { folder: 'icons', open: true }), () => {
      studio.go('gallery')
      studio.shelf = { kind: 'takes' }
    })
    expect(disk.has('icons/c.svg')).toBe(true)
    expect([studio.place, studio.shelf.kind, studio.doc]).toEqual(['gallery', 'takes', null])
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'c added', description: 'In icons.' }))
  })

  it('is told of a result too, which knows its file from then on', async () => {
    await studio.takes.add({ text: LINE, title: 'pot', engine: 'ai', folder: 'icons' })
    const [take] = studio.takes.list
    studio.showTakes([take.id])
    await late(() => keep(studio, [take]), () => studio.go('make'))
    expect(studio.place).toBe('make')
    expect(studio.takes.get(take.id).kept).toBe('icons/pot.svg')
  })
})

describe('a drawing that is opened', () => {
  it('is on the canvas, unless the person went on before it was read', async () => {
    await studio.open('icons/a.svg')
    expect([studio.place, studio.doc.path]).toEqual(['edit', 'icons/a.svg'])
    studio.go('gallery')
    await late(() => studio.open('icons/b.svg'), () => studio.go('make'))
    expect([studio.place, studio.doc]).toEqual(['make', null])
  })

  it('is the last one pressed: one before it that took long to read does not show first', async () => {
    let second
    await late(() => studio.open('icons/a.svg'), () => void (second = studio.open('icons/b.svg')))
    expect(studio.doc).toBe(null)
    await second
    expect(studio.doc.path).toBe('icons/b.svg')
  })

  it('stays under its new name, or closed when it was left meanwhile', async () => {
    await studio.open('icons/a.svg')
    await studio.renameFile('line')
    expect([studio.place, studio.doc.path]).toEqual(['edit', 'icons/line.svg'])
    await late(() => studio.renameFile('dash'), () => studio.go('gallery'))
    expect(disk.has('icons/dash.svg')).toBe(true)
    expect([studio.place, studio.doc]).toEqual(['gallery', null])
  })
})
