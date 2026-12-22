// The kit's pictures: what of picture.js needs no browser that draws.
import { describe, expect, it, vi } from 'vitest'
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
