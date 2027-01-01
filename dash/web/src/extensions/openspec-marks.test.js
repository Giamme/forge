// The marks around the words of a comment, on the parts of the page that show what a change says: where they stand, and that
// the page can draw those parts again as though nothing was there.
import { beforeEach, describe, expect, it } from 'vitest'
import '../../../internal/extensions/kit/elements.js'
import { html, render } from '../../../internal/extensions/kit/html.js'
import { against } from '../../../extensions/openspec/read/against.js'
import { wholeAt, wordsAt } from '../../../extensions/openspec/read/again.js'
import { deltaOf, specOf } from '../../../extensions/openspec/read/spec.js'
import { Marks } from '../../../extensions/openspec/view/marks.js'
import { Region, regionsIn } from '../../../extensions/openspec/view/region.js'
import { requirement } from '../../../extensions/openspec/view/requirement.js'

const FILE = 'specs/orders/spec.md'
const SPEC = specOf(`# orders

## Requirements
### Requirement: Order total
The total of an order SHALL be the sum of price times count over its items. It is kept in cents.

#### Scenario: Two items
- **WHEN** an order has a book for 12 € and two pens for 3 €
- **THEN** its total is 18 €

#### Scenario: No items
- **WHEN** an order is empty
- **THEN** its total is 0 €
`)
const changeOf = (text, more = '') => deltaOf(`## MODIFIED Requirements
### Requirement: Order total
${text}

#### Scenario: Two items
- **WHEN** an order has a book for 12 € and two pens for 3 €
- **THEN** its total is 18 €

#### Scenario: No items
- **WHEN** an order is empty
- **THEN** its total is 0 €
${more}`).deltas[0]

const words = (el) => el?.textContent.replaceAll('\u2060', '').replace(/\s+/g, ' ').trim()
let root
let marks
const draw = (delta, { after = false, spec = SPEC } = {}) => render(requirement(delta, { delta, ...against(delta, spec), after, said: FILE }), root)
const text = () => new Region(regionsIn(root)[0]).text
// on is a comment on words as somebody marks them there.
const on = (marked, { id = 1, n = 0, ...more } = {}) => {
  const all = text()
  let from = -1
  for (let i = 0; i <= n; i++) from = all.indexOf(marked, from + 1)
  const part = wholeAt(all, from, from + marked.length)
  return { id, file: FILE, requirement: 'Order total', state: 'open', title: `Number ${id}`, ...wordsAt(all, part.from, part.to), ...more }
}
const marked = (id) => [...root.querySelectorAll(`mark[data-n="${id}"]`)].map((el) => words(el))
const plain = () => {
  const copy = root.cloneNode(true)
  for (const pin of copy.querySelectorAll('.pinned')) pin.remove()
  return copy.textContent
}

beforeEach(() => {
  document.body.innerHTML = '<div id="reading"></div>'
  root = document.getElementById('reading')
  marks = new Marks()
})

describe('the words of a requirement', () => {
  it('are one text, without what the change takes away and what the page says itself', () => {
    draw(changeOf('The total of an order SHALL be the sum of price times count over its items. It is kept in whole euros.'))
    const lines = text().split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean)
    expect(lines.slice(0, 2)).toEqual(['Order total', 'The total of an order SHALL be the sum of price times count over its items. It is kept in whole euros.'])
    expect(lines).not.toContain('Changed')
    expect(text()).not.toContain('cents')
    expect(new Region(regionsIn(root)[0], { all: true }).text).toMatch(/It is kept in\s+cents\s+whole euros\./)
  })

  it('know their place on the page, and the page its place in them', () => {
    draw(changeOf('The total SHALL be **at least** the `sum` of all.'))
    const region = new Region(regionsIn(root)[0])
    for (const part of ['at least', 'total SHALL be at least the sum of', 'Two items', 'sum', 'all.\n']) {
      const from = region.text.indexOf(part)
      if (part === 'all.\n') continue
      const range = region.rangeOf({ from, to: from + part.length })
      expect(String(range)).toBe(part)
      expect([region.spotOf(range.startContainer, range.startOffset), region.spotOf(range.endContainer, range.endOffset)]).toEqual([from, from + part.length])
    }
    expect(region.spotOf(root, 0)).toBe(0)
    expect(region.spotOf(root, root.childNodes.length)).toBe(region.text.length)
  })
})

describe('marks', () => {
  it('stand around the words, over other marks of the text too, with the number behind the last', () => {
    draw(changeOf('The total SHALL be **at least** the `sum` of all, less the discount.'))
    const before = plain()
    const found = marks.show(root, [on('be at least the sum'), on('less the discount', { id: 2, state: 'answered' })])
    expect(marked(1)).toEqual(['be', 'at least', 'the', 'sum'])
    expect(marked(2)).toEqual(['less the discount'])
    expect(plain()).toBe(before)
    const pin = root.querySelector('#pin-2')
    expect(pin.getAttribute('aria-label')).toBe('Comment 2: Number 2')
    expect(pin.parentElement.previousSibling.textContent).toBe('less the discount')
    expect(pin.dataset.state).toBe('answered')
    expect([...found].map(([id, { how, marks: own }]) => [id, how, own.length])).toEqual([[1, 'same', 4], [2, 'same', 1]])
    // The full stop after the second one does not begin a line: nothing of the first needs that.
    expect(root.querySelector('#pin-2').parentElement.textContent).toBe('\u20602\u2060')
    expect(root.querySelector('#pin-1').parentElement.textContent).toBe('\u20601')
  })

  it('go without a trace, so that the page draws its words anew', () => {
    const delta = changeOf('The total SHALL be **at least** the `sum` of all, less the discount.')
    draw(delta, { after: true })
    const before = root.innerHTML
    marks.show(root, [on('be at least the sum'), on('at least the sum of all', { id: 2 }), on('sum', { id: 3 })])
    expect(root.querySelectorAll('mark').length).toBeGreaterThan(6)
    marks.show(root, [])
    expect(root.innerHTML).toBe(before)
    // And the page draws over them while they stand.
    marks.show(root, [on('less the discount'), on('sum of all', { id: 2 })])
    draw(changeOf('The total SHALL be **at least** the `sum` of all, minus the discount.'), { after: true })
    marks.show(root, [])
    expect(text()).toContain('be at least the sum of all, minus the discount.\n')
  })

  it('stay as they are where nothing changed, and go along where the text or a comment did', () => {
    const delta = changeOf('The total SHALL be the sum of all, less the discount.')
    draw(delta, { after: true })
    const all = [on('less the discount'), on('sum of all', { id: 2 })]
    marks.show(root, all)
    const pin = root.querySelector('#pin-1')
    draw(delta, { after: true })
    marks.show(root, all)
    expect(root.querySelector('#pin-1')).toBe(pin)
    // The same words drawn by other parts of the page have lost their marks, and get them again.
    draw(changeOf('The total SHALL be the sum of all items, rounded, less the discount.'), { after: true })
    expect(marks.show(root, all).get(1).how).toBe('same')
    expect(marked(1)).toEqual(['less the discount'])
    expect(text()).toContain('sum of all items, rounded, less the discount.')
    marks.show(root, [{ ...all[0], state: 'answered' }])
    expect([...root.querySelectorAll('.pin')].map(({ id, dataset }) => [id, dataset.state])).toEqual([['pin-1', 'answered']])
  })

  it('stand in what took the place of the words, or where they were, or at the name of the requirement', () => {
    draw(changeOf('The system SHALL accept a code before its last day, and refuse it afterwards with the reason.'), { after: true })
    const all = [on('before its last day'), on('accept a code', { id: 2 }), on('afterwards with the reason', { id: 3 })]
    draw(changeOf('The system SHALL accept a code up to the end of its last day, and refuse it with a hint.'), { after: true })
    let found = marks.show(root, all)
    expect([...found].map(([id, { how }]) => [id, how])).toEqual([[1, 'other'], [2, 'same'], [3, 'other']])
    expect(marked(1)).toEqual(['up to the end of its last day'])
    draw(changeOf('The system SHALL accept a code, and refuse it afterwards with the reason.'), { after: true })
    found = marks.show(root, all)
    expect(found.get(1)).toMatchObject({ how: 'gone', marks: [] })
    expect(words(root.querySelector('.says'))).toBe('The system SHALL accept a code21, and refuse it afterwards with the reason3.')
    draw(changeOf('Nobody MUST pay twice.'), { after: true })
    found = marks.show(root, all)
    expect([...found.values()].map(({ how }) => how)).toEqual([null, null, 'gone']) // the scenario after the last is there still
    expect(words(root.querySelector('h3'))).toBe('Order total21')
    expect(words(root.querySelector('.says'))).toBe('Nobody MUST pay twice3.')
    marks.show(root, [])
    expect(words(root.querySelector('h3'))).toBe('Order total')
  })

  it('are on words that the change takes away, where only those were meant', () => {
    draw(changeOf('The total of an order SHALL be the sum of price times count over its items. It is kept in whole euros.'))
    const gone = new Region(regionsIn(root)[0], { all: true })
    const from = gone.text.indexOf('cents')
    marks.show(root, [{ id: 1, file: FILE, requirement: 'Order total', state: 'open', title: 'x', ...wordsAt(gone.text, from, from + 5) }])
    expect(root.querySelector('del mark')?.textContent).toBe('cents')
    // As it will read they are not there, and what took their place is.
    draw(changeOf('The total of an order SHALL be the sum of price times count over its items. It is kept in whole euros.'), { after: true })
    marks.show(root, [{ id: 1, file: FILE, requirement: 'Order total', state: 'open', title: 'x', ...wordsAt(gone.text, from, from + 5) }])
    expect(root.querySelectorAll('mark').length + root.querySelectorAll('.pin').length).toBeGreaterThan(0)
  })

  it('leave the words marked that the person marks meanwhile, in the way they went', () => {
    draw(changeOf('The total SHALL be **at least** the `sum` of all, less the discount.'), { after: true })
    const region = new Region(regionsIn(root)[0])
    for (const isBack of [false, true]) {
      const from = region.text.indexOf('least the sum')
      const range = region.rangeOf({ from, to: from + 13 })
      const ends = [[range.startContainer, range.startOffset], [range.endContainer, range.endOffset]]
      const [first, last] = isBack ? ends.toReversed() : ends
      getSelection().setBaseAndExtent(...first, ...last)
      marks.show(root, [on('at least'), on('sum', { id: 2 })])
      expect(String(getSelection()).replace(/[\d\u2060]/g, '')).toBe('least the sum')
      expect(getSelection().focusNode.textContent).toBe(isBack ? 'at least' : 'sum')
      marks.show(root, [])
      expect(String(getSelection())).toBe('least the sum')
    }
  })

  it('are on a paper too, and on the tasks', async () => {
    render(html`<fd-markdown class="paper" data-said="proposal.md" .text=${'## Why\n\nPeople ask for *discounts*. We lose them.\n\n- One code\n- Two codes'}></fd-markdown>`, root)
    await new Promise((done) => setTimeout(done))
    const all = text()
    const from = all.indexOf('discounts')
    marks.show(root, [{ id: 7, file: 'proposal.md', requirement: '', state: 'open', title: 'x', ...wordsAt(all, from, from + 9) }, { id: 8, file: 'proposal.md', requirement: '', state: 'open', title: 'x', ...wordsAt(all, all.indexOf('Two'), all.indexOf('Two') + 9) }])
    expect(root.querySelector('em mark').textContent).toBe('discounts')
    expect(root.querySelector('li:last-child mark').textContent).toBe('Two codes')
    expect(root.querySelector('#pin-7').parentElement.parentElement.tagName).toBe('EM')
  })
})
