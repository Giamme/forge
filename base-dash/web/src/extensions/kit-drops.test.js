// Files that are dropped on a page in WebKit on Linux, which keeps them from it, and what the kit makes of it (kit/drops.js).
// jsdom has no drags and does not say what lies where, so the window here is a stand-in, which hands the events of WebKit to
// who listens.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bringsFiles, mendDrops } from '../../../internal/extensions/kit/drops.js'

class DataTransfer {
  files = []
  items = { add: (file) => this.files.push(file) }
}
class DragEvent extends Event {
  constructor(type, init) {
    super(type, init)
    Object.assign(this, { dataTransfer: init.dataTransfer, clientX: init.clientX, clientY: init.clientY })
  }
}

const LINUX = { vendor: 'Apple Computer, Inc.', platform: 'Linux x86_64' }
const FILE = ['text/uri-list', 'text/html'] // what WebKit on Linux says of one
const picture = new File(['…'], 'cat.png', { type: 'image/png' })

let early, told, lies
const windowOn = (navigator) => ({
  navigator,
  document,
  DataTransfer,
  DragEvent,
  addEventListener: (type, heard) => (early[type] = heard),
  removeEventListener: (type, heard) => early[type] === heard && delete early[type],
})
const at = (id) => document.getElementById(id)
const field = () => document.querySelector('[popover], input[type=file]:not([id])')
const names = () => told.map(({ type, on }) => `${type} ${on}`)

beforeEach(() => {
  document.body.innerHTML = '<div id="board"></div><div id="chat"></div><iframe id="page"></iframe><input id="choose" type="file">'
  field()?.remove()
  early = {}
  told = []
  lies = at('board')
  HTMLElement.prototype.showPopover = vi.fn()
  document.elementsFromPoint = () => [field(), lies, document.body].filter(Boolean)
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
    for (const id of ['board', 'chat']) {
      at(id).addEventListener(type, (event) => told.push({ type, on: id, types: event.dataTransfer.types, files: event.dataTransfer.files, x: event.clientX }))
    }
  }
})
// takes has a thing take the files that are held over it, as whoever takes files does.
const takes = (thing) => thing.addEventListener('dragover', (event) => event.preventDefault())

// sent is an event of the browser's as it comes to the window, on what the browser holds it to be over.
const sent = (type, on, { types = FILE, ...more } = {}) => {
  const event = {
    type,
    target: on,
    composedPath: () => [on],
    isTrusted: true,
    clientX: 40,
    clientY: 12,
    dataTransfer: { types, dropEffect: 'copy' },
    stopImmediatePropagation: vi.fn(),
    preventDefault: vi.fn(),
    ...more,
  }
  early[type]?.(event)
  return event
}
// come brings a file over the page: WebKit has it over what lies there, and over the field as soon as that is there.
const come = () => {
  sent('dragenter', lies)
  sent('dragenter', field())
  sent('dragleave', lies)
  return sent('dragover', field())
}
// letGo is the drop, and what the field says of it in the same moment.
const letGo = (files = [picture]) => {
  const over = field()
  sent('drop', over)
  Object.defineProperty(over, 'files', { value: files })
  const said = [sent('input', over), sent('change', over)]
  for (const event of said) expect(event.stopImmediatePropagation).toHaveBeenCalled() // it is nobody else's field
}

it('knows a file by the kinds of a drag', () => {
  for (const types of [['Files'], FILE, ['Files', 'text/uri-list', 'text/html']]) expect(bringsFiles(types), types).toBe(true)
  for (const types of [[], ['text/plain'], ['text/uri-list'], ['text/plain', 'text/uri-list', 'text/html']]) expect(bringsFiles(types), types).toBe(false)
})

describe('a file that is held over the page', () => {
  beforeEach(() => void mendDrops(windowOn(LINUX)))

  it('is held over what lies there, as in every other browser', () => {
    takes(at('board'))
    const event = come()
    expect(names()).toEqual(['dragenter board', 'dragover board', 'dragover board'])
    expect(told[0]).toMatchObject({ types: ['Files'], files: [], x: 40 })
    expect(event.stopImmediatePropagation).toHaveBeenCalled() // of the field nobody hears
    expect(event.preventDefault).not.toHaveBeenCalled() // or the field would not get it
    expect(field()).toMatchObject({ tabIndex: -1, ariaHidden: 'true', multiple: true })
    expect(field().showPopover).toHaveBeenCalledOnce()
    lies = at('chat')
    told = []
    sent('dragover', field())
    expect(names()).toEqual(['dragenter chat', 'dragleave board', 'dragover chat'])
  })

  it('is refused at the pointer where nothing takes it, or where it says so', () => {
    const refused = (event) => event.preventDefault.mock.calls.length === 1 && event.dataTransfer.dropEffect === 'none'
    expect(refused(come())).toBe(true)
    takes(at('board'))
    expect(refused(sent('dragover', field()))).toBe(false)
    at('board').addEventListener('dragover', (event) => (event.dataTransfer.dropEffect = 'none'))
    expect(refused(sent('dragover', field()))).toBe(true)
  })

  it('comes to what lies there once it is let go of, with the place, and the field is gone', () => {
    takes(at('board'))
    come()
    letGo()
    expect(told.at(-1)).toEqual({ type: 'drop', on: 'board', types: ['Files'], files: [picture], x: 40 })
    expect(field()).toBeNull()
  })

  it('comes there from a quick hand too, before WebKit has it over the field', () => {
    takes(at('chat'))
    sent('dragenter', lies, { clientX: 0, clientY: 0 }) // the first word of any drag, with no place yet
    expect(told).toEqual([])
    const over = field()
    lies = at('chat')
    expect(sent('drop', at('board')).preventDefault).not.toHaveBeenCalled()
    Object.defineProperty(over, 'files', { value: [picture] })
    sent('change', over)
    expect(names()).toEqual(['dragenter chat', 'dragover chat', 'drop chat'])
    // Where nothing takes it, or where a page has to hear of it by itself, nothing comes of it.
    for (const id of ['board', 'page']) {
      told = []
      sent('dragenter', at('board'))
      lies = at(id)
      expect(sent('drop', at('board')).preventDefault, id).toHaveBeenCalled()
      expect(field(), id).toBeNull()
      expect(names(), id).not.toContain('drop board')
    }
  })

  it('finds what lies in a shadow root', () => {
    const root = at('board').attachShadow({ mode: 'open' })
    const inner = root.appendChild(document.createElement('i'))
    root.elementsFromPoint = () => [inner, at('board')]
    const heard = vi.fn()
    inner.addEventListener('dragover', heard)
    come()
    expect(heard).toHaveBeenCalled()
    expect(names()).toContain('dragover board') // which hears of it as from the browser
  })

  it('leaves the page, whether WebKit had it over the field by then or not', () => {
    come()
    told = []
    sent('dragleave', field())
    expect(names()).toEqual(['dragleave board'])
    expect(field()).toBeNull()
    sent('dragenter', lies)
    expect(field()).not.toBeNull()
    sent('dragleave', lies)
    expect(field()).toBeNull()
  })

  it('goes to a page in a frame and to a field for files by itself', () => {
    for (const id of ['page', 'choose']) {
      expect(sent('dragenter', at(id)).stopImmediatePropagation, id).not.toHaveBeenCalled()
      expect(field(), id).toBeNull()
      // On its way there from beside it.
      lies = at('board')
      come()
      told = []
      lies = at(id)
      sent('dragover', field())
      expect(names(), id).toEqual(['dragleave board'])
      expect(field(), id).toBeNull()
    }
  })

  it('has the field within the dialog that is open, as nothing else is there for the pointer then', () => {
    const dialog = document.body.appendChild(document.createElement('dialog'))
    vi.spyOn(document, 'querySelectorAll').mockReturnValueOnce([dialog])
    sent('dragenter', lies)
    expect(document.querySelectorAll).toHaveBeenCalledWith('dialog:modal')
    expect(field().parentElement).toBe(dialog)
  })

  it('leaves no field behind when nobody says that the drag is over', () => {
    const move = () => sent('pointermove', lies)
    come()
    move() // WebKit's stray one
    sent('dragover', field())
    move()
    move()
    expect(field()).not.toBeNull()
    move()
    expect(field()).toBeNull()
    expect(names().at(-1)).toBe('dragleave board')
    for (const type of ['pointerdown', 'keydown']) {
      come()
      sent(type, lies)
      expect(field(), type).toBeNull()
    }
    come()
    sent('drop', field()) // of what was no file: the field says nothing of it
    move()
    expect(field()).toBeNull()
  })

  it('is no word, no link and nothing of the page’s own', () => {
    for (const types of [['text/plain'], ['text/plain', 'text/uri-list', 'text/html'], ['application/x-forge-bar-app']]) sent('dragenter', lies, { types })
    sent('dragenter', lies, { isTrusted: false })
    sent('dragenter', lies, { types: ['Files', ...FILE] }) // where WebKit itself brings them
    expect(field()).toBeNull()
    expect(told).toEqual([])
  })
})

it('does nothing in any other browser, nor once it is stopped', () => {
  mendDrops(windowOn({ vendor: 'Google Inc.', platform: 'Linux x86_64' }))
  mendDrops(windowOn({ vendor: 'Apple Computer, Inc.', platform: 'MacIntel' }))
  expect(early).toEqual({})
  const stop = mendDrops(windowOn(LINUX))
  expect(Object.keys(early)).toContain('dragover')
  stop()
  expect(early).toEqual({})
})
