// finer.js: the finer looks in the right pane: how a text wraps and how much of it shows, the shape a box keeps, whether it stays
// in view, which part of a picture shows, blending, filters, shapes to cut to and edges that fade, and how it changes from one
// state to the next. What each says in CSS is doc/finer.js.
import { html, live, nothing, ref } from '../~kit/html.js'
import { CHANGES, FADES, FILTERS, focusFor, focusOf, inSight, linesOf, plain, readFilter, readTransition, sayLines, saysFocus, sayWrap, SHAPES, writeFilter, writeTransition, WRAPS } from '../doc/finer.js'
import { value } from '../doc/markup.js'
import { isEase, timing } from './timing.js'

const RATIOS = [['auto', 'No shape of its own'], ['1 / 1', '1 : 1'], ['4 / 3', '4 : 3'], ['3 / 2', '3 : 2'], ['16 / 9', '16 : 9'], ['21 / 9', '21 : 9'], ['3 / 4', '3 : 4'], ['2 / 3', '2 : 3'], ['9 / 16', '9 : 16']]
const BLENDS = [['normal', 'No blending'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['color-dodge', 'Dodge'], ['color-burn', 'Burn'], ['hard-light', 'Hard light'], ['soft-light', 'Soft light'], ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Colour'], ['luminosity', 'Brightness']]
const optionsOf = (list) => list.map(([is, title]) => ({ value: is, title }))
const one = (list, now) => (now && !list.some(({ value: is }) => is === now) ? [...list, { value: now, title: now.length > 40 ? 'As it is written' : now }] : list)

// lines is how a text wraps, and how many lines of it show.
export function lines({ fields, studio }) {
  const { wrap, most } = linesOf((name) => fields.look(name).shown ?? '')
  const set = (n, going) => fields.set('Cut the text off', sayLines(typeof n === 'number' && n >= 1 ? Math.round(n) : null, fields.gone), going)
  return html`<fd-select class="fd-wide" label="How its lines break" ?disabled=${studio.readOnly} .options=${WRAPS} .value=${live(wrap)} @change=${({ detail }) => fields.set('Set how its lines break', { ...(most && /^(one|cut)$/.test(detail.value) && sayLines(null, fields.gone)), ...sayWrap(detail.value, fields.gone) })}></fd-select>
    ${/^(one|cut)$/.test(wrap) ? nothing : html`<fd-number icon="text-align-start" tip="Cut it off with … after so many lines" unit="" min="1" max="40" words="all" ?disabled=${studio.readOnly} .value=${live(most ?? 'all')} @input=${({ detail }) => set(detail.value, true)} @change=${({ detail }) => set(detail.value)}></fd-number>`}`
}

// ratio is the shape that a box keeps, whatever its width.
export function ratio({ fields, studio }) {
  const said = (fields.look('aspect-ratio').shown ?? 'auto').replace(/\s*\/\s*/, ' / ')
  return html`<fd-select class="fd-wide" label="Its shape, whatever its width" ?disabled=${studio.readOnly} .options=${one(optionsOf(RATIOS), said)} .value=${live(said)} @change=${({ detail }) => fields.set('Keep its shape', { 'aspect-ratio': detail.value === 'auto' ? fields.gone('aspect-ratio', 'auto') : detail.value })}></fd-select>`
}

// sticky has something in the flow stay in view while the page scrolls past.
export function sticky({ fields, studio }) {
  const isOn = fields.look('position').shown === 'sticky'
  return html`<fd-switch class="fd-wide" label="Stays in view when one scrolls" ?checked=${live(isOn)} ?disabled=${studio.readOnly} @change=${({ detail }) => fields.set(detail.value ? 'Keep it in view' : 'Let it scroll away', detail.value ? { position: 'sticky', top: '0' } : { position: fields.gone('position', 'static'), top: null })}></fd-switch>
    ${isOn ? fields.number(['top'], { icon: 'panel-top', tip: 'How far from the top it stops', kinds: ['space'], min: 0 }) : nothing}`
}

// focus is a picture as it is, with the part of it that shows, to drag, for one that covers a box. set(text, going) writes where
// that is, null for its middle.
export function focus(studio, { src, box, text, set }) {
  const at = focusOf(text)
  if (!at) return html`<p class="fd-caption">It says where the picture stands in lengths of its own: ${text}.</p>`
  const place = (event) => {
    const pad = event.currentTarget
    const img = pad.querySelector('img')
    if (studio.readOnly || event.button || !img.naturalWidth) return
    event.preventDefault()
    const picture = { width: img.naturalWidth, height: img.naturalHeight }
    const all = pad.getBoundingClientRect()
    const part = inSight(picture, box, at)
    const over = { x: (event.clientX - all.x) / all.width, y: (event.clientY - all.y) / all.height }
    // A press beside the part brings its middle there; one on it takes it along.
    const isOn = over.x >= part.x && over.x <= part.x + part.width && over.y >= part.y && over.y <= part.y + part.height
    const from = isOn ? part : { ...part, x: over.x - part.width / 2, y: over.y - part.height / 2 }
    let last = saysFocus(focusFor(from))
    const go = (e) => {
      last = saysFocus(focusFor({ ...part, x: from.x + (e.clientX - event.clientX) / all.width, y: from.y + (e.clientY - event.clientY) / all.height }))
      set(last, true)
    }
    const done = () => {
      pad.removeEventListener('pointermove', go)
      set(last)
    }
    pad.setPointerCapture(event.pointerId)
    pad.addEventListener('pointermove', go)
    pad.addEventListener('pointerup', done, { once: true })
    if (!isOn) set(last, true)
  }
  const nudge = (event) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
    if (!by || studio.readOnly) return
    event.preventDefault()
    const step = event.shiftKey ? 10 : 2
    const to = (n) => Math.min(100, Math.max(0, n))
    set(saysFocus({ x: to(at.x + by[0] * step), y: to(at.y + by[1] * step) }))
  }
  const sized = (event) => {
    const img = event.currentTarget
    const part = inSight({ width: img.naturalWidth, height: img.naturalHeight }, box, at)
    Object.assign(img.nextElementSibling.style, Object.fromEntries(Object.entries({ left: part.x, top: part.y, width: part.width, height: part.height }).map(([name, n]) => [name, `${n * 100}%`])))
  }
  return html`<div class="focus" role="slider" tabindex="0" aria-label="Which part of the picture shows" aria-valuetext=${`${at.x} % across, ${at.y} % down`} aria-valuenow=${at.x} data-tip="Drag the part that shows" @pointerdown=${place} @keydown=${nudge}>
    <img src=${src} alt="" draggable="false" crossorigin="anonymous" @load=${sized} ${ref(after(sized))} /><i></i>
  </div>`
}
// after has something done with an element each time that it was drawn, once its picture is there.
const after = (work) => (el) => el?.complete && el.naturalWidth && queueMicrotask(() => el.isConnected && work({ currentTarget: el }))

// pictureFocus is that of a picture on a page which covers its box; nothing for one that shows all of itself.
export function pictureFocus({ fields, studio }, item) {
  const src = value(item.node, 'src')
  const box = item.view.box(item.key)
  const img = item.view.el(item.key)
  if (!src || !box?.width || fields.look('object-fit').shown !== 'cover' || !img?.src) return nothing
  return focus(studio, { src: img.src, box, text: fields.look('object-position').shown, set: (to, going) => fields.set('Choose the part that shows', { 'object-position': to ?? fields.gone('object-position', '50% 50%') }, going) })
}

// effects are the ways that something shows on what is behind it, its colours as a filter has them, and what is cut off or fades.
export function effects(inspector) {
  const { fields, studio, part } = inspector
  const off = studio.readOnly
  const filter = fields.look('filter')
  const now = filter.said ?? filter.shown
  const mask = fields.look('mask-image')
  const clip = fields.look('clip-path')
  const pick = (name, label, list, look, write, title) => {
    const said = plain(look.shown) === 'none' ? '' : (list.find(({ value: is }) => plain(is) === plain(look.said ?? look.shown) || plain(is) === plain(look.shown))?.value ?? look.said ?? look.shown)
    return html`<fd-select class="fd-wide" label=${label} ?disabled=${off} .options=${one([{ value: '', title: name }, ...list], said)} .value=${live(said)} @change=${({ detail }) => fields.set(title, write(detail.value))}></fd-select>`
  }
  const isUsed = [filter, mask, clip].some((look) => look.shown && look.shown !== 'none') || !/^(normal|)$/.test(fields.look('mix-blend-mode').shown ?? '')
  return part(
    'Blend, colours and shape',
    () => html`<div class="fd-props">
      <div class="fd-wide">${fields.pick('mix-blend-mode', { label: 'How it lies on what is behind it', title: 'Set how it blends', options: optionsOf(BLENDS), write: (to) => ({ 'mix-blend-mode': to === 'normal' ? fields.gone('mix-blend-mode', 'normal') : to }) })}</div>
      ${pick('No shape: its whole box', 'What it is cut to', SHAPES, clip, (to) => ({ 'clip-path': to || fields.gone('clip-path', 'none') }), 'Cut it to a shape')}
      ${pick('Its edges do not fade', 'Where it fades out', FADES, mask, (to) => ({ 'mask-image': to || fields.gone('mask-image', 'none') }), 'Let it fade out')}
      ${FILTERS.map((one) => {
        const is = readFilter(now, one)
        const set = (to, going) => fields.set(`Set the ${one.title.toLowerCase()}`, { filter: writeFilter(now, one, Math.round(to)) ?? fields.gone('filter', 'none') }, going)
        return is === null ? nothing : html`<label class="fd-wide dial"><span>${one.title}</span><fd-slider label=${one.title} min="0" max=${one.most} ?disabled=${off} .value=${live(Math.min(one.most, is))} @input=${({ detail }) => set(detail.value, true)} @change=${({ detail }) => set(detail.value)}></fd-slider><small>${Math.round(is)}${one.unit === '%' ? ' %' : one.unit}</small></label>`
      })}
    </div>`,
    { shut: isUsed ? null : 'effects' },
  )
}

// changing is how something goes from one state to the next: it is said of the thing itself, whatever state is looked at.
export function changing({ fields, studio, part, key }) {
  const kindOf = (name) => {
    const token = studio.tokens.list.find((one) => one.name === name)
    return token?.kind === 'time' ? 'time' : token && isEase(token.value) ? 'ease' : null
  }
  const look = fields.look('transition')
  const now = readTransition(look.said, kindOf)
  // A state, or a part of it, says how it goes there alone: here it is for all of them.
  if (studio.part) return nothing
  const write = (said) =>
    studio.adjust('Set how it changes', (draft, items) => {
      const { state } = studio
      studio.state = null
      try {
        studio.dress(draft, { transition: said ? writeTransition(said) : fields.gone('transition', 'none') }, items.map((item) => ({ ...item, held: studio.hold(item) })))
      } finally {
        studio.state = state
      }
    })
  if (now === undefined) return part('How it changes', () => html`<p class="fd-caption">Each of its properties goes in a way of its own: ${look.said}.</p>`)
  if (!now) return part('How it changes', () => (studio.state ? html`<p class="fd-caption">It is as this state says at once. Let it take a moment, and Play shows it.</p>` : nothing), { keys: key('Let it take a moment', 'plus', () => write({ what: 'all', time: studio.tokens.list.find(({ kind }) => kind === 'time')?.use ?? '150ms', ease: 'ease' })) })
  return part(
    'How it changes',
    () => html`<div class="fd-props">
      <fd-select class="fd-wide" label="What of it changes in that way" ?disabled=${studio.readOnly} .options=${one(CHANGES, now.what)} .value=${live(now.what)} @change=${({ detail }) => write({ ...now, what: detail.value })}></fd-select>
      ${timing(studio, { time: now.time, ease: now.ease, set: (what, to) => write({ ...now, [what]: to }) })}
    </div>`,
    { keys: key('Change at once', 'minus', () => write(null)) },
  )
}
