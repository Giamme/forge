// state.js: what the page says where there is nothing to show: a project without OpenSpec, a list with nothing in it, or a
// part that could not be drawn. That no project is open, or that its folder is gone, the app says in the page's place (the
// manifest's "needs").
import { html, nothing } from '../~kit/html.js'
import { bare, icon, key, link, wait } from './bits.js'

// empty is an icon, a few words, and the keys that lead on.
export const empty = (name, title, says, keys = nothing, more = nothing) => html`<div class="void" role="status">
  <span class="void-icon">${icon(name, 26)}</span>
  <h1>${title}</h1>
  ${says}
  ${keys === nothing ? nothing : html`<div class="keys">${keys}</div>`}
  ${more}
</div>`

const again = (page) => key('Try again', () => page.refresh(), { icon: 'refresh-cw', small: false })

// nothingHere stands in place of the whole page, or is null where there is something to show.
export function nothingHere(page) {
  const { desk, readOnly } = page
  const { project, ready, missing, trouble, command } = desk
  if (!project || project.missing) return nothing
  if (!ready) return trouble ? empty('alert', 'The project could not be read', html`<p>${trouble.message}</p>`, again(page)) : html`<div class="void">${wait([34, 60, 48], 'Reading the project')}</div>`
  if (!missing) return null
  return empty(
    'scroll-text',
    `${project.name} has no specs yet`,
    html`<p>OpenSpec keeps what a project does, and every change to it, as files beside the code. Set it up here, and this page shows them.</p><code>openspec init</code>`,
    html`${readOnly ? nothing : key('Set it up in a terminal', () => page.setUp(), { icon: 'terminal', small: false, variant: 'primary' })}${key('Pick another project', () => page.pickProject(), { icon: 'folder', small: false })}`,
    html`<p class="fd-caption">${command.missing ? html`${bare('off')} The openspec command is not on this computer. ${link('Install it', () => page.install())} first.` : html`It takes the openspec command. ${link('What OpenSpec is', () => page.visit('https://openspec.dev'))}`}</p>`,
  )
}

const NONE = {
  changes: ['scroll-text', 'No change is open', 'A change says what will be different and why, before anybody writes code. Say it in your words, and the Writer makes one of them. What an agent in a terminal writes shows here too, as it comes.'],
  specs: ['book-open', 'No specs yet', 'A spec says what the project does now. Archiving the first change writes the first one.'],
  archive: ['archive', 'Nothing was archived yet', 'A change moves here once its work is in and its requirements went into the specs.'],
}
// nothingOpen stands in place of what is read, where the list has nothing in it.
export function nothingOpen(page) {
  const { section, readOnly } = page
  const [name, title, says] = NONE[section]
  return empty(name, title, html`<p>${says}</p>`, section === 'changes' && !readOnly ? html`${key('New change', () => page.create(), { icon: 'plus', small: false, variant: 'primary', keys: 'W' })}${key('Open a terminal', () => page.openTerminals(), { icon: 'terminal', small: false })}` : nothing)
}

// broken stands in place of a part of the page that could not be drawn. The app's list of problems has the error.
export const broken = (page, error) => empty('alert', 'This could not be shown', html`<p>Something in its files is not as this page expects. Nothing is lost: they are in openspec/, as before.</p><code>${error.message}</code>`, again(page))

// strip says over the page that what shows is from earlier, and why nothing newer comes.
export function strip(page) {
  const { trouble, ready } = page.desk
  if (!trouble || !ready) return nothing
  return html`<div class="strip" role="status">${bare('hollow-red')}<span><b>What changed since could not be read.</b> ${trouble.message}</span>${key('Try again', () => page.refresh(), { icon: 'refresh-cw' })}</div>`
}
