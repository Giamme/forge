// The lines behind what the map says, in the panel under it: a file as it is or was, and what changed in it; also of the
// files that have no place on the map. The commits are real ones, in a small repository of their own.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { Code } from '../../../internal/extensions/builtin/architecture/view/code.js'
import { holds, piecesOf } from '../../../internal/extensions/builtin/architecture/view/diff.js'
import { Inspector } from '../../../internal/extensions/builtin/architecture/view/inspector.js'
import { MapView } from '../../../internal/extensions/builtin/architecture/view/map.js'
import { Studio } from '../../../internal/extensions/builtin/architecture/view/studio.js'
import { oddIn, spelled } from '../../../internal/extensions/builtin/architecture/read/hidden.js'
import * as github from '../../../internal/extensions/builtin/github/hub/hidden.js'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge, tinyRepo } from './git-bridge.js'

const repo = tinyRepo()
const at = {}
beforeAll(() => {
  at.first = repo.commit({ 'web/page.js': 'export const page = 1\n', 'core/sum.js': 'export const sum = 1\n', 'README.md': 'A shop\n', 'docs/logo.png': 'a\0b', 'docs/old.md': 'Old words\n' }, 'First')
  at.words = repo.commit({ 'README.md': 'A new shop\n', 'docs/logo.png': 'a\0c', 'docs/old.md': null, 'docs/plan.md': 'A plan\n' }, 'Words')
  at.code = repo.commit({ 'web/page.js': 'export const page = 2\n', 'README.md': 'A shop again\n' }, 'Code')
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {} }))
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Element.prototype.scrollIntoView = () => {}
  HTMLCanvasElement.prototype.getContext = () => ({ measureText: (text) => ({ width: text.length * 6 }), clearRect() {}, fillRect() {}, getImageData: () => ({ data: [40, 50, 60, 255] }) })
}, 30_000)
afterAll(() => {
  repo.end()
  vi.unstubAllGlobals()
})

let studio
let code
let beside
beforeEach(async () => {
  const { bridge } = fakeBridge()
  studio = new Studio({ ...bridge, ...gitBridge(repo.folder, manifest), ui: { ...bridge.ui, toast: async () => {} } }, { paint: () => {} })
  studio.map = new MapView(document.createElement('div'), { look: () => studio.look() })
  studio.map.now = () => {} // nothing is painted here
  code = new Code(studio, document.createElement('div'))
  // What the page adds to it (main.js).
  Object.assign(studio, { sight: vi.fn(), peek: (spot) => code.open(spot) })
  beside = new Inspector(studio, document.createElement('div'))
  await studio.open({ id: 'p1', name: 'shop' })
})
afterEach(() => studio.clear())
const compare = (from, to) => studio.compareWith({ from, to, title: 'What came', called: ['then', 'now'] })
const pane = () => {
  beside.draw()
  return beside.el
}
const shown = async () => {
  await vi.waitFor(() => expect(code.at.text ?? code.at.problem ?? code.at.same).toBeTruthy())
  code.draw()
  return code.at
}
const written = () => [...code.el.querySelectorAll('.l')].map((one) => one.textContent.trimEnd())

describe('what changed beside the map', () => {
  it('is listed where nothing on it did, and each file opens', async () => {
    await compare(at.first, at.words)
    expect(studio.compare.headline).toBe('The architecture stays as it is')
    const text = pane().textContent
    expect(text).toContain('nothing on the map')
    expect(text).not.toContain('hold the same code')
    const section = [...beside.el.querySelectorAll('details')].find((one) => one.textContent.includes('Not on the map'))
    expect(section.open).toBe(true)
    const files = [...section.querySelectorAll('.use')]
    expect(files.map((one) => `${one.dataset.was} ${one.title}`)).toEqual(['changed README.md', 'changed docs/logo.png', 'gone docs/old.md', 'new docs/plan.md'])
    files[0].click()
    await shown()
    expect(written()).toEqual(['1−A shop', '1+A new shop'])
    files[2].click()
    expect(await shown()).toMatchObject({ view: 'before', text: 'Old words\n' })
    files[3].click()
    expect(await shown()).toMatchObject({ view: 'after', text: 'A plan\n' })
  })
  it('has nothing to show of a picture, and says so until one looks at another', async () => {
    await compare(at.first, at.words)
    await code.open({ path: 'docs/logo.png' })
    expect(code.at).toMatchObject({ view: 'diff', text: null, problem: 'It changed, but there is no text in it to show.' })
    await code.set('before')
    expect(code.at).toMatchObject({ text: null, problem: 'There is no text in this file to show.' })
    await code.open({ path: 'README.md' })
    await code.set('before')
    expect(code.at).toMatchObject({ text: 'A shop\n', problem: null })
  })
  it('stands closed under what did', async () => {
    await compare(at.words, at.code)
    const sections = [...pane().querySelectorAll('details')].map((one) => [one.querySelector('summary').firstChild.nextSibling.textContent.trim(), one.open])
    expect(sections).toEqual([['Changed', true], ['Not on the map', false]])
    expect(beside.el.querySelector('[title="README.md"]').textContent).toBe('README.md+1 −1')
  })
  it('says that two versions are the same only where they are', async () => {
    await compare(at.code, at.code)
    expect(pane().textContent).toContain('The two versions hold the same code.')
    expect(studio.compare.headline).toBe('Nothing changed')
  })
})

describe('what changed in a file', () => {
  const DIFF = `diff --git a/sum.js b/sum.js
index 1..2 100644
--- a/sum.js
+++ b/sum.js
@@ -1,3 +1,4 @@
 /* The sum
-of two */
+of two, or
+of three */
 const a = 'one'
@@ -40,2 +41,1 @@ export function sum(a, b) {
-  return a + b // both
   return 1
\\ No newline at end of file
`
  const read = (pieces) => pieces.map(({ words, lines }) => [words, ...lines.map(({ was, n, ink }) => `${{ new: '+', gone: '-' }[was] ?? ' '}${n} ${ink.map(([text, what]) => (what ? `<${what} ${text}>` : text)).join('')}`)])
  it('stands in pieces, each line with the number it has in its own version and in the inks of that', () => {
    const pieces = piecesOf('sum.js', DIFF)
    expect(read(pieces)).toEqual([
      ['', ' 1 <quiet /* The sum>', '-2 <quiet of two */>', '+2 <quiet of two, or>', '+3 <quiet of three */>', " 4 <word const> a = <text 'one'>"],
      ['export function sum(a, b) {', '-40   <word return> a + b <quiet // both>', ' 41   <word return> <number 1>'],
    ])
    expect([holds(pieces, 3), holds(pieces, 40), holds(pieces, 40, 'before'), holds(pieces, 20)]).toEqual([true, false, true, false])
    expect(piecesOf('sum.js', '')).toEqual([])
    expect(piecesOf('sum.js', "@@ -9,1 +9,1 @@ import { a } from './a.js'\n-1\n+2").map(({ words }) => words)).toEqual([''])
  })
  it('counts an empty line, though git leaves it quite empty when it is told to', () => {
    const [{ lines }] = piecesOf('sum.js', '@@ -1,5 +1,5 @@\n a\n\n-b\n+c\n\n d\n')
    expect(lines.map(({ was, n }) => `${was} ${n}`)).toEqual([' 1', ' 2', 'gone 3', 'new 3', ' 4', ' 5'])
  })
  it('opens at a line that did not change in the file as it is, and tells of one that only moved', async () => {
    const lines = (n) => Array.from({ length: 60 }, (_, i) => `export const a${i} = ${i === 50 ? n : i}\n`).join('')
    const one = repo.commit({ 'core/long.js': lines(0), 'core/old.js': 'export const old = 1\n' }, 'Long')
    const two = repo.commit({ 'core/long.js': lines(1), 'core/old.js': null, 'core/new.js': 'export const old = 1\n' }, 'Changed')
    await compare(one, two)
    await code.open({ path: 'core/long.js', line: 4 })
    expect(await shown()).toMatchObject({ view: 'after', line: 4 })
    expect(code.el.querySelector('[data-here]').textContent).toContain('export const a3 = 3')
    await code.set('diff')
    await shown()
    expect([code.at.view, code.el.querySelector('.gap').textContent, written()[0], written().length]).toEqual(['diff', expect.any(String), '48 export const a47 = 47'.replace(' ', ''), 8])
    await code.open({ path: 'core/new.js' })
    expect(await shown()).toMatchObject({ same: 'It was core/old.js.' })
    expect(code.el.querySelector('fd-empty').getAttribute('heading')).toBe('The same lines as before')
  })
})

describe('letters that do not show', () => {
  const TURNED = 'if (isAdmin\u202e \u2066// only for them\u2069 \u2066) go()'
  it('stand in a file by their numbers, and over it a word leads to the first', async () => {
    const one = repo.commit({ 'core/pay.js': `\ufeffexport const a = 1\n${TURNED}\nconst p\u0430y = 'x'\n` }, 'Turned')
    await compare(at.first, one)
    await code.open({ path: 'core/pay.js' })
    expect(await shown()).toMatchObject({ view: 'after', odd: { line: 2 } })
    // The mark that begins the file is none of them.
    expect(written()).toEqual(['1export const a = 1', '2if (isAdminU+202E U+2066// only for themU+2069 U+2066) go()', "3const p\u0430y = 'x'"])
    const word = code.el.querySelector('.odds')
    expect(word.textContent).toContain('Hidden letters stand here by their numbers: U+202E, U+2066, U+2069. Underlined ones only look like ours: \u0430.')
    expect([...code.el.querySelectorAll('.l .odd')].map((odd) => [odd.localName, odd.title.split(':')[0]])).toEqual([...Array.from({ length: 4 }, () => ['abbr', 'It turns the letters around it']), ['u', 'U+0430, of another alphabet']])
    word.querySelector('button').click()
    expect(code.el.querySelector('[data-here] > i').textContent).toBe('2')
  })
  it('are told of a change where they stay or are new, not where they go', async () => {
    const one = repo.commit({ 'core/odd.js': `const a = 1\nconst b = '\u200b'\n` }, 'One')
    const two = repo.commit({ 'core/odd.js': `${TURNED}\nconst b = 2\n` }, 'Two')
    await compare(one, two)
    await code.open({ path: 'core/odd.js' })
    expect(await shown()).toMatchObject({ view: 'diff', odd: { line: 1, words: expect.stringMatching(/by their numbers: U\+202E, U\+2066, U\+2069\.$/) } })
    expect(written()).toContain("2−const b = 'U+200B'")
    await compare(two, repo.commit({ 'core/odd.js': 'const a = 1\nconst b = 2\n' }, 'Three'))
    await code.open({ path: 'core/odd.js' })
    expect(await shown()).toMatchObject({ view: 'diff', odd: null })
    expect(code.el.querySelector('.odds')).toBeNull()
  })
  it('are the same ones as on GitHub’s page', () => {
    const lines = [TURNED, 'a\u200bb c\u200dd \u001b[8m a\rb', 'x\ufe00\ufe01 😀\ufe0f\ufe01', '👩\u200d💻 1\ufe0f\u20e3', 'const p\u0430y = \u202e1', 'Привет, мир', 'a line\r', 'a\u200b'.repeat(200)]
    expect(lines.map(spelled)).toEqual(lines.map(github.spelled))
    expect(lines.map(oddIn)).toEqual(lines.map(github.oddIn))
  })
})

describe('the lines of a file on the map', () => {
  it('are those of now, or what changed in them', async () => {
    await code.open({ path: 'web/page.js', line: 1 })
    expect(await shown()).toMatchObject({ view: 'after', changed: false, text: 'export const page = 2\n' })
    await compare(at.first, at.code)
    code.draw()
    // It was opened to show something of another map.
    expect(code.at).toBeNull()
    await code.open({ path: 'web/page.js', line: 1 })
    expect(await shown()).toMatchObject({ view: 'diff', changed: true })
    expect(written()).toEqual(['1−export const page = 1', '1+export const page = 2'])
    expect(code.el.querySelector('[data-here]').dataset.was).toBe('new')
    await code.open({ path: 'core/sum.js' })
    expect(await shown()).toMatchObject({ view: 'after', changed: false, text: 'export const sum = 1\n' })
  })
})
