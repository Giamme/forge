// caches.js: what the repository's workflows keep between their runs. GitHub throws the oldest away once they are
// larger than it allows, which makes the next runs slow.
import { html, nothing, repeat } from '../~kit/html.js'
import { ago, inBytes, plural } from '../hub/words.js'
import { fill, headRow, icon, part, tool } from './bits.js'

const ALLOWED = 10 * 1024 ** 3

export function cachesPane(page) {
  const { desk } = page
  const may = !desk.readOnly && desk.repo.writes
  const entry = desk.caches()
  return html`${headRow(page, html`${icon('database', 14)}<b>Caches</b>`, tool('external-link', 'Open them on GitHub', () => page.visit(`${desk.repo.url}/actions/caches`), { size: 14 }))}
    <div class="alone" id="reading" tabindex="0">${part(page, entry, ({ total, caches }) => {
      const size = caches.reduce((all, one) => all + one.size, 0)
      return html`<p class="sum">${plural(total, 'cache')}, ${inBytes(size)}${total > caches.length ? ' among the largest hundred' : ''}. GitHub keeps 10 GB for a repository as a rule, and drops what nobody used for a week.</p>
        ${size ? html`<div class="used">${fill(Math.min(1, size / ALLOWED), `${Math.round((size / ALLOWED) * 100)}% of what GitHub keeps`)}</div>` : nothing}
        <ul class="files">${repeat(caches, ({ id }) => id, (one) => html`<li>${icon('database', 15)}<div class="words"><b class="mono">${one.key}</b><span>${one.branch.replace(/^(\d+)\/merge$/, 'pull request #$1')} · used ${ago(one.used) === 'now' ? 'just now' : ago(one.used)}</span></div><span>${inBytes(one.size)}</span>${tool('trash', `Delete ${one.key}`, () => page.act('cache-delete', { cache: one.id }, 'The cache is deleted'), { size: 14, disabled: !may })}</li>`)}</ul>
        ${caches.length ? nothing : html`<p class="quiet">No workflow keeps anything between its runs.</p>`}`
    }, { title: 'The caches could not be read' })}</div>`
}
