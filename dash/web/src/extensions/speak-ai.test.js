// Speak's tools for AIs, on a project in memory and with voices that hum.
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Desk } from '../../../internal/extensions/kit/desk.js'
import { Bench } from '../../../extensions/speak/ai/bench.js'
import { toolsOf } from '../../../extensions/speak/ai/tools.js'
import { speakWorld } from './speak-world.js'

vi.mock('../../../extensions/speak/sound/ogg.js', () => ({ canOgg: async () => true, ogg: async (samples) => new Uint8Array(samples.length / 100) }))

const TALK = `---
cast: Host = Kenzie, Guest = Owen
---
# The talk

Host: Welcome to the shop.

Guest: And who does the work?

## Later

<!-- slower -->

Host: Agents do.
`
let world, tools, crier
// start is a project with these files; use calls a tool as an AI does.
function start(files, how) {
  world = speakWorld(files, how)
  crier = { cry: vi.fn(async () => 'said') }
  const desk = new Desk((call, project, before) => (before ?? new Bench(project, world.engine)).open(call))
  tools = toolsOf(desk, { forge: world.bridge, engine: world.engine, crier })
}
const use = (name, input = {}, by) => tools[name](input, world.call(by))
const file = (name) => world.text(`voice/${name}.md`)

beforeEach(() => start({ 'voice/the-talk.md': TALK }))

describe('what the manifest promises', () => {
  const { tools: promised } = JSON.parse(readFileSync('../extensions/speak/forge-extension.json', 'utf8'))

  it('is there, and nothing else', () => {
    expect(Object.keys(tools).sort()).toEqual(Object.keys(promised).sort())
  })
})

describe('a script', () => {
  it('is read with its numbers, the only one without its name', async () => {
    expect(await use('read_script')).toBe(`voice/the-talk.md: The talk, 3 lines, about 0:04
Who speaks: Host (Kenzie’s voice), Guest (Owen’s voice)

1. Host: Welcome to the shop.
2. Guest: And who does the work?
3. ## Later
4. <!-- slower -->
5. Host: Agents do.`)
    expect(await use('read_script', { script: 'the talk', from: 5 })).toContain('\n\n5. Host: Agents do.')
    for (const script of ['voice/the-talk.md', 'the-talk', '/home/ada/shop/voice/the-talk.md', 'THE TALK']) expect(await use('read_script', { script })).toContain('The talk')
    await expect(use('read_script', { script: 'another' })).rejects.toThrow('There is no script another. There are voice/the-talk.md.')
    await expect(use('read_script', { script: '../../etc/passwd' })).rejects.toThrow('is not in the project')
  })

  it('is written with its people, and says what is hard to follow and what was guessed', async () => {
    start({}, { guesses: ['Tauri'] })
    const said = await use('write_script', { text: `**Host:** Welcome to Tauri.\nAda (laughs): ${'It is good, and '.repeat(12)}done.`, cast: { Host: 'amy' }, name: 'A tour' })
    expect(file('a-tour')).toBe(`---\ncast: Host = Amy, Ada = Kenzie\n---\n# A tour\n\nHost: Welcome to Tauri.\n\nAda: ${'It is good, and '.repeat(12)}done.\n`)
    expect(said).toContain('1. Host: Welcome to Tauri.')
    expect(said).toContain('New here: Ada, with Kenzie’s voice. cast gives others.')
    expect(said).toContain('- line 2: “It is good, and It is good, and It is…” is one sentence of 49 words')
    expect(said).toContain('The voices had to guess Tauri (line 1).')
    await expect(use('write_script', { text: '## Only a part' })).rejects.toThrow('Nothing in it is spoken')
    await expect(use('write_script', { text: 'Hi.', cast: { Host: 'Bob' } })).rejects.toThrow('There is no voice Bob. They are Kenzie, Owen,')
    // Without a name it is called after what it says first.
    await use('write_script', { text: 'Hello there. It is late.' })
    expect(file('hello-there')).toBe('# Hello there\n\nKenzie: Hello there. It is late.\n')
  })

  it('is written anew as one step, and keeps its people and where its sound is', async () => {
    world.put('voice/the-talk.md', TALK.replace('---\n#', 'file: assets/talk.ogg\n---\n#'))
    await use('write_script', { script: 'the-talk', text: 'Guest: Bye.' })
    expect(file('the-talk')).toBe('---\ncast: Host = Kenzie, Guest = Owen\nfile: assets/talk.ogg\n---\n# The talk\n\nGuest: Bye.\n')
    expect(await use('undo')).toBe('Undone: “Write The talk anew”.')
    expect(file('the-talk')).toContain('Agents do.')
  })

  it('is changed by the numbers that were read, all in one step', async () => {
    const said = await use('change_script', {
      step: 'Make it warmer',
      cast: { Ada: 'Simone' },
      changes: [
        { item: 1, was: 'welcome to THE shop', text: 'Guest: Welcome, all of you.', pause: 1.5, add: 'Bob: Hello!\n\nIt is late.' },
        { item: 2, before: 1 },
        { item: 3, delete: true },
        { item: 5, who: 'ada' },
        { item: 0, add: '## Before' },
      ],
    })
    expect(file('the-talk')).toBe(`---
cast: Host = Kenzie, Guest = Owen, Ada = Simone
---
# The talk

## Before

Guest: And who does the work?

Welcome, all of you.

[pause 1.5]

Bob: Hello!

It is late.

<!-- slower -->

Ada: Agents do.
`)
    expect(said).toContain('2. Guest: And who does the work?\n3. Guest: Welcome, all of you. [pause 1.5]\n4. Guest: Bob: Hello!')
    expect(await use('undo')).toBe('Undone: “Make it warmer”.')
    expect(file('the-talk')).toBe(TALK)
    expect(await use('change_script', { changes: [{ item: 1, text: 'Welcome to the shop.' }] })).toContain('Nothing is different.')
  })

  it('is left alone where a change makes no sense', async () => {
    const wrong = [
      [{ item: 2, was: 'And who pays?', text: 'x' }, 'Item 2 is not that any more: nothing was changed. It is now 2. Guest: And who does the work?'],
      [{ item: 9, text: 'x' }, 'There is no item 9: the script has 5'],
      [{ item: 1, before: 9 }, 'There is no item 9'],
      [{ item: 0, text: 'x' }, 'takes only add'],
      [{ item: 3, pause: 1 }, 'Item 3 is the name of a part: nobody says it.'],
      [{ item: 4, who: 'Host' }, 'Item 4 is a note: nobody says it.'],
      [{ item: 1, who: 'Zoe' }, 'Nobody is called Zoe in this script. It has Host (Kenzie’s voice), Guest (Owen’s voice). Add somebody with cast: {"Zoe": "Amy"}.'],
    ]
    for (const [change, why] of wrong) await expect(use('change_script', { changes: [change] })).rejects.toThrow(why)
    expect(file('the-talk')).toBe(TALK)
  })

  it('is told of among the others, with its sound', async () => {
    world.put('voice/b.md', '---\nfile: assets/b.ogg\n---\n# B\n\nAmy: One.\n')
    world.put('assets/b.ogg', new Uint8Array(3))
    await world.bridge.store.set({ key: 'picked', scope: 'project', value: { script: 'the-talk.md', items: [] } })
    expect(await use('scripts')).toBe('voice/b.md: B, 1 line, about 0:01, said by Amy, its sound is assets/b.ogg\nvoice/the-talk.md: The talk, 3 lines, about 0:04, said by Host (Kenzie’s voice), Guest (Owen’s voice), no sound yet. The user has it open')
    world.put('voice/b.md', '---\nfile: assets/b.ogg\n---\n# B\n\nAmy: Two.\n')
    expect(await use('scripts')).toContain('assets/b.ogg, older than the script')
    // Two are there: without a name it is the one that is open.
    expect(await use('read_script')).toContain('The talk')
  })

  it('goes and comes back, and only the one who did something takes it back', async () => {
    await use('delete', { script: 'the talk' }, 'Codex')
    expect(file('the-talk')).toBeNull()
    await expect(use('undo')).rejects.toThrow('You have no step to undo. What the user did, only they take back.')
    expect(await use('undo', { steps: 4 }, 'Codex')).toBe('Undone: “Delete The talk”.')
    expect(file('the-talk')).toBe(TALK)
    await expect(use('delete', {})).rejects.toThrow('Say one: script, or sound.')
  })
})

describe('what it sounds like', () => {
  it('is said in words: what to mend, what was guessed, what is read otherwise', async () => {
    start({ 'voice/a.md': '# A\n\nAmy: Ask Qwen about CTX.\n\nRun it at https://example.invalid.\n', 'voice/words.json': '{"ctx":"context"}' }, { guesses: ['Qwen'] })
    expect(await use('check')).toBe(`voice/a.md: 2 lines, 2 sentences, 8 words, 4 to a sentence.
To mend for the ear:
- line 2: the address https://example.invalid is read out sign by sign: say what is there instead
The voices had to guess Qwen (line 1). If one is a name or a term, tell pronounce how it sounds.
Read out otherwise than written:
- line 1: “Ask Qwen about context.”`)
    expect(await use('check', { lines: [1] })).toContain('1 line, 1 sentence, 4 words')
    world.state = 'away'
    expect(await use('check', { lines: [1] })).toBe('voice/a.md: 1 line, 1 sentence, 4 words, 4 to a sentence.\nNothing in it is hard to follow by ear.\nThe voices are not on this computer yet, so what they would guess is not said here.')
  })

  it('is what the project says, for the words that it says its own way', async () => {
    start({}, { guesses: ['Tauri', 'towree'] })
    expect(await use('pronounce')).toBe('Every word is said as it is written: the project has no way of its own yet.')
    expect(await use('pronounce', { words: { Tauri: ' towree ', CTX: 'context' } })).toBe('How this project says its words, in every script and sound from now on:\n- CTX: context\n- Tauri: towree\nOf what you wrote, towree is guessed again: use plain English words or syllables, such as “cube control”.')
    expect(await use('pronounce', { words: { Tauri: null, gone: null } })).not.toContain('Tauri')
    expect(JSON.parse(world.text('voice/words.json'))).toEqual({ CTX: 'context' })
    expect(await use('undo', { steps: 2 })).toBe('Undone: “Say “Tauri” as it is written”, “Say 2 words another way”.')
  })
})

describe('a sound', () => {
  it('is made of a script, with its captions, and made again in its place', async () => {
    world.put('assets/sounds/old.ogg', new Uint8Array(3))
    expect(await use('record', { captions: 'vtt' })).toBe(`assets/sounds/the-talk.ogg: 0:02, 540 bytes.
Its captions are in assets/sounds/the-talk.vtt.
When each line is said:
- line 1: 0.0 to 0.4 s
- line 2: 0.8 to 1.3 s
- line 5: 1.7 to 1.9 s`)
    expect(world.text('assets/sounds/the-talk.vtt')).toContain('<v Host>Welcome to the shop.')
    expect(file('the-talk')).toContain('file: assets/sounds/the-talk.ogg\ncaptions: vtt\n')
    expect(world.engine.said).toEqual(['s057b: Welcome to the shop.', 'm3: And who does the work?', 's057b: Agents do.'])
    // The same call makes it anew where it is, and only what changed is spoken again.
    await use('change_script', { changes: [{ item: 5, text: 'We do.' }] })
    expect(await use('record')).toContain('Its captions are in assets/sounds/the-talk.vtt.')
    expect(world.engine.said.slice(3)).toEqual(['s057b: We do.'])
  })

  it('is made of some lines, or one for each', async () => {
    expect(await use('record', { lines: [5], file: 'assets/end.wav' })).toContain('assets/end.wav: 0:01')
    expect(file('the-talk')).toBe(TALK) // it is not the script's own
    expect(await use('record', { each: true, file: 'assets/talk' })).toContain('3 sounds')
    expect(world.paths().filter((path) => path.startsWith('assets/talk/'))).toEqual(['assets/talk/01-welcome-to-the-shop.ogg', 'assets/talk/02-and-who-does-the-work.ogg', 'assets/talk/03-agents-do.ogg'])
    expect(file('the-talk')).toContain('file: assets/talk.ogg\nfiles: each line\n')
    await expect(use('record', { lines: [3] })).rejects.toThrow('None of these is spoken.')
  })

  it('is written over another one only when somebody says so', async () => {
    world.put('a.ogg', new Uint8Array(3))
    await expect(use('record', { file: 'a.ogg' })).rejects.toThrow('a.ogg is there already. Say replace: true')
    expect(await use('record', { file: 'a.ogg', replace: true })).toContain('a.ogg: 0:02')
    await expect(use('say', { text: 'Hi.', file: 'a.mp3' })).rejects.toThrow('a sound is saved as .ogg')
  })

  it('is made of a sentence, or of a dialogue', async () => {
    start({}, { guesses: ['Tauri'] })
    expect(await use('say', { text: 'The **tests** are green, Tauri.', voice: 'jack', captions: 'srt' })).toBe(`voice/the-tests-are-green-tauri.ogg: 0:01, 204 bytes.
Its captions are in voice/the-tests-are-green-tauri.srt.
Said by Jack.
The voices had to guess Tauri. If one is a name or a term, tell pronounce how it sounds.`)
    expect(await use('say', { text: 'Ada: Is it done?\n\nBob: It is.' })).toContain('Said by Ada (Kenzie’s voice), Bob (Owen’s voice). Keep a dialogue as a script')
    await expect(use('say', { text: 'Hi.', voice: 'Zoe' })).rejects.toThrow('There is no voice Zoe.')
    await expect(use('say', { text: ' ' })).rejects.toThrow('There is nothing in it to say.')
  })

  it('waits for the voices, and says how far they are', async () => {
    world.state = 'none'
    await expect(use('record')).rejects.toThrow('The voices are not on this computer yet. The user gets them on Speak’s page: one key, 111 MB, once.')
    world.state = 'getting'
    await expect(use('say', { text: 'Hi.' })).rejects.toThrow('The voices are still arriving on this computer: 40 MB of 111 MB.')
    expect(await use('voices')).toContain('They are not on this computer yet')
  })

  it('goes on in the app’s status bar while it takes long, where the user stops it', async () => {
    vi.useFakeTimers()
    let go
    world.engine.hold = new Promise((done) => (go = done))
    const made = use('record').catch((error) => error.message)
    await vi.advanceTimersByTimeAsync(1600)
    expect(world.jobs).toEqual([{ text: 'Making the-talk.ogg', done: 0, over: false }])
    await world.emit('jobs.stop', { id: 1 })
    go()
    await vi.advanceTimersByTimeAsync(10)
    vi.useRealTimers()
    expect(await made).toBe('The user stopped it.')
    expect([world.jobs[0].over, world.has('voice/the-talk.ogg')]).toEqual([true, false])
  })

  it('goes when it is asked for', async () => {
    world.put('assets/a.ogg', new Uint8Array(3))
    expect(await use('delete', { sound: 'a.ogg' })).toContain('assets/a.ogg is deleted.')
    expect(world.has('assets/a.ogg')).toBe(false)
    await expect(use('delete', { sound: 'b.ogg' })).rejects.toThrow('There is no sound b.ogg in the project.')
  })
})

describe('the user', () => {
  it('has something before them that an AI can ask for', async () => {
    const before = (value) => world.bridge.store.set({ key: 'picked', scope: 'project', value })
    expect(await use('selection')).toBe('The user has no script open.')
    await before({ script: 'the-talk.md', items: [1, 3] })
    expect(await use('selection')).toBe('The user has voice/the-talk.md open, with this picked:\n1. Host: Welcome to the shop.\n3. ## Later')
    await before({ script: 'the-talk.md', items: [2], at: true })
    expect(await use('selection')).toContain('with this under their hands:\n2. Guest')
    await before({ script: 'the-talk.md', items: [] })
    expect(await use('selection')).toContain('with nothing picked.\n\nvoice/the-talk.md: The talk')
    await before({ reading: 'docs/plan.md' })
    expect(await use('selection')).toBe('The user has docs/plan.md read aloud to them.')
  })

  it('hears what an AI has to tell, or reads it', async () => {
    expect(await use('tell', { text: 'It is done.', voice: 'Jack' })).toBe('The user hears it now.')
    expect(crier.cry).toHaveBeenCalledWith('ai', 'It is done.', { voice: 'd13' })
    crier.cry.mockResolvedValue('off')
    expect(await use('tell', { text: 'It is done.' })).toContain('It was shown, not said: the user has not switched on')
    expect(world.toasts).toEqual([{ title: 'It is done.', description: 'Claude' }])
    crier.cry.mockResolvedValue('later')
    expect(await use('tell', { text: 'More.' })).toBe('The user is listening to something. They hear it after that.')
    expect(world.toasts).toHaveLength(1)
  })

  it('gets a key that opens a script, or a document to listen to', async () => {
    await use('show')
    await use('show', { file: 'docs/plan.md' })
    expect(world.opened).toEqual([{ panel: 'speak', context: { script: 'the-talk.md' } }, { panel: 'speak', context: { file: 'docs/plan.md' } }])
  })
})
