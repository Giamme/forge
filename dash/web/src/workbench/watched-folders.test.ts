// The folders a frame watches: the app's server looks at one only while a page listens to its topic.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeWebSocket, fakeSocket } from '@/test/fakes'
import { WatchedFolders } from './watched-folders'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function setUp() {
  const socket = fakeSocket()
  socket.start()
  const ws = FakeWebSocket.last()
  ws.open()
  let root = '/src/shop'
  const listeners = new Set<() => void>()
  const env = {
    socket,
    project: () => ({ id: root, name: root, root }),
    onProject: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
  return {
    frame: () => new WatchedFolders(env),
    listeners,
    pick(next: string) {
      root = next
      for (const listener of [...listeners]) listener()
    },
    // The topics that the page is subscribed to, once those that nobody reads any more were let go.
    topics() {
      vi.advanceTimersByTime(5000)
      const topics = new Set<string>()
      for (const { type, topics: said } of ws.sent as { type: string; topics: string[] }[]) {
        for (const topic of said ?? []) {
          if (type === 'subscribe') topics.add(topic)
          else topics.delete(topic)
        }
      }
      return [...topics]
    },
  }
}

const watching = (topic: string) => ({ watching: true, topic })

describe('the folders a frame watches', () => {
  it('are listened to in the project it shows, and again when that one comes back', () => {
    const { frame, pick, topics } = setUp()
    const folders = frame()
    expect(folders.add('/src/shop', watching('shop design'))).toEqual({ watching: true }) // the frame has no use for the topic
    folders.add('/src/shop', watching('shop icons'))
    folders.add('/src/shop', watching('shop design'))
    expect(topics()).toEqual(['shop design', 'shop icons'])
    pick('/src/other')
    expect(topics()).toEqual([])
    folders.add('/src/other', watching('other design'))
    folders.add('/src/shop', watching('shop notes')) // answered late: it was asked for before the other project was picked
    expect(topics()).toEqual(['other design'])
    pick('/src/shop')
    expect(topics().sort()).toEqual(['shop design', 'shop icons', 'shop notes'])
  })

  it('are listened to until the last frame on them is gone', () => {
    const { frame, listeners, topics } = setUp()
    const [page, background] = [frame(), frame()]
    for (const folders of [page, background]) folders.add('/src/shop', watching('shop design'))
    page.leave()
    expect(topics()).toEqual(['shop design'])
    background.leave()
    expect(topics()).toEqual([])
    page.add('/src/shop', watching('shop icons')) // answered after it was gone
    expect(topics()).toEqual([])
    expect(listeners.size).toBe(0)
  })

  it('may have no topic: what an extension keeps for itself', () => {
    const { frame, topics } = setUp()
    expect(frame().add('', { watching: true })).toEqual({ watching: true })
    expect(topics()).toEqual([])
  })
})
