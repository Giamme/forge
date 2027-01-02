// lightening.js: the dialog that makes the light version of a high-poly body, or makes it anew: how many triangles it has, how
// they come about, and how its pictures are made. It is one step (out/lightened.js).
import { html, live, nothing, render } from '../~kit/html.js'
import { CHANGES } from '../geo/change.js'
import { lightName, lightsIn, formOf } from '../doc/pair.js'
import { find } from '../doc/scene.js'
import { DARK, formsSay, lightened, looseSay, toldOf } from '../out/lightened.js'
import { choice, control, number, row, text } from './fields.js'
import { makers, worked } from './pairing.js'

const { triangles: COUNT } = CHANGES.lighter.fields
const HOW = [
  { value: '', title: 'As it comes out best' },
  { value: 'parts', title: 'Anew, out of the same parts: what is built' },
  { value: 'fewer', title: 'Keep its edges: machines, weapons' },
  { value: 'soft', title: 'Soft: skin, stone, cloth' },
  { value: 'even', title: 'Even four-cornered faces' },
]
const SIZES = [{ value: '', title: 'Automatic, by its triangles' }, ...[512, 1024, 2048, 4096].map((n) => ({ value: String(n), title: `${n.toLocaleString('en')} × ${n.toLocaleString('en')}` }))]
const EACH = [500, 1500, 5000, 15_000, 40_000]
const FRESH = ' new' // no name begins with a space

export function openLightening(studio, name = studio.picked[0]) {
  studio.must()
  const { scene } = studio
  const { object } = find(scene, name)
  const high = object.looksOf && !object.high ? (formOf(object) ?? object.looksOf[0]) : name
  const there = lightsIn(scene).filter(({ of }) => of.includes(high)).map((one) => one.object)
  const want = { to: high === name ? (there[0]?.name ?? FRESH) : name, name: lightName(scene, high), bake: true }
  let wrong = null
  let works = false
  let open = true

  // taking has the wishes begin as the light body is that would be made anew.
  const taking = () => {
    const own = there.find((one) => one.name === want.to)
    const form = own?.modifiers?.find(({ kind }) => kind === 'lighter')
    Object.assign(want, { triangles: own?.budget ?? form?.triangles ?? COUNT.of, how: form?.how ?? '', inside: form?.inside ?? false, had: form?.inside ?? false, size: own?.baked?.size ? String(own.baked.size) : '', occlusion: own?.baked ? (own.baked.occlusion ?? 0) : DARK })
  }
  taking()

  const dialog = document.createElement('dialog')
  dialog.className = 'handing lightening'
  dialog.setAttribute('aria-label', 'The light version')
  dialog.tabIndex = -1

  async function begin() {
    works = true
    wrong = null
    draw()
    try {
      const own = want.to === FRESH ? want.name.trim() : want.to
      if (!own) throw new Error('Say what it is called')
      const said = { triangles: want.triangles, name: own, ...(want.how ? { how: want.how } : {}), ...(want.inside !== want.had ? { inside: want.inside } : {}), ...(want.bake ? { ...(want.size ? { size: Number(want.size) } : {}), occlusion: want.occlusion } : { bake: false }) }
      const made = await worked(studio, `${want.to === FRESH ? 'Make' : 'Renew'} ${own}, the light version of ${high}`, (now) => lightened(makers(studio), now, high, said, studio.doc.folder), { pick: [own] })
      if (made) {
        const body = studio.builder.of(find(studio.scene, own).object, studio.scene)
        const told = toldOf(body)
        studio.say(`${own} has ${(body.mesh.index.length / 3).toLocaleString('en')} triangles`, [...(told ? [`${high} has ${told.of.toLocaleString('en')}. ${high} is hidden, and stays out of what you export.`] : []), ...(told ? looseSay(told, made.got, 1) : []), ...formsSay(own, high, made.forms)].join(' ') || undefined)
      }
      if (open) dialog.close()
    } catch (error) {
      wrong = error.message
    }
    works = false
    if (open) draw()
  }

  const set = (what) => (value) => {
    want[what] = value
    draw()
  }

  function draw() {
    const { mesh } = studio.builder.of(find(scene, high).object, scene) ?? {}
    render(
      html`<header><h2>The light version of ${high}</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
        <div class="wishes">
          ${there.length ? row('Which', choice({ label: 'Which light version', disabled: works, value: want.to, options: [...there.map((one) => ({ value: one.name, title: `${one.name}, anew` })), { value: FRESH, title: 'Another one' }], set: (to) => ((want.to = to), taking(), draw()) })) : nothing}
          ${want.to === FRESH ? row('Name', text({ label: 'Name', value: want.name, of: 'light name', disabled: works, set: set('name') })) : nothing}
          ${row('Triangles', number({ tip: 'Triangles', value: want.triangles, min: COUNT.min, max: COUNT.max, digits: 0, step: 500, disabled: works, set: (n) => n && set('triangles')(n) }), COUNT.about)}
          <div class="field"><span class="name"></span><div class="value"><fd-segmented label="So many triangles" ?disabled=${works} .options=${EACH.map((n) => ({ value: String(n), title: n.toLocaleString('en') }))} .value=${live(String(want.triangles))} @change=${({ detail }) => set('triangles')(Number(detail.value))}></fd-segmented></div></div>
          ${row('Its form', choice({ label: 'How its faces come about', disabled: works, value: want.how, options: HOW, set: set('how') }), CHANGES.lighter.fields.how.about)}
          ${row('Inside', html`<fd-switch bare label="Keep what nobody sees from outside" ?disabled=${works} .value=${live(want.inside)} @change=${({ detail }) => set('inside')(detail.value)}></fd-switch>`, CHANGES.lighter.fields.inside.about)}
          ${row('Bake', html`<fd-switch bare label="Put the bumps and colours on it" ?disabled=${works} .value=${live(want.bake)} @change=${({ detail }) => set('bake')(detail.value)}></fd-switch>`, 'The bumps, colours and hollows of the high-poly body, as pictures on the light one')}
          ${want.bake ? html`${row('Pictures', choice({ label: 'How large its pictures are', disabled: works, value: want.size, options: SIZES, set: set('size') }))}
            ${row('Hollows', control({ kind: 'part', of: DARK }, { name: 'hollows', value: want.occlusion, disabled: works, of: 'light hollows', set: set('occlusion') }), 'how dark hollows are in the pictures')}` : nothing}
        </div>
        <div class="fd-scroll outcome" role="group" aria-label="What comes out" aria-busy=${works}>
          ${wrong ? html`<p class="wrong" role="alert"><fd-icon name="alert" size="14"></fd-icon>${wrong}</p>` : nothing}
          ${works ? html`<fd-progress label="Making the light version"></fd-progress>` : html`<p class="quiet">${mesh ? `${high} has ${(mesh.index.length / 3).toLocaleString('en')} triangles. ` : ''}The light one has its form, stands in the same place, and is what you export. A prop has 500 to 3,000 triangles, a weapon in the hand 5,000 to 20,000, a hero 15,000 to 60,000, and on a phone a quarter to a half of that.</p>`}
        </div>
        <footer><button type="button" class="fd-key" @click=${() => dialog.close()}>${works ? 'Close' : 'Cancel'}</button><button type="button" class="fd-key" data-variant="primary" ?disabled=${works} @click=${begin}>${want.to === FRESH ? 'Make it' : 'Make it anew'}</button></footer>`,
      dialog,
    )
  }

  dialog.addEventListener('close', () => {
    open = false
    dialog.remove()
    studio.stage?.focus()
  })
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  document.body.append(dialog)
  draw()
  dialog.showModal()
  dialog.focus() // and not its first key, which closes it
  return dialog
}
