// styles.js: the board's text styles in the page: which one a text that is picked has, to give it one, make one of it and let go of
// it, in the right pane (inspector.js); and the parts of one, to change them for every text that has it (token.js).
import { html, live, nothing } from '../~kit/html.js'
import { firstOf, fontsOf, valueOf } from '../doc/fonts.js'
import { apartAs, newStyle, setPart, styleFrom, styleNamed, styleOn, textStyles, wornAs } from '../doc/lettering.js'
import { tokensFile } from '../doc/links.js'
import { resolve } from '../doc/tokens.js'

const PARTS = { size: 'size', weight: 'weight', line: 'line height', family: 'typeface', slant: 'slant', tracking: 'letter spacing', case: 'capitals' }
const LONG = ['font-size', 'font-weight', 'line-height', 'font-family', 'font-style']
const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900]

// valuesOf are what a text says to have a style: the style, and nothing of its own beside it.
const valuesOf = (style) => ({ ...Object.fromEntries(LONG.map((name) => [name, null])), ...wornAs(style) })

// styleRow is the text style of what is picked.
export function styleRow({ fields, studio }) {
  const { tokens, readOnly } = studio
  const styles = textStyles(tokens)
  const all = fields.items.map(({ rules }) => styleOn(tokens, rules))
  const [on] = all
  const isMixed = all.some((one) => one?.style.name !== on?.style.name)
  const other = isMixed ? [] : (on?.other ?? [])
  const wear = (name) => {
    const style = styles.find((one) => one.name === name)
    if (style) fields.set(`Set it in ${style.title}`, valuesOf(style))
    else if (on) fields.set(`Let go of ${on.style.title}`, apartAs(on.style))
  }
  const key = (title, icon, run) => html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} ?disabled=${readOnly} @click=${run}><fd-icon name=${icon} size="14"></fd-icon></button>`
  return html`<div class="text-style fd-wide">
      <fd-select label="Text style" placeholder=${isMixed ? 'Mixed' : 'No text style'} ?disabled=${readOnly || !styles.length} .options=${[...(on || isMixed ? [{ value: '', title: 'No text style' }] : []), ...styles.map(({ name, title, size }) => ({ value: name, title: `${title}, ${resolve(tokens, size)}`, group: 'Text styles' }))]} .value=${live(isMixed ? null : (on?.style.name ?? ''))} @change=${({ detail }) => wear(detail.value)}></fd-select>
      ${other.length ? key(`As ${on.style.title} says, in all of it`, 'undo-2', () => wear(on.style.name)) : nothing}
      ${on && !isMixed ? key('Let go of the style: it looks the same', 'unlink', () => wear('')) : key('Make a text style of it', 'plus', () => studio.attempt(() => makeStyle(studio, fields)))}
    </div>
    ${other.length ? html`<p class="fd-caption fd-wide">Its ${worded(other.map((part) => PARTS[part]))} ${other.length === 1 ? 'is' : 'are'} its own.</p>` : nothing}`
}
const worded = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`)

// makeStyle asks for a name, and makes how the text that is picked is set a style, which the text then has.
async function makeStyle(studio, fields) {
  const { items } = fields
  const [first] = items
  const { value } = await studio.bridge.ui.prompt({ title: 'New text style', text: 'It takes the size, the weight, the lines, the typeface and the spacing of this text, and this text takes the style.', label: 'What it is for', placeholder: 'Title', confirm: 'Make it' })
  if (value === null || !value.trim()) return undefined
  const { tokens } = studio
  const name = styleNamed(value)
  if (name === '--type-') throw new Error('Give it a name with letters or numbers')
  const parts = styleFrom(tokens, first)
  return studio.act(`New text style ${name.slice(7)}`, (draft) => {
    newStyle(draft, tokensFile(draft), name, parts)
    studio.dress(draft, valuesOf({ name, tracking: parts.tracking, case: parts.case }), items)
  })
}

// styleParts are the fields of a style: each changes it for all that have it, in the mode that the canvas shows.
export function styleParts(studio, style, mode) {
  const { tokens, readOnly, look } = studio
  const seen = (part) => (style[part] === null ? null : resolve(tokens, style[part], look))
  const set = (part, title) => (to, isLive = false) => studio.adjust(`${style.title}: ${title}`, (draft) => setPart(draft, style.name, part, to, mode), { live: isLive, join: `style ${style.name} ${part} ${mode}` })
  const number = (part, title, icon, { unit = '', step = 1, min = 0, words = [], write }) => {
    const value = seen(part)
    const [, n, own = unit] = /^(-?[\d.]+)(px|rem|em|%)?$/.exec(value ?? '') ?? []
    const say = (next) => (typeof next === 'string' ? next : write ? write(next) : `${next}${own}`)
    return html`<fd-number icon=${icon} tip=${title} unit=${own || (part === 'line' ? '×' : nothing)} step=${own === 'px' ? 1 : step} min=${min} words=${words.join(' ') || nothing} units=${part === 'size' ? 'rem em' : nothing} ?disabled=${readOnly} .value=${live(n === undefined ? value : Number(n))} @input=${({ detail }) => detail.value !== null && set(part, title)(say(detail.value), true)} @change=${({ detail }) => detail.value !== null && set(part, title)(say(detail.value))}></fd-number>`
  }
  const fonts = fontsOf(studio.board).map((family) => ({ value: valueOf(family), title: family, group: 'On the board' }))
  const faces = [...tokens.list.filter(({ kind }) => kind === 'font').map((token) => ({ value: token.use, title: token.name.slice(2), group: 'Tokens' })), ...fonts]
  const weight = seen('weight') ?? '400'
  const weights = [...new Set([...WEIGHTS.map(String), { normal: '400', bold: '700' }[weight] ?? weight])].sort((a, b) => a - b)
  return html`<div class="fd-props">
    <fd-select class="fd-wide" label="Typeface" ?disabled=${readOnly} .options=${faces.some(({ value }) => value === style.family) ? faces : [{ value: style.family, title: firstOf(resolve(tokens, style.family)) || style.family }, ...faces]} .value=${live(style.family)} @change=${({ detail }) => set('family', 'typeface')(detail.value)}></fd-select>
    ${number('size', 'Size', 'a-large-small', { unit: 'px', step: 0.125, min: 1 })}
    <fd-select label="Weight" ?disabled=${readOnly} .options=${weights.map((value) => ({ value, title: value }))} .value=${live({ normal: '400', bold: '700' }[weight] ?? weight)} @change=${({ detail }) => set('weight', 'weight')(detail.value)}></fd-select>
    ${number('line', 'Line height', 'between-horizontal-start', { step: 0.05, words: ['normal'] })}
    ${number('tracking', 'Letter spacing', 'between-vertical-start', { unit: 'em', step: 0.01, min: -1, write: (n) => (n === 0 && style.tracking === null ? '0' : `${n}${/(px|rem|em)$/.exec(style.tracking ?? 'em')?.[0] ?? 'em'}`) })}
    <fd-switch label="In capitals" ?checked=${live(style.case === 'uppercase')} ?disabled=${readOnly} @change=${({ detail }) => set('case', 'capitals')(detail.value ? 'uppercase' : null)}></fd-switch>
    <fd-switch label="In italics" ?checked=${live(!!style.slant)} ?disabled=${readOnly} @change=${({ detail }) => set('slant', 'italics')(detail.value ? 'italic' : null)}></fd-switch>
  </div>`
}
