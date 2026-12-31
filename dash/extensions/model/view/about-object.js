// about-object.js: what can be changed of the objects that are picked: where they stand, what they are, what they are
// made of, what is done to them after, and how many there are.
import { html, live, nothing } from '../~kit/html.js'
import { placeIn } from '../anim/clip.js'
import { change, track } from '../doc/edit.js'
import { alike, filled } from '../doc/fields.js'
import { baseOf } from '../doc/library.js'
import { FILE, FORM, JOIN, LIGHTS, REPEAT, SIDES, fieldsOf, find, kindOf } from '../doc/scene.js'
import { CHANGES } from '../geo/change.js'
import { JOINS } from '../geo/join.js'
import { SHAPES } from '../geo/shapes.js'
import { length, round } from '../geo/vec.js'
import { BONE } from '../rig/fields.js'
import { canUnpack, command, lined, spread } from './commands.js'
import { choice, control, labelOf, number, row, text, three } from './fields.js'
import { Outline } from './outline.js'

const AXES = ['x', 'y', 'z']
const DRAWN = ['lathe', 'extrude', 'tube', 'mesh', 'file'] // these stand where their points are, not about their middle
const cap = (words) => words[0].toUpperCase() + words.slice(1)

export class AboutObject {
  // look has the controls of a material (about-look.js).
  constructor(studio, look) {
    this.studio = studio
    this.look = look
    this.outline = new Outline(() => studio.draw())
    this.all = false // whether a size goes to all three sides
  }

  // set changes fields of all picked objects.
  set = (title, fields, now = false) => {
    const { studio } = this
    const names = this.names
    studio.edit(`${title} of ${studio.called(names)}`, (scene) => names.reduce((out, name) => change(out, name, typeof fields === 'function' ? fields(find(scene, name).object) : fields), scene), { live: now })
  }

  page(objects) {
    this.names = objects.map((one) => one.name)
    const [first] = objects
    const one = objects.length === 1
    const kind = kindOf(first)
    const all = (test) => objects.every(test)
    const bodies = all((o) => ['shape', 'join', 'group', 'file'].includes(kindOf(o)))
    return html`${this.place(objects)}
      ${one ? { shape: () => this.shape(first), light: () => this.light(first), camera: () => this.camera(first), file: () => this.file(first), join: () => this.join(first), group: () => this.group(first), bone: () => this.bone(first) }[kind]() : this.several(objects)}
      ${bodies ? this.look.ofObjects(objects) : nothing}
      ${one && kind === 'shape' ? this.changes(first) : nothing}
      ${one && (first.forms || first.skin) ? this.bends(first) : nothing}
      ${one && bodies ? this.copies(first) : nothing}
      ${one ? this.note(first) : nothing}`
  }

  // ---- where it stands

  place(objects) {
    const { studio } = this
    const { stage, readOnly } = studio
    const [first] = objects
    const camera = !!first.camera || !!first.light
    const has = (name, field) => studio.at(name, field)
    const line = (title, field, how) => {
      const values = objects.map((one) => has(one.name, field))
      const mixed = AXES.map((_, i) => values.some((value) => Math.abs(value[i] - values[0][i]) > 1e-6))
      const set = (value, now, i) => {
        const titleOf = { position: 'Move', rotation: 'Turn', scale: 'Size' }[field]
        studio.edit(`${titleOf} ${studio.called(this.names)}`, (scene) =>
          this.names.reduce((out, name) => {
            const own = has(name, field)
            const next = field === 'scale' && this.all ? own.map((n) => round((n * value[i]) / (values[0][i] || 1), 5)) : own.with(i, value[i])
            return studio.placed(out, name, { [field]: next })
          }, scene), { live: now })
      }
      return html`<div class="field keyed"><span class="name">${title}</span><div class="value">${three({ name: title, value: values[0], set, disabled: readOnly, mixed, ...how })}</div>${this.key(objects, field)}</div>`
    }
    return html`<section class="fd-section place" aria-label="Where it stands">
      ${line('Place', 'position', { kind: 'point', step: stage.step })}
      ${line('Turn', 'rotation', { kind: 'turn', step: 5, digits: 1 })}
      ${camera ? nothing : line('Size', 'scale', { kind: 'scale', step: 0.05, digits: 3 })}
    </section>`
  }

  // key sets a key for a field at the time that shows, or takes it away; without an open clip there is none.
  key(objects, field) {
    const { studio } = this
    const { clip, scene, readOnly } = studio
    if (!clip) return nothing
    const time = placeIn(scene.clips[clip], studio.time)
    const at = (name) => scene.clips[clip].tracks[name]?.[field]
    const here = (name) => at(name)?.some(([t]) => Math.abs(t - time) < 5e-4)
    const moves = objects.some((one) => at(one.name))
    const on = objects.every((one) => here(one.name))
    const press = () => studio.attempt(() => {
      let next = studio.doc.scene
      for (const { name } of objects) {
        const keys = (at(name) ?? []).filter(([t]) => Math.abs(t - time) >= 5e-4)
        next = track(next, clip, name, field, on ? keys : [...keys, [round(time, 3), studio.at(name, field)]])
      }
      studio.commit(next, `${on ? 'Delete' : 'Set'} a key: ${studio.called(this.names)}`)
    })
    const title = on ? 'Take its key away' : moves ? 'Set a key now' : 'Have it move: set a key'
    return html`<button type="button" class="diamond" data-state=${on ? 'on' : moves ? 'moves' : 'off'} aria-label=${`${title}: ${labelOf(field)}`} data-tip=${title} data-tip-side="left" ?disabled=${readOnly} @click=${press}></button>`
  }

  several(objects) {
    const { studio } = this
    if (studio.readOnly) return nothing
    const does = (work) => () => studio.attempt(work)
    const line = (title, axis, icons) => html`<div class="field"><span class="name">${title}</span><div class="value"><div class="fd-tools">${icons.map(([icon, tip], i) => html`<button type="button" class="fd-tool" aria-label=${tip} data-tip=${tip} @click=${does(() => lined(studio, axis, i - 1))}><fd-icon name=${icon} size="15"></fd-icon></button>`)}
      ${objects.length > 2 ? html`<hr /><button type="button" class="fd-tool" aria-label="Space evenly" data-tip="Space evenly" @click=${does(() => spread(studio, axis))}><fd-icon name=${axis === 1 ? 'align-vertical-space-between' : 'align-horizontal-space-between'} size="15"></fd-icon></button>` : nothing}</div></div></div>`
    return html`<section class="fd-section"><h3>Line up</h3>
      ${line('Across', 0, [['align-start-vertical', 'By their left sides'], ['align-center-vertical', 'By their middles'], ['align-end-vertical', 'By their right sides']])}
      ${line('Height', 1, [['align-end-horizontal', 'By their feet'], ['align-center-horizontal', 'By their middles'], ['align-start-horizontal', 'By their tops']])}
      ${line('Depth', 2, [['align-start-vertical', 'By their backs'], ['align-center-vertical', 'By their middles'], ['align-end-vertical', 'By their fronts']])}
      <div class="row-keys">${['group', 'union', 'subtract', 'intersect'].map((id) => this.does(id))}</div>
    </section>`
  }

  does(id, title) {
    const { studio } = this
    const one = command(id)
    return html`<button type="button" class="fd-tool" aria-label=${title ?? one.title} data-tip=${title ?? one.title} data-keys=${one.keys ?? nothing} ?disabled=${!one.when(studio)} @click=${() => studio.attempt(() => one.run(studio))}><fd-icon name=${one.icon} size="16"></fd-icon></button>`
  }

  // ---- what it is

  shape(object) {
    const { studio } = this
    const { readOnly } = studio
    const { fields, label } = SHAPES[object.shape]
    const has = filled(fields, object)
    const { name } = object
    const line = (key) => {
      const field = fields[key]
      return row(labelOf(key), control(field, { name: key, value: has[key], disabled: readOnly, of: name, set: (value, now) => this.set(labelOf(key), { [key]: value }, now) }), field.about)
    }
    const drawn = { lathe: 'profile', extrude: Array.isArray(has.path) ? 'path' : null }[object.shape]
    const said = Object.keys(fields).filter((key) => key !== drawn && !['points', 'faces', 'detail', 'flat'].includes(key) && !(key === 'bevelSteps' && !has.bevel))
    const kinds = Object.entries(SHAPES).filter(([kind]) => kind !== 'mesh' || object.shape === 'mesh').map(([value, { label: title }]) => ({ value, title }))
    const made = studio.builder.of(object, studio.scene)
    return html`<section class="fd-section"><h3><span>${label}</span><span class="fd-spacer"></span>${readOnly ? nothing : html`<span class="kind">${choice({ label: 'Shape', value: object.shape, options: kinds, set: (shape) => this.set('Shape', { shape }) })}</span>`}</h3>
      ${made.error ? html`<p class="wrong">${made.error.replace(`${name}: `, '')}</p>` : nothing}
      ${drawn ? html`${this.outline.view({ points: has[drawn], turned: drawn === 'profile', closed: drawn === 'path', disabled: readOnly, of: `${name} ${object.shape}`, set: (points, now) => this.set('Outline', { [drawn]: points }, now) })}${readOnly ? nothing : html`<p class="fd-caption">Drag a point. Press the line for a new one, Delete takes one away.</p>`}` : nothing}
      ${object.shape === 'tube' ? this.points(object, has) : nothing}
      ${object.shape === 'mesh' ? html`<p class="fd-caption">${has.points.length} points, ${has.faces.length} faces</p>` : nothing}
      ${said.map(line)}
      ${this.origin(object)}
      <details class="more"><summary>How finely it is drawn</summary>${['detail', 'flat'].filter((key) => fields[key]).map(line)}</details>
    </section>`
  }

  // points are the places that a tube goes through.
  points(object, has) {
    const { readOnly, stage } = this.studio
    const set = (points, now) => {
      // Each point may have a radius of its own.
      const radius = Array.isArray(has.radius) && has.radius.length !== points.length ? { radius: points.map((_, i) => has.radius[Math.min(i, has.radius.length - 1)]) } : {}
      this.set('Points', { points, ...radius }, now)
    }
    return html`<ol class="points">${has.points.map(
      (point, i) => html`<li>${three({ kind: 'point', name: `Point ${i + 1}`, value: point, step: stage.step, disabled: readOnly, set: (value, now) => set(has.points.with(i, value), now) })}${readOnly
        ? nothing
        : html`<button type="button" class="fd-tool" aria-label="Take this point away" data-tip="Take it away" ?disabled=${has.points.length < 3} @click=${() => set(has.points.toSpliced(i, 1))}><fd-icon name="x" size="12"></fd-icon></button>`}</li>`,
    )}</ol>
    ${readOnly ? nothing : html`<button type="button" class="fd-key wide-key" data-size="small" @click=${() => set([...has.points, further(has.points)])}><fd-icon name="plus" size="13"></fd-icon>A point at its end</button>`}`
  }

  // origin is the place of a shape that stands at its position and that it turns about.
  origin(object) {
    const drawn = DRAWN.includes(object.shape)
    const value = object.origin === undefined ? (drawn ? 'drawn' : 'center') : typeof object.origin === 'string' ? object.origin : 'own'
    const options = [
      ...(drawn ? [{ value: 'drawn', title: object.shape === 'file' ? 'As in the file' : 'Where it was drawn' }] : []),
      ...Object.keys(SIDES).map((side) => ({ value: side, title: side === 'center' ? 'Its middle' : `Its ${side}` })),
      ...(value === 'own' ? [{ value: 'own', title: object.origin.join(', ') }] : []),
    ]
    return row('Turns about', choice({ label: 'What it turns about', disabled: this.studio.readOnly, value, options, set: (origin) => this.set('Middle', { origin: origin === (drawn ? 'drawn' : 'center') ? null : origin }) }), 'what stands at its place, and what it turns about')
  }

  light(object) {
    const fields = fieldsOf(object)
    const has = filled(fields, object)
    const keys = Object.keys(fields).filter((key) => object.light === 'spot' || !['angle', 'soft'].includes(key)).filter((key) => object.light !== 'sun' || key !== 'distance')
    return html`<section class="fd-section"><h3>Light</h3>
      <fd-segmented class="wide-choice" label="Kind of light" ?disabled=${this.studio.readOnly} .options=${Object.entries(LIGHTS).map(([value, { label: title }]) => ({ value, title }))} .value=${live(object.light)} @change=${({ detail }) => this.set('Light', { light: detail.value })}></fd-segmented>
      ${keys.map((key) => row(key === 'angle' ? 'Cone' : labelOf(key), control(fields[key], { name: key, value: has[key], disabled: this.studio.readOnly, of: object.name, set: (value, now) => this.set(labelOf(key), { [key]: value }, now) }), fields[key].about))}
      ${this.looks(object)}
    </section>`
  }

  camera(object) {
    const { studio } = this
    const fields = fieldsOf(object)
    const { fov } = filled(fields, object)
    const { stage } = studio
    const on = stage.through === object.name
    const here = () => {
      const { position, rotation } = stage.standing(object.name)
      studio.edit(`Move ${object.name}`, (scene) => studio.placed(change(scene, object.name, { look: null }), object.name, { position, rotation }))
    }
    return html`<section class="fd-section"><h3>Camera</h3>
      ${row('Sees', control(fields.fov, { name: 'fov', value: fov, disabled: studio.readOnly, of: object.name, set: (value, now) => this.set('Lens', { fov: value }, now) }), fields.fov.about)}
      ${this.looks(object)}
      <div class="keys"><button type="button" class="fd-key" data-size="small" aria-pressed=${on} @click=${() => stage.lookThrough(on ? null : object.name)}><fd-icon name="video" size="14"></fd-icon>${on ? 'Look freely' : 'Look through it'}</button>
      ${studio.readOnly || on ? nothing : html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(here)}>Take this view</button>`}</div>
    </section>`
  }

  // looks is what a light or a camera is turned to, wherever that goes.
  looks(object) {
    const { studio } = this
    const names = []
    for (const [name] of studio.stage.world.nodes) if (name !== object.name) names.push(name)
    const value = typeof object.look === 'string' ? object.look : object.look ? 'place' : ''
    return row('Looks at', choice({ label: 'Looks at', disabled: studio.readOnly, value, options: [{ value: '', title: 'Where it is turned' }, ...(value === 'place' ? [{ value, title: object.look.join(', ') }] : []), ...names.map((name) => ({ value: name, title: name }))], set: (look) => look !== 'place' && this.set('Look', { look: look || null }) }), 'the object it stays turned to')
  }

  file(object) {
    const { studio } = this
    const made = studio.builder.of(object, studio.scene)
    const wrong = made.error ?? made.note
    const has = filled(FILE, object)
    const parts = [...new Set([has.part, ...(made.parts ?? [])])].filter(Boolean)
    const other = (event) => studio.bridge.menu(event.currentTarget, studio.library.files.slice(0, 60).map(({ path }) => ({ title: path, checked: path === has.file, run: () => studio.attempt(() => this.set('File', { file: path, part: null, alone: null })) })))
    return html`<section class="fd-section"><h3>From a file</h3>
      ${wrong ? html`<p class="wrong">${wrong.replace(`${object.name}: `, '')}</p>` : nothing}
      ${row('File', html`<button type="button" class="fd-key wide-key plain-key" data-size="small" aria-haspopup="menu" title=${has.file} ?disabled=${studio.readOnly} @click=${other}><span>${baseOf(has.file ?? 'None')}</span></button>`, FILE.file.about)}
      ${parts.length > 1 || has.part ? row('Part', choice({ label: 'Part', disabled: studio.readOnly, value: has.part ?? '', options: [{ value: '', title: 'All of it' }, ...parts.map((name) => ({ value: name, title: name }))], set: (part) => this.set('Part', { part: part || null, alone: null }) }), FILE.part.about) : nothing}
      ${row('Size', number({ tip: 'Size', unit: 'm', value: has.size || null, min: 0, clearable: true, placeholder: 'as it is', disabled: studio.readOnly, set: (value, now) => this.set('Size', { size: value || null }, now) }), FILE.size.about)}
      ${this.origin(object)}
      ${studio.readOnly || !canUnpack(studio, object) ? nothing : html`<button type="button" class="fd-key wide-key" data-size="small" data-tip="Its parts as objects of their own, with the movements it brings" @click=${() => studio.attempt(() => command('unpack').run(studio))}>Take it apart</button>`}
    </section>`
  }

  group(object) {
    const { studio } = this
    if (studio.readOnly || !object.children?.length) return nothing
    return html`<section class="fd-section"><h3>Group</h3>
      <div class="field"><span class="name" data-tip="Its parts as one body" data-tip-side="left">Make one</span><div class="value"><div class="fd-tools">${['union', 'subtract', 'intersect', 'hull'].map((id) => this.does(id))}</div></div></div>
      <div class="field"><span class="name">Turns about</span><div class="value"><div class="keys flat"><button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(() => command('pivot').run(studio))}>Its middle</button><button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(() => command('pivot-foot').run(studio))}>Its foot</button></div></div></div>
    </section>`
  }

  join(object) {
    const { studio } = this
    const { readOnly } = studio
    const made = studio.builder.of(object, studio.scene)
    const has = filled(JOIN, object)
    const line = (key) => row(labelOf(key), control(JOIN[key], { name: key, value: has[key], disabled: readOnly, of: object.name, set: (value, now) => this.set(labelOf(key), { [key]: value }, now) }), JOIN[key].about)
    return html`<section class="fd-section"><h3>One body</h3>
      ${made.error ? html`<p class="wrong">${made.error.replace(`${object.name}: `, '')}</p>` : nothing}
      <fd-segmented class="wide-choice" label="How its parts are joined" ?disabled=${readOnly} .options=${Object.entries(JOINS).map(([value, { label: title }]) => ({ value, title }))} .value=${live(object.join)} @change=${({ detail }) => this.set('Join', { join: detail.value })}></fd-segmented>
      <p class="fd-caption">${cap(JOINS[object.join].about)}.</p>
      ${object.join === 'hull' ? nothing : line('blend')}
      ${has.blend ? line('detail') : nothing}
      ${readOnly ? nothing : html`<button type="button" class="fd-key wide-key" data-size="small" @click=${() => studio.attempt(() => command('apart').run(studio))}>Take it apart</button>`}
    </section>`
  }

  // ---- what is done to it

  changes(object) {
    const { studio } = this
    const { readOnly } = studio
    const list = object.modifiers ?? []
    if (readOnly && !list.length) return nothing
    const put = (modifiers, title, now) => this.set(title, { modifiers: modifiers.length ? modifiers : null }, now)
    // One that has to be told where to work is for the tools: there is no pointing at faces here yet.
    const more = (event) => studio.bridge.menu(event.currentTarget, Object.entries(CHANGES).filter(([, { fields }]) => !Object.values(fields).some(({ needed }) => needed)).map(([kind, { label }]) => ({ title: label, run: () => studio.attempt(() => put([...list, { kind, ...fresh(kind, studio, object) }], label)) })))
    return html`<section class="fd-section" ?data-bare=${!list.length}><h3><span>Bend, twist, roughen</span><span class="fd-spacer"></span>${readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label="Add a change" data-tip="Add a change" aria-haspopup="menu" @click=${more}><fd-icon name="plus" size="15"></fd-icon></button>`}</h3>
      ${list.map((one, i) => {
        const { label, fields } = CHANGES[one.kind]
        const has = filled(fields, one)
        return html`<div class="step"><div class="step-head"><b>${label}</b>${readOnly
          ? nothing
          : html`${i ? html`<button type="button" class="fd-tool" aria-label=${`${label}: before the one above`} data-tip="Do it earlier" @click=${() => put(list.with(i, list[i - 1]).with(i - 1, one), 'Order')}><fd-icon name="chevron-up" size="14"></fd-icon></button>` : nothing}<button type="button" class="fd-tool" aria-label=${`Take ${label.toLowerCase()} away`} data-tip="Take it away" @click=${() => put(list.toSpliced(i, 1), `Without ${label.toLowerCase()}`)}><fd-icon name="x" size="14"></fd-icon></button>`}</div>
          ${Object.entries(fields).map(([key, field]) => row(labelOf(key), control(field, { name: key, value: has[key], disabled: readOnly, of: `${object.name} ${i}`, set: (value, now) => put(list.with(i, tidy(fields, { ...one, [key]: value })), label, now) }), field.about))}
        </div>`
      })}
    </section>`
  }

  // bends are the forms of a body, each with how much there is of it now, and the bones it goes along with.
  bends(object) {
    const { studio } = this
    const forms = Object.keys(object.forms ?? {})
    const made = studio.builder.of(object, studio.scene)
    return html`<section class="fd-section"><h3>${forms.length ? 'Forms' : 'Skin'}</h3>
      ${forms.map((name) => {
        const field = `form ${name}`
        const set = (value, now) => studio.edit(`${name} of ${object.name}`, (scene) => studio.placed(scene, object.name, { [field]: value }), { live: now })
        return html`<div class="field keyed"><span class="name">${name}</span><div class="value">${control({ ...FORM.value, min: 0, max: 1 }, { name, value: studio.at(object.name, field), disabled: studio.readOnly, of: object.name, set })}</div>${this.key([object], field)}</div>`
      })}
      ${object.skin ? html`<p class="fd-caption">It bends with ${made.skin ? `${made.skin.bones.length} bones` : 'bones'} of ${object.skin.bones[0]}.</p>` : nothing}
    </section>`
  }

  // bone says what a bone does by itself, and how much of its reach and its aim there is now.
  bone(object) {
    const { studio } = this
    const spot = (one) => (Array.isArray(one) ? `[${one.map((n) => round(n, 3)).join(', ')}]` : one)
    const says = [
      object.reach && `It reaches for ${spot(object.reach.to)}.`,
      object.aim && `It looks at ${spot(object.aim.at)}.`,
      object.copy && `It follows the turn of ${object.copy.of} by ${round((object.copy.part ?? 0.5) * 100, 1)} %.`,
      object.limits && 'It turns only so far.',
      object.spring && 'It lags behind and swings.',
    ].filter(Boolean)
    return html`<section class="fd-section"><h3>Bone</h3>
      ${['reach', 'aim'].filter((field) => object[field]).map((field) => html`<div class="field keyed"><span class="name">${labelOf(field)}</span><div class="value">${control(BONE[field].fields.weight, { name: field, value: studio.at(object.name, field), disabled: studio.readOnly, of: object.name, set: (value, now) => studio.edit(`${labelOf(field)} of ${object.name}`, (scene) => studio.placed(scene, object.name, { [field]: value }), { live: now }) })}</div>${this.key([object], field)}</div>`)}
      <p class="fd-caption">${says.join(' ') || `${round(length(object.bone), 3)} m long. Bodies that have it in their skin bend with it.`}</p>
    </section>`
  }

  copies(object) {
    const { studio } = this
    const { readOnly, stage } = studio
    const list = [object.repeat ?? []].flat()
    const mirror = [object.mirror ?? []].flat()
    if (readOnly && !list.length && !mirror.length) return nothing
    const put = (repeat, title, now) => this.set(title, { repeat: repeat.length ? repeat : null }, now)
    const { min, max } = stage.world.boxOf([object.name])
    const wide = round(Math.max(max[0] - min[0], stage.step * 4) * 1.25, 3)
    const more = (event) =>
      studio.bridge.menu(event.currentTarget, [
        { title: 'In a row', icon: 'columns-2', run: () => studio.attempt(() => put([...list, { count: 3, offset: [Number.isFinite(wide) ? wide : 1, 0, 0] }], 'Copies')) },
        { title: 'In a ring', icon: 'circle-dashed', run: () => studio.attempt(() => put([...list, { count: 6, around: 'y' }], 'Copies')) },
      ])
    const turn = (axis) => {
      const next = mirror.includes(axis) ? mirror.filter((one) => one !== axis) : [...mirror, axis]
      this.set('Mirror', { mirror: next.length ? next : null })
    }
    return html`<section class="fd-section" ?data-bare=${!list.length && !mirror.length}><h3><span>Copies</span><span class="fd-spacer"></span>${list.length || mirror.length ? this.does('separate') : nothing}${readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label="Add copies" data-tip="Add copies" aria-haspopup="menu" @click=${more}><fd-icon name="plus" size="15"></fd-icon></button>`}</h3>
      ${list.map((one, i) => {
        const has = filled(REPEAT, one)
        const ring = !!one.around
        const line = (key) => row(labelOf(key), control(REPEAT[key], { name: key, value: has[key], disabled: readOnly, of: `${object.name} ${i}`, set: (value, now) => put(list.with(i, { ...tidy(REPEAT, { ...one, [key]: value }), count: key === 'count' ? value : has.count }), 'Copies', now) }), REPEAT[key].about)
        return html`<div class="step"><div class="step-head"><b>${ring ? 'In a ring' : 'In a row'}</b>${readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label="Take these copies away" data-tip="Take them away" @click=${() => put(list.toSpliced(i, 1), 'Copies')}><fd-icon name="x" size="14"></fd-icon></button>`}</div>
          ${line('count')}${ring ? html`${line('around')}${line('angle')}` : line('offset')}
          <details class="more"><summary>Turned and larger, one by one</summary>${ring ? line('offset') : nothing}${line('turn')}${line('grow')}</details>
        </div>`
      })}
      <div class="field"><span class="name" data-tip="A copy on the other side, as in a mirror" data-tip-side="left">Mirror</span><div class="value"><div class="fd-tools letters">${AXES.map((axis) => html`<button type="button" class="fd-tool" aria-pressed=${mirror.includes(axis)} aria-label=${`Mirror along ${axis}`} data-tip=${{ x: 'Left and right', y: 'Above and below', z: 'Front and back' }[axis]} ?disabled=${readOnly} @click=${() => studio.attempt(() => turn(axis))}>${axis.toUpperCase()}</button>`)}</div></div></div>
    </section>`
  }

  note(object) {
    const { studio } = this
    if (studio.readOnly && !object.about) return nothing
    return html`<section class="fd-section last"><h3>Note</h3>${text({ area: true, label: 'Note', value: object.about, of: `${object.name} note`, disabled: studio.readOnly, placeholder: 'What it is for, for you and your AI', set: (about) => this.set('Note', { about: about?.slice(0, 500) ?? null }) })}</section>`
  }
}

// tidy leaves out of a step what is as it is when nothing is said.
const tidy = (fields, one) => Object.fromEntries(Object.entries(one).filter(([key, value]) => !fields[key] || !alike(value, fields[key].of)))

// further is a point as far from the last one as that is from the one before.
const further = (points) => {
  const [a, b] = [points.at(-2) ?? [0, 0, 0], points.at(-1)]
  return b.map((n, k) => round(n + (n - a[k]), 5))
}

// fresh are numbers for a new change that fit the size of the shape.
function fresh(kind, studio, object) {
  if (kind !== 'noise') return {}
  const { box } = studio.builder.of(object, studio.scene)
  const size = Math.max(...[0, 1, 2].map((i) => box.max[i] - box.min[i]))
  return { amount: round(size * 0.05, 3) || 0.001, size: round(size * 0.3, 3) || 0.01 }
}

