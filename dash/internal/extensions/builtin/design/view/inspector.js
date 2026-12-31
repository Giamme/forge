// inspector.js: what a person can say of what is picked: where it stands and how large it is, how it lays out
// what it holds, its text, fill and border, what it leads to; and its HTML and rules as they are written.
// With nothing picked, the board itself.
import { html, live, nothing, render, repeat, typing } from '../~kit/html.js'
import { SIDE } from '../doc/board.js'
import { holderOf, setSizing, shift, sizing } from '../doc/box.js'
import { calledPart, listed } from '../doc/called.js'
import * as css from '../doc/css.js'
import { addressOf, isRoot, kindOf, linkOf, nameOf, outerOf, replaceWith, setAttribute, within } from '../doc/edit.js'
import { firstOf, fontsOf, valueOf } from '../doc/fonts.js'
import { guidesOf, setGuides } from '../doc/guides.js'
import { nameIn } from '../doc/home.js'
import { WIDE } from '../doc/laying.js'
import { turnOf, turnTo } from '../doc/lean.js'
import { isText, takes, value } from '../doc/markup.js'
import { saysReach } from '../doc/reach.js'
import { named, others, SIZES, sizeOf } from '../doc/sizes.js'
import { righted, saysSlip, slipsIn } from '../doc/slips.js'
import { inRule, pageSays, said, setStyle } from '../doc/style.js'
import { elsewhere, limitIn, onlyHere, whenSays } from '../doc/within.js'
import { free, laidOut } from './boxes.js'
import { gridPart, placePart } from './cells.js'
import { Classes } from './classes.js'
import { part as columnsPart } from './columns.js'
import { atSize, command, fitHeight, linkTargets, tidy } from './commands.js'
import { call } from './copies.js'
import { fileOf } from './elsewhere.js'
import { Fields, OTHER, UNITS } from './fields.js'
import { changing, effects, lines as linesPart, pictureFocus, ratio, sticky } from './finer.js'
import { isSnug } from './framing.js'
import { frameIcon, iconOf } from './layers.js'
import { BACK, goes, lead, leadsBack } from './goes.js'
import { newFrame } from './new-frame.js'
import { Paints } from './paints.js'
import { pinLists } from './pins.js'
import { Recolor } from './recolor.js'
import { styleRow } from './styles.js'
import { PARTS, partPane } from './parts-of.js'
import { sectionPane } from './section.js'
import { ofIcons } from './swap.js'
import { framePart } from './switches.js'
import { dressed } from './turning.js'

const MODES = [
  { value: 'fixed', title: 'Fixed' },
  { value: 'fill', title: 'Fill' },
  { value: 'hug', title: 'Hug' },
]
const STATES = [
  { value: '', title: 'Normal' },
  { value: 'hover', title: 'Hover' },
  { value: 'focus', title: 'Focus' },
  { value: 'active', title: 'Pressed' },
]
const WEIGHTS = [
  [300, 'Light'],
  [400, 'Regular'],
  [500, 'Medium'],
  [600, 'Semibold'],
  [700, 'Bold'],
  [800, 'Extra bold'],
]
const FONTS = [
  { value: 'system-ui, sans-serif', title: 'System' },
  { value: 'ui-serif, Georgia, serif', title: 'Serif' },
  { value: 'ui-monospace, Menlo, monospace', title: 'Mono' },
  { value: 'ui-rounded, system-ui, sans-serif', title: 'Rounded' },
]
const SIDES = ['top', 'right', 'bottom', 'left']
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left']

const isDrawing = (items) => items.every(({ node }) => node.tag === 'svg')
const saysDecl = (d) => `${d.name}: ${d.value}${d.important ? ' !important' : ''};`
const round = (n) => Math.round(n * 100) / 100
const upper = (word) => word[0].toUpperCase() + word.slice(1)
const lower = (words) => words[0].toLowerCase() + words.slice(1)
export class Inspector {
  constructor(studio, el, { components, board, source = () => nothing }) {
    this.studio = studio
    this.el = el
    this.fields = new Fields(studio)
    this.paints = new Paints(this)
    this.recolor = new Recolor(this)
    this.classes = new Classes(studio)
    this.components = components // what is said of copies of a component, and of what stands on its own page (component.js)
    this.boardPane = board // what shows with nothing picked (check.js and the rest)
    this.source = source // which code of the project a frame stands for (source.js)
    this.tab = 'look'
    this.open = new Set() // the groups that show each side by itself, and the sections opened
  }

  draw() {
    const { studio } = this
    const { items, frames } = studio
    this.classes.about(this.about)
    render(studio.tool === 'frame' ? newFrame(studio) : items.length ? this.element(items) : studio.sections.length ? sectionPane(studio) : frames.length ? this.frame(frames) : this.boardPane(), this.el)
    this.classes.seen(this.el)
    this.paints.draw()
  }

  // about says what is picked: what somebody types is about that (typing).
  get about() {
    return this.studio.picked.map(({ frame, key }) => `${frame} ${key}`).join()
  }

  opened = (id) => this.open.has(id)
  turn(id, on = !this.open.has(id)) {
    if (on) this.open.add(id)
    else this.open.delete(id)
    this.studio.draw()
  }

  // part is a section with a heading; one that is shut opens with a press on it. The press turns what is kept, and the browser
  // does nothing by itself: it would tell of it only later (toggle), when a draw may have put the section back.
  part = (title, body, { keys = nothing, shut = null } = {}) =>
    shut
      ? html`<details class="fd-section" ?open=${this.opened(shut)}>
          <summary @click=${(event) => (event.preventDefault(), this.turn(shut))}>${title}<span class="fd-spacer"></span><fd-icon name=${this.opened(shut) ? 'chevron-down' : 'chevron-right'} size="14"></fd-icon></summary>
          ${this.opened(shut) ? body() : nothing}
        </details>`
      : html`<section class="fd-section"><h3>${title}<span class="fd-spacer"></span>${keys}</h3>${body()}</section>`

  key = (title, icon, run, { on = null, off = false, keys = '' } = {}) =>
    html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} data-keys=${keys || nothing} aria-pressed=${on === null ? nothing : on} ?disabled=${off || this.studio.readOnly} @click=${() => this.studio.attempt(run)}><fd-icon name=${icon} size="15"></fd-icon></button>`

  does = (id) => {
    const { title, icon, keys, when, run } = command(id)
    return this.key(title, icon, () => run(this.studio), { off: !when(this.studio), keys })
  }

  // ---- elements

  element(items) {
    const { studio } = this
    const one = items.length === 1 ? items[0] : null
    this.fields.start(studio.parted(items))
    // On a page that is dressed by utility classes, those say the most of a thing.
    const worn = () => this.part('Classes', () => this.classes.part(items))
    const isDressed = !studio.part && this.classes.isDressed(items)
    return html`
      <div class="fd-pane-head">
        <fd-icon name=${one ? iconOf(one.view, one.page, one.node) : 'layers'} size="15"></fd-icon>
        <h2>${one ? this.name(one) : `${items.length} elements`}</h2>
        ${one
          ? html`<fd-segmented label="What to see of it" .options=${[{ value: 'look', title: 'Its look', icon: 'sliders-horizontal' }, { value: 'code', title: 'Its code', icon: 'code' }]} .value=${live(this.tab)} @change=${({ detail }) => ((this.tab = detail.value), studio.draw())}></fd-segmented>`
          : nothing}
        <button type="button" class="fd-tool" aria-label="More" data-tip="More" @click=${(event) => studio.canvas.onmenu(event.currentTarget)}><fd-icon name="ellipsis" size="16"></fd-icon></button>
      </div>
      ${one ? this.crumbs(one) : nothing}
      ${one && this.tab === 'code'
        ? this.code(one)
        : html`<div class="fd-scroll">
            ${this.where(items)}
            ${studio.part
              ? partPane(this)
              : html`${isDrawing(items) ? ofIcons(studio, items) : this.components(items, this)}
                ${isDressed ? worn() : nothing}
                ${this.place(items, one)}
                ${placePart(this)}
                ${this.looks(items)}
                ${this.recolor.part()}
                ${one ? this.content(one) : nothing}
                ${isDressed ? nothing : worn()}`}
          </div>`}
    `
  }

  // looks are the parts about how things look, and how they lay out what they hold.
  looks(items) {
    const drawings = isDrawing(items)
    const texted = items.every(({ page, node }) => isText(page.text, node))
    const holds = items.every(({ page, node }) => takes(page.text, node) && !isText(page.text, node))
    const bare = items.some(({ node }) => /^(img|video|iframe|canvas|hr|br|svg)$/.test(node.tag))
    return html`
      ${bare ? nothing : this.layout(items, { holds })}
      ${bare ? nothing : this.part(texted ? 'Text' : 'Text in it', () => this.text(texted), { shut: texted ? null : 'text' })}
      ${this.paints.fill({ drawings, texted })}
      ${this.border()}
      ${this.paints.effects({ texted })}
      ${effects(this)}
      ${changing(this)}
    `
  }

  name(one) {
    const { studio } = this
    const name = nameOf(one.page, one.node)
    const own = value(one.node, 'data-name')
    return html`<input
      class="title"
      aria-label="Its name"
      title=${kindOf(one.node)}
      ?readonly=${studio.readOnly}
      .value=${typing(name, this.about)}
      @focus=${(event) => event.target.select()}
      @change=${(event) => {
        const next = event.target.value.trim()
        if (next !== name || (own && !next)) studio.attempt(() => call(studio, one, next))
      }}
    />`
  }

  // crumbs is what an element stands in, each to pick.
  crumbs({ frame, page, node }) {
    const path = []
    for (let up = node.parent; up && up !== page.body && up !== page.root && up.tag !== 'html'; up = up.parent) path.unshift(up)
    const { studio } = this
    const to = (key, name) => html`<button type="button" @click=${() => studio.pick([{ frame: frame.id, key }])} @pointerenter=${() => ((studio.over = { frame: frame.id, key }), studio.draw('canvas'))} @pointerleave=${() => ((studio.over = null), studio.draw('canvas'))}>${name}</button>`
    return html`<nav class="crumbs fd-no-scrollbar" aria-label="What it stands in">${to(null, frame.title || frame.id)}${path.map((up) => html`<fd-icon name="chevron-right" size="11"></fd-icon>${to(up.key, nameOf(page, up))}`)}</nav>`
  }

  // where says what a change of style is for: this element, or all that a rule dresses; in which state, and at which sizes.
  where(items) {
    const { studio } = this
    const all = this.fields.items.map(({ rules }) => rules.filter((entry) => !entry.inline && !entry.own && entry.state === studio.state))
    const same = (a, b) => a.selector === b.selector && (a.sheet.path ?? null) === (b.sheet.path ?? null)
    // One selector is one, whatever the widths that its rules are for.
    const shared = all[0].filter((entry, i) => !all[0].slice(0, i).some((other) => same(entry, other)) && all.every((list) => list.some((other) => same(entry, other))) && !/^(\*|html|body|:root)/.test(entry.selector))
    const at = studio.target ? shared.findIndex((entry) => same(entry, { selector: studio.target.selector, sheet: studio.target })) : -1
    const options = [{ value: '', title: items.length === 1 ? 'This element' : 'These elements' }, ...shared.map((entry, i) => ({ value: String(i), title: `${entry.selector}${entry.sheet.path ? `, ${entry.sheet.path}` : ''}`, group: 'All that a rule dresses' }))]
    return html`<div class="where">
      <fd-select label="What a change is for" ?disabled=${studio.readOnly} .options=${options} .value=${live(at < 0 ? '' : String(at))} @change=${({ detail }) => {
        const entry = shared[Number(detail.value)]
        studio.target = detail.value === '' ? null : { selector: entry.selector, path: entry.sheet.path }
        studio.held = null
        studio.draw()
      }}></fd-select>
      <fd-select label="In which state, or which part of it" ?disabled=${studio.readOnly} .options=${this.states(items)} .value=${live(`${studio.part ?? ''}|${studio.state ?? ''}`)} @change=${({ detail }) => {
        const [part, state] = detail.value.split('|')
        studio.setPart(part || null)
        studio.setState(state || null)
      }}></fd-select>
      ${this.sizes(items)}
      ${at < 0 ? nothing : html`<p class="fd-caption">${this.tells(shared[at], studio.reachOf(items[0].frame.id))}</p>`}
    </div>`
  }

  // states are those that a thing can be styled in, and the parts of it that no tag stands for, with those of the one that is
  // picked.
  states(items) {
    const { part: now } = this.studio
    const drawn = new Set(items.flatMap(({ view, key }) => view.drawnParts?.(key) ?? []))
    const of = (part, group, as = (title) => title) => STATES.map(({ value: state, title }) => ({ value: `${part ?? ''}|${state}`, title: as(title, state), group }))
    const parts = PARTS.flatMap(({ value: part, title }) => (part === now ? of(part, title, (word, state) => (state ? `${title}, ${lower(word)}` : title)) : [{ value: `${part}|`, title, group: drawn.has(part) ? 'Drawn with it' : 'What can be drawn with it' }]))
    return [...of(null, 'In a state'), ...parts]
  }

  // tells is what a change of a rule that others share comes to.
  tells(entry, reach) {
    const { frames } = this.studio.board
    const more = entry.sheet.path ? ` and in every page that links ${entry.sheet.path}` : frames.length > 1 ? ', on this page' : ''
    return `Changes ${entry.count === 1 ? 'the one' : `all ${entry.count}`} here${more}${reach && !reach.wide ? `, ${lower(saysReach(reach))}` : ''}.`
  }

  // sizes says how far a change goes on a frame that shows its page at another width than the first frame of it, and what is
  // said only there, each to be taken back. On any frame it says what holds at another width alone.
  sizes(items) {
    const { studio } = this
    const [{ frame }] = items
    if (items.some((item) => item.frame.id !== frame.id)) return nothing
    const reach = studio.reachOf(frame.id)
    const apart = items.length === 1 ? this.apart(items[0]) : nothing
    if (!reach) return apart
    const parts = new Map()
    for (const { view, rules } of studio.together(this.fields.items)) {
      const to = studio.entry(rules)
      if (studio.state && !to) continue
      for (const { entry, name, value: says } of onlyHere(rules, to, view.reach.all)) {
        const part = calledPart(name, says)
        parts.set(part, [...(parts.get(part) ?? []), { view, entry, name }])
      }
    }
    const back = (title, list) => studio.attempt(() => studio.act(title, (draft) => list.forEach(({ view, entry, name }) => inRule(draft, view, entry, name, null))))
    const chip = (title, tip, list) => html`<button type="button" class="chip" data-tip=${tip} aria-label=${`${title}: ${tip}`} ?disabled=${studio.readOnly} @click=${() => back(title === 'All' ? 'As at every size' : `${title} as at every size`, list)}>${title}<fd-icon name="x" size="11"></fd-icon></button>`
    return html`<fd-segmented label="At which sizes a change holds" ?disabled=${studio.readOnly} .options=${[{ value: 'every', title: 'Every size' }, { value: 'here', title: saysReach(reach) }]} .value=${live(reach.wide ? 'every' : 'here')} @change=${({ detail }) => studio.setWide(detail.value === 'every' ? frame.id : null)}></fd-segmented>
      ${parts.size
        ? html`<div class="chips" role="group" aria-label=${`Said only ${lower(saysReach(reach))}`}>
            <span class="fd-caption">Only here</span>
            ${[...parts].map(([part, list]) => chip(part, 'Take it back: as at every size', list))}
            ${parts.size > 1 ? chip('All', 'Take all of it back', [...parts.values()].flat()) : nothing}
          </div>`
        : nothing}
      ${apart}`
  }

  // apart says what an element looks like at widths that its frame does not have: a change here does not reach that.
  apart({ view, key }) {
    const parts = new Map()
    for (const { rule } of elsewhere(view, key)) {
      const at = saysReach(limitIn(rule))
      const all = rule.items.filter((item) => item.kind === 'decl').map((item) => calledPart(item.name, item.value))
      parts.set(at, [...new Set([...(parts.get(at) ?? []), ...all])])
    }
    return [...parts].filter(([, all]) => all.length).map(([at, all]) => html`<p class="fd-caption">${all.includes('Hidden') ? `${at} it is hidden.` : `${at} it has its own ${listed(all)}.`}</p>`)
  }

  // place is where it stands and how large it is.
  place(items, one) {
    const { studio } = this
    if (one && isRoot(one.page, one.node)) return this.home(one.frame, items)
    const held = items.map((item) => studio.hold(item))
    const loose = held.every((h) => h.free)
    const box = held[0].box
    const holder = one && loose ? one.view.box(holderOf(one.view, one.key) ?? one.page.body.key) : null
    const off = studio.readOnly
    const size = (...of) => this.size(held, ...of)
    const spot = (axis) => html`<fd-number label=${axis.toUpperCase()} tip=${axis === 'x' ? 'From the left' : 'From the top'} unit="px" ?disabled=${off} .value=${live(round(box[axis] - holder[axis]))}
      @input=${({ detail }) => this.stand(axis, detail.value - round(box[axis] - holder[axis]), true)}
      @change=${({ detail }) => this.stand(axis, detail.value)}></fd-number>`
    const { fields } = this
    return this.part(
      'Place and size',
      () => html`
        <div class="fd-tools spread">
          ${['left', 'center', 'right', 'top', 'middle', 'low'].map((id) => this.does(id))}
        </div>
        <div class="fd-props">
          <fd-segmented class="fd-wide" label="How it is placed" ?disabled=${off} .options=${[{ value: 'flow', title: 'In the flow' }, { value: 'free', title: 'Free' }]} .value=${live(loose ? 'free' : held.some((h) => h.free) ? null : 'flow')} @change=${() => studio.attempt(() => free(studio))}></fd-segmented>
          ${holder && box ? html`${spot('x')}${spot('y')}` : nothing}
          ${loose ? pinLists(studio, held) : nothing}
          ${size('x', 'width', 'W')}${size('y', 'height', 'H')}
          ${this.limits()}
          ${this.opened('ratio') || !/^(auto|)$/.test(fields.look('aspect-ratio').shown ?? '') ? ratio(this) : nothing}
          ${!loose && (this.opened('sticky') || fields.look('position').shown === 'sticky') ? sticky(this) : nothing}
          ${this.turns(held)}
          ${loose || fields.look('z-index').shown !== 'auto' ? fields.number(['z-index'], { icon: 'layers', tip: 'In front of others by', unit: '', to: String, words: ['auto'], clears: null }) : nothing}
        </div>
        ${this.sides('margin', 'Space around it', { names: SIDES.map((side) => `margin-${side}`), kinds: ['space'], words: ['auto'] })}
      `,
      {
        keys: html`${items.length > 2 ? this.key('Space evenly', 'align-horizontal-space-between', () => tidy(studio)) : nothing}
          <button type="button" class="fd-tool" aria-label="More about its size" data-tip="Limits, turning and the space around it" ?disabled=${off} @click=${(event) => this.more(event)}><fd-icon name="plus" size="15"></fd-icon></button>`,
      },
    )
  }

  // size is one way of how large things are, to type and to choose. The component of a frame that takes any width takes that
  // of its frame.
  size(held, axis, name, label, frame = null) {
    const { studio } = this
    const off = studio.readOnly
    const states = held.map((h) => sizing(h, axis))
    const mode = states.every((s) => s.mode === states[0].mode) ? states[0].mode : ''
    const lengths = held.map((h) => round(h.box?.[name] ?? 0))
    const same = lengths.every((l) => l === lengths[0])
    // What is no length in pixels shows as it is said: 50%.
    const odd = mode === 'fixed' && OTHER.test(states[0].value) && states.every((s) => s.value === states[0].value) ? states[0].value : null
    const set = (to, title, live) => studio.adjust(title, (draft, ready) => alike(ready).forEach((item) => setSizing(draft, item.held, axis, ...to, studio.entry(item.held.rules))), { live, join: `size ${axis}` })
    // Side by side in one box, a way of being large is the same words for all of them.
    const alike = (ready) => (ready.every(({ view, key }) => holderOf(view, key) === holderOf(ready[0].view, ready[0].key)) ? studio.together(ready) : ready)
    const widen = (to, live) => studio.adjust(`Set the ${name}`, (draft) => draft.set(frame.id, { [name]: to }), { live, join: `size ${axis}` })
    const typed = (to, live) => (/^(fill|hug)$/.test(to) ? set([to, null], `${upper(to)} the ${name}`) : frame && mode === 'fill' && typeof to === 'number' ? widen(to, live) : set(['fixed', to], `Set the ${name}`, live))
    return html`<fd-number label=${label} tip=${upper(name)} unit="px" units=${UNITS} words="fill hug" min="0" placeholder=${same ? nothing : 'Mixed'} ?data-soft=${mode !== 'fixed'} ?disabled=${off} .value=${live(odd ?? (same ? lengths[0] : null))}
        @input=${({ detail }) => typed(detail.value, true)}
        @change=${({ detail }) => typed(detail.value)}></fd-number>
      <fd-select label=${`How it gets its ${name}`} ?disabled=${off} .options=${MODES} .value=${live(mode)} @change=${({ detail }) => set([detail.value, null], `${upper(detail.value)} the ${name}`)}></fd-select>`
  }

  // turns is how far things are turned, however they say so, with the keys of a mirror: once somebody opened it, or one is.
  turns(held) {
    const { studio } = this
    const [first, ...rest] = held.map(({ style }) => turnOf(style))
    const same = rest.every((one) => one === first)
    if (!this.opened('turn') && same && !first && ['rotate', 'scale'].every((name) => this.fields.look(name).shown === 'none')) return nothing
    const set = (to, live) => studio.adjust('Turn it', (draft, items) => items.forEach((item) => dressed(studio, draft, item, turnTo(item.held, to ?? 0))), { live })
    return html`<fd-number icon="rotate-cw" tip="Turned by" unit="°" digits="1" placeholder=${same ? nothing : 'Mixed'} ?disabled=${studio.readOnly} .value=${live(same ? first : null)}
        @input=${({ detail }) => set(detail.value, true)}
        @change=${({ detail }) => set(detail.value)}></fd-number>
      <div class="fd-tools">${this.does('flip-x')}${this.does('flip-y')}</div>`
  }

  // limits are the least and the most size, once somebody opened them, or something is said of one.
  limits() {
    const { fields } = this
    const all = [
      ['min-width', 'Min W', 'Least width', 'auto'],
      ['max-width', 'Max W', 'Most width', 'none'],
      ['min-height', 'Min H', 'Least height', 'auto'],
      ['max-height', 'Max H', 'Most height', 'none'],
    ]
    const limited = all.some(([name]) => fields.look(name).said && !/^(0|0px|none|auto)$/.test(fields.look(name).shown))
    if (!limited && !this.opened('limits')) return nothing
    return all.map(([name, label, tip, word]) => fields.number([name], { label, tip, kinds: ['length'], clears: null, words: [word], min: 0 }))
  }

  // stand moves what is free by so many pixels along an axis, counted from where the board has it.
  stand(axis, to, moving = false) {
    const { studio } = this
    const [{ view, key, page, held }] = studio.ready
    const from = held.box[axis] - (moving ? 0 : round(this.base?.[axis] ?? (view.box(holderOf(view, key) ?? page.body.key)?.[axis] ?? 0)))
    const by = moving ? to : to - from
    if (moving) this.base = view.box(holderOf(view, key) ?? page.body.key)
    else this.base = null
    studio.adjust('Move it', (draft, items) => items.forEach((item) => shift(draft, item.held, { [axis]: by }, studio.entry(item.held.rules))), { live: moving, join: `stand ${axis}` })
  }

  more(event, ids = ['limits', 'ratio', 'sticky', 'turn', 'margin']) {
    const titles = { limits: 'Least and most size', ratio: 'The shape it keeps', sticky: 'Stay in view', turn: 'Turn or flip it', margin: 'Space around it' }
    this.studio.bridge.menu(event.currentTarget, ids.map((id) => ({ title: titles[id], checked: this.opened(id), run: () => this.turn(id) })))
  }

  // sides are four lengths of a box: as two, across and up, while they agree, or each by itself.
  sides(id, title, { names, kinds, words = [], always = false }) {
    const { fields } = this
    const now = names.map((name) => fields.look(name))
    if (!always && !this.opened(id) && now.every((n) => /^(0px|auto)$/.test(n.shown) && !n.said)) return nothing
    const [t, r, b, l] = names
    const agree = now[0].shown === now[2].shown && now[1].shown === now[3].shown
    const each = this.opened(`${id} each`) || !agree
    const field = (list, icon, tip) => fields.number(list, { icon, tip, kinds, words, title: `Set the ${title.toLowerCase()}` })
    return html`<div class="sides">
      <div class="fd-props">
        ${each
          ? html`${field([t], 'panel-top', `${title}: top`)}${field([r], 'panel-right', `${title}: right`)}${field([b], 'panel-bottom', `${title}: bottom`)}${field([l], 'panel-left', `${title}: left`)}`
          : html`${field([l, r], 'move-horizontal', `${title}: left and right`)}${field([t, b], 'move-vertical', `${title}: top and bottom`)}`}
      </div>
      ${this.key(each ? 'Two sides at once' : 'Each side by itself', 'square-dashed', () => this.turn(`${id} each`, !each), { on: each, off: each && !agree })}
    </div>`
  }

  // layout is how a box lays out what it holds.
  layout(items, { holds }) {
    const { fields } = this
    const display = fields.look('display')
    const down = /^column/.test(fields.look('flex-direction').shown)
    const kind = display.mixed ? null : /grid$/.test(display.shown) ? 'grid' : /flex$/.test(display.shown) ? (down ? 'column' : 'row') : 'block'
    const lay = (to) => {
      if (to === 'block') return { display: fields.gone('display', 'block'), 'flex-direction': null, 'grid-template-columns': null, gap: null }
      if (to === 'grid') return { display: 'grid', ...(kind === 'grid' ? {} : { 'grid-template-columns': 'repeat(2, 1fr)' }), ...(fields.look('gap').said ? {} : { gap: '16px' }) }
      return { display: 'flex', 'flex-direction': to === 'column' ? 'column' : fields.gone('flex-direction', 'row'), ...(fields.look('gap').said ? {} : { gap: '8px' }) }
    }
    const flex = kind === 'row' || kind === 'column'
    const across = ['left', 'right'].map((side) => `padding-${side}`)
    const up = ['top', 'bottom'].map((side) => `padding-${side}`)
    return this.part(
      'Layout',
      () => html`
        ${holds
          ? html`<div class="fd-props">
              <fd-segmented class="fd-wide" label="How it lays out what it holds" ?disabled=${this.studio.readOnly} .options=${[{ value: 'block', title: 'As text flows', icon: 'square' }, { value: 'row', title: 'In a row', icon: 'columns' }, { value: 'column', title: 'In a column', icon: 'rows' }, { value: 'grid', title: 'In a grid', icon: 'layout-grid' }]} .value=${live(kind)} @change=${({ detail }) => this.studio.attempt(() => laidOut(this.studio, detail.value, `Lay it out as a ${detail.value}`, lay(detail.value)))}></fd-segmented>
              ${flex ? this.matrix(kind) : nothing}
              ${kind === 'grid'
                ? gridPart(this)
                : nothing}
            </div>`
          : nothing}
        ${this.sides('padding', 'Padding', { names: [up[0], across[1], up[1], across[0]], kinds: ['space'], always: true })}
        ${holds && items.length === 1
          ? html`<fd-switch label="Cut off what sticks out" ?checked=${live(fields.look('overflow-x').shown !== 'visible')} ?disabled=${this.studio.readOnly} @change=${({ detail }) => fields.set(detail.value ? 'Cut off what sticks out' : 'Show what sticks out', { overflow: detail.value ? 'hidden' : fields.gone('overflow', 'visible') })}></fd-switch>`
          : nothing}
      `,
    )
  }

  // tall has a page be as high as its window, for what is said of its middle, its end or the whole of it.
  tall() {
    const isLow = ({ view, key, page, frame, file }) => key === page.body.key && !nameIn(file) && !(parseFloat(view.style(key)?.minHeight) >= frame.height - 1)
    return this.fields.items.every(isLow) ? { 'min-height': '100vh' } : {}
  }

  // matrix places what a row or a column holds: a spot sets both ways at once.
  matrix(kind) {
    const { fields } = this
    const down = kind === 'column'
    const spots = ['flex-start', 'center', 'flex-end']
    const norm = (said) => ({ start: 'flex-start', left: 'flex-start', normal: 'flex-start', end: 'flex-end', right: 'flex-end' })[said] ?? said
    const main = norm(fields.look('justify-content').shown)
    const cross = fields.look('align-items').shown
    const spread = /^space-/.test(main)
    const between = down ? 'row-gap' : 'column-gap'
    // A gap so wide was found between two things and meant by nobody: spread out, they take what there is.
    const found = !spread && parseFloat(fields.look(between).shown) > WIDE
    const words = down ? [['top', 'middle', 'bottom'], ['left', 'centre', 'right']] : [['left', 'centre', 'right'], ['top', 'middle', 'bottom']]
    const cells = []
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const [m, c] = down ? [row, col] : [col, row]
        const on = (spread || main === spots[m]) && (norm(cross) === spots[c] || (cross === 'stretch' && c === 0) || (/^(normal|stretch|baseline)$/.test(cross) && c === 0))
        const title = `${upper(words[0][m])}, ${words[1][c]}`
        cells.push(html`<button type="button" class="spot" aria-pressed=${on} aria-label=${title} data-tip=${title} ?disabled=${this.studio.readOnly} @click=${() => fields.set('Place what it holds', { ...(spread ? {} : { 'justify-content': m ? spots[m] : fields.gone('justify-content', 'flex-start') }), 'align-items': spots[c], ...(row && this.tall()) })}><i></i></button>`)
      }
    }
    return html`<div class="matrix" data-way=${kind} role="group" aria-label="Where it places what it holds">${cells}</div>
      <div class="beside">
        ${fields.number(['row-gap', 'column-gap'], { icon: down ? 'align-vertical-space-between' : 'align-horizontal-space-between', tip: spread ? 'Between them, at least' : 'Between them', title: 'Between them', kinds: ['space'], min: 0, words: ['normal'], from: (shown) => (shown === 'normal' ? 0 : parseFloat(shown)) })}
        <div class="fd-tools">
          ${this.key('Spread them out', 'align-horizontal-distribute-center', () => fields.set('Spread them out', { 'justify-content': spread ? fields.gone('justify-content', 'flex-start') : 'space-between', ...(found && { gap: fields.gone('gap', 'normal') }), ...(down && !spread && this.tall()) }), { on: spread })}
          ${this.key('Stretch them across', down ? 'stretch-horizontal' : 'stretch-vertical', () => fields.set('Stretch them across', { 'align-items': /^(normal|stretch)$/.test(cross) ? 'flex-start' : fields.gone('align-items', 'stretch') }), { on: /^(normal|stretch)$/.test(cross) })}
          ${this.key('Go on in the next line', 'wrap-text', () => fields.set('Wrap', { 'flex-wrap': fields.look('flex-wrap').shown === 'nowrap' ? 'wrap' : fields.gone('flex-wrap', 'nowrap') }), { on: fields.look('flex-wrap').shown !== 'nowrap' })}
        </div>
      </div>`
  }

  text(texted) {
    const { fields } = this
    const fonts = this.typefaces(fields.look('font-family').said)
    const lines = (shown, shows) => (shown === 'normal' ? NaN : parseFloat(shown) / parseFloat(shows('font-size')))
    const decor = fields.look('text-decoration-line').shown
    const keysOf = (id) => (texted ? command(id).keys : '')
    const flip = (word) => fields.set(word === 'underline' ? 'Underline' : 'Strike through', { 'text-decoration': decor.includes(word) ? 'none' : word })
    return html`<div class="fd-props">
      ${styleRow(this)}
      <div class="fd-wide">${fields.pick('font-family', { label: 'Typeface', title: 'Set the typeface', options: fonts, kinds: ['font'], read: (now) => fonts.find((f) => f.value === now.said)?.value ?? now.said ?? now.shown })}</div>
      ${fields.pick('font-weight', { label: 'Weight', title: 'Set the weight', kinds: ['weight'], options: WEIGHTS.map(([value, title]) => ({ value: String(value), title })) })}
      ${fields.number(['font-size'], { icon: 'a-large-small', tip: 'Size', kinds: ['size'], min: 1, title: 'Set the text size' })}
      ${fields.number(['line-height'], { icon: 'between-horizontal-start', tip: 'Line height', unit: '×', step: 0.05, min: 0, kinds: ['line'], from: lines, to: (n) => String(round(n)), words: ['normal'], title: 'Set the line height' })}
      ${fields.number(['letter-spacing'], { icon: 'between-vertical-start', tip: 'Letter spacing', step: 0.1, words: ['normal'], from: (shown) => (shown === 'normal' ? 0 : parseFloat(shown)), clears: null, title: 'Set the letter spacing' })}
      ${fields.color('color', { label: 'Text colour', clears: false })}
      ${fields.segments('text-align', { label: 'Alignment', title: 'Align the text', read: (now) => ({ start: 'left', end: 'right', 'match-parent': 'left' })[now.shown] ?? now.shown, options: [{ value: 'left', title: 'Left', icon: 'text-align-start' }, { value: 'center', title: 'Centre', icon: 'text-align-center' }, { value: 'right', title: 'Right', icon: 'text-align-end' }, { value: 'justify', title: 'Both sides', icon: 'text-align-justify' }] })}
      <div class="fd-tools">
        ${this.key('Italic', 'italic', () => fields.set('Italic', { 'font-style': fields.look('font-style').shown === 'italic' ? fields.gone('font-style', 'normal') : 'italic' }), { on: fields.look('font-style').shown === 'italic', keys: keysOf('italic') })}
        ${this.key('Underline', 'underline', () => flip('underline'), { on: decor.includes('underline'), keys: keysOf('underline') })}
        ${this.key('Strike through', 'strikethrough', () => flip('line-through'), { on: decor.includes('line-through'), keys: keysOf('strike') })}
        ${this.key('Capitals', 'case-sensitive', () => fields.set('Capitals', { 'text-transform': fields.look('text-transform').shown === 'uppercase' ? fields.gone('text-transform', 'none') : 'uppercase' }), { on: fields.look('text-transform').shown === 'uppercase' })}
      </div>
      ${linesPart(this)}
      ${texted ? nothing : html`<p class="fd-caption fd-wide">What stands in it takes these, unless it says otherwise.</p>`}
    </div>`
  }

  // typefaces are those to choose from: the board's own, those every computer has, and what its styles say
  // besides. now is what the styles say of what is picked: it is among them as it is written there.
  typefaces(now) {
    const { board } = this.studio
    const said = [...board.texts.values()].flatMap((text) => [...text.replace(/@font-face\s*\{[^}]*\}/g, '').matchAll(/font-family:\s*([^;}"]+|"[^"]+"[^;}]*)/g)].map((m) => m[1].trim()))
    const used = [...new Set([now, ...said])].filter((value) => value && !/var\(|inherit/.test(value))
    const own = fontsOf(board).map(({ family }) => ({ value: used.find((value) => firstOf(value) === family) ?? valueOf(family), title: family, group: 'The board’s fonts' }))
    const more = used.filter((value) => !own.some(({ title }) => title === firstOf(value)) && !FONTS.some((font) => font.value === value))
    return [...own, ...FONTS, ...more.slice(0, 12).map((value) => ({ value, title: firstOf(value) }))]
  }

  border() {
    const { fields } = this
    const of = (part, sides = SIDES) => sides.map((side) => `border-${side}-${part}`)
    const widths = of('width').map((name) => fields.look(name))
    // The sides that have a line: all four, or the one under a heading.
    const drawn = SIDES.filter((side, i) => widths[i].mixed || parseFloat(widths[i].shown) > 0)
    const has = drawn.length > 0
    const even = widths.every(({ shown, mixed }) => shown === widths[0].shown && mixed === widths[0].mixed)
    const apart = this.opened('edges') || !even
    const styles = of('style', drawn)
    // edge is the line of one side in one word. One that had none is drawn as the others are.
    const edge = (side, width) => {
      const like = fields.look(`border-${side}-style`).shown === 'none' ? drawn[0] : side
      const [style, color] = ['style', 'color'].map((part) => fields.look(`border-${like}-${part}`))
      return parseFloat(width) ? [width, style.shown, color.said].filter(Boolean).join(' ') : '0'
    }
    const corners = CORNERS.map((corner) => `border-${corner}-radius`)
    const same = corners.every((name) => fields.look(name).shown === fields.look(corners[0]).shown)
    const each = this.opened('corners') || !same
    const line = this.studio.tokens.list.find((token) => token.kind === 'color' && /border|line|rule|divider/.test(token.name))
    const bare = Object.fromEntries([...SIDES, 'width', 'style', 'color'].map((part) => [`border-${part}`, null]))
    return this.part(
      'Border and corners',
      () => html`
        ${has
          ? html`<div class="fd-props">${fields.color(of('color', drawn), { label: 'Border colour', clears: false, title: 'Set the border colour' })}</div>
              <div class="sides">
                <div class="fd-props">
                  ${apart
                    ? SIDES.map((side) => fields.number([`border-${side}-width`], { icon: `panel-${side}`, tip: `Border width: ${side}`, min: 0, step: 1, title: 'Set the border width', as: (width) => ({ [`border-${side}`]: edge(side, width) }) }))
                    : fields.number(of('width'), { icon: 'square', tip: 'Border width', min: 0, step: 1, title: 'Set the border width' })}
                  ${fields.pick(styles[0], { label: 'Line', title: 'Set the line', options: [{ value: 'solid', title: 'Solid' }, { value: 'dashed', title: 'Dashed' }, { value: 'dotted', title: 'Dotted' }], write: (value) => Object.fromEntries(styles.map((name) => [name, value])) })}
                </div>
                ${this.key(apart ? 'One line all around' : 'A line for each side', 'square-dashed', () => this.turn('edges', !apart), { on: apart, off: apart && !even })}
              </div>`
          : nothing}
        <div class="sides">
          <div class="fd-props">
            ${each
              ? corners.map((name, i) => fields.number([name], { label: ['↖', '↗', '↘', '↙'][i], tip: `Corner: ${CORNERS[i].replace('-', ' ')}`, kinds: ['radius'], min: 0, title: 'Round a corner' }))
              : fields.number(corners, { icon: 'square-round-corner', tip: 'Corners', kinds: ['radius'], min: 0, title: 'Round the corners' })}
          </div>
          ${this.key(each ? 'All corners at once' : 'Each corner by itself', 'square-dashed', () => this.turn('corners', !each), { on: each, off: each && !same })}
        </div>
      `,
      {
        keys: has
          ? this.key('Take the border away', 'minus', () => fields.set('Take the border away', { ...bare, border: null, 'border-width': of('width').map((name) => fields.gone(name, '0')).find(Boolean) ?? null }))
          : this.key('Add a border', 'plus', () => fields.set('Add a border', { ...bare, border: `1px solid ${line?.use ?? '#d0d0d5'}` })),
      },
    )
  }

  // content is what an element says or shows beside its text: where it leads, its picture, a field's words.
  content(one) {
    const { studio } = this
    const { node, file, key, page } = one
    const attr = (name, label, { rows } = {}) => {
      const now = value(node, name) ?? ''
      const set = (event) => event.target.value !== now && studio.attempt(() => studio.act(`Set ${label.toLowerCase()}`, (draft) => setAttribute(draft, file, key, name, event.target.value || (name === 'alt' ? '' : null))))
      return html`<fd-field class="fd-wide" label=${label}>${rows ? html`<textarea rows=${rows} ?readonly=${studio.readOnly} .value=${typing(now, `${this.about} ${name}`)} @change=${set}></textarea>` : html`<input ?readonly=${studio.readOnly} .value=${typing(now, `${this.about} ${name}`)} @change=${set} />`}</fd-field>`
    }
    const { fields } = this
    if (node.tag === 'img') {
      const picture = fileOf(studio.board, one)
      return this.part('Picture', () => html`<div class="fd-props">
        ${attr('src', 'File')}${attr('alt', 'What it shows, for who cannot see it')}
        <div class="fd-wide">${fields.segments('object-fit', { label: 'How it fits', title: 'Fit the picture', read: (now) => now.shown, options: [{ value: 'cover', title: 'Cover' }, { value: 'contain', title: 'Contain' }, { value: 'fill', title: 'Stretch' }] })}</div>
        <div class="fd-wide">${pictureFocus(this, one)}</div>
      </div>`, { keys: html`${(picture ? studio.elsewhere.entries(picture) : []).map(({ title, icon, run }) => this.key(title, icon, run))}${this.key('Pick another', 'images', () => studio.canvas.onpicture(one))}` })
    }
    const parts = []
    if (/^(input|textarea|select)$/.test(node.tag)) {
      parts.push(this.part('Field', () => html`<div class="fd-props">
        ${node.tag === 'select' ? nothing : attr('placeholder', 'Hint')}${node.tag === 'input' ? attr('value', 'Value') : nothing}${node.tag === 'input' ? attr('type', 'Kind') : nothing}
        <fd-switch class="fd-wide" label="Cannot be used" ?checked=${live(value(node, 'disabled') !== null)} ?disabled=${studio.readOnly} @change=${({ detail }) => studio.attempt(() => studio.act('Turn the field off or on', (draft) => setAttribute(draft, file, key, 'disabled', detail.value ? '' : null)))}></fd-switch>
      </div>`))
    }
    parts.push(this.link(one, page))
    return parts
  }

  // link is the frame an element leads to in the prototype.
  link(one) {
    const { studio } = this
    const link = linkOf(one.node)
    const address = link ? (value(link, 'href') ?? '') : ''
    const path = address && within(one.file, address)
    const targets = linkTargets(studio, one)
    const to = targets.find((frame) => frame.file === path)
    const options = [{ value: '', title: 'Nowhere' }, { value: BACK, title: 'Back to where one was' }, ...targets.map((frame) => ({ value: frame.file, title: frame.title || frame.id, group: 'Frames' })), ...(address && address !== '#' && !to ? [{ value: address, title: address, group: 'Elsewhere' }] : [])]
    return this.part('Leads to', () => html`<fd-select label="Where a click leads" ?disabled=${studio.readOnly} .options=${options} .value=${live(leadsBack(one) ? BACK : to ? to.file : address === '#' ? '' : address)} @change=${({ detail }) => {
      const next = targets.some((f) => f.file === detail.value) ? addressOf(one.file, detail.value) : detail.value
      studio.attempt(() => lead(studio, one, next || null))
    }}></fd-select>${goes(studio, one)}`)
  }

  // ---- the code

  code(one) {
    const { studio } = this
    const { page, node, file, key } = one
    const [{ rules, view }] = this.fields.items
    const source = outerOf(page, node)
    return html`<div class="fd-scroll">
      <section class="fd-section">
        <h3>HTML<span class="fd-spacer"></span>${this.key('Copy it', 'copy', () => studio.canvas.oncopy(source))}</h3>
        <textarea class="source" spellcheck="false" rows=${Math.min(18, source.split('\n').length + 1)} aria-label="Its HTML" ?readonly=${studio.readOnly} .value=${typing(source, this.about)}
          @change=${(event) => studio.attempt(() => studio.act(`Edit the HTML of ${studio.called(one)}`, (draft) => replaceWith(draft, file, key, event.target.value)))}></textarea>
      </section>
      <section class="fd-section">
        <h3>What dresses it<span class="fd-spacer"></span><small class="fd-caption">the strongest first</small></h3>
        ${repeat([...rules].reverse(), (entry) => `${entry.sheet?.path ?? ''} ${entry.n ?? 'own'}`, (entry) => this.rule({ ...one, view }, entry, rules))}
        ${rules.length ? nothing : html`<p class="fd-caption">No rule yet: it looks as the browser has it.</p>`}
      </section>
    </div>`
  }

  rule(one, entry, rules) {
    const { studio } = this
    const decls = entry.rule.items.filter((item) => item.kind === 'decl')
    const text = decls.map(saysDecl).join('\n')
    const beaten = decls.filter((d) => d.name.startsWith('--') === false && said(rules, d.name)?.entry !== entry).map((d) => d.name)
    const about = `${this.about} ${entry.sheet?.path} ${entry.selector}`
    const write = (words) => {
      const next = css.inline(words).items.filter((item) => item.kind === 'decl')
      const values = Object.fromEntries([...decls.map((d) => [d.name, null]), ...next.map((d) => [d.name, `${pageSays(entry, d.value)}${d.important ? ' !important' : ''}`])])
      // What is written in a rule stays in that one, whatever the frame.
      const view = Object.create(one.view, { reach: { value: null } })
      studio.attempt(() => studio.act(`Edit ${entry.inline ? 'its own style' : entry.selector}`, (draft) => setStyle(draft, view, one.key, values, entry.inline ? 'element' : entry, rules, true)))
      const none = slipsIn(words, { isInline: true }).filter(({ kind }) => kind === 'words')
      this.lost = none.length ? { about, slips: none } : null
      if (none.length) studio.draw()
    }
    const limit = entry.inline ? null : limitIn(entry.rule)
    const when = entry.inline ? [] : whenSays(entry)
    return html`<div class="css-rule">
      <header><code>${entry.inline ? 'style, on the element' : entry.selector}</code><small>${entry.inline ? '' : (entry.sheet.path ?? 'this page')}${limit ? ` · ${lower(saysReach(limit))}` : ''}${when.map((words) => ` · ${words}`)}${entry.count > 1 ? ` · ${entry.count}` : ''}</small></header>
      <textarea class="source" spellcheck="false" rows=${Math.max(1, decls.length)} aria-label=${`What ${entry.inline ? 'its own style' : entry.selector} says`} ?readonly=${studio.readOnly} .value=${typing(text, about)} @change=${(event) => write(event.target.value)}></textarea>
      ${this.slips(about, text, write)}
      ${beaten.length ? html`<small class="fd-caption">A stronger rule says ${beaten.join(', ')}.</small>` : nothing}
    </div>`
  }

  // slips are what of a rule is no CSS. It stays where it is written, and is told; words that are no declaration have no place in the
  // rule, and are told until something else is written. write puts other words into the rule.
  slips(about, text, write) {
    if (this.lost?.about === about && (this.lost.beside ??= text) !== text) this.lost = null
    const lost = this.lost?.about === about ? this.lost.slips : []
    const right = (slip) => write(lost.includes(slip) ? `${text}\n${slip.near};` : righted(text, ({ said: words }) => words === slip.said, { isInline: true }))
    return [...slipsIn(text, { isInline: true }), ...lost].map((slip) => html`<div class="slip" role="status">
      <fd-lamp state="hollow-amber" decorative></fd-lamp><small>${saysSlip(slip, { isLined: !lost.includes(slip) })}</small>
      ${slip.near && !this.studio.readOnly ? html`<button type="button" class="fd-key" data-size="small" @click=${() => right(slip)}>Make it ${slip.near}</button>` : nothing}
    </div>`)
  }

  // ---- frames

  frame(frames) {
    const { studio } = this
    const { board, readOnly } = studio
    const one = frames.length === 1 ? frames[0] : null
    const same = (name) => (frames.every((f) => f[name] === frames[0][name]) ? frames[0][name] : null)
    const set = (name, to, live = false) => studio.adjust(`Set the ${/x|y/.test(name) ? 'place' : name}`, (draft) => frames.forEach((f) => draft.set(f.id, { [name]: Math.round(to) })), { live, join: `frame ${name} ${frames.map((f) => f.id)}` })
    const field = (name, label, tip, side = false) => html`<fd-number label=${label} tip=${tip} unit="px" min=${side ? SIDE.least : nothing} max=${side ? SIDE.most : nothing} placeholder=${same(name) === null ? 'Mixed' : nothing} ?disabled=${readOnly} .value=${live(same(name))} @input=${({ detail }) => set(name, detail.value, true)} @change=${({ detail }) => set(name, detail.value)}></fd-number>`
    const styled = (one && studio.styled) || []
    const isHome = !!one && !!nameIn(one.file)
    if (styled.length) this.fields.start(styled)
    return html`
      <div class="fd-pane-head">
        <fd-icon name=${one ? frameIcon(one) : 'frame'} size="15"></fd-icon>
        <h2>${one ? html`<input class="title" aria-label="The frame's name" maxlength="80" ?readonly=${readOnly} .value=${typing(one.title || one.id, this.about)} @focus=${(event) => event.target.select()} @change=${(event) => event.target.value.trim() && studio.attempt(() => studio.act('Rename the frame', (draft) => draft.set(one.id, { title: event.target.value.trim() })))} />` : `${frames.length} frames`}</h2>
        <button type="button" class="fd-tool" aria-label="More" data-tip="More" @click=${(event) => studio.canvas.onmenu(event.currentTarget)}><fd-icon name="ellipsis" size="16"></fd-icon></button>
      </div>
      <div class="fd-scroll">
        ${one ? this.components([{ frame: one, file: one.file, node: null }], this) : nothing}
        ${isHome
          ? this.home(one, styled, field)
          : this.part('Frame', () => html`
          ${frames.length > 1 ? html`<div class="fd-tools spread">${['left', 'center', 'right', 'top', 'middle', 'low'].map((id) => this.does(id))}</div>` : nothing}
          <div class="fd-props">
            <fd-select class="fd-wide" label="Size" placeholder="Its own size" ?disabled=${readOnly} .options=${SIZES.map((size) => ({ value: size.id, title: `${size.title}, ${size.width} × ${size.height}`, group: size.group }))} .value=${live(sizeOf({ width: same('width'), height: same('height') })?.id ?? '')} @change=${({ detail }) => { const { width, height } = named(detail.value); studio.attempt(() => studio.act('Size the frame', (draft) => frames.forEach((f) => draft.set(f.id, { width, height })))) }}></fd-select>
            ${field('x', 'X', 'From the left')}${field('y', 'Y', 'From the top')}${field('width', 'W', 'Width', true)}${field('height', 'H', 'Height', true)}
          </div>
        `, { keys: html`${frames.length > 2 ? this.key('Space evenly', 'align-horizontal-space-between', () => tidy(studio)) : nothing}${this.key('Fit the height to what is in it', 'move-vertical', () => fitHeight(studio))}` })}
        ${framePart(this, frames)}
        ${isHome ? nothing : columnsPart(this, frames)}
        ${one && (studio.rulers || one.guides) ? this.guides(one) : nothing}
        ${isHome && styled.length ? this.looks(styled) : nothing}
        ${!isHome && styled.length ? html`${studio.reachOf(one.id) ? html`<div class="where">${this.sizes(styled)}</div>` : nothing}${this.layout(styled, { holds: true })}${this.part('Text in it', () => this.text(false), { shut: 'text' })}${this.paints.fill({})}` : nothing}
        ${this.recolor.part()}
        ${one ? this.source(one) : nothing}
        ${one ? this.page(one, board) : nothing}
      </div>
    `
  }

  // home is how large a component is, on its own page: its frame goes with it. Where it stands, and the space around it, is
  // what each copy says; with the frame picked, where that stands on the board (field).
  home(one, styled, field = null) {
    const { studio } = this
    const held = styled.map((item) => studio.hold(item))
    return this.part(
      field ? 'Place and size' : 'Size',
      () => html`<div class="fd-props">
        ${field ? html`${field('x', 'X', 'From the left')}${field('y', 'Y', 'From the top')}` : nothing}
        ${held.length ? html`${this.size(held, 'x', 'width', 'W', one)}${this.size(held, 'y', 'height', 'H', one)}${this.limits()}` : nothing}
      </div>`,
      {
        keys: html`${isSnug(studio, one) ? nothing : this.key('As large as the component', 'shrink', () => fitHeight(studio))}
          <button type="button" class="fd-tool" aria-label="More about its size" data-tip="Least and most size" ?disabled=${studio.readOnly} @click=${(event) => this.more(event, ['limits'])}><fd-icon name="plus" size="15"></fd-icon></button>`,
      },
    )
  }

  // guides are where those of a frame stand, to type: they come out of the rulers, too.
  guides(one) {
    const { studio } = this
    const said = guidesOf(one)
    const field = (axis, tip) => html`<label class="guides fd-wide" data-tip=${tip}>
      <b>${axis.toUpperCase()}</b>
      <input aria-label=${tip} placeholder="None" autocomplete="off" ?readonly=${studio.readOnly} .value=${typing(said[axis].join(', '), this.about)}
        @change=${(event) => studio.attempt(() => studio.act('Set the guides', (draft) => setGuides(draft, one.id, { ...said, [axis]: (event.target.value.match(/-?\d+(\.\d+)?/g) ?? []).map(Number) })))} />
    </label>`
    return this.part('Guides', () => html`<div class="fd-props">${field('x', 'Guides down the frame, in px from its left')}${field('y', 'Guides across it, in px from its top')}</div>`, {
      keys: one.guides ? this.key('Take them all away', 'trash', () => studio.act('Take the guides away', (draft) => setGuides(draft, one.id, {}))) : nothing,
    })
  }

  // page is what a frame is on the board: where the prototype starts, its page at other sizes, its note.
  page(one, board) {
    const { studio } = this
    const { readOnly } = studio
    const sizes = board.frames.filter((f) => f.file === one.file && f !== one)
    return html`
      ${nameIn(one.file) ? nothing : this.part('Prototype', () => html`<fd-switch label="Starts here" ?checked=${live(board.start?.id === one.id)} ?disabled=${readOnly} @change=${() => studio.attempt(() => studio.act('Start here', (draft) => draft.set(null, { start: one.id })))}></fd-switch>`, { keys: this.key('Play from here', 'play', () => studio.canvas.onplay(one)) })}
      ${nameIn(one.file) && !sizes.length ? nothing : this.part('The same page at another size', () => html`<div class="chips">
        ${sizes.map((f) => html`<button type="button" class="chip" @click=${() => studio.pick([{ frame: f.id }], { show: true })}><fd-icon name=${frameIcon(f)} size="13"></fd-icon>${f.width} × ${f.height}</button>`)}
        ${nameIn(one.file) ? nothing : others([one, ...sizes]).map((p) => html`<button type="button" class="chip" data-new ?disabled=${readOnly} @click=${() => studio.attempt(() => atSize(studio, one, p))}><fd-icon name="plus" size="12"></fd-icon>${p.title}</button>`)}
      </div>`)}
      ${this.part('What it is for', () => html`<textarea class="note fd-words" rows="2" aria-label="What the frame is for" placeholder="A line for who opens it next, and for your AI" ?readonly=${readOnly} maxlength="600" .value=${typing(one.note, this.about)} @change=${(event) => studio.attempt(() => studio.act('Say what the frame is for', (draft) => draft.set(one.id, { note: event.target.value.trim() || undefined })))}></textarea>
        <p class="fd-caption file"><fd-icon name="file-code" size="12"></fd-icon>${one.file}</p>`)}
    `
  }
}
