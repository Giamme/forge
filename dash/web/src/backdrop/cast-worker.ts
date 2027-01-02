// The metal beside the page: it is told what to cast, and says what each picture changed (molten.ts is at the other end).
import { cast, type Picture, type Size } from './cast'
import type { Hand, Look, Place } from './effect'
import type { Signs } from './letters'

export type Order = { look: Look; size: Size; signs: Signs } | { dt: number; hand: Hand; strikes: readonly Place[]; spare: ArrayBuffer | null } | { ease: true } | { rest: true }

const page = self as unknown as Worker // it is spoken to as it speaks to this one
const metal = cast()

const draw = ({ dt, hand, strikes, spare }: Extract<Order, { dt: number }>) => {
  const began = performance.now()
  const picture: Picture | null = metal.draw(dt, hand, strikes, spare)
  page.postMessage({ picture, ms: performance.now() - began }, picture ? [picture.dots.buffer, ...(picture.light ? [picture.light.buffer] : [])] : [])
}

page.onmessage = ({ data }: MessageEvent<Order>) => {
  if ('look' in data) metal.lay(data.look, data.size, data.signs)
  else if ('dt' in data) draw(data)
  else if ('ease' in data) metal.ease()
  else metal.rest()
}
