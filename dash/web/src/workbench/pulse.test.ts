// The app asks the pages of extensions whether they are there, says which one is gone, and has new frames put in for them,
// all of them at once.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Socket } from '@/lib/socket'
import { talkOver } from '@/lib/windows'
import { Pulse } from './pulse'

const started: (() => void)[] = []
const did: string[] = [] // what the frames went through, in its order
const heard = new Map<string, (data: unknown) => void>()
const said: [string, unknown][] = []
let quiet = () => {}

beforeEach(() => {
  vi.useFakeTimers()
  quiet = talkOver({
    say: (topic: string, data: unknown) => (said.push([topic, data]), true),
    subscribe: (topic: string, handler: (data: unknown) => void) => (heard.set(topic, handler), () => heard.delete(topic)),
  } as unknown as Socket)
})
afterEach(() => {
  started.splice(0).forEach((stop) => stop())
  quiet()
  did.length = said.length = 0
  vi.useRealTimers()
})

// page is a page of an extension in its frame. It answers while it lives, at once.
function page(name: string, { seen = true, lives = true, again = true, home = 'http://localhost:3000' } = {}) {
  const it = { lives, asked: 0, pulse: null as unknown as Pulse, says: (forge: string) => it.pulse.heard({ forge }) }
  it.pulse = new Pulse({
    home,
    seen,
    ask: () => {
      it.asked++
      if (it.lives) it.says('there')
    },
    gone: () => (did.push(`${name} gone`), again),
    back: () => did.push(`${name} back`),
    frame: (there) => did.push(`${name} ${there ? 'in' : 'out'}`),
  })
  started.push(it.pulse.start())
  if (lives) it.says('here')
  return it
}
const after = (seconds: number) => vi.advanceTimersByTime(seconds * 1000)

it('a page that answers is asked now and then, and left alone', () => {
  const [one, background] = [page('one'), page('background', { seen: false })]
  after(600)
  expect([one.asked, background.asked, did]).toEqual([20, 20, []])
})

it('one that does not answer for two minutes is gone, until it answers after all', () => {
  const one = page('one')
  after(31)
  one.lives = false
  after(118)
  expect(did).toEqual([])
  after(31)
  expect(did).toEqual(['one gone'])
  after(600)
  expect(did).toEqual(['one gone'])
  one.lives = true
  after(31)
  expect(did).toEqual(['one gone', 'one back'])
})

it('one that never comes, because its process is stuck, is gone too', () => {
  page('one', { lives: false })
  after(89)
  expect(did).toEqual([])
  after(32)
  expect(did).toEqual(['one gone'])
})

it('one under the pointer is found at once: the browser gives the pointer to the page as long as there is one', () => {
  const one = page('one')
  one.pulse.moved() // while another frame came
  after(3)
  one.pulse.moved()
  expect([one.asked, did]).toEqual([2, []])
  one.lives = false
  after(5)
  one.pulse.moved()
  after(2)
  one.pulse.moved()
  expect(did).toEqual([])
  after(1)
  one.pulse.moved()
  one.pulse.moved()
  expect(did).toEqual(['one gone'])
})

it('once one is gone the others are asked, and those that nobody sees are loaded again together', () => {
  const [one, two, three] = [page('one'), page('two', { seen: false }), page('three', { seen: false })]
  const other = page('other', { seen: false }) // it answers: something else ails the three
  const elsewhere = page('elsewhere', { seen: false, home: 'http://x-chart.localhost:3000' }) // in a process of its own
  one.lives = two.lives = three.lives = false
  one.pulse.moved()
  after(3)
  one.pulse.moved()
  after(9)
  expect(did).toEqual(['one gone'])
  after(1)
  expect(did).toEqual(['one gone', 'two gone', 'three gone', 'two out', 'three out'])
  after(1)
  expect(did.slice(5)).toEqual(['two in', 'three in'])
  expect([other.asked, elsewhere.asked]).toEqual([1, 0])
})

it('one that is not to be loaded again stays', () => {
  const one = page('one', { seen: false, again: false })
  one.lives = false
  after(200)
  expect(did).toEqual(['one gone'])
})

it('all of one home that do not answer come back together, here and in the other windows', () => {
  const [one, two, there] = [page('one'), page('two'), page('there')]
  const elsewhere = page('elsewhere', { home: 'http://x-chart.localhost:3000' })
  one.lives = two.lives = elsewhere.lives = false
  after(160)
  expect(did).toEqual(['one gone', 'two gone', 'elsewhere gone'])
  page('new', { lives: false }) // it waits for the process that is stuck
  did.length = 0
  one.pulse.bringBack()
  expect(said).toEqual([['windows/pulse', { home: 'http://localhost:3000' }]])
  expect(did).toEqual(['one out', 'two out', 'new out'])
  after(1)
  expect(did.slice(3)).toEqual(['one in', 'two in', 'new in'])
  // Another window says so.
  did.length = 0
  heard.get('windows/pulse')!({ home: 'http://localhost:3000' })
  after(1)
  expect(did).toEqual(['one out', 'two out', 'new out', 'one in', 'two in', 'new in'])
  expect(said).toHaveLength(1)
  expect(there.lives).toBe(true)
})

it('one whose files changed is given ten seconds to come again', () => {
  const [stuck, fine] = [page('stuck'), page('fine')]
  after(10)
  stuck.lives = false
  stuck.pulse.doubt()
  fine.pulse.doubt()
  after(9)
  expect(did).toEqual([])
  after(1)
  expect(did).toEqual(['stuck gone'])
})
