// archiving.js: what an archive will write, before it does, and what it wrote, until somebody committed that.
import { html, nothing } from '../~kit/html.js'
import { isRefused } from '../read/check.js'
import { saysOf } from '../read/change.js'
import { plural, today } from '../desk/words.js'
import { icon, key, notice } from './bits.js'

const row = (name, path, says) => html`<li>${icon(name)}<span class="mono" title=${path}>${path}</span><small>${says}</small></li>`

// willWrite is the card of a change whose work is in: which files the archive changes, and where its folder goes.
export function willWrite(page, change) {
  const { desk } = page
  const holds = desk.faults(change).filter(isRefused)
  if (desk.command.missing) return html`<section class="archiving" aria-label="Archiving it">
      <p>OpenSpec’s own command archives a change, and it is not on this computer.</p>
      ${page.readOnly ? nothing : html`<div class="keys">${key('Install it in a terminal', () => page.install(), { icon: 'terminal' })}${key('I have it now', () => page.askAgain(), { icon: 'refresh-cw', variant: 'ghost' })}</div>`}
    </section>`
  return html`<section class="archiving" aria-label="Archiving it">
    <p>${holds.length ? html`<b>OpenSpec would refuse to archive it as it is.</b> ${plural(holds.length, 'thing')} in it ${holds.length === 1 ? 'is' : 'are'} to be mended first, and ${holds.length === 1 ? 'stands' : 'stand'} below.` : 'Archiving it writes what is below into the specs and puts its folder away. The files are yours to commit.'}</p>
    ${holds.length ? nothing : html`<ul>
      ${change.specs.filter(({ deltas }) => deltas.length).map(({ spec, deltas }) => (desk.spec(spec) ? row('file-diff', `specs/${spec}/spec.md`, saysOf(deltas)) : row('file-plus', `specs/${spec}/spec.md`, `new, ${plural(deltas.length, 'requirement')}`)))}
      ${row('archive', `changes/archive/${today()}-${change.name}`, 'its folder moves')}
    </ul>`}
  </section>`
}

// notCommitted says that an archive wrote files that nobody committed yet, with the key that types the line for it.
export function notCommitted(page) {
  const { archived } = page
  if (!archived) return nothing
  return notice('hollow-amber', `Archived, and not committed yet: ${plural(archived.wrote.length, 'file')} in openspec/`, page.readOnly ? nothing : key('Commit them', () => page.commitArchived(), { icon: 'git-commit-horizontal', tip: 'Types the line in a terminal, for you to send' }))
}
