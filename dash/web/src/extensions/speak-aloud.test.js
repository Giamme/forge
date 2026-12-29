// What Forge says aloud by itself: the sentences, and when somebody hears them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Crier } from '../../../extensions/speak/aloud/crier.js'
import { brief, EVENTS } from '../../../extensions/speak/aloud/news.js'
import { keepAloud, readAloud } from '../../../extensions/speak/aloud/settings.js'
import { speakWorld } from './speak-world.js'

const RUN = {
  goal: 'Add a `discount` field to the checkout.\nIt takes one code.',
  tasks: [
    { id: 'field', status: 'PASS' },
    { id: 'api', status: 'NEEDS_INPUT', needs_input: 'The implementer asked:\n\nMay a code be used **twice**?\nI would say no.' },
  ],
}

describe('what is said', () => {
  const says = (name, data, run) => EVENTS[name](data, run).text

  it('is how a run ended, and how far it came', () => {
    const done = { ...RUN, tasks: RUN.tasks.map((task) => ({ ...task, status: 'MERGED' })) }
    expect(EVENTS['run.ended']({ goal: RUN.goal, outcome: 'finished' }, done)).toEqual({ kind: 'ended', text: 'The run, Add a discount field to the checkout, has ended. Both tasks are done.' })
    expect(says('run.ended', { goal: RUN.goal, outcome: 'failed' }, { ...RUN, verification: { status: 'FAIL' } })).toBe('The run, Add a discount field to the checkout, has failed. 1 of 2 tasks is done. The tests fail.')
    expect(says('run.ended', { outcome: 'finished' }, { tasks: [{ status: 'NOCHANGES' }], final_review: { verdict: 'FAIL' } })).toBe('A run has ended. Its task is done. The final review found something to mend.')
    expect(says('run.ended', { goal: 'Tidy up', outcome: 'stopped' }, null)).toBe('The run, Tidy up, was stopped.')
    expect(says('run.ended', { goal: 'X', outcome: 'stopped' }, { tasks: [{ status: 'FAIL' }, {}, {}] })).toBe('The run, X, was stopped. None of its tasks is done.')
  })

  it('is what a run waits for, with its question', () => {
    expect(EVENTS['task.needs_you']({ task: 'api', which: 'question' }, RUN)).toEqual({ kind: 'needs', text: 'The run, Add a discount field to the checkout, has a question for you. May a code be used twice?' })
    expect(says('task.needs_you', { task: 'api', which: 'decision' }, { goal: 'X', tasks: [{ id: 'api', decision: { text: 'Two ways are open.' } }] })).toBe('The run, X, needs a decision of yours. Two ways are open.')
    expect(says('task.needs_you', { task: 'gone', which: 'person' }, null)).toBe('A run waits for you.')
    // A part of a task that was split goes by its path, and stands under that task.
    const parts = [{ id: 'cart-code', needs_input: 'Round up or down?' }, { id: 'cart-tests' }]
    expect(says('task.needs_you', { task: 'cart/cart-code', which: 'question' }, { goal: 'X', tasks: [{ id: 'cart', decomposition: { tasks: parts } }] })).toBe('The run, X, has a question for you. Round up or down?')
    expect(says('task.needs_you', { task: 'cart/gone', which: 'question' }, { goal: 'X', tasks: [{ id: 'cart' }] })).toBe('The run, X, has a question for you.')
    expect(EVENTS['plan.ready']({ goal: 'Add a field', tasks: 3 })).toEqual({ kind: 'needs', text: 'The plan for Add a field is ready, with 3 tasks. It starts once you approve it.' })
  })

  it('is short', () => {
    expect(brief('One is here. Two is here. Three is here.', 26)).toBe('One is here. Two is here.')
    expect(brief(`${'word '.repeat(30)}end`, 22)).toBe('word word word word')
    expect(brief('## A *plan*\n- to  do it', 90)).toBe('A plan - to do it')
  })
})

describe('when it is heard', () => {
  let world, crier, played, refuses
  const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
  const over = async () => {
    played.at(-1).onended()
    await tick()
  }
  const cry = (...what) => {
    const out = { how: null }
    crier.cry(...what).then((how) => (out.how = how))
    return out
  }

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:1', revokeObjectURL: () => {} })
    world = speakWorld({}, { runs: { r1: RUN } })
    played = []
    refuses = null
    const take = () => ({ currentTime: 0, play: async function () { if (refuses) throw refuses; played.push(this) } })
    crier = new Crier(world.bridge, world.engine, { players: { take, give: () => {} } })
    await keepAloud(world.bridge.store, { ...(await readAloud(world.bridge.store)), ai: true, needs: true })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('is when the person wants it, one thing after the other', async () => {
    expect(await crier.cry('ended', 'A run has ended.')).toBe('off')
    const [one, two] = [cry('ai', 'One.'), cry('ai', 'Two.', { voice: 'm3' })]
    await tick(400)
    expect([world.engine.said, played.length, one.how, two.how]).toEqual([['d03: One.', 'm3: Two.'], 1, 'said', null])
    await over()
    await tick(700)
    expect(played).toHaveLength(1)
    await tick(200)
    expect([played.length, two.how]).toEqual([2, 'said'])
    await over()
    expect(crier).toMatchObject({ lines: [], speaker: { state: 'still' } })
    // And the next one, later.
    const three = cry('ai', 'Three.')
    await tick(400)
    expect(three.how).toBe('said')
  })

  it('is after what they listen to on Speak’s page', async () => {
    let listens = true
    world.bridge.bus.send = async ({ topic, data }) => {
      if (topic === 'listens?' && listens) world.emit('bus.message', { topic: 'listens', data })
    }
    const one = cry('ai', 'One.')
    await tick(10)
    expect([one.how, played.length]).toEqual(['later', 0])
    const two = cry('ai', 'Two.')
    await tick(4000)
    expect([two.how, played.length]).toEqual(['later', 0])
    listens = false
    await tick(2400)
    expect(played).toHaveLength(1)
  })

  it('is never where nobody wants to hear it any more', async () => {
    world.bridge.bus.send = async ({ data }) => void world.emit('bus.message', { topic: 'listens', data })
    cry('ai', 'One.')
    await tick(11 * 60_000)
    expect([crier.lines, crier.waits, played.length]).toEqual([[], null, 0])
  })

  it('is not before the first click, nor without the voices: whoever asks is told', async () => {
    refuses = Object.assign(new Error('play() failed'), { name: 'NotAllowedError' })
    const [one, two] = [cry('ai', 'One.'), cry('ai', 'Two.')]
    await tick(400)
    expect([one.how, two.how, crier.lines, crier.speaker.state]).toEqual(['still', 'still', [], 'still'])
    refuses = null
    world.engine.wrong = 'The voices stopped'
    const three = cry('ai', 'Three.')
    await tick(400)
    expect([three.how, crier.lines]).toEqual(['wrong', []])
    world.state = 'none'
    expect(await crier.cry('ai', 'Four.')).toBe('away')
  })

  it('is what happens to a run, of the kinds that are wanted', async () => {
    crier.event('task.needs_you', { run: 'r1', task: 'api', which: 'question' })
    crier.event('run.ended', { run: 'gone', goal: 'X', outcome: 'finished' })
    await tick(400)
    expect(world.engine.said).toEqual(['d03: The run, Add a discount field to the checkout, has a question for you. May a code be used twice?'])
  })
})
