// about-forms.js: the forms of a body, in the pane of what is picked: a smile, a fist, a dent, each with how much there is
// of it, and with what makes it: brushes and moves of its points, done by hand as on the body itself. The bones that a body
// goes along with stand here too.
import { html, nothing } from '../~kit/html.js'
import { change } from '../doc/edit.js'
import { FORM } from '../doc/scene.js'
import { AboutChanges } from './about-changes.js'
import { control } from './fields.js'
import { folder } from './wide-fields.js'

export class AboutForms {
  constructor(studio) {
    this.studio = studio
    this.changes = new AboutChanges(studio)
    this.open = new Set()
  }

  // page is the section. key(field) is the key that sets one at the time that shows (about-object.js).
  page(object, key) {
    const { studio } = this
    const { readOnly } = studio
    const forms = Object.entries(object.forms ?? {})
    if (readOnly && !forms.length && !object.skin) return nothing
    return html`<section class="fd-section forms" ?data-bare=${!forms.length && !object.skin}><h3><span>Forms</span><span class="fd-spacer"></span>${readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label="Add a form" data-tip="Add a form" @click=${() => studio.attempt(() => this.add(object))}><fd-icon name="plus" size="15"></fd-icon></button>`}</h3>
      ${forms.map(([name, one]) => this.form(object, name, one, key))}
      ${object.skin ? this.skin(object) : nothing}
    </section>`
  }

  form(object, name, one, key) {
    const { studio } = this
    const { readOnly, ways } = studio
    const { modifiers = [] } = one
    const field = `form ${name}`
    // In a clip that moves it, that is a key at the time that shows.
    const set = (value, now) => studio.edit(`${name} of ${object.name}`, (scene) => (studio.moves(object.name, field) ? studio.placed(scene, object.name, { [field]: value }) : change(scene, object.name, { forms: { ...object.forms, [name]: { ...one, value } } })), { live: now })
    const put = (next, title, now) => studio.edit(title, (scene) => change(scene, object.name, { forms: next }), { live: now })
    const at = ways?.held?.name === object.name && ways.held.form === name ? ways.way : null
    const work = (way, title, icon) => html`<button type="button" class="fd-tool" aria-pressed=${at === way} aria-label=${title} data-tip=${title} @click=${() => studio.attempt(() => (at === way ? ways.go('objects') : ways.go(way, { form: name })))}><fd-icon name=${icon} size="15"></fd-icon></button>`
    const id = `${object.name}\n${name}`
    const open = this.open.has(id)
    const turn = () => {
      if (open) this.open.delete(id)
      else this.open.add(id)
      studio.draw('panes')
    }
    const { [name]: _, ...others } = object.forms
    return html`<div class="step"><div class="step-head">${folder(name, open, turn, modifiers.length ? '' : 'nothing yet')}${readOnly
        ? nothing
        : html`${work('sculpt', `Sculpt into ${name}`, 'way-sculpt')}${work('mesh', `Move points for ${name}`, 'shape-mesh')}<button type="button" class="fd-tool" aria-label=${`Take ${name} away`} data-tip="Take it away" @click=${() => studio.attempt(() => put(Object.keys(others).length ? others : null, `Without the form ${name}`))}><fd-icon name="x" size="14"></fd-icon></button>`}</div>
      <div class="field keyed form-value"><div class="value">${control({ ...FORM.value, min: 0, max: 1 }, { name, value: studio.pose?.[object.name]?.[field] ?? one.value ?? 0, disabled: readOnly, of: object.name, set })}</div>${key?.(field) ?? nothing}</div>
      ${open ? this.changes.page({ of: id, title: 'What makes it', list: modifiers, object, form: true, set: (list, title, now) => put({ ...object.forms, [name]: { ...one, modifiers: list } }, `${title}: ${name}`, now) }) : nothing}
    </div>`
  }

  async add(object) {
    const { studio } = this
    const { value } = await studio.bridge.ui.prompt({ title: `A form of ${object.name}`, label: 'Name', value: '', placeholder: 'smile, fist, dent', confirm: 'Add it' })
    const name = value?.trim().slice(0, 60)
    if (!name) return
    if (object.forms?.[name]) throw new Error(`${object.name} has a form called ${name} already`)
    studio.edit(`A form of ${object.name}: ${name}`, (scene) => change(scene, object.name, { forms: { ...object.forms, [name]: { modifiers: [] } } }))
    studio.ways.go('sculpt', { form: name })
  }

  // skin says which bones move it. Weights and all else about bones has its place here.
  skin(object) {
    const { bones = [] } = object.skin
    const made = this.studio.builder.of(object, this.studio.scene)
    const many = made.skin?.bones.length ?? bones.length
    return html`<p class="fd-caption">It bends with ${many} bone${many === 1 ? '' : 's'}${bones.length ? `, from ${bones[0]} on` : ''}.</p>`
  }
}
