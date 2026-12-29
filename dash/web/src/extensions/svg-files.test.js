// What a person does with the project's drawings in SVG Studio, and where the page is then: what is made shows, but an
// answer that comes late takes nobody away from where they went since.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bring, pasted, still, textOf } from '../../../internal/extensions/builtin/svg/view/bring.js'
import { add, copyFor, copyText, keep, remove } from '../../../internal/extensions/builtin/svg/view/files.js'
import { removeAll } from '../../../internal/extensions/builtin/svg/doc/acts.js'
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

  it('is a copy of what the open drawing says, right after a change of it', async () => {
    const copied = vi.fn(async () => {})
    studio.bridge.ui.copy = copied
    await studio.library.text(studio.library.entry('icons/a.svg'))
    await studio.open('icons/a.svg')
    const done = studio.edit('Set the line', (draft) => draft.do((change, { root }) => change.set(root.kids[0], 'stroke', '#111111')))
    await copyText(studio, [studio.library.entry('icons/a.svg')])
    expect(copied).toHaveBeenCalledWith({ text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 12h20" stroke="#111111"/></svg>' })
    await done
    await copyFor(studio, studio.library.entry('icons/a.svg'), 'dark')
    expect(studio.doc.path).toBe('icons/a-on-dark.svg')
    expect(studio.doc.text).toMatch(/stroke="#(?!111111)[0-9a-f]+"/)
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

describe('what comes from outside', () => {
  const file = (name, text, { folder = '', type = '' } = {}) => Object.assign(new File([text], name.split('/').at(-1), { type }), folder ? { webkitRelativePath: `${folder}/${name}` } : {})
  // As the app does it: what does not read as a drawing is refused.
  const refuses = () => {
    const { files } = studio.bridge
    const { write } = files
    files.write = async (what) => {
      if (what.text.includes('broken')) throw Object.assign(new Error(`${what.path} does not read as SVG: XML syntax error`), { kind: 'invalid' })
      return write(what)
    }
  }
  const told = () => toast.mock.calls.map(([{ title, description }]) => [title, description])

  it('goes to the folder that shows, and one that does not read keeps no other out', async () => {
    refuses()
    studio.shelf = { kind: 'folder', path: 'icons' }
    await bring(studio, [file('Cup.svg', LINE), file('cut.svg', 'broken'), file('Leaf.svg', LINE), file('notes.txt', 'x')])
    expect([...studio.marked]).toEqual(['icons/cup.svg', 'icons/leaf.svg'])
    expect(told()).toEqual([['cut.svg was left out', 'icons/cut.svg does not read as SVG: XML syntax error.']])
    // One step, named after what came in.
    expect(studio.steps.undoes().title).toBe('Add 2 drawings')
    await studio.back()
    expect(disk.has('icons/cup.svg')).toBe(false)
    await expect(bring(studio, [file('cut.svg', 'broken'), file('cut2.svg', 'broken')])).rejects.toThrow('icons/cut.svg does not read')
    await expect(bring(studio, [file('notes.txt', 'x')])).rejects.toThrow('SVG files go here')
  })

  it('is marked again by an undo of its removal, unless the person has marked something else since', async () => {
    await bring(studio, [file('cup.svg', LINE), file('leaf.svg', LINE)], 'icons')
    await removeAll(studio, ['icons/cup.svg'], 'You')
    await removeAll(studio, ['icons/leaf.svg'], 'You')
    await Promise.all([studio.back(), studio.back()])
    expect([...studio.marked]).toEqual(['icons/cup.svg'])
    await studio.back(false)
    const back = studio.back()
    studio.mark(['icons/leaf.svg'])
    await back
    expect([...studio.marked]).toEqual(['icons/leaf.svg'])
  })

  it('is marked by the name that it has in the end, where a new one or its removal is taken back before it is done', async () => {
    const named = () => studio.act((at) => studio.acts.rename(at, 'icons/a.svg', 'bell', 'You'), (to) => [to])
    await Promise.all([named(), studio.back()])
    expect([...studio.marked]).toEqual(['icons/a.svg'])
    // The page reads which drawings there are after each of the two. Here what it reads after the first comes last.
    const { files } = studio.bridge
    const { list } = files
    let go
    const last = new Promise((done) => (go = done))
    files.list = async (what) => (await last, list(what))
    const did = named()
    await vi.waitFor(() => expect(disk.has('icons/bell.svg')).toBe(true))
    files.list = list
    await studio.back()
    expect([...studio.marked]).toEqual(['icons/a.svg'])
    go()
    await did
    expect([disk.has('icons/a.svg'), [...studio.marked]]).toEqual([true, ['icons/a.svg']])
    // What stood behind it is marked once it is deleted, unless it is back by then.
    const [entry] = studio.entries
    await remove(studio, [entry])
    expect([...studio.marked]).toEqual(['icons/b.svg'])
    await studio.back()
    await Promise.all([remove(studio, [entry]), studio.back()])
    expect([...studio.marked]).toEqual(['icons/a.svg'])
    // An open one goes with no word about it: nobody else took it away.
    toast.mockClear()
    await studio.open('icons/a.svg')
    await Promise.all([remove(studio, [entry]), studio.reload()])
    expect([studio.place, studio.doc, [...studio.marked], told()]).toEqual(['gallery', null, ['icons/b.svg'], []])
  })

  it('keeps the folders of a picked one, without what nobody means', async () => {
    const all = ['up.svg', 'arrows/left.svg', '.git/x.svg', 'node_modules/a/y.svg', '._up.svg', 'shot.png'].map((name) => file(name, LINE, { folder: 'My icons', type: name.endsWith('png') ? 'image/png' : '' }))
    await bring(studio, all, 'icons')
    expect([...studio.marked].sort()).toEqual(['icons/arrows/left.svg', 'icons/up.svg'])
    expect(told()).toEqual([['The picture was left out', 'By themselves, pictures are drawn again as SVG.']])
  })

  it('comes in without what runs in it, and says so', async () => {
    await bring(studio, [file('go.svg', page('<script>go()</script><path onclick="go()" d="M2 12h20"/>'))], 'icons')
    expect(disk.text('icons/go.svg')).toBe(LINE)
    expect(told()).toEqual([['go.svg came in without its script', 'A drawing of a project runs nothing.']])
    await pasted(studio, `Here it is: ${page('<path onload="go()" d="M2 12h20"/>')}`)
    expect(disk.text([...studio.marked][0])).toBe(LINE)
    expect(still(LINE)).toEqual({ text: LINE })
  })

  it('is read in the encoding that it names, and has no names of its own for texts', async () => {
    const latin = `<?xml version="1.0" encoding="iso-8859-1"?>\n<svg xmlns="http://www.w3.org/2000/svg"><title>Th\u00e9</title></svg>\n`
    const read = await textOf(new File([Uint8Array.from(latin, (c) => c.charCodeAt(0))], 'a.svg'))
    expect(read).toBe(latin.replace('iso-8859-1', 'UTF-8'))
    const wide = `\ufeff<?xml version="1.0" encoding="UTF-16"?><svg xmlns="http://www.w3.org/2000/svg"><title>\u8336</title></svg>`
    const bytes = new Uint8Array(wide.length * 2)
    for (let i = 0; i < wide.length; i++) new DataView(bytes.buffer).setUint16(i * 2, wide.charCodeAt(i), true)
    expect(await textOf(new File([bytes], 'a.svg'))).toBe(wide.slice(1).replace('UTF-16', 'UTF-8'))
    expect(await textOf(new File(['<?xml version="1.0" encoding="what"?><svg/>'], 'a.svg'))).toBe('<?xml version="1.0" encoding="what"?><svg/>')
    expect(await textOf(new File(['<!DOCTYPE svg [<!ENTITY s "fill:red">]>\n<svg><path style="&s;"/></svg>'], 'a.svg'))).toBe('<svg><path style="fill:red"/></svg>')
  })
})

describe('the wall', () => {
  it('has what another program wrote as soon as a person comes to it', async () => {
    await studio.open('icons/a.svg')
    disk.put('icons/new.svg', LINE)
    await disk.bridge.files.remove({ folder: '.', path: 'icons/b.svg', gone: true })
    studio.go('gallery')
    await vi.waitFor(() => expect(studio.library.entries.map((entry) => entry.name)).toEqual(['a', 'new']))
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
