// head.js: what stands over a change, a spec or a change of the archive: the line with its keys, its name, its way, and its
// tabs.
import { html, nothing } from '../~kit/html.js'
import { stepsOf } from '../desk/stands.js'
import { icon, tool } from './bits.js'

// headRow is the line along the top, beside the key that puts the list away: the way back, what this is, and its keys.
export const headRow = (page, name, what, keys = nothing) => html`<div class="head-row">${page.trail.length ? tool('arrow-left', 'Back', () => page.back(), { keys: 'Alt Left' }) : nothing}<div class="what">${icon(name)}<span class="mono" title=${what}>${what}</span></div><div class="keys">${keys}</div></div>`

// more is the key for the menu with all that can be done with it.
export const more = (page, entries) => tool('ellipsis', 'More', (event) => page.forge.menu(event.currentTarget, entries()), { menu: true })

// steps are the way of a change, and where it is on it.
export const steps = (stand) => html`<ol class="steps" aria-label="Where it is">${stepsOf(stand).map(({ title, is, note }) => html`<li data-is=${is} data-works=${(is === 'now' && stand.lamp === 'amber') || nothing} aria-current=${is === 'now' ? 'step' : nothing}><b>${title}</b>${is === 'done' ? html`<fd-icon name="check" size="13" role="img" aria-label="done"></fd-icon>` : note ? html`<span>${note}</span>` : nothing}</li>`)}</ol>`

// tabs are [{id, title, note, tip, dot, typed}], and now is the one that shows. dot says in words what is new in one, and typed
// that somebody typed something there. What stands after them is at the end of the line, but for more, which comes next.
export const tabs = (page, all, now, after = nothing, more = nothing) => html`<div class="tab-row"><div class="tab-line"><div class="tabs fd-no-scrollbar" role="tablist" aria-label="Its parts" @keydown=${(event) => page.alongTabs(event)}>
    ${all.map(({ id, title, note, tip, dot, typed }) => html`<button type="button" role="tab" data-tab=${id} aria-selected=${now === id} aria-controls="reading" tabindex=${now === id ? 0 : -1} data-tip=${tip ?? nothing} @click=${() => page.setTab(id)}>${title}${note ? html`<span class="n">${note}</span>` : nothing}${typed ? html`<i class="dot" data-typed role="img" aria-label=${typed}></i>` : dot ? html`<i class="dot" role="img" aria-label=${dot}></i>` : nothing}</button>`)}
  </div>${more}</div>${after}</div>`

// reading is the part that scrolls: a column, and the facts beside it. What lies over the words comes right after them.
export const reading = (column, facts = nothing, label = 'What it says', over = nothing) => html`<div id="reading" class="reading" tabindex="0" role="tabpanel" aria-label=${label}><div class="column">${column}</div>${over}${facts === nothing ? nothing : html`<aside class="facts" aria-label="About it">${facts}</aside>`}</div>`

// fact is a part of what stands at the side.
export const fact = (title, body) => html`<section><h3>${title}</h3><div>${body}</div></section>`
