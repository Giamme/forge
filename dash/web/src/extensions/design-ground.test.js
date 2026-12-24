// Pictures among the assets lie on the ground on which they are seen: a black drawing on a light one, also in the dark.
import { afterEach, expect, it, vi } from 'vitest'
import { lostOn, seen } from '../../../internal/extensions/builtin/design/view/ground.js'

const BLACK = [10, 10, 10, 255]
const WHITE = [250, 250, 250, 255]
const GREEN = [31, 122, 92, 255]
const NONE = [0, 0, 0, 0]
const pixels = (...colours) => new Uint8ClampedArray(colours.flat())

afterEach(() => vi.restoreAllMocks())

it('finds the ground on which most of a picture is lost', () => {
  expect(lostOn(pixels(BLACK, NONE, NONE))).toBe('dark')
  expect(lostOn(pixels(WHITE, NONE, NONE))).toBe('light')
  expect(lostOn(pixels(WHITE, WHITE, BLACK, NONE))).toBe('light')
  expect(lostOn(pixels(GREEN, GREEN, NONE))).toBe(null)
  expect(lostOn(pixels(...Array(9).fill(GREEN), BLACK, NONE))).toBe(null) // a small part of it may be
  // A photo covers all of its box, and an empty picture shows nothing.
  expect(lostOn(pixels(WHITE, WHITE))).toBe(null)
  expect(lostOn(pixels(NONE, NONE))).toBe(null)
})

it('says so on the image, anew for another picture', () => {
  const image = document.createElement('img')
  image.addEventListener('load', seen)
  const show = (...colours) => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage() {}, getImageData: () => ({ data: pixels(...colours) }) })
    image.dispatchEvent(new Event('load'))
    return image.dataset.lost
  }
  expect(show(BLACK, NONE)).toBe('dark')
  expect(show(GREEN, NONE)).toBe(undefined)
})
