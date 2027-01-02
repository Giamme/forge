// fields.js: a control for every kind of field (doc/fields.js). It shows what a thing has, shows a change live while a
// hand is on it, and writes it once.
import { html, live, nothing, typing } from '../~kit/html.js'
import { round } from '../geo/vec.js'
import { wide } from './wide-fields.js'

// What a field is called where its own name says too little, or too much.
const LABELS = {
  arc: 'Arc', bevel: 'Round edge', bevelSteps: 'Steps', blend: 'Softness', clearcoat: 'Varnish', closed: 'Closed', color: 'Colour', detail: 'Detail',
  emissive: 'Glow', emissiveIntensity: 'Strength', flat: 'Flat faces', fov: 'Sees', ior: 'Bends light', map: 'Picture', metalness: 'Metal', part: 'Part', radius: 'Radius',
  roughness: 'Roughness', sides: 'Sides', smooth: 'Smooth', thickness: 'Thickness', top: 'Radius above', transmission: 'Glass', tube: 'Tube', wall: 'Wall', soft: 'Soft edge',
  color2: 'Other colour', keep: 'Keeps', lay: 'Laid', vary: 'Varies', follow: 'Follows', roughness2: 'Other rough.', from: 'From', facing: 'Seen from', file: 'Picture', out: 'Outwards', about: 'About', select: 'Which',
  doubleSided: 'Its back shows', cutout: 'Holes below', shadow: 'Throws shadows', intensity: 'Strength', distance: 'Reaches', turn: 'Turned', strength: 'Strength', exposure: 'Exposure', ground: 'Ground', background: 'Behind it', light: 'Light',
} // prettier-ignore
export const labelOf = (name) => LABELS[name] ?? name[0].toUpperCase() + name.slice(1).replace(/([A-Z])/g, (letter) => ` ${letter.toLowerCase()}`)

const LETTERS = { size: ['W', 'H', 'D'], sheet: ['W', 'D'], point: ['X', 'Y', 'Z'], turn: ['X', 'Y', 'Z'], scale: ['X', 'Y', 'Z'] }

// stepOf is one step of the arrows for a length: a tenth of it, as a round number.
export const stepOf = (value) => 10 ** Math.min(1, Math.max(-3, Math.floor(Math.log10(Math.abs(value) || 1)) - 1))

const cap = (words) => words[0].toUpperCase() + words.slice(1)

// number is a field of one number. set(value, live) writes it. long says of one without a unit that it is a length: then 30 cm may be typed
// in it all the same.
export function number({ label, tip, value, set, unit, long = false, min, max, step = 1, digits = 3, disabled, mixed, clearable, placeholder, tone }) {
  return html`<fd-number
    class=${tone ?? nothing}
    label=${label ?? nothing}
    tip=${tip}
    unit=${unit ?? nothing}
    in=${long ? 'm' : nothing}
    min=${min ?? nothing}
    max=${max ?? nothing}
    step=${step}
    digits=${digits}
    placeholder=${mixed ? 'Mixed' : (placeholder ?? nothing)}
    ?clearable=${clearable}
    ?disabled=${disabled}
    .value=${live(mixed || value === null || value === undefined ? null : round(value, digits))}
    @input=${({ detail }) => detail.value !== null && set(detail.value, true)}
    @change=${({ detail }) => set(detail.value, false)}
  ></fd-number>`
}

// row is a control with its name before it. What it is for shows over all of it, but for a part that has more to say itself.
export const row = (label, control, tip) => html`<div class="field" data-tip=${tip ? cap(tip) : nothing} data-tip-side="left" data-tip-within><span class="name">${label}</span><div class="value">${control}</div></div>`

const LONG = ['size', 'point'] // kinds of three numbers that are lengths

// three is a place, a turn or a size: three numbers side by side.
export function three({ kind, name, value, set, unit, step, digits = 3, min, disabled, mixed = [], colours = true }) {
  const letters = LETTERS[kind] ?? LETTERS.point
  return html`<div class="three">${letters.map((letter, i) =>
    number({
      label: letter,
      tip: `${name} ${letter}`,
      value: value[i],
      unit,
      long: LONG.includes(kind),
      step: step ?? stepOf(value[i]),
      digits,
      min,
      disabled,
      mixed: mixed[i],
      tone: colours ? `axis ${'xyz'[i]}` : null,
      set: (n, now) => n !== null && set(value.with(i, n), now, i),
    }),
  )}</div>`
}

// text is a field for words.
export const text = ({ value, set, of, label, placeholder, disabled, area }) =>
  area
    ? html`<textarea class="words fd-words" rows="2" aria-label=${label} placeholder=${placeholder ?? ''} ?disabled=${disabled} .value=${typing(value ?? '', of)} @change=${(event) => set(event.target.value.trim() || null)}></textarea>`
    : html`<input class="words" type="text" spellcheck="false" autocomplete="off" aria-label=${label} placeholder=${placeholder ?? ''} ?disabled=${disabled} .value=${typing(value ?? '', of)} @change=${(event) => set(event.target.value.trim() || null)} />`

export const choice = ({ value, options, set, label, disabled, placeholder }) =>
  html`<fd-select label=${label} placeholder=${placeholder ?? 'Mixed'} ?disabled=${disabled} .options=${options} .value=${live(value)} @change=${({ detail }) => set(detail.value)}></fd-select>`

// part is a slider with its number. least and most are how far the number goes where that is further than the slider.
export const part = ({ value, set, min = 0, max = 1, least = min, most = max, label, disabled, step = 0.01 }) =>
  html`<div class="part">
    <fd-slider label=${label} min=${min} max=${max} step=${step} ?disabled=${disabled} .value=${live(value)} @input=${({ detail }) => set(detail.value, true)} @change=${({ detail }) => set(detail.value, false)}></fd-slider>
    ${number({ tip: label, value, set: (n, now) => n !== null && set(n, now), min: least, max: most, step: Math.max(step, 0.01), digits: 2, disabled })}
  </div>`

// said is what somebody wrote for a choice of faces, a way or a list: JSON where it is that, else the words themselves.
function said(words) {
  try {
    return JSON.parse(words)
  } catch {
    return words
  }
}

// control is what a field is changed with: (field, { name, value, set, disabled, of, studio }). value is what it is, said or
// not; of is whose it is, whose name comes first; studio is for those that choose among what the model has.
export function control(field, { name, value, set, disabled, of, studio, adds, layers }) {
  const label = labelOf(name)
  const one = { tip: label, value, disabled }
  switch (field.kind) {
    case 'length':
      return number({ ...one, unit: 'm', step: stepOf(value ?? 0.1), min: 0, clearable: field.of === null, placeholder: field.of === null ? (name === 'top' ? 'as below' : 'automatic') : null, set: (n, now) => set(n, now) })
    case 'size':
      return three({ kind: 'size', name: label, value, set, min: 0.0001, disabled, colours: false })
    case 'sheet':
      return html`<div class="three two">${['W', 'D'].map((letter, i) => number({ label: letter, tip: `${label} ${letter}`, value: value[i], long: true, min: 0.0001, step: stepOf(value[i]), disabled, set: (n, now) => n !== null && set(value.with(i, n), now) }))}</div>`
    case 'lengths':
      if (value === null || value === undefined) return number({ ...one, unit: 'm', step: 0.01, min: 0, placeholder: 'automatic', set: (n, now) => n !== null && set(n, now) })
      if (!Array.isArray(value)) return number({ ...one, unit: 'm', step: stepOf(value), min: 0, set: (n, now) => n !== null && set(n, now) })
      return text({ value: value.join(', '), of: `${of} ${name}`, label, disabled, set: (words) => words && set(words.includes(',') ? words.split(',').map(Number) : Number(words)) })
    case 'count':
      if (field.of === null) return number({ ...one, min: field.min, max: field.max, digits: 0, clearable: true, placeholder: 'automatic', set: (n, now) => set(n, now) })
      return number({ ...one, value: field.none !== undefined && value === field.none ? null : value, min: field.min, max: field.max, digits: 0, clearable: field.none !== undefined, placeholder: field.none !== undefined ? 'round' : null, set: (n, now) => set(n ?? field.none ?? field.min, now) })
    case 'angle':
      return number({ ...one, unit: '°', min: field.min, max: field.max, step: 5, digits: 1, set: (n, now) => n !== null && set(n, now) })
    case 'part':
      if (field.of === null) return number({ ...one, min: 0, max: 1, step: 0.05, digits: 2, clearable: true, placeholder: 'automatic', set: (n, now) => set(n, now) })
      return part({ value, set, min: field.min ?? 0, label, disabled })
    case 'factor':
      if (field.max <= 10) return part({ value, set, min: field.min ?? 0, max: Math.min(field.max, name === 'exposure' || name === 'strength' ? 3 : field.max), label, disabled })
      return number({ ...one, min: field.min ?? 0, max: field.max, step: stepOf(value), digits: 2, set: (n, now) => n !== null && set(n, now) })
    case 'flag':
      if (field.of === null) return choice({ label, disabled, value: value === null ? '' : value ? 'yes' : 'no', set: (next) => set(next === '' ? null : next === 'yes'), options: [{ value: '', title: 'Automatic' }, { value: 'yes', title: 'Yes' }, { value: 'no', title: 'No' }] })
      return html`<fd-switch bare label=${label} ?disabled=${disabled} .value=${live(value)} @change=${({ detail }) => set(detail.value)}></fd-switch>`
    case 'detail':
      return choice({ label, disabled, value: String(value), set, options: [{ value: 'low', title: 'Low' }, { value: 'normal', title: 'Normal' }, { value: 'high', title: 'High' }, ...(typeof value === 'number' ? [{ value: String(value), title: String(value) }] : [])] })
    case 'choice':
      // One that says nothing goes by something else: that is a choice as well.
      return choice({ label, disabled, value: value ?? '', set: (next) => set(next === '' ? null : next), options: [...(field.of === null ? [{ value: '', title: 'Automatic' }] : []), ...field.from.map((one_) => ({ value: one_, title: cap(one_) }))] })
    case 'colour':
      return html`<fd-color label=${label} ?clearable=${field.of === null} placeholder="Automatic" ?disabled=${disabled} .value=${live(value)} @input=${({ detail }) => detail.value && set(detail.value, true)} @change=${({ detail }) => (detail.value || field.of === null) && set(detail.value || null, false)}></fd-color>`
    case 'offset':
      // One with an end each way is an amount, and no length.
      if (field.max !== undefined) return part({ value, set, min: field.min, max: field.max, label, disabled })
      return number({ ...one, unit: 'm', step: stepOf(value ?? 0.1), clearable: field.of === null, placeholder: field.of === null ? 'automatic' : null, set: (n, now) => (n !== null || field.of === null) && set(n, now) })
    case 'point':
    case 'turn':
      if (typeof value === 'number') return number({ ...one, unit: '°', step: 5, digits: 1, set: (n, now) => n !== null && set(n, now) })
      if (value) return three({ kind: field.kind, name: label, value, set, disabled, unit: field.kind === 'turn' ? null : null })
      return html`<button type="button" class="fd-key wide-key" data-size="small" aria-label=${`Say ${label.toLowerCase()}`} ?disabled=${disabled} @click=${() => set([0, 0, 0])}>By itself</button>`
    default: {
      const own = wide(field, { name, value, set, disabled, of, studio, adds, layers })
      if (own) return own
      const words = typeof value === 'string' ? value : (value ?? null) === null ? '' : JSON.stringify(value)
      return text({ value: words, of: `${of} ${name}`, label, disabled, set: (next) => set(field.kind === 'text' ? next : said(next)) })
    }
  }
}
