// timing.js: how long something takes and how it speeds up and slows down, to choose: usual ones, and the board's tokens for them.
import { html, live } from '../~kit/html.js'

const TIMES = [['100ms', 'Quick, 100 ms'], ['150ms', '150 ms'], ['250ms', '250 ms'], ['400ms', 'Calm, 400 ms'], ['700ms', 'Slow, 700 ms']]
const EASES = [['ease', 'Softly in and out'], ['ease-out', 'Slows down, to come in'], ['ease-in', 'Speeds up, to go'], ['ease-in-out', 'Both, for what stays'], ['linear', 'Evenly'], ['cubic-bezier(0.34, 1.56, 0.64, 1)', 'A little beyond, and back']]
export const isEase = (value) => /^(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end|(cubic-bezier|steps|linear)\(.*\))$/.test(value)

const choice = (usual, tokens, now, none) => {
  const said = [...tokens.map(({ name, value }) => ({ value: `var(${name})`, title: `${name.slice(2)}, ${value}`, group: 'Tokens' })), ...usual.map(([value, title]) => ({ value, title, group: 'Others' }))]
  return [...(none ? [{ value: '', title: none }] : []), ...said, ...(now && !said.some(({ value }) => value === now) ? [{ value: now, title: now, group: 'Others' }] : [])]
}
const tokensOf = (studio, isIt) => studio.tokens.list.filter((token) => isIt(token))

// timing are the two fields: time and ease are what is said now, none what it is where nothing is said, and set(what, to) writes one.
export const timing = (studio, { time, ease, none, set }) => html`<fd-select label="How long it takes" ?disabled=${studio.readOnly} .options=${choice(TIMES, tokensOf(studio, ({ kind }) => kind === 'time'), time, none?.time)} .value=${live(time)} @change=${({ detail }) => set('time', detail.value)}></fd-select>
  <fd-select label="How it speeds up and slows down" ?disabled=${studio.readOnly} .options=${choice(EASES, tokensOf(studio, ({ value }) => isEase(value)), ease, none?.ease)} .value=${live(ease)} @change=${({ detail }) => set('ease', detail.value)}></fd-select>`
