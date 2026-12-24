// A model whose file does not read: where it stops and why, in the same words for a person and for an AI, and the way
// back to a version that reads.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { brokenSay } from '../../../extensions/model/ai/words.js'
import { Doc } from '../../../extensions/model/doc/doc.js'
import { change } from '../../../extensions/model/doc/edit.js'
import { write } from '../../../extensions/model/doc/format.js'
import { around, faultIn } from '../../../extensions/model/doc/json.js'
import { Library } from '../../../extensions/model/doc/library.js'
import { committed } from '../../../extensions/model/doc/run.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { Steps } from '../../../extensions/model/doc/steps.js'
import { Broken } from '../../../extensions/model/view/broken.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { gitProject } from './git-project.js'
import { project, sceneOf, serve } from './model-kit.js'

const FILE = 'models/lamp/scene.json'
const GOOD = write(sceneOf([{ name: 'Foot', shape: 'cylinder', radius: 0.08 }, { name: 'Arm', shape: 'box', position: [0, 0.2, 0] }], { title: 'Lamp "of the desk"', about: 'A path: C:\\lamps' }))
const BAD = GOOD.replace('"shape": "cylinder"', '"shape: "cylinder"')

afterEach(() => vi.unstubAllGlobals())

describe('a text that is no JSON', () => {
  it('is found out where the browser finds it out, whatever became of it', () => {
    const signs = ['"', ',', ':', '{', '}', '[', ']', '\\', '\n', "'", '/', '0', '.', '-', 'e', ' ', '\t', '//', 'NaN', '\u2028']
    let seed = 7
    const pick = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n
    const parses = (text) => {
      try {
        return JSON.parse(text) !== undefined
      } catch {
        return false
      }
    }
    let broken = 0
    for (let i = 0; i < 3000; i++) {
      const at = pick(GOOD.length)
      const text = [GOOD.slice(0, at) + GOOD.slice(at + 1 + pick(3)), GOOD.slice(0, at) + signs[pick(signs.length)] + GOOD.slice(at), GOOD.slice(0, at)][i % 3]
      const fault = faultIn(text)
      if (!fault !== parses(text)) throw new Error(`differs: ${JSON.stringify(text.slice(Math.max(0, at - 20), at + 20))}`)
      if (fault) broken++
    }
    expect(broken).toBeGreaterThan(1500)
  })

  it('is told in words what is wrong with it', () => {
    const says = (text) => faultIn(text)?.says ?? null
    expect(says('')).toBe('there is nothing in it')
    expect(says('{\n "a": [1, 2')).toBe('the text ends, and the [ of line 2 is not closed')
    expect(says('{"a": 1,}')).toBe('there is a comma too many before the }')
    expect(says('{"a": 1 "b": 2}')).toBe('a comma is missing before "b"')
    expect(says('{"a" 1}')).toBe('a colon is missing after "a"')
    expect(says('{a: 1}')).toBe('a name in double quotes is missing before a')
    expect(says("{\"a\": 'red'}")).toBe("'red' must stand in double quotes")
    expect(says('{"a": [1}')).toBe('a ] is missing before the }')
    expect(says('{"a": }')).toBe('a value is missing before the }')
    expect(says('{"a": .5}')).toBe('.5 is no number here: they are written like 0.5, -2 and 12')
    expect(says('{"a": True}')).toBe('True is written true')
    expect(says('{"a": NaN}')).toBe('NaN is no value of JSON')
    expect(says('{"a": 1, // one\n"b": 2}')).toBe('a name in double quotes is missing before //')
    expect(says('{"a": /* one */ 1}')).toBe('JSON has no comments')
    expect(says('{"a": "C:\\lamps"}')).toBe('"C:\\lamps" has a \\ in it that says nothing: write \\\\')
    expect(says('{"a": "one\ntwo"}')).toBe('"one has no closing quote')
    expect(says('{} {}')).toBe('there is more after its end')
    expect(says('{\n<<<<<<< HEAD\n"a": 1\n=======\n"a": 2\n>>>>>>> run\n}')).toBe('git left both sides of a merge here')
    expect(says('{"a": [1, 2.5e-3, "é", null, {}]}')).toBeNull()
  })

  it('has the lines round it, a long one cut down to what stands near', () => {
    const { at, line } = faultIn(BAD)
    const lines = around(BAD, at)
    expect(lines.map(({ here }) => here)).toEqual([false, false, true, false, false])
    expect(lines[2]).toMatchObject({ n: line, text: BAD.split('\n')[line - 1] })
    const flat = JSON.stringify({ about: 'x'.repeat(3000), objects: [{ name: 'Foot' }], more: 'y'.repeat(3000) }).replace('"name"', '"name')
    const [only] = around(flat, faultIn(flat).at)
    expect(only.text).toHaveLength(102)
    expect(only.text).toMatch(/^…x.*"name:"Foot".*y…$/)
    expect(around('a\r\nb\r\nc', 3).map((one) => one.text)).toEqual(['a', 'b', 'c'])
  })

  it('reads all the same with the sign that some editors put before it', () => {
    expect(readScene(`\ufeff${GOOD}`)).toEqual(readScene(GOOD))
    expect(faultIn(`\ufeff${GOOD}`)).toBeNull()
  })
})

describe('a model whose file does not read', () => {
  async function lab(text = BAD) {
    const own = project({ [FILE]: text })
    serve(own)
    const steps = await Steps.open(own.bridge)
    const library = new Library(own.bridge)
    await library.load()
    const doc = await Doc.open(steps, 'models/lamp')
    const studio = {
      bridge: own.bridge, doc, locked: false, went: 0, go: vi.fn(), draw: vi.fn(),
      attempt: (work) => work(),
      act: async (work) => {
        await work({ steps, library })
        await doc.follow()
      },
    } // prettier-ignore
    const ask = vi.fn()
    const broken = new Broken(studio, ask)
    const see = () => {
      const el = document.createElement('div')
      render(broken.page(), el)
      return el
    }
    const key = (name) => [...see().querySelectorAll('.fd-key')].find((one) => one.textContent === name)
    return { ...own, doc, studio, ask, see, key }
  }

  it('says to an AI what is wrong, with the lines, and what it can do', async () => {
    const { doc } = await lab()
    const [head, ...rest] = brokenSay(doc).split('\n')
    expect(head).toBe(`models/lamp/scene.json does not read: it is not JSON: line ${doc.fault.line}, a colon is missing after "shape: ".`)
    expect(rest.filter((line) => line.startsWith('>'))).toEqual([`> ${doc.fault.line}: ${BAD.split('\n')[doc.fault.line - 1]}`])
    expect(rest.at(-1)).toContain('read with as file')
  })

  it('goes back to how this page had it, word for word, and undo brings the file back', async () => {
    const hand = '{"objects": [{"name": "Foot", "shape": "box"},\n\n  {"name": "Arm"}]}' // as somebody wrote it
    const { bridge, doc, key, see, text } = await lab(hand)
    await bridge.files.write({ folder: 'models', path: 'lamp/scene.json', text: BAD })
    await doc.follow()
    expect(doc.changed).toBe(true)
    expect(see().textContent).toContain('The model had 2 objects when it last read here.')
    key('Go back to a version that reads').click()
    await vi.waitFor(() => expect(doc.problem).toBeNull())
    expect(text(FILE)).toBe(hand)
    await doc.undo()
    expect(text(FILE)).toBe(BAD)
    expect(doc.problem).toContain('not JSON')
  })

  it('goes back to what was made here last, not to what was read first', async () => {
    const { bridge, doc, key, text } = await lab(GOOD)
    await doc.change('Foot: Radius', 'You', (scene) => change(scene, 'Foot', { radius: 0.1 }))
    const last = text(FILE)
    await bridge.files.write({ folder: 'models', path: 'lamp/scene.json', text: last.trimEnd().slice(0, -1) })
    await doc.follow()
    expect(doc.problem).toContain('is not closed')
    key('Go back to a version that reads').click()
    await vi.waitFor(() => expect(text(FILE)).toBe(last))
  })

  it('or to what the last commit has, where git has it', async () => {
    const git = gitProject()
    try {
      const { doc, key, see, studio, text } = await lab()
      studio.bridge.act = git.actOf('model')
      expect(key('Go back to a version that reads')).toBeUndefined() // nothing is committed yet
      await vi.waitFor(async () => expect(await committed(studio.bridge, doc.folder)).toBeNull())
      git.commit({ [FILE]: GOOD })
      const again = await lab()
      again.studio.bridge.act = git.actOf('model')
      again.see()
      await vi.waitFor(() => expect(again.studio.draw).toHaveBeenCalled())
      expect(again.see().textContent).toContain('The last commit has the model with 2 objects.')
      again.key('Go back to a version that reads').click()
      await vi.waitFor(() => expect(again.text(FILE)).toBe(GOOD))
      expect(see().textContent).not.toContain('last commit')
      expect(text(FILE)).toBe(BAD)
    } finally {
      git.remove()
    }
  })

  it('or has the user’s AI mend it; read-only it only says what is wrong', async () => {
    const { ask, key, see, studio } = await lab()
    key('Ask your AI to mend it').click()
    expect(ask.mock.lastCall[0]).toMatch(/^models\/lamp\/scene\.json does not read any more: it is not JSON: line \d+, a colon .* Please mend it\.$/)
    studio.locked = true
    expect(see().querySelectorAll('.fd-key')).toHaveLength(0)
    expect(see().querySelector('[data-here] code').textContent).toContain('"shape: "cylinder"')
    see().querySelector('[aria-label="All models"]').click()
    expect(studio.go).toHaveBeenCalledWith('wall')
  })
})
