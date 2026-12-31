// timeline.js: how the model moves. The row at its top plays a clip and sets keys; below it are the keys of the open
// clip, one line for each thing that an object moves, over its whole length. While it is open the model is in the
// clip; closed, it is at rest.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { EASES } from '../anim/ease.js'
import { valueAt } from '../anim/clip.js'
import { removeClip, renameClip, setKey, setLength, track, withClip } from '../doc/edit.js'
import { formOf, tracksIn, walk } from '../doc/scene.js'
import { clamp, round } from '../geo/vec.js'
import { command, copyClip, fitLength, newClip, removeKeys } from './commands.js'
import { motionsMenu } from './menu.js'
import { number } from './fields.js'

const REPLAYS = { loop: { title: 'Again and again', icon: 'repeat' }, once: { title: 'Once', icon: 'once' }, swing: { title: 'There and back', icon: 'swing' } }
const FIELDS = { position: 'Place', rotation: 'Turn', scale: 'Size', reach: 'Reach', aim: 'Aim' }
const labelOf = (field) => FIELDS[field] ?? formOf(field) ?? field
const listOf = (value) => [value].flat() // how much there is of a form is one number
const STEP = 0.05 // seconds a key snaps to

const same = (a, b) => a.name === b.name && a.field === b.field && Math.abs(a.time - b.time) < 5e-4
export const clock = (seconds) => seconds.toFixed(2)

export class Timeline {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.drag = null
    studio.shiftKeys = (by) => this.shift(by)
    // While a clip plays only the time is written, not the whole pane.
    this.tick = () => {
      const line = this.el.querySelector('.playhead')
      if (line) line.style.left = this.part(studio.stage.time)
      const now = this.el.querySelector('.now')
      if (now) now.textContent = clock(studio.stage.time)
    }
  }

  get clip() {
    const { studio } = this
    return studio.clip ? studio.scene.clips[studio.clip] : null
  }

  part = (time) => `${((time / (this.clip?.length || 1)) * 100).toFixed(3)}%`

  draw() {
    const { studio } = this
    const { scene, doc } = studio
    if (!doc || doc.problem) return render(nothing, this.el)
    const names = Object.keys(scene.clips)
    if (studio.readOnly && !names.length) return render(nothing, this.el)
    render(html`${this.top(names)}${this.clip ? this.tracks() : nothing}`, this.el)
    return undefined
  }

  // ---- the row at the top

  top(names) {
    const { studio, clip } = this
    const { readOnly, bridge } = studio
    if (!names.length) {
      return html`<div class="transport">
        <button type="button" class="fd-key" data-size="small" aria-haspopup="menu" @click=${(event) => bridge.menu(event.currentTarget, this.firstMenu())}><fd-icon name="play" size="13"></fd-icon>Have it move</button>
        <span class="hint">${studio.tops.length ? `A ready movement for ${studio.called(studio.tops)}, or your own keys` : 'Pick what moves first, or ask your AI'}</span>
      </div>`
    }
    const { keys } = studio
    const play = clip?.play ?? 'loop'
    return html`<div class="transport">
      <button type="button" class="fd-tool play" aria-label=${studio.playing ? 'Stop' : 'Play'} data-tip=${studio.playing ? 'Stop' : 'Play'} data-keys="Space" @click=${() => studio.play()}><fd-icon name=${studio.playing ? 'pause' : 'play'} size="16"></fd-icon></button>
      <button type="button" class="fd-tool wide" aria-haspopup="menu" aria-label=${`Movement: ${studio.clip ?? 'At rest'}`} @click=${(event) => bridge.menu(event.currentTarget, this.clipsMenu(names))}><b>${studio.clip ?? 'At rest'}</b><fd-icon name="chevron-down" size="11"></fd-icon></button>
      ${clip
        ? html`<span class="time"><span class="now" .textContent=${live(clock(studio.stage.time))}></span>${number({ tip: 'Length', value: clip.length, unit: 's', min: 0.05, max: 3600, step: 0.1, digits: 2, disabled: readOnly, set: (value, now) => !now && value && this.long(value) })}</span>
            <button type="button" class="fd-tool" aria-haspopup="menu" aria-label=${`Plays ${REPLAYS[play].title.toLowerCase()}`} data-tip=${REPLAYS[play].title} ?disabled=${readOnly} @click=${(event) => bridge.menu(event.currentTarget, Object.entries(REPLAYS).map(([id, { title }]) => ({ title, checked: id === play, run: () => studio.attempt(() => studio.edit(`Play ${studio.clip} ${title.toLowerCase()}`, (scene) => withClip(scene, studio.clip, withPlay(scene.clips[studio.clip], id)))) })))}><fd-icon name=${REPLAYS[play].icon} size="16"></fd-icon></button>`
        : nothing}
      <span class="fd-spacer"></span>
      ${keys.length && !readOnly ? this.ease() : nothing}
      ${readOnly
        ? nothing
        : html`<button type="button" class="fd-tool" aria-haspopup="menu" aria-label="Ready movements" data-tip="Ready movements" ?disabled=${!studio.tops.length} @click=${(event) => bridge.menu(event.currentTarget, motionsMenu(studio))}><fd-icon name="wand-sparkles" size="16"></fd-icon></button>
            ${this.tool('key')}${clip ? this.tool('record') : nothing}`}
      <button type="button" class="fd-tool" aria-expanded=${!!clip} aria-label=${clip ? 'Close the timeline' : 'Open the timeline'} data-tip=${clip ? 'Close: the model at rest' : 'Open the timeline'} @click=${() => studio.showClip(clip ? null : names[0])}><fd-icon name=${clip ? 'chevron-down' : 'chevron-up'} size="16"></fd-icon></button>
    </div>`
  }

  tool(id) {
    const { studio } = this
    const one = command(id)
    return html`<button type="button" class="fd-tool ${id}" aria-pressed=${one.check ? !!one.check(studio) : nothing} aria-label=${one.title} data-tip=${one.title} data-keys=${one.keys} ?disabled=${!one.when(studio)} @click=${() => studio.attempt(() => one.run(studio))}><fd-icon name=${one.icon} size="16"></fd-icon></button>`
  }

  firstMenu() {
    const { studio } = this
    return [...motionsMenu(studio), null, { title: 'Set keys by hand', icon: 'diamond-plus', disabled: studio.readOnly, run: () => studio.attempt(() => newClip(studio)) }]
  }

  clipsMenu(names) {
    const { studio } = this
    const { clip, readOnly, bridge } = studio
    const ask = async () => {
      const { value } = await bridge.ui.prompt({ title: `Rename ${clip}`, label: 'Name', value: clip, confirm: 'Rename' })
      if (!value?.trim() || value.trim() === clip) return
      const next = renameClip(studio.doc.scene, clip, value)
      const to = Object.keys(next.clips)[Object.keys(studio.doc.scene.clips).indexOf(clip)]
      studio.clip = to
      studio.commit(next, `Rename ${clip} to ${to}`)
    }
    return [
      ...names.map((name) => ({ title: name, checked: name === clip, run: () => studio.showClip(name) })),
      { title: 'At rest', checked: !clip, run: () => studio.showClip(null) },
      null,
      { title: 'New movement', icon: 'plus', disabled: readOnly, run: () => studio.attempt(() => newClip(studio)) },
      ...(clip
        ? [
            { title: 'Rename', icon: 'pencil', disabled: readOnly, run: () => studio.attempt(ask) },
            { title: 'Make a copy', icon: 'copy-plus', disabled: readOnly, run: () => studio.attempt(() => copyClip(studio)) },
            { title: 'End it at its last key', disabled: readOnly, run: () => studio.attempt(() => fitLength(studio)) },
            { title: 'Delete', icon: 'trash', danger: true, disabled: readOnly, run: () => studio.attempt(() => this.drop()) },
          ]
        : []),
    ]
  }

  drop() {
    const { studio } = this
    const { clip } = studio
    studio.showClip(null)
    studio.commit(removeClip(studio.doc.scene, clip), `Delete the movement ${clip}`)
  }

  // long gives the clip another length: longer adds time at its end, shorter spreads its keys closer.
  long(value) {
    const { studio, clip } = this
    studio.attempt(() => studio.edit(`Length of ${studio.clip}`, (scene) => setLength(scene, studio.clip, value, value < clip.length)))
  }

  // ease says how the movement goes on from the picked keys.
  ease() {
    const { studio } = this
    const { keys, bridge } = studio
    const eases = keys.map(({ name, field, time }) => this.keyAt(name, field, time)?.[2] ?? 'smooth')
    const now = eases.every((one) => one === eases[0]) ? eases[0] : null
    const set = (ease) => () =>
      studio.attempt(() =>
        studio.edit(EASES[ease].label, (scene) =>
          keys.reduce((out, { name, field, time }) => {
            const list = out.clips[studio.clip].tracks[name]?.[field]
            return list ? track(out, studio.clip, name, field, list.map((key) => (Math.abs(key[0] - time) < 5e-4 ? [key[0], key[1], ease] : key))) : out
          }, scene),
        ),
      )
    return html`<button type="button" class="fd-tool wide" aria-haspopup="menu" aria-label=${`How it goes on from here: ${typeof now === 'string' ? EASES[now].label : 'Own'}`} data-tip="How it goes on from here" @click=${(event) => bridge.menu(event.currentTarget, Object.entries(EASES).map(([id, { label }]) => ({ title: label, checked: id === now, run: set(id) })))}>${this.curve(typeof now === 'string' ? now : 'smooth')}<span>${typeof now === 'string' ? EASES[now].label : 'Own'}</span><fd-icon name="chevron-down" size="11"></fd-icon></button>`
  }

  curve(ease) {
    const { of } = EASES[ease]
    const points = Array.from({ length: 17 }, (_, i) => `${(1 + (i / 16) * 18).toFixed(1)} ${(15 - of(i / 16) * 12).toFixed(1)}`)
    return html`<svg class="curve" viewBox="0 0 20 18" aria-hidden="true"><path d=${`M${points.join('L')}`} /></svg>`
  }

  // ---- the keys

  keyAt = (name, field, time) => this.clip.tracks[name]?.[field]?.find(([t]) => Math.abs(t - time) < 5e-4)

  // lines are what moves, in the order of the outliner.
  get lines() {
    const { clip, studio } = this
    const out = []
    walk(studio.scene, ({ name }) => {
      const tracks = clip.tracks[name]
      if (tracks) for (const field of tracksIn(tracks)) out.push({ name, field, keys: tracks[field], first: out.at(-1)?.name !== name })
    })
    return out
  }

  tracks() {
    const { studio, clip } = this
    const { lines } = this
    const marks = ticks(clip.length)
    return html`<div class="tracks" @contextmenu=${(event) => this.menu(event)}>
      <div class="scale-row"><span></span><div class="ruler" role="slider" tabindex="0" aria-label="Time" aria-valuemin="0" aria-valuemax=${clip.length} aria-valuenow=${round(studio.stage.time, 2)} aria-valuetext=${`${clock(studio.stage.time)} seconds`} @pointerdown=${(event) => this.scrub(event)} @keydown=${(event) => this.step(event)}>
        ${marks.map(({ time, label }) => html`<i style=${`left: ${this.part(time)}`} ?data-small=${!label}>${label}</i>`)}
        <b class="playhead" style=${`left: ${this.part(studio.stage.time)}`}></b>
      </div></div>
      <div class="lines" @pointerdown=${(event) => this.clear(event)}>
        ${lines.length
          ? repeat(lines, ({ name, field }) => `${name} ${field}`, (line) => this.line(line))
          : html`<p class="hint">${studio.readOnly ? 'Nothing moves in it.' : 'Nothing moves in it yet. Pick an object, go to a time and press K; or press Record and move things.'}</p>`}
      </div>
    </div>`
  }

  line({ name, field, keys, first }) {
    const { studio } = this
    const picked = studio.picked.includes(name)
    return html`<div class="track" ?data-picked=${picked} ?data-first=${first}>
      <button type="button" class="who" title=${`${name}: ${labelOf(field)}`} @click=${(event) => studio.pick([name], { add: event.shiftKey })}><span>${first ? name : ''}</span><small>${labelOf(field)}</small></button>
      <div class="keys-row" @dblclick=${(event) => this.make(event, name, field)}>
        ${keys.slice(0, -1).map((key, i) => html`<i class="span" ?data-still=${JSON.stringify(key[1]) === JSON.stringify(keys[i + 1][1])} style=${`left: ${this.part(key[0])}; right: ${(100 - (keys[i + 1][0] / this.clip.length) * 100).toFixed(3)}%`}></i>`)}
        ${keys.map((key) => {
          const one = { name, field, time: key[0] }
          return html`<button type="button" class="key" data-ease=${typeof key[2] === 'string' ? key[2] : nothing} aria-pressed=${studio.keys.some((other) => same(other, one))} aria-label=${`${name}, ${labelOf(field).toLowerCase()} at ${clock(key[0])} seconds: ${listOf(key[1]).map((n) => round(n, 2)).join(', ')}`} style=${`left: ${this.part(key[0])}`} @pointerdown=${(event) => this.hold(event, one)} @focus=${() => this.focus(one)} @keydown=${(event) => this.press(event, one)}></button>`
        })}
      </div>
    </div>`
  }

  // ---- a person's hand

  timeAt(event, el) {
    const { left, width } = el.getBoundingClientRect()
    return clamp((event.clientX - left) / width, 0, 1) * this.clip.length
  }

  scrub(event) {
    if (event.button) return
    const el = event.currentTarget
    const go = (one) => {
      const time = this.timeAt(one, el)
      this.studio.seek(one.ctrlKey || one.metaKey ? time : round(time / STEP, 0) * STEP)
    }
    el.setPointerCapture(event.pointerId)
    go(event)
    el.onpointermove = go
    el.onpointerup = el.onpointercancel = () => (el.onpointermove = el.onpointerup = el.onpointercancel = null)
  }

  step(event) {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    const { studio, clip } = this
    const to = by ? studio.time + by * STEP * (event.shiftKey ? 5 : 1) : { Home: 0, End: clip.length }[event.key]
    if (to === undefined) return
    event.preventDefault()
    event.stopPropagation()
    studio.seek(round(to, 3))
  }

  clear(event) {
    if (event.button || event.target.closest('button') || !this.studio.keys.length) return
    this.studio.keys = []
    this.studio.draw()
  }

  focus(one) {
    const { studio } = this
    if (this.drag || studio.keys.some((other) => same(other, one))) return
    studio.keys = [one]
    studio.draw()
  }

  // hold picks a key, and moves all that are picked in time.
  hold(event, one) {
    if (event.button) return
    event.stopPropagation()
    const { studio } = this
    const el = event.currentTarget
    const there = studio.keys.some((other) => same(other, one))
    if (event.shiftKey || event.ctrlKey || event.metaKey) studio.keys = there ? studio.keys.filter((other) => !same(other, one)) : [...studio.keys, one]
    else if (!there) studio.keys = [one]
    this.drag = { by: 0 }
    const row = el.parentElement
    const from = event.clientX
    const { width } = row.getBoundingClientRect()
    el.setPointerCapture(event.pointerId)
    el.onpointermove = (now) => {
      if (studio.readOnly || (!this.drag.by && Math.abs(now.clientX - from) < 3)) return
      const time = one.time + ((now.clientX - from) / width) * this.clip.length
      const by = (now.ctrlKey || now.metaKey ? time : round(time / STEP, 0) * STEP) - one.time
      if (Math.abs(by - this.drag.by) < 1e-6) return
      this.drag.by = by
      studio.doc.show(this.shifted(by).scene)
      studio.stage.update()
      this.draw()
    }
    el.onpointerup = el.onpointercancel = (now) => {
      el.onpointermove = el.onpointerup = el.onpointercancel = null
      const { by } = this.drag
      this.drag = null
      if (by && now.type === 'pointerup') this.shift(by)
      else {
        studio.doc.show(null)
        if (!by && now.type === 'pointerup' && !event.shiftKey) studio.seek(one.time)
        studio.draw()
      }
    }
    if (!studio.picked.includes(one.name)) studio.pick([one.name])
    studio.draw()
  }

  // shifted is the scene with the picked keys at another time, and those keys as they are then.
  shifted(by) {
    const { studio } = this
    let { scene } = studio.doc
    const { length, tracks } = scene.clips[studio.clip]
    const least = Math.min(...studio.keys.map((one) => one.time))
    const move = Math.max(by, -least)
    const keys = studio.keys.map((one) => ({ ...one, time: round(Math.min(one.time + move, 3600), 3) }))
    for (const { name, field } of studio.keys) {
      const mine = studio.keys.filter((one) => one.name === name && one.field === field)
      const list = tracks[name]?.[field]
      if (!list) continue
      const moving = list.filter(([time]) => mine.some((one) => Math.abs(one.time - time) < 5e-4))
      const next = moving.map(([time, ...rest]) => [round(time + move, 3), ...rest])
      const still = list.filter((key) => !moving.includes(key) && !next.some(([time]) => Math.abs(time - key[0]) < 5e-4))
      scene = track(scene, studio.clip, name, field, [...still, ...next])
    }
    return { scene, keys, longer: scene.clips[studio.clip].length > length }
  }

  shift(by) {
    const { studio } = this
    if (!studio.keys.length) return
    const { scene, keys } = this.shifted(by)
    const count = keys.length
    studio.keys = keys
    studio.attempt(() => studio.commit(scene, count === 1 ? 'Move a key' : `Move ${count} keys`, { join: `keys ${count}` }))
  }

  press(event, one) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      event.stopPropagation()
      this.studio.seek(one.time)
    }
  }

  // make sets a key where a line was pressed twice, with what the movement has there.
  make(event, name, field) {
    if (this.studio.readOnly || event.target.closest('.key')) return
    const { studio } = this
    const time = round(round(this.timeAt(event, event.currentTarget) / STEP, 0) * STEP, 3)
    const now = valueAt(this.clip.tracks[name][field], time, field === 'rotation')
    const value = Array.isArray(now) ? now.map((n) => round(n, 4)) : round(now, 4)
    studio.keys = [{ name, field, time }]
    studio.attempt(() => studio.commit(setKey(studio.doc.scene, studio.clip, name, field, time, value), `Set a key: ${name}`))
    studio.seek(time)
  }

  menu(event) {
    const { studio } = this
    if (!event.target.closest('.key') || studio.readOnly) return
    event.preventDefault()
    if (!studio.keys.length) return
    studio.bridge.menu(event, [
      ...Object.entries(EASES).map(([id, { label }]) => ({ title: label, run: () => studio.attempt(() => studio.edit(label, (scene) => studio.keys.reduce((out, { name, field, time }) => track(out, studio.clip, name, field, out.clips[studio.clip].tracks[name][field].map((key) => (Math.abs(key[0] - time) < 5e-4 ? [key[0], key[1], id] : key))), scene))) })),
      null,
      { title: 'Delete', icon: 'trash', keys: 'Del', danger: true, run: () => studio.attempt(() => removeKeys(studio)) },
    ])
  }
}

const withPlay = ({ play: _, ...clip }, play) => (play === 'loop' ? clip : { ...clip, play })

// ticks are the marks of the ruler: a number at round times, and small ones between.
function ticks(length) {
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60, 300].find((one) => length / one <= 12) ?? 600
  const small = step / 5
  const out = []
  for (let i = 0; i * small <= length + 1e-6; i++) out.push({ time: i * small, label: i % 5 ? '' : `${round(i * small, 1)}` })
  return out
}
