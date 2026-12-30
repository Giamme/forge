// parts-of.js: the parts that are drawn with an element and stand for no tag of its page, ::before and ::after: what the right
// pane says of one while a person has picked it there. Studio.part is which one, and its rules are read and written as those of
// an element are (doc/style.js, ofPart).
import { html, live, nothing, typing } from '../~kit/html.js'
import { isValue } from '../doc/css.js'
import { setStyle } from '../doc/style.js'

export const PARTS = [
  { value: '::before', title: 'Before it' },
  { value: '::after', title: 'After it' },
]
const SIDES = ['top', 'right', 'bottom', 'left']
// What a part shows may be more than words: an attribute, a number, a picture.
const WORKED = /^(attr|counters?|url|var|image-set|[\w-]*gradient)\(|^(none|normal|(no-)?(open|close)-quote)$/

const unquoted = (said) => (/^"((?:\\.|[^"\\])*)"$|^'((?:\\.|[^'\\])*)'$/.exec(said ?? '') ?? []).slice(1).find((one) => one !== undefined)?.replace(/\\([^0-9a-f])/gi, '$1')
const quoted = (words) => (WORKED.test(words) && isValue(words) ? words : `"${words.replace(/["\\]/g, '\\$&')}"`)

// partPane is what the pane says of the part: what it shows, how it stands, and its look.
export function partPane(inspector) {
  const { studio, fields } = inspector
  const { title } = PARTS.find(({ value }) => value === studio.part)
  const content = fields.look('content')
  const isDrawn = fields.items.every(({ view, key }) => view.drawnParts?.(key).includes(studio.part))
  const isFree = /^(absolute|fixed)$/.test(fields.look('position').shown)
  const off = studio.readOnly
  const says = content.said === null ? '' : (unquoted(content.said) ?? content.said)
  // What is free is counted from the thing that it is drawn with.
  const place = (to) => studio.adjust(to === 'absolute' ? `Free ${title.toLowerCase()}` : `In line ${title.toLowerCase()}`, (draft, items) => {
    studio.dress(draft, { position: to }, items)
    for (const { view, key } of to === 'absolute' ? items : []) {
      const element = Object.getPrototypeOf(view)
      if (element.style(key).position === 'static') setStyle(draft, element, key, { position: 'relative' })
    }
  })
  const own = fields.items.flatMap(({ rules }) => rules.filter((entry) => entry.own)).flatMap(({ rule }) => rule.items.filter((item) => item.kind === 'decl').map((item) => item.name))
  const gone = () => fields.set(`Nothing ${title.toLowerCase()}`, own.length ? Object.fromEntries(own.map((name) => [name, null])) : { content: 'none' })
  return html`
    ${inspector.part(
      title,
      () => html`<div class="fd-props">
          <label class="guides fd-wide" data-tip="Words, or nothing for a shape alone"><b>Says</b>
            <input aria-label="What it shows" placeholder=${isDrawn ? 'A shape without words' : 'Nothing yet'} autocomplete="off" ?readonly=${off} .value=${typing(says, `${inspector.about} ${studio.part}`)}
              @change=${(event) => fields.set(`Say it ${title.toLowerCase()}`, { content: quoted(event.target.value) })} />
          </label>
          <fd-segmented class="fd-wide" label="How it is placed" ?disabled=${off} .options=${[{ value: 'static', title: 'In line' }, { value: 'absolute', title: 'Free' }]} .value=${live(isFree ? 'absolute' : 'static')} @change=${({ detail }) => place(detail.value)}></fd-segmented>
          ${isFree ? SIDES.map((side) => fields.number([side], { icon: `panel-${side}`, tip: `From the ${side}`, words: ['auto'], clears: null, title: 'Place it' })) : nothing}
          ${fields.number(['width'], { label: 'W', tip: 'Width', min: 0, words: ['auto'], clears: null, title: 'Set the width' })}
          ${fields.number(['height'], { label: 'H', tip: 'Height', min: 0, words: ['auto'], clears: null, title: 'Set the height' })}
        </div>
        ${isDrawn ? nothing : html`<p class="fd-caption">Nothing is drawn there yet. What you say here makes it.</p>`}`,
      { keys: isDrawn ? inspector.key('Take it away', 'minus', gone) : nothing },
    )}
    ${inspector.part('Layout', () => html`<fd-segmented class="fd-wide" label="How it takes room" ?disabled=${off} .options=${[{ value: 'inline', title: 'As words' }, { value: 'inline-block', title: 'As a box' }, { value: 'block', title: 'On its own line' }]} .value=${live(fields.look('display').shown)} @change=${({ detail }) => fields.set('Lay it out', { display: detail.value })}></fd-segmented>
      ${inspector.sides('padding', 'Padding', { names: SIDES.map((side) => `padding-${side}`), kinds: ['space'], always: true })}
      ${inspector.sides('margin', 'Space around it', { names: SIDES.map((side) => `margin-${side}`), kinds: ['space'], words: ['auto'], always: true })}`)}
    ${inspector.part('Text', () => inspector.text(true))}
    ${inspector.paints.fill({ texted: true })}
    ${inspector.border()}
    ${inspector.paints.effects({ texted: true })}`
}
