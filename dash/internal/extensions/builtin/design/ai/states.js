// states.js: a page that shows a component in every way that it can be: a row for each variant, a column for each state. The copies
// on it are copies like any other and follow the component; what a rule says of a state is said there once more, for a copy to
// look so while nobody points at it.
import * as css from '../doc/css.js'
import { markupOf } from '../doc/components.js'
import { asWords } from '../doc/dress.js'
import { isPlain } from '../doc/guise.js'
import { componentOf, homeOf } from '../doc/home.js'
import { systemSheets } from '../doc/links.js'
import { classes, elements, escapeText, Page, setAttr, value, walk } from '../doc/markup.js'
import { classesIn } from '../doc/selector.js'
import { selectorOf, wrapOf } from '../doc/style.js'
import { SAYS } from '../view/states.js'
import { guiseSay } from './variants.js'

const FILE = 'frames/states.html'
const ASKS = /:(hover|focus-visible|focus-within|focus|active)(?![\w-])/g
const SHOWN = { hover: 'hover', active: 'active', focus: 'focus', 'focus-visible': 'focus', 'focus-within': 'focus' }

// copyAs is the HTML of a copy that is a variant, and off where that is asked for.
function copyAs(board, one, guise, isOff) {
  let page = Page.of(markupOf(one, FILE, board))
  const say = (name, to) => (page = page.edit(setAttr(page.text, elements(page.root)[0], name, to)))
  for (const [name, to] of Object.entries(guise?.attributes ?? {})) say(name, to)
  if (guise?.words.length) say('class', [...classes(elements(page.root)[0]), ...guise.words].join(' '))
  if (isOff) say('disabled', true)
  return page.text
}

// rulesFor are the rules that a component has for some states, for what stands in a cell of that state: [text].
function rulesFor(board, one, states) {
  const sheet = board.sheet(homeOf(one.file))
  if (!sheet) return []
  const own = new Set([...walk(one.node)].filter(({ type }) => type === 'element').flatMap(classes))
  const list = []
  for (const rule of css.walk(sheet.items)) {
    if (rule.kind !== 'rule') continue
    const parts = css.split(selectorOf(rule)).flatMap((part) => {
      const asked = new Set([...part.matchAll(ASKS)].map(([, state]) => SHOWN[state]))
      const [state] = asked
      if (asked.size !== 1 || !states.includes(state) || !classesIn(part).some((name) => own.has(name))) return []
      return [`[data-seen="${state}"] ${part.replace(ASKS, '')}`]
    })
    if (!parts.length) continue
    const wraps = []
    // That there is a pointer to stand over it is what the cell says.
    for (let up = rule.parent; up; up = up.parent) if (up.kind === 'at' && !/\((any-)?(hover|pointer)/.test(up.prelude)) wraps.unshift(wrapOf(up))
    const text = css.ruleText(parts.join(', '), asWords(rule.items.filter((item) => item.kind === 'decl')), '  ')
    list.push(wraps.reduceRight((inner, wrap) => `${wrap} {\n${inner}\n}`, text))
  }
  return list
}

// isSheet says that a page is such a one: no screen of the product.
export const isSheet = (page) => value(page?.body, 'data-sheet') !== null

// statesPage is that page as a file has it. guises are the variants, null for the component as it is, and states what else than at
// rest is shown of each.
export function statesPage(board, name, guises, states) {
  const one = componentOf(board, name)
  const row = (guise) => {
    const cell = (state) => `            <td${state && state !== 'disabled' ? ` data-seen="${state}"` : ''}>${copyAs(board, one, guise, state === 'disabled').replace(/\n\s*/g, '\n              ')}</td>`
    return `          <tr>\n            <th scope="row">${escapeText(isPlain(guise) ? 'As it is' : guiseSay(guise))}</th>\n${[null, ...states].map(cell).join('\n')}\n          </tr>`
  }
  const sheets = [...systemSheets(board), ...['tokens.css', 'components.css'].filter((path) => board.text(path) !== null)]
  const rules = rulesFor(board, one, states).join('\n').replace(/^(?=.)/gm, '      ')
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeText(name)}, states</title>
${sheets.map((path) => `    <link rel="stylesheet" href="../${path}" />\n`).join('')}    <style>
      .states th { font-weight: normal; text-align: left; vertical-align: middle; }
      .states td { vertical-align: middle; }
${rules ? `${rules}\n` : ''}    </style>
  </head>
  <body data-sheet="states">
    <main class="states">
      <table cellpadding="16">
        <thead>
          <tr>
            <th scope="col">${escapeText(name)}</th>
            <th scope="col">At rest</th>
${states.map((state) => `            <th scope="col">${SAYS[state].replace(/^./, (first) => first.toUpperCase())}</th>`).join('\n')}
          </tr>
        </thead>
        <tbody>
${guises.map(row).join('\n')}
        </tbody>
      </table>
    </main>
  </body>
</html>
`
}
