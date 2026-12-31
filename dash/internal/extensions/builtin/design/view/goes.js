// goes.js: how a link goes to the frame it leads to, in the inspector: whether that takes the place of this one or opens over it,
// and how it comes in (doc/motion.js). Play shows it.
import { html, live, nothing } from '../~kit/html.js'
import { linkOf } from '../doc/edit.js'
import { linkTo } from '../doc/linking.js'
import { value } from '../doc/markup.js'
import { motionOf, OPENS, senderOf, setMotion, WAYS } from '../doc/motion.js'
import { setLink } from './commands.js'
import { timing } from './timing.js'

const AS = [{ value: '', title: 'The next screen' }, ...OPENS]
export const BACK = ':back' // in the place of an address: to where one came from
const NONE = { way: '', time: '', ease: '', opens: '', back: false, scroll: '' }

// leadsBack says that an element, or the link around it, leads back.
export const leadsBack = ({ node }) => motionOf(linkOf(node) ?? node).back

// lead has an element lead to an address, back, or nowhere.
export function lead(studio, one, address) {
  const { file, node, view, key } = one
  if (address !== BACK && !leadsBack(one)) return setLink(studio, one, address)
  return studio.act(`${address ? 'Link' : 'Unlink'} ${studio.called(one)}`, (draft) => {
    setMotion(draft, file, (linkOf(node) ?? node).key, address === BACK ? { ...NONE, back: true } : { back: false })
    if (address !== BACK) linkTo(draft, view, key, address)
  })
}

export function goes(studio, { page, node, file }) {
  const link = senderOf(page, node)
  const address = link && (value(link, 'href') ?? value(link, 'action') ?? value(link, 'formaction'))
  if (!address || address === '#' || leadsBack({ node })) return nothing
  const now = motionOf(link)
  const set = (wanted) => studio.attempt(() => studio.act('Set how the link goes', (draft) => setMotion(draft, file, link.key, wanted)))
  const select = (label, options, is, to) => html`<fd-select class="fd-wide" label=${label} ?disabled=${studio.readOnly} .options=${options} .value=${live(is)} @change=${({ detail }) => to(detail.value)}></fd-select>`
  const ways = [{ value: '', title: now.opens ? 'It comes as such a one does' : 'It is there at once' }, ...WAYS.filter(({ value: way }) => way !== 'alike' || !now.opens)]
  return html`<div class="fd-props goes">
    ${select('What it opens as', AS, now.opens, (opens) => set({ opens, ...(opens && { scroll: '', ...(now.way === 'alike' && { way: '' }) }) }))}
    ${select('How it comes in', ways, now.way, (way) => set({ way, ...(!way && { time: '', ease: '' }) }))}
    ${now.way ? timing(studio, { time: now.time, ease: now.ease, none: { time: 'As usual, 250 ms', ease: 'As usual, softly' }, set: (what, to) => set({ [what]: to }) }) : nothing}
    ${now.way === 'alike' ? html`<p class="fd-caption fd-wide">Two things are alike that have one name in the layers, or that are copies of one component with the same words.</p>` : nothing}
    ${now.opens ? nothing : html`<fd-switch class="fd-wide" label="Scrolled as far as this one" ?checked=${live(now.scroll === 'keep')} ?disabled=${studio.readOnly} @change=${({ detail }) => set({ scroll: detail.value ? 'keep' : '' })}></fd-switch>`}
  </div>`
}
