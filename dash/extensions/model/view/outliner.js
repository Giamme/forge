// outliner.js: the open model as a list: groups with what they hold, shapes, lights, cameras. What is picked here is
// picked in the view, and the other way round; a drop puts a thing into another group, where it stands as it stood.
import { html, nothing, render } from '../~kit/html.js'
import { move, rename } from '../doc/edit.js'
import { copiesOf } from '../geo/build.js'
import { JOINS } from '../geo/join.js'
import { find, walk } from '../doc/scene.js'
import { toggleFlag } from './commands.js'
import { signOf } from './signs.js'

const MANY = 14 // objects from which on there is a field to look for one

export class Outliner {
  // on: { menu(at), material(name, to) }
  constructor(studio, el, on) {
    this.studio = studio
    this.el = el
    this.on = on
    this.find = ''
    this.told = ''
  }

  draw() {
    const { studio } = this
    const { scene } = studio
    if (studio.doc.problem) return render(nothing, this.el)
    if (this.doc !== studio.doc) this.fresh()
    const rows = this.find ? this.found() : studio.rows.map(({ object, depth }) => this.row(object, depth))
    const said = studio.picked.join('|')
    const moved = said !== this.told
    this.told = said
    let count = 0
    walk(scene, () => void count++)
    render(
      html`${count >= MANY || this.find ? html`<div class="find"><fd-search placeholder="Find an object" .value=${this.find} @input=${({ detail }) => ((this.find = detail.value), studio.draw())}></fd-search></div>` : nothing}
        ${rows.length
          ? html`<fd-tree
              label="Objects"
              ?renames=${!studio.readOnly}
              ?moves=${!studio.readOnly && !this.find}
              .rows=${rows}
              .selected=${studio.picked}
              .hovered=${studio.over}
              @select=${({ detail }) => this.pick(detail, rows)}
              @toggle=${({ detail }) => this.toggle(detail)}
              @hover=${({ detail }) => this.hover(detail.id)}
              @rename=${({ detail }) => studio.attempt(() => this.rename(detail))}
              @action=${({ detail }) => studio.attempt(() => toggleFlag(studio, detail.action, [detail.id]))}
              @move=${({ detail }) => studio.attempt(() => this.move(detail))}
              @menu=${({ detail }) => this.on.menu({ x: detail.x, y: detail.y })}
              @open=${() => studio.stage.fit(studio.picked)}
            ></fd-tree>`
          : html`<fd-empty heading=${this.find ? 'Nothing is called that' : 'Nothing in it yet'} description=${this.find || studio.readOnly ? '' : 'Shift A adds a shape. Or ask your AI for one.'}></fd-empty>`}`,
      this.el,
    )
    if (moved && studio.picked.length) this.tree?.show(studio.picked.at(-1))
  }

  get tree() {
    return this.el.querySelector('fd-tree')
  }

  // fresh opens the groups of another model, where that is no long list.
  fresh() {
    const { studio } = this
    this.doc = studio.doc
    this.find = ''
    let shown = studio.scene.objects.length
    walk(studio.scene, ({ name, children, join }, _, depth) => {
      if (!children?.length || join || depth > 2 || shown + children.length > 40) return false
      shown += children.length
      studio.open_.add(name)
      return true
    })
  }

  row(object, depth) {
    const { studio } = this
    const { name, children, hidden, locked, join } = object
    const copies = object.repeat || object.mirror ? copiesOf(object).length : 1
    const moves = studio.clip && studio.scene.clips[studio.clip]?.tracks[name]
    return {
      id: name,
      title: name,
      depth,
      icon: signOf(object),
      note: [copies > 1 ? `×${copies}` : '', join ? JOINS[join].label.toLowerCase() : '', object.high ? 'high-poly' : object.looksOf ? 'light version' : '', moves ? 'moves' : ''].filter(Boolean).join(' '),
      open: children?.length ? studio.open_.has(name) : undefined,
      takes: !object.light && !object.camera,
      dim: hidden,
      tone: this.touched(object) ? 'new' : undefined,
      actions: studio.readOnly
        ? []
        : [
            { id: 'locked', icon: locked ? 'lock' : 'lock-open', title: locked ? 'Unlock it' : 'Lock it', on: !!locked },
            { id: 'hidden', icon: hidden ? 'eye-off' : 'eye', title: hidden ? 'Show it' : 'Hide it', on: !!hidden },
          ],
    }
  }

  // touched says whether somebody has just changed an object, or something in a group that is closed.
  touched({ name, children = [] }, closed = !this.studio.open_.has(name)) {
    return this.studio.marks.includes(name) || (closed && children.some((one) => this.touched(one, true)))
  }

  found() {
    const wanted = this.find.toLowerCase()
    const rows = []
    walk(this.studio.scene, (object) => {
      const { material = '', shape = '', light = '', about = '' } = object
      if ([object.name, material, shape, light, about].some((words) => String(words).toLowerCase().includes(wanted))) rows.push({ ...this.row(object, 0), open: undefined, note: find(this.studio.scene, object.name).path.at(-1)?.name ?? '' })
    })
    return rows
  }

  // ---- what a person does

  pick({ id, add, range, from }, rows) {
    const { studio } = this
    if (range) {
      const ids = rows.map((row) => row.id)
      const [a, b] = [ids.indexOf(from), ids.indexOf(id)].sort((x, y) => x - y)
      studio.pick(a < 0 ? [id] : ids.slice(a, b + 1))
    } else studio.pick([id], { add })
    this.told = studio.picked.join('|')
  }

  toggle({ id, all }) {
    const { open_ } = this.studio
    const open = !open_.has(id)
    const set = (name) => (open ? open_.add(name) : open_.delete(name))
    set(id)
    if (all) walk({ objects: [find(this.studio.scene, id).object] }, (one) => void set(one.name))
    this.studio.draw()
  }

  hover(id) {
    const { studio } = this
    if (studio.gesture || studio.over === id) return
    studio.over = id
    studio.stage.changed('picked')
  }

  // edit has the name of an object typed in its row.
  edit(name) {
    this.find = ''
    for (const { name: group } of find(this.studio.scene, name).path) this.studio.open_.add(group)
    this.draw()
    this.tree.show(name)
    this.tree.rename(name)
  }

  rename({ id, title }) {
    const { studio } = this
    const to = title.replace(/\s+/g, ' ').trim().slice(0, 60)
    if (!to || to === id) return undefined
    if (studio.open_.delete(id)) studio.open_.add(to)
    return studio.commit(rename(studio.doc.scene, id, to), `Rename ${id} to ${to}`, { pick: studio.picked.map((one) => (one === id ? to : one)) })
  }

  move({ ids, to, where }) {
    const { studio } = this
    if (!ids.length) return undefined
    if (where === 'into' && to) studio.open_.add(to)
    return studio.edit(`Put ${studio.called(ids)} ${to ? (where === 'into' ? `into ${to}` : `${where} ${to}`) : 'at the end'}`, (scene) => move(scene, ids, !to ? {} : where === 'into' ? { into: to } : { [where]: to }))
  }
}
