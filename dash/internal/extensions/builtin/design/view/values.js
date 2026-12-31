// values.js: a token as the page shows it and has it changed: the kinds that there are, a small sample of one, the control of its
// value, and the mode that this is set in. The tokens pane (tokens.js), the sheet of one token (token.js) and the page of a
// design system (book.js) have it from here.
import { html, live, typing } from '../~kit/html.js'
import { latin } from '../~kit/names.js'
import { SCHEME } from '../doc/modes.js'
import { isSaidIn, resolve, setToken, valueIn } from '../doc/tokens.js'

export const KINDS = [
  { id: 'color', title: 'Colours', name: '--accent-2', value: '#7a5af0' },
  { id: 'type', title: 'Text styles', name: '--type-title', value: '650 28px/1.2 ui-sans-serif, system-ui, sans-serif' },
  { id: 'gradient', title: 'Gradients and pictures', name: '--gradient', value: 'linear-gradient(180deg, #ffffff, #e8e8ec)' },
  { id: 'font', title: 'Typefaces', name: '--font-display', value: 'ui-serif, Georgia, serif' },
  { id: 'size', title: 'Text sizes', name: '--text-2xl', value: '40px' },
  { id: 'weight', title: 'Weights', name: '--weight-bold', value: '700' },
  { id: 'line', title: 'Line heights', name: '--line-tight', value: '1.2' },
  { id: 'tracking', title: 'Letter spacing' },
  { id: 'space', title: 'Spacing', name: '--space-12', value: '48px' },
  { id: 'radius', title: 'Corners', name: '--radius-large', value: '16px' },
  { id: 'border', title: 'Lines' },
  { id: 'shadow', title: 'Shadows', name: '--shadow-2', value: '0 8px 24px rgba(0, 0, 0, 0.16)' },
  { id: 'length', title: 'Lengths' },
  { id: 'number', title: 'Numbers' },
  { id: 'time', title: 'Times' },
  { id: 'ease', title: 'Easings' },
  { id: 'case', title: 'Capitals' },
  { id: 'other', title: 'Others' },
]

const plain = (value) => /^-?[\d.]+(px|rem|em|%|ms|s)?$/.exec(value)

export const times = (n) => (n === 1 ? 'once' : `${n} times`)
export const named = (text) => `--${latin(text).trim().replace(/^-+/, '').replace(/[^A-Za-z0-9_]+/g, '-').replace(/^-+|-+$/g, '')}`

// isPart says that a token is a part of a text style, and shows in that one.
export const isPart = (tokens, token) => !!token.of && tokens.list.some(({ name }) => name === token.of)

// aboutOf is what is said of a token, in a line.
export const aboutOf = (token) =>
  token.outdated ? (token.instead ? `Outdated: use ${token.instead.slice(2)}` : token.outdated === true ? 'Outdated' : `Outdated: ${token.outdated}`) : [token.over && 'Only here', token.about].filter(Boolean).join(': ')

// saysIt says that a token is one that some words look for: by its name, its values and what is said of it.
export const saysIt = (token, words) => !words || [token.name, token.value, token.shows, token.about, token.outdated, token.outdated && 'outdated'].some((one) => String(one || '').toLowerCase().includes(words))

// titled are some looks of a token (looksIn) with what each is called beside the others: without a dark one the first is no light.
export const titled = (looks) => looks.map((one, i) => (i || looks.some(({ key }) => key === 'dark') ? one : { ...one, title: 'As it is' }))

// modeOf is the mode that a token's value is changed in: the one that the canvas is switched to. The dark is one for a
// colour, and for what has another value there already. Of modes of two groups the one is meant that it says already.
export function modeOf({ modes, scheme, tokens }, token) {
  const on = Object.entries(modes).filter(([group, name]) => tokens.groups.find(({ id }) => id === group)?.names.some((one) => one.name === name))
  const own = on.find(([group, name]) => isSaidIn(token, { [group]: name })) ?? on.at(-1)
  const isDark = scheme === 'dark' && (token.kind === 'color' || token.dark !== null)
  if (!own) return isDark ? { [SCHEME]: 'dark' } : {}
  const when = { [own[0]]: own[1] }
  return scheme === 'dark' && isSaidIn(token, { ...when, [SCHEME]: 'dark' }) ? { ...when, [SCHEME]: 'dark' } : when
}

// valueField is the control of what a token is in a look; mode is the one that it is set in, in one word (keyOf of doc/modes.js).
export function valueField(studio, token, { mode, look = studio.look, label = token.name }) {
  const { readOnly, tokens } = studio
  const value = valueIn(token, look)
  const set = (to, live = false) => studio.adjust(`Set ${token.name.slice(2)}`, (draft) => setToken(draft, null, token.name, to, mode), { live, join: `token ${token.name} ${mode}` })
  const number = plain(value)
  const swatches = () => tokens.list.filter((t) => t.kind === 'color' && t !== token).map((t) => ({ value: t.use, title: t.name.slice(2), shows: resolve(tokens, t.use, look) }))
  if (token.kind === 'color') {
    return html`<fd-color label=${label} ?disabled=${readOnly} .resolve=${(v) => resolve(tokens, v, look)} .swatches=${swatches()} .value=${live(token.fn && !/^var\(/.test(value) ? `${token.fn}(${value})` : value)} @input=${({ detail }) => detail.value && set(detail.value, true)} @change=${({ detail }) => detail.value && set(detail.value)}></fd-color>`
  }
  if (number) {
    return html`<fd-number tip=${label} label=" " unit=${number[1] ?? ''} step=${/^(px|ms)$/.test(number[1]) || token.kind === 'weight' ? { weight: 100, time: 10 }[token.kind] ?? 1 : 0.05} ?disabled=${readOnly} .value=${live(parseFloat(value))} @input=${({ detail }) => set(`${detail.value}${number[1] ?? ''}`, true)} @change=${({ detail }) => set(`${detail.value}${number[1] ?? ''}`)}></fd-number>`
  }
  return html`<input class="plain" aria-label=${label} ?readonly=${readOnly} .value=${typing(value, `${token.name} ${mode}`)} @change=${(event) => event.target.value.trim() && set(event.target.value.trim())} />`
}
