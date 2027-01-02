// Molten metal behind Home: cast.ts has how it moves and looks. Each of its pictures takes the processor ten milliseconds, and
// several times that on a slow computer, so they are made beside the page, in a worker, and the page answers meanwhile. It gets
// what changed, and puts it in its place. Where there is no worker, it makes them itself.
import { cast, type Cast, type Picture, type Size } from './cast'
import type { Order } from './cast-worker'
import type { Effect, Look } from './effect'
import { cutSigns, type Signs } from './letters'

const WIDE = 8 // pixels of the window that a letter takes
const HIGH = 14
const MOST = 13_000 // letters: a larger window has larger ones

export function molten(canvas: HTMLCanvasElement, shine: (dots: Uint8ClampedArray | null) => void): Effect | null {
  // The processor makes it, so it is kept where the processor has it.
  const page = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!page) return null
  let look: Look | null = null
  let size: Size | null = null
  let signs: Signs | null = null
  let sizes = 0
  let fits = 0 // the size that the canvas has
  let plain = false // no light on the page
  let spare: ArrayBuffer | null = null
  let asked: { order: Extract<Order, { dt: number }>; made: (picture: Picture | null, ms: number) => void }[] = [] // in their order
  let here: Cast | null = null

  // The picture is put where it belongs, and the canvas becomes as large as it only then: until it is there, the one before
  // it is stretched.
  const put = ({ n, pieces, dots, light }: Picture) => {
    if (!size || n !== size.n || !look) return
    if (n !== fits) {
      fits = n
      canvas.width = size.across * size.wide
      canvas.height = size.down * size.high
      // It goes a little beyond the window, so that each of its dots is one of the screen's.
      canvas.style.width = `${(canvas.width / size.ratio / look.width) * 100}%`
      canvas.style.height = `${(canvas.height / size.ratio / look.height) * 100}%`
    }
    let from = 0
    for (const { x, y, width, height } of pieces) {
      const long = width * height * 4
      page.putImageData(new ImageData(dots.subarray(from, from + long), width, height), x, y)
      from += long
    }
    if (light && !plain) shine(light)
    spare = dots.buffer
  }

  const draw = ({ dt, hand, strikes }: Extract<Order, { dt: number }>) => {
    const began = performance.now()
    const picture = here!.draw(dt, hand, strikes, spare)
    return [picture, performance.now() - began] as const
  }

  // Without its worker the page goes on by itself, first with the pictures that it waits for.
  const alone = () => {
    worker?.terminate()
    worker = null
    here = cast()
    if (plain) here.ease()
    if (look && size && signs) here.lay(look, size, signs)
    for (const { order, made } of asked.splice(0)) made(...draw(order))
  }
  const begin = (): Worker | null => {
    if (typeof Worker === 'undefined') return null
    try {
      const made = new Worker(new URL('./cast-worker.ts', import.meta.url), { type: 'module', name: 'metal' })
      made.onmessage = ({ data }: MessageEvent<{ picture: Picture | null; ms: number }>) => asked.shift()?.made(data.picture, data.ms)
      made.onerror = alone
      return made
    } catch {
      return null
    }
  }
  let worker = begin()
  if (!worker) alone()
  const tell = (order: Order, give: Transferable[] = []) => worker?.postMessage(order, give)

  let set = !document.fonts
  const ready = () => void (set = true)
  void document.fonts?.load('600 20px "JetBrains Mono"').then(ready, ready)

  return {
    idle: 90,
    moving: 32,
    ready: () => set,
    lay(next) {
      const same = size && look && look.width === next.width && look.height === next.height
      look = next
      if (!same) {
        const unit = Math.max(1, Math.sqrt((next.width * next.height) / (WIDE * HIGH * MOST)))
        const ratio = Math.min(2, devicePixelRatio || 1)
        const [wide, high] = [Math.round(WIDE * unit * ratio), Math.round(HIGH * unit * ratio)]
        signs = cutSigns(wide, high)
        size = { n: ++sizes, across: Math.ceil((next.width * ratio) / wide), down: Math.ceil((next.height * ratio) / high), wide, high, ratio, unit }
      }
      if (!signs || !size) return
      here?.lay(next, size, signs)
      tell({ look: next, size, signs })
    },
    draw(dt, hand, strikes) {
      const order = { dt, hand: { ...hand }, strikes, spare }
      if (here) {
        const [picture] = draw(order)
        if (picture) put(picture)
        return
      }
      const given = spare
      spare = null
      tell(order, given ? [given] : [])
      return new Promise((done) => {
        const made = (picture: Picture | null, ms: number) => {
          if (picture) put(picture)
          done(ms)
        }
        asked.push({ order: { ...order, spare: null }, made })
      })
    },
    ease() {
      if (plain) return false
      plain = true
      here?.ease()
      tell({ ease: true })
      shine(null)
      return true
    },
    rest() {
      size = null
      fits = 0
      here?.rest()
      tell({ rest: true })
      spare = null
      canvas.width = canvas.height = 1
    },
    end() {
      worker?.terminate()
      worker = here = null
      asked = []
    },
  }
}
