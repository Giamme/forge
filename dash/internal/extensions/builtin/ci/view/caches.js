// caches.js: what the repository's workflows keep between their runs. GitHub throws the oldest away once they are
// larger than it allows, which makes the next runs slow.
import { html, nothing, repeat } from '../~kit/html.js'
import { calledOf } from '../hub/past.js'
import { ago, inBytes, plural } from '../hub/words.js'
import { fill, headRow, icon, part, tool } from './bits.js'

const ALLOWED = 10 * 1024 ** 3
const TIGHT = 0.9 // of what GitHub keeps: it will soon drop some

export function cachesPane(page) {
  const { desk } = page
  const { host, slug, url, writes } = desk.repo
  const may = !desk.readOnly && writes
  return html`${headRow(page, html`${icon('database', 14)}<b>Caches</b>`, tool('external-link', 'Open them on GitHub', () => page.visit(`${url}/actions/caches`), { size: 14 }))}
    <div class="alone" id="reading" tabindex="0" role="region" aria-label="The caches">${part(page, desk.caches(), ({ total, size, caches }) => {
      const used = size / ALLOWED
      return html`<h2>${total ? `${plural(total, 'cache')}, ${inBytes(size)}` : 'No caches'}</h2>
        <p class="sum">${total ? `GitHub keeps 10 GB for a repository as a rule. Past that it drops the ones that were not used for longest, and any that nobody used for a week.${used > 1 ? ' There is more than that now, so some will go soon.' : used > TIGHT ? ' There is little room left.' : ''}` : 'No workflow keeps anything between its runs.'}</p>
        ${size ? html`<div class="used" data-tight=${used > TIGHT ? '' : nothing}>${fill(Math.min(1, used), `${Math.round(used * 100)}% of what GitHub keeps`)}</div>` : nothing}
        <ul class="files">${repeat(caches, ({ id }) => id, (one) => html`<li>${icon('database', 15)}<div class="words"><b class="mono" title=${one.key}>${one.key}</b><span>${calledOf(one.branch).replace(/^(\d+)\/merge$/, 'pull request #$1')} · used ${ago(one.used) === 'now' ? 'just now' : ago(one.used)}</span></div><span class="size">${inBytes(one.size)}</span>${tool('trash', `Delete ${one.key}`, () => page.act('cache-delete', { host, repo: slug, cache: one.id }, 'The cache is deleted'), { size: 14, disabled: !may })}</li>`)}</ul>
        ${caches.length < total ? html`<p class="fd-caption">These are the largest ${caches.length}. GitHub has the others.</p>` : nothing}`
    }, { title: 'The caches could not be read' })}</div>`
}
