// The app's own page plays what its extensions say by themselves: in one AudioContext, from the first press on.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A browser as Safari is: a context starts only as part of a press, and resume waits for good without one. Once it ran, it
// starts again whenever it is asked to.
let pressed = false
const contexts: Context[] = []
const nodes: Node[] = []

class Context {
  state = 'suspended'
  destination = {}
  private ran = false
  suspend = vi.fn(async () => void (this.state = 'suspended'))
  constructor() {
    contexts.push(this)
  }
  resume() {
    if (!pressed && !this.ran) return new Promise(() => {})
    this.ran = true
    this.state = 'running'
    return Promise.resolve()
  }
  decodeAudioData(bytes: ArrayBuffer) {
    return bytes.byteLength ? Promise.resolve({ duration: bytes.byteLength / 10 }) : Promise.reject(new Error('EncodingError'))
  }
}

class Node {
  onended = () => {}
  start = vi.fn()
  stop = vi.fn()
  connect = vi.fn()
  disconnect = vi.fn()
  constructor() {
    nodes.push(this)
  }
}

const press = (name = 'click') => {
  pressed = true
  document.body.dispatchEvent(new Event(name, { bubbles: true }))
  pressed = false
}
const bytes = (n = 5) => new Uint8Array(n).buffer
const load = () => import('./sounds')
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  contexts.length = 0
  nodes.length = 0
  vi.stubGlobal('AudioContext', Context)
  vi.stubGlobal('AudioBufferSourceNode', Node)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a sound in the app’s own page', () => {
  it('is refused until somebody has pressed something, and is heard from then on', async () => {
    const { hearPresses, playSound } = await load()
    hearPresses()
    hearPresses()
    const early = playSound(bytes(), () => {})
    await tick(400)
    expect(await early).toBeNull()
    press('keydown')
    await tick(60_000)
    expect(contexts).toHaveLength(1)
    // Nothing was heard for a while: the sound card is let go of, and taken again with no press.
    expect(contexts[0]!.state).toBe('suspended')
    const over = vi.fn()
    expect(await playSound(bytes(), over)).toMatchObject({ seconds: 0.5 })
    expect(contexts[0]!.state).toBe('running')
    expect(nodes[0]!.connect).toHaveBeenCalledWith(contexts[0]!.destination)
    expect(nodes[0]!.start).toHaveBeenCalledTimes(1)
    await tick(60_000)
    expect(contexts[0]!.state).toBe('running') // it still plays
    nodes[0]!.onended()
    expect(over).toHaveBeenCalledTimes(1)
    await tick(10_000)
    expect(contexts[0]!.state).toBe('suspended')
  })

  it('waits for the next press where one did not count', async () => {
    const { hearPresses, playSound } = await load()
    hearPresses()
    document.body.dispatchEvent(new Event('keydown', { bubbles: true })) // Escape: no press to a browser
    await tick(400)
    press()
    await tick(400)
    expect(await playSound(bytes(), () => {})).not.toBeNull()
  })

  it('is let on by a press in an extension’s page too', async () => {
    const { hearPresses, playSound, pressedInFrame } = await load()
    pressedInFrame() // no extension is heard yet
    expect(contexts).toHaveLength(0)
    hearPresses()
    pressed = true
    pressedInFrame()
    pressed = false
    await tick(400)
    expect(await playSound(bytes(), () => {})).not.toBeNull()
    contexts[0]!.resume = vi.fn(async () => {})
    pressedInFrame()
    expect(contexts[0]!.resume).not.toHaveBeenCalled()
  })

  it('is stopped once', async () => {
    const { hearPresses, playSound } = await load()
    hearPresses()
    press()
    const over = vi.fn()
    const sound = await playSound(bytes(), over)
    sound!.stop()
    sound!.stop()
    nodes[0]!.onended()
    expect(nodes[0]!.stop).toHaveBeenCalledTimes(1)
    expect(over).toHaveBeenCalledTimes(1)
  })

  it('is told apart from what is no sound', async () => {
    const { hearPresses, playSound } = await load()
    hearPresses()
    press()
    await expect(playSound(bytes(0), () => {})).rejects.toThrow('EncodingError')
  })
})
