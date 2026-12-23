// The kit's pictures: what of picture.js needs no browser that draws.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toBlob } from '../../../internal/extensions/kit/picture.js'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

describe('toBlob', () => {
  it('hands on the file the browser makes', async () => {
    const made = new Blob(['made'], { type: 'image/webp' })
    const canvas = { toBlob: vi.fn((done) => done(made)), toDataURL: vi.fn(() => PNG) }
    expect(await toBlob(canvas, 'image/webp', 0.8)).toBe(made)
    expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/webp', 0.8)
    expect(canvas.toDataURL).not.toHaveBeenCalled()
  })

  it('makes it itself where the browser puts that off', async () => {
    const started = performance.now()
    const file = await toBlob({ toBlob() {}, toDataURL: () => PNG })
    expect(file.type).toBe('image/png')
    expect(file.size).toBe(8)
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('pictureOf', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.resetModules()
    delete HTMLImageElement.prototype.decode
  })

  // drawn takes the picture of a box of 100 by 50 in a shadow root, twice as large, in a browser that has the shadows of
  // a page that it draws larger where they belong, or not, and answers the page it drew and how.
  async function drawn(scales) {
    const { pictureOf } = await import('../../../internal/extensions/kit/picture.js')
    const calls = []
    const context = {
      scale: (...by) => calls.push(['scale', ...by]),
      drawImage: (image, ...at) => calls.push([decodeURIComponent(image.src), ...at]),
      getImageData: () => ({ data: [0, 0, 0, scales ? 255 : 0] }),
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context)
    HTMLImageElement.prototype.decode = () => Promise.resolve()
    const host = document.createElement('div')
    const root = host.attachShadow({ mode: 'open' })
    if (!root.styleSheets) Object.defineProperty(root, 'styleSheets', { value: [] })
    root.innerHTML = '<p style="box-shadow: 0 4px 9px #0003">Tea</p>'
    document.body.append(host)
    Object.defineProperty(host, 'offsetWidth', { value: 100 })
    for (const el of [host, root.firstChild]) el.getBoundingClientRect = () => ({ x: 0, y: 0, width: 100, height: 50 })
    const canvas = await pictureOf(root.firstChild, { scale: 2, box: { x: 10, y: 5, width: 60, height: 30 } })
    host.remove()
    expect([canvas.width, canvas.height]).toEqual([120, 60])
    return { by: calls.find(([name]) => name === 'scale'), page: calls.findLast(([name]) => name !== 'scale') }
  }

  it('draws a page larger', async () => {
    const { by, page } = await drawn(true)
    expect(by).toEqual(['scale', 2, 2])
    expect(page.slice(1)).toEqual([-10, -5, 100, 50])
    expect(page[0]).toMatch(/<svg [^>]*width="100" height="50"/)
    expect(page[0]).not.toContain('zoom')
  })

  it('has the page itself larger where the browser leaves its shadows behind', async () => {
    const { by, page } = await drawn(false)
    expect(by).toEqual(['scale', 1, 1])
    expect(page.slice(1)).toEqual([-20, -10, 200, 100])
    expect(page[0]).toMatch(/<svg [^>]*width="200" height="100"/)
    expect(page[0]).toMatch(/style="[^"]*zoom: 2"/)
  })
})
