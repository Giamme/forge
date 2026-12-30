// component.js: the part of the right pane about a component. A copy says which component it follows, and which of its
// variants it is. On the component's own page each variant shows as it looks, and the one that is pressed is the one that a
// change is for. copies.js holds what the keys do.
import { html, live, nothing, render } from '../~kit/html.js'
import { calledGuise, calledProp, calledValue, each, isPlain, isTurn, isWorn, named, propertyFor, sameGuise } from '../doc/guise.js'
import { componentOf, copiesOf, nameIn } from '../doc/home.js'
import { attr, value } from '../doc/markup.js'
import { shownIn } from '../doc/modes.js'
import { canRename, dropVariant, guisesOf, makeVariant, renameVariant, variantsOf, wear } from '../doc/variants.js'
import { edit, follow, goBack, leave, pickCopies, wayBack } from './copies.js'
import { swapKey } from './swap.js'

const lower = (words) => words[0].toLowerCase() + words.slice(1)

// ofComponent is what the inspector says of copies of one component, or of something on a component's own page: of an
// element, or, without a node, of its frame.
export const ofComponent = (studio) => (items, inspector) => {
  const names = new Set(items.map(({ node }) => node && value(node, 'data-component')))
  const [name] = names
  if (names.size === 1 && name) return ofCopies(studio, name, items)
  const [{ file, node, frame }] = items
  const own = nameIn(file)
  const it = own && componentOf(studio.board, own, file)
  if (!it || items.some((item) => item.file !== file)) return nothing
  const isWhole = items.length === 1 && (!node || node.key === it.node.key)
  const from = wayBack(studio, own)
  const back = from ? html`<div class="fd-tools"><button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => goBack(studio, from)}><fd-icon name="corner-up-left" size="13"></fd-icon>Back to the copy</button></div>` : nothing
  return html`<div class="made"><fd-icon name="component" size="14"></fd-icon><span class="says">${reach(studio, own)}${it.system ? html` <b>It is of the design system</b>: what you change here changes on every board that uses it.` : nothing}</span>${isWhole ? nothing : seenAs(studio, own)}${back}</div>
    ${isWhole ? gallery(studio, own, frame, inspector) : nothing}`
}

// ---- a copy

function ofCopies(studio, name, items) {
  const { board, readOnly } = studio
  const one = items.length === 1 ? items[0] : null
  const there = !!componentOf(board, name)
  const key = (title, tip, run) => html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" data-tip=${tip} ?disabled=${readOnly} @click=${() => studio.attempt(run)}>${title}</button>`
  return html`<div class="made">
    <fd-icon name="component" size="14"></fd-icon><span>${one ? 'A copy' : `${items.length} copies`} of</span>${swapKey(studio, name, 'Another component')}${there ? nothing : html`<span>, which is gone</span>`}<span class="fd-spacer"></span>
    ${there ? choices(studio, name, items) : nothing}
    <div class="fd-tools">
      ${there ? html`${key('Edit', 'Edit the component: every copy follows', () => edit(studio, name, one))}${key('Reset', 'Say what the component does, and nothing of its own', () => follow(studio, items, name))}` : nothing}
      ${key('Detach', 'Follow the component no more', () => leave(studio, items, name))}
      <span class="fd-spacer"></span>
      ${there && one ? html`<button type="button" class="fd-tool" aria-label="Make a variant of how it looks" data-tip="Make a variant of how it looks" ?disabled=${readOnly} @click=${(event) => ask(studio, event.currentTarget, name, one)}><fd-icon name="diamond-plus" size="15"></fd-icon></button>` : nothing}
    </div>
  </div>`
}

// choices are what copies can be: a list for a property, and a switch for what is on or off.
function choices(studio, name, items) {
  const { props, words } = variantsOf(studio.board, name)
  if (!props.length && !words.length) return nothing
  const put = (title, thing, on) => studio.attempt(() => studio.act(title, (draft) => items.forEach(({ file, key }) => wear(draft, file, key, thing, on))))
  // What they all say, undefined where they differ.
  const same = (read) => (items.every(({ node }) => read(node) === read(items[0].node)) ? read(items[0].node) : undefined)
  const said = (attribute) => same((node) => (attr(node, attribute) ? (value(node, attribute) ?? '') : null))
  const list = ({ attribute, values, first }) => {
    const [title, now] = [calledProp(attribute), said(attribute)]
    // One that no rule of the component knows is said as it is written.
    const all = typeof now === 'string' && !values.includes(now) ? [...values, now] : values
    const options = [...(first === null ? [{ value: 'none', title: 'Default' }] : []), ...all.map((to) => ({ value: `is ${to}`, title: `${calledValue(to)}${values.includes(to) ? '' : ', which there is not'}` }))]
    return html`<label><span>${title}</span><fd-select label=${title} ?disabled=${studio.readOnly} .options=${options} .value=${live(now === undefined ? '' : now === null ? 'none' : `is ${now}`)} @change=${({ detail }) => {
      const to = detail.value === 'none' ? null : detail.value.slice(3)
      put(to === null ? `${title}: default` : `${title}: ${lower(calledValue(to))}`, [attribute, to], to !== null)
    }}></fd-select></label>`
  }
  const turn = (title, now, set) => html`<fd-switch label=${title} ?checked=${live(!!now)} ?disabled=${studio.readOnly} @change=${({ detail }) => set(detail.value)}></fd-switch>`
  return html`<div class="choose">
    ${props.filter((prop) => !isTurn(prop)).map(list)}
    ${[
      ...props.filter(isTurn).map(({ attribute, values }) => {
        const [title, now] = [calledProp(attribute), said(attribute)]
        return turn(title, typeof now === 'string' && now !== 'false', (on) => put(`${title} ${on ? 'on' : 'off'}`, [attribute, on ? values.find((to) => to !== 'false') ?? 'true' : 'false'], on || values.includes('false')))
      }),
      ...words.map((word) => turn(calledValue(word), same((node) => isWorn(node, { attributes: {}, words: [word] })), (on) => put(`${calledValue(word)} ${on ? 'on' : 'off'}`, [null, word], on))),
    ]}
  </div>`
}

// ---- the component itself

// reach says what a change on a component's page is for.
function reach(studio, name) {
  const n = copiesOf(studio.board, name).length
  const guise = studio.guiseOf(componentOf(studio.board, name).file)
  if (!isPlain(guise)) {
    const mine = wearers(studio, name, guise).length
    return html`You change <b>${calledGuise(guise)}</b>: ${mine ? `${mine} of ${n} ${n === 1 ? 'copy' : 'copies'}` : 'no copy yet'}`
  }
  if (studio.board.isSystem) return 'What you change here changes on every board that uses it'
  return n ? `${n === 1 ? 'One copy follows' : `${n} copies follow`} its changes` : 'It has no copy yet: put one on a page from Assets'
}

const wearers = ({ board }, name, guise) => copiesOf(board, name).filter(({ file, key }) => isWorn(board.page(file).node(key), guise))

// seenAs chooses the variant that a component's page is seen as, where there is no room for all of them.
function seenAs(studio, name) {
  const list = guisesOf(studio.board, name)
  if (!list.length) return nothing
  const at = list.findIndex((guise) => studio.guise && sameGuise(guise, studio.guise))
  return html`<div class="choose"><label><span>Variant</span><fd-select label="The variant to change" .options=${[{ value: '', title: 'Default' }, ...list.map((guise, i) => ({ value: String(i), title: calledGuise(guise) }))]} .value=${live(at < 0 ? '' : String(at))} @change=${({ detail }) => studio.setGuise(detail.value === '' ? null : { name, ...list[Number(detail.value)] })}></fd-select></label></div>`
}

// gallery shows a component as each of its variants. The one that is pressed shows on the board, and a change is for that one.
function gallery(studio, name, frame, { part }) {
  const { board, readOnly } = studio
  const one = componentOf(board, name)
  const now = isPlain(studio.guiseOf(one.file)) ? null : studio.guise
  const made = guisesOf(board, name)
  // Two at once show too, as long as they are looked at.
  const all = now && !made.some((guise) => sameGuise(guise, now)) ? [...made, now] : made
  const see = (event, guise) => {
    if (!guise || !now || !(event.shiftKey || event.ctrlKey || event.metaKey)) return studio.setGuise(guise && { name, attributes: guise.attributes, words: guise.words })
    return studio.setGuise({ name, attributes: { ...now.attributes, ...guise.attributes }, words: [...new Set([...now.words, ...guise.words])] })
  }
  const tile = (guise) => {
    const title = guise ? calledGuise(guise) : 'Default'
    const n = guise ? wearers(studio, name, guise).length : 0
    const on = guise ? !!now && sameGuise(guise, now) : !now
    return html`<button type="button" class="fd-card" aria-pressed=${on} data-tip=${title} aria-label=${n ? `${title}, ${n} on the board` : title} @click=${(event) => see(event, guise)} @contextmenu=${(event) => (event.preventDefault(), event.stopPropagation(), guise && studio.bridge.menu(event, entries(studio, name, guise)))}>
      <design-view .what=${{ board, file: one.file, width: frame.width, height: frame.height, ...shownIn(frame, studio), key: one.node.key, guise: guise && { name, attributes: guise.attributes, words: guise.words } }}></design-view>
      <span class="fd-caption"><b>${title}</b>${n ? html`<small>${n}</small>` : nothing}</span>
    </button>`
  }
  const apart = new Set(made.flatMap((guise) => each(guise).map(([attribute, to]) => attribute ?? to)))
  return part(
    'Variants',
    () => html`
      ${made.length
        ? html`<div class="gallery variants">${tile(null)}${all.map(tile)}</div>`
        : html`<p class="fd-caption">The same component in another look, such as quiet or small. Each copy says which one it is.</p>`}
      ${apart.size > 1 ? html`<p class="fd-caption">Press another with Shift for both at once.</p>` : nothing}`,
    {
      keys: html`${now && made.some((guise) => sameGuise(guise, now))
          ? html`${canRename(now) ? html`<button type="button" class="fd-tool" aria-label="Rename the variant" data-tip="Rename the variant" ?disabled=${readOnly} @click=${() => studio.attempt(() => rename(studio, name, now))}><fd-icon name="text-cursor-input" size="15"></fd-icon></button>` : nothing}
              <button type="button" class="fd-tool" aria-label="Delete the variant" data-tip="Delete the variant" ?disabled=${readOnly} @click=${() => studio.attempt(() => drop(studio, name, now))}><fd-icon name="trash" size="15"></fd-icon></button>`
          : nothing}
        <button type="button" class="fd-tool" aria-label="Make a variant" data-tip="Make a variant" ?disabled=${readOnly} @click=${(event) => ask(studio, event.currentTarget, name)}><fd-icon name="plus" size="15"></fd-icon></button>`,
    },
  )
}

const entries = (studio, name, guise) => [
  { title: 'Rename', icon: 'text-cursor-input', disabled: studio.readOnly || !canRename(guise), run: () => studio.attempt(() => rename(studio, name, guise)) },
  { title: 'Pick the copies that are it', icon: 'square-mouse-pointer', disabled: !wearers(studio, name, guise).length, run: () => studio.attempt(() => pickCopies(studio, name, guise)) },
  null,
  { title: 'Delete the variant', icon: 'trash', danger: true, disabled: studio.readOnly, run: () => studio.attempt(() => drop(studio, name, guise)) },
]

async function rename(studio, name, guise) {
  const { board, bridge } = studio
  const was = calledGuise(guise)
  const { value: title } = await bridge.ui.prompt({ title: `Rename ${was}`, text: 'The copies that are it take the name over.', label: 'Its name', value: was, confirm: 'Rename' })
  if (title === null || !title.trim() || board !== studio.board) return
  const [thing] = each(guise)
  let to = thing
  studio.act(`Rename the variant ${was}`, (draft) => (to = renameVariant(draft, name, thing, title)))
  studio.setGuise({ name, ...as(to) })
}

const as = ([attribute, to]) => (attribute === null ? { attributes: {}, words: [to] } : { attributes: { [attribute]: to }, words: [] })

function drop(studio, name, guise) {
  studio.act(`Delete the variant ${calledGuise(guise)}`, (draft) => dropVariant(draft, name, guise))
  studio.setGuise(null)
}

// ---- a new one

let panel = null

// ask has a person name a new variant of a component. Made of a copy, it looks as that one does, which becomes it.
export function ask(studio, anchor, name, copy = null) {
  const { board } = studio
  panel ??= Object.assign(document.createElement('fd-popover'), { className: 'new-variant', role: 'dialog', ariaLabel: 'A new variant' })
  if (!panel.isConnected) document.body.append(panel)
  const { props } = variantsOf(board, name)
  const { tag } = componentOf(board, name).node
  const lists = props.filter((prop) => !isTurn(prop)).map(({ attribute }) => attribute)
  const properties = [...new Set([...lists, ...['data-kind', 'data-size'].filter((one) => !lists.some((other) => calledProp(other) === calledProp(one)))])]
  const at = { title: '', property: undefined } // the property is guessed from the name until a person picks one
  const draw = () => {
    const property = at.property === undefined ? propertyFor(at.title, props) : at.property
    const thing = named(at.title, property, tag)
    const guise = thing && as(thing)
    const there = !!guise && guisesOf(board, name).some((one) => sameGuise(one, guise))
    const make = (event) => {
      event.preventDefault()
      if (!guise || there || board !== studio.board) return
      panel.close()
      studio.attempt(() => begin(studio, name, guise, copy))
    }
    render(
      html`<form @submit=${make}>
        <b>New variant of ${name}</b>
        <input class="fd-input" data-size="small" aria-label="Its name" placeholder="Its name: Quiet, Small, Wide" maxlength="40" autocomplete="off" .value=${live(at.title)} @input=${(event) => ((at.title = event.target.value), draw())} />
        <div class="choose"><label><span>Property</span><fd-select label="What it is a value of" .options=${[...properties.map((one) => ({ value: one, title: calledProp(one) })), { value: 'none', title: 'None: it is on or off' }]} .value=${live(property ?? 'none')} @change=${({ detail }) => ((at.property = detail.value === 'none' ? null : detail.value), draw())}></fd-select></label></div>
        <p class="fd-caption">${there ? 'There is one of that name already.' : copy ? 'It looks as this copy does, and this copy becomes it.' : 'It starts as the component is: then change what is different.'}</p>
        <button type="submit" class="fd-key" data-variant="primary" ?disabled=${!guise || there}>Make it</button>
      </form>`,
      panel,
    )
  }
  draw()
  panel.open(anchor, { side: 'left', gap: 14 })
  panel.querySelector('input').focus()
}

// begin makes a variant. Where nothing sets it apart yet, the component shows as it, to be changed.
function begin(studio, name, guise, copy) {
  let n = 0
  studio.act(`Make the variant ${calledGuise(guise)}`, (draft) => (n = makeVariant(draft, name, guise, copy)))
  if (copy && n) return
  if (copy) edit(studio, name)
  studio.setGuise({ name, ...guise })
}
