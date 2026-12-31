// findings.js: what a check found, as rows: what it is, where, and the key that mends it. The pane of the board (pane.js) and the page of
// a design system (bookhealth.js) say it in the same words, and mend it the same way.
import { html, nothing } from '../~kit/html.js'
import { goesAlong, mendAll, titleOf } from '../doc/found.js'

const FIRST = 6 // shown before somebody asks for all of them
const MOST = 200 // shown at all

export const lamp = (found) => html`<fd-lamp state=${found.some((one) => one.grave) ? 'red' : found.length ? 'hollow-amber' : 'green'} label=${found.length ? `${found.length} to see to` : 'nothing to mend'}></fd-lamp>`

// finding is one of them: where and since are words of it, show goes there and mend sees to it, for who may change things.
function finding(one, { where = '', since = '', show, mend }) {
  const { keys = [], n = keys.length } = one
  return html`<button type="button" class="problem" @click=${show}>
      <fd-lamp state=${one.grave ? 'red' : 'hollow-amber'} label=${one.grave ? 'to mend' : 'worth a look'}></fd-lamp>
      <span><b>${one.title}${n > 1 ? html` <i>× ${n}</i>` : nothing}</b>${where ? html`<small>${where}</small>` : nothing}<small>${one.text}</small>${since ? html`<small class="since">${since}</small>` : nothing}</span>
    </button>${one.mend && mend ? html`<button type="button" class="fd-key mend" data-size="small" @click=${mend}>${one.mend.title}</button>` : nothing}`
}

// findings are the first of some until turn is pressed (isAll). says answers for one what finding asks for.
export const findings = (found, { isAll, turn, says }) => html`${found.slice(0, isAll ? MOST : FIRST).map((one) => finding(one, says(one)))}
  ${found.length > FIRST ? html`<button type="button" class="more all" aria-expanded=${isAll} @click=${turn}>${isAll ? 'Fewer' : `${found.length - FIRST} more`}</button>` : nothing}`

// mendsAll is the press that sees to all of some findings that can be mended without asking, as one step: act(title, work) makes it.
export function mendsAll(studio, found, act) {
  const can = found.filter(goesAlong)
  if (can.length < 2 || studio.readOnly) return nothing
  const work = async () => {
    let left = []
    await act(titleOf(can), (draft) => ({ left } = mendAll(draft, can)))
    if (left.length) studio.bridge.ui.toast({ title: `${left.length} ${left.length === 1 ? 'thing' : 'things'} could not be mended along with the others`, description: left[0].why, lamp: 'amber' }).catch(() => {})
  }
  return html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(work)}><fd-icon name="wand-sparkles" size="13"></fd-icon>Mend ${can.length === found.length ? 'all of these' : `${can.length} of these`}</button>`
}
