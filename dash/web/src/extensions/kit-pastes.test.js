// A picture that is pasted in WebKit on Linux, which says nothing of it, and what the kit makes of it (kit/pastes.js). jsdom has
// no clipboard, so the window here is a stand-in, which hands the events of WebKit to who listens.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mendPastes } from '../../../internal/extensions/kit/pastes.js'

class DataTransfer {
  files = []
  data = {}
  items = { add: (file) => this.files.push(file) }
  setData = (type, text) => (this.data[type] = text)
}
class ClipboardEvent extends Event {
  constructor(type, init) {
    super(type, init)
    this.clipboardData = init.clipboardData
  }
}

const LINUX = { vendor: 'Apple Computer, Inc.', platform: 'Linux x86_64' }
const PICTURE = new Blob(['…'], { type: 'image/png' })

let paste, stop, came, read
beforeEach(() => {
  paste = undefined
  document.body.innerHTML = '<textarea></textarea>'
  came = vi.fn()
  document.body.addEventListener('paste', came, { once: true })
  read = vi.fn(async () => [{ types: ['text/html', 'image/png'], getType: async () => PICTURE }])
  stop = mendPastes(windowOn(LINUX))
})
const windowOn = (navigator) => ({
  navigator: { ...navigator, clipboard: { read } },
  DataTransfer,
  ClipboardEvent,
  DOMParser,
  File,
  addEventListener: (_, heard) => (paste = heard),
  removeEventListener: (_, heard) => paste === heard && (paste = undefined),
})

// pasted is a paste into the text, as the browser tells of it: what it brings, by its kinds.
const pasted = async (brings, more) => {
  const event = {
    isTrusted: true,
    composedPath: () => [document.querySelector('textarea')],
    clipboardData: { types: Object.keys(brings), files: [], getData: (type) => brings[type] ?? '' },
    stopImmediatePropagation: vi.fn(),
    preventDefault: vi.fn(),
    ...more,
  }
  await paste(event)
  return event
}

describe('a picture that is pasted', () => {
  // A picture of the screen, which one engine calls a file without having it, and one that was copied in a browser.
  const copied = '<meta charset="utf-8"><img src="https://example.org/cat.png">'
  it.each([['nothing', {}], ['a file', { Files: '' }], ['its markup', { 'text/html': copied }], ['both', { Files: '', 'text/html': copied }]])('comes once more, with the picture, where WebKit tells of %s', async (_, brings) => {
    const event = await pasted(brings)
    expect(event.stopImmediatePropagation).toHaveBeenCalled()
    expect(event.preventDefault).toHaveBeenCalled()
    expect(came).toHaveBeenCalledOnce()
    const [{ target, cancelable, clipboardData }] = came.mock.calls[0]
    expect([target, cancelable]).toEqual([document.querySelector('textarea'), true])
    expect(clipboardData.files).toMatchObject([{ name: 'image.png', type: 'image/png', size: PICTURE.size }])
    expect(clipboardData.data).toEqual(brings['text/html'] ? { 'text/html': copied } : {})
  })

  it('comes as it was where there is none, or where WebKit does not give it', async () => {
    read.mockResolvedValueOnce([{ types: ['text/uri-list'] }])
    await pasted({})
    expect(came.mock.calls[0][0].clipboardData.files).toEqual([])
    document.body.addEventListener('paste', came)
    read.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'))
    await pasted({})
    expect(came).toHaveBeenCalledTimes(2)
    document.body.removeEventListener('paste', came)
  })
})

it('leaves alone what has words, or its files, or comes from the page', async () => {
  const cells = { 'text/html': '<table><tr><td>1<td>2</table>' } // which bring a picture of themselves along
  for (const brings of [{ 'text/plain': 'two words' }, cells, { 'text/plain': '/a/cat.png', 'text/uri-list': 'file:///a/cat.png' }]) {
    expect((await pasted(brings)).preventDefault, Object.keys(brings)).not.toHaveBeenCalled()
  }
  const clipboardData = { types: ['Files'], files: [new File([PICTURE], 'cat.png')], getData: () => '' }
  for (const more of [{ clipboardData }, { clipboardData: null }, { isTrusted: false }]) expect((await pasted({}, more)).preventDefault).not.toHaveBeenCalled()
  expect(read).not.toHaveBeenCalled()
  expect(came).not.toHaveBeenCalled()
})

it('does nothing in any other browser, nor once it is stopped', () => {
  stop()
  expect(paste).toBeUndefined()
  mendPastes(windowOn({ vendor: 'Google Inc.', platform: 'Linux x86_64' }))
  mendPastes(windowOn({ vendor: 'Apple Computer, Inc.', platform: 'MacIntel' }))
  expect(paste).toBeUndefined()
})
