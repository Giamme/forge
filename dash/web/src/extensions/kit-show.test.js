// The kit's show.js: what an AI wants a person to see comes up in one page that they look at, or in none, and the tool of
// the AI hears which.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { showing, shows } from '../../../internal/extensions/kit/show.js'

const TEA = { board: 'tea' }
let pages // what of the extension is open. A page hears on the bus what the others say, not itself.
let shown // which page brought what before the person

beforeEach(() => {
  vi.useFakeTimers()
  pages = []
  shown = []
})
afterEach(() => vi.useRealTimers())

function bridgeOf() {
  const listeners = []
  const bridge = {
    on: (event, does) => listeners.push([event, does]),
    emit: (event, data) => listeners.forEach(([name, does]) => name === event && does(data)),
    bus: { send: async (message) => pages.forEach((one) => one !== bridge && one.emit('bus.message', message)) },
  }
  pages.push(bridge)
  return bridge
}

// page is one that has a board open, or none. at_work says that the person is in the middle of something there.
function page(name, { open = null, opens = true, visible, at_work = false } = {}) {
  const bridge = bridgeOf()
  const now = { open, opens, at_work }
  shows(bridge, { visible }, {
    has: ({ board }) => !now.at_work && now.open === board,
    takes: () => !now.at_work && now.opens,
    show: ({ board }) => shown.push(`${name} shows ${board}`),
  })
  return Object.assign(bridge, { now })
}

const ask = async (what = TEA) => {
  const bridge = bridgeOf()
  const answer = showing(bridge)(bridge, what)
  await vi.runAllTimersAsync()
  return answer
}

it('comes up where it is open, and nowhere else', async () => {
  page('home')
  page('tab', { open: 'tea', opens: false })
  page('another tab', { open: 'coffee', opens: false })
  expect([await ask(), shown]).toEqual([true, ['tab shows tea']])
})

it('is opened by a page that can, a moment later, when no other has it', async () => {
  const home = page('home')
  page('tab', { open: 'coffee', opens: false })
  expect([await ask(), shown]).toEqual([true, ['home shows tea']])
  // It may have become busy, or be out of sight, in that moment.
  setTimeout(() => (home.now.at_work = true), 50)
  expect([await ask(), shown.length]).toEqual([false, 1])
  home.now.at_work = false
  setTimeout(() => home.emit('visible.changed', { visible: false }), 50)
  expect([await ask(), shown.length]).toEqual([false, 1])
})

it('is for the tool to open where no page is in sight, and where the person is at work', async () => {
  expect(await ask()).toBe(false)
  const behind = page('one behind another', { open: 'tea', visible: false })
  const busy = page('one at work', { open: 'tea', at_work: true })
  expect([await ask(), shown]).toEqual([false, []])
  busy.now.at_work = false
  expect([await ask(), shown]).toEqual([true, ['one at work shows tea']])
  busy.emit('visible.changed', { visible: false })
  behind.emit('visible.changed', { visible: true })
  expect([await ask(), shown.at(-1)]).toEqual([true, 'one behind another shows tea'])
})

it('is not waited for when the app takes no word from the tool any more', async () => {
  const bridge = bridgeOf()
  const gone = { bus: { send: () => Promise.reject(new Error('The app takes nothing')) } }
  expect(await showing(bridge)(gone, TEA)).toBe(false) // without a moment that passes
})
