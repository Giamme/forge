import { afterEach, describe, expect, it, vi } from 'vitest'
import { ForgeData } from '@/lib/forgedata'
import type { Socket } from '@/lib/socket'
import { merged, reviewed, runDetail, shot, task, taskDetail } from '@/test/runs'
import { pictureMethods } from './extension-pictures'

const call = { signal: new AbortController().signal, emit: () => {}, keep: () => {} } as never
const cart = shot('cart-1280.png', { title: 'The cart', route: '/cart', width: 1280, notes: ['A key has no name'] })
const start = shot('start-390.png', { title: 'Start', route: '/', width: 390 })

// methods has a run with one task whose pages were looked at, and asked is what the app's own server was asked for.
function methods() {
  const asked: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (address: string) => {
    asked.push(address)
    if (address.includes('.png')) return new Response(new Uint8Array([137, 80]), { headers: { 'Content-Type': 'image/png' } })
    return Response.json(taskDetail({ run: 'k1', id: 'cart', screenshots: merged([cart]), review_screens: reviewed({ before: [cart], after: [cart, start] }) }))
  }))
  const run = runDetail({ key: 'k1', tasks: [task({ id: 'cart', status: 'MERGED', merged_at: 5, screens: { images: 3, taking: null, at: 5 } })] })
  const data = new ForgeData({ subscribe: () => () => {} } as unknown as Socket)
  return { asked, does: pictureMethods(data, async () => run) }
}
afterEach(() => vi.unstubAllGlobals())

describe('the pictures of a run', () => {
  it('are its pages as they are now, each with how it is known', async () => {
    const { does } = methods()
    const { pictures } = (await does['runs.pictures']({ run: 'k1' }, call)) as { pictures: Record<string, unknown>[] }
    expect(pictures.map(({ id: _, ...one }) => one)).toEqual([
      expect.objectContaining({ name: 'The cart', route: '/cart', wide: 1280, before: true, notes: ['A key has no name'] }),
      expect.objectContaining({ name: 'Start', route: '/', wide: 390, before: false }),
    ])
    // A frame is told no address of the app's.
    expect(JSON.stringify(pictures)).not.toContain('/api/')
  })

  it('come one at a time, as the page is now or as it was before', async () => {
    const { asked, does } = methods()
    const { pictures } = (await does['runs.pictures']({ run: 'k1' }, call)) as { pictures: { id: string; name: string }[] }
    const { id } = pictures.find(({ name }) => name === 'The cart')!
    const now = (await does['runs.picture']({ run: 'k1', id }, call)) as { type: string; data: ArrayBuffer }
    expect([now.type, [...new Uint8Array(now.data)]]).toEqual(['image/png', [137, 80]])
    await does['runs.picture']({ run: 'k1', id, before: true }, call)
    const files = asked.filter((address) => address.includes('.png')).map((address) => address.split('?')[0])
    expect(files).toEqual(['/api/runs/k1/tasks/cart/screenshots/cart-1280.png', '/api/runs/k1/tasks/cart/qa-screens/before/cart-1280.png'])
    // Its details were read once.
    expect(asked).toHaveLength(3)
  })

  it('are none that the run does not have', async () => {
    const { asked, does } = methods()
    await expect(does['runs.picture']({ run: 'k1', id: '../../secret.png' }, call)).rejects.toMatchObject({ kind: 'unavailable' })
    await expect(does['runs.picture']({ run: 'k1' }, call)).rejects.toMatchObject({ kind: 'invalid' })
    expect(asked.filter((address) => address.includes('.png'))).toEqual([])
  })
})
