// state.js: what the page says when there is no repository to show: no project, its folder gone, gh missing or not
// signed in, no copy on GitHub, no network. Each says what helps, with a key that does it.
import { html, nothing } from '../~kit/html.js'
import { ago } from '../hub/words.js'
import { icon, key, wait } from './bits.js'

const ICONS = { missing: 'terminal', 'signed-out': 'log-in', 'no-git': 'folder-git-2', 'no-repo': 'cloud-upload', hidden: 'eye', sso: 'log-in', offline: 'globe', slow: 'hourglass', limit: 'hourglass', unpicked: 'folder-search', folder: 'folder-search' }
const OWN = {
  unpicked: ['No project is picked', 'Pick a project in the app, and its checks show here.'],
  folder: ['The project’s folder is gone', 'It was moved, renamed or deleted. Pick another project, or put the folder back.'],
}

// helps are the keys for a trouble: a command to type in a terminal, or a page to open.
function helps(page, { kind, link }) {
  const { forge } = page
  const type = (line, title) => () => forge.terminal.open({ line, title }).catch((error) => page.desk.fail(error))
  const again = key('Try again', () => page.desk.refresh(), { icon: 'refresh-cw', small: false })
  return {
    missing: [key('How to install gh', () => page.visit('https://cli.github.com'), { icon: 'external-link', small: false, variant: 'primary' }), again],
    'signed-out': [key('Sign in in a terminal', type('gh auth login', 'Sign in to GitHub'), { icon: 'terminal', small: false, variant: 'primary' }), again],
    'no-git': [key('Run git init', type('git init', 'Make a repository'), { icon: 'terminal', small: false }), again],
    'no-repo': [key('Put it on GitHub', type('gh repo create --source . --push', 'Put the project on GitHub'), { icon: 'terminal', small: false, variant: 'primary' }), again],
    hidden: [key('See who is signed in', type('gh auth status', 'Who is signed in to GitHub'), { icon: 'terminal', small: false }), again],
    sso: [link ? key('Sign in there', () => page.visit(link), { icon: 'external-link', small: false, variant: 'primary' }) : key('Sign in again in a terminal', type('gh auth refresh', 'Sign in to GitHub again'), { icon: 'terminal', small: false, variant: 'primary' }), again],
  }[kind] ?? (kind === 'unpicked' ? [] : [again])
}

export function nothingHere(page) {
  const { trouble, repo, busy } = page.desk
  if (!trouble) return busy || !repo ? html`<div class="void">${wait([34, 60, 48], 'Reading the repository')}</div>` : nothing
  const [title, text] = OWN[trouble.kind] ?? [trouble.whole ? trouble.message : 'GitHub’s answer could not be read', trouble.whole ? trouble.help : trouble.detail]
  return html`<div class="void" role="status">
    <span class="void-icon">${icon(ICONS[trouble.kind] ?? 'alert', 26)}</span>
    <h1>${title}</h1>
    <p>${text}</p>
    ${/^(folder|hidden)$/.test(trouble.kind) && trouble.detail ? html`<code>${trouble.detail}</code>` : nothing}
    <div class="keys">${helps(page, trouble)}</div>
    ${trouble.whole ? nothing : html`<p class="fd-caption">This is what gh said.</p>`}
  </div>`
}

// missing stands in place of what GitHub does not have, or not any more.
export const missing = (page, title, text, again = null) => html`<div class="void" role="status">
  <span class="void-icon">${icon('unlink', 26)}</span>
  <h1>${title}</h1>
  <p>${text}</p>
  <div class="keys">${key('Back to the overview', () => page.open(null), { small: false })}${again ? key('Try again', again, { icon: 'refresh-cw', small: false, variant: 'ghost' }) : nothing}</div>
</div>`

// broken stands in place of a part of the page that could not be drawn. The app's list of problems has the error.
export function broken(page, error) {
  const { desk } = page
  const run = desk.shown?.kind === 'run' ? desk.run(desk.shown.id) : null
  return html`<div class="void" role="status">
    <span class="void-icon">${icon('alert', 26)}</span>
    <h1>This could not be shown</h1>
    <p>Something in it is not as this page expects. Nothing is lost: GitHub shows it.</p>
    <code>${error.message}</code>
    <div class="keys">${key('Open it on GitHub', () => page.visit(run?.url ?? `${desk.repo.url}/actions`), { icon: 'external-link', small: false, variant: 'primary' })}${desk.shown ? key('Back to the overview', () => page.open(null), { small: false }) : nothing}</div>
  </div>`
}

// strip says over the page that what shows is from earlier, and why nothing newer comes.
export function strip(page) {
  const { trouble, at, repo } = page.desk
  if (!trouble || !repo) return nothing
  return html`<div class="strip" role="status">
    <fd-lamp state=${/^(offline|slow|limit|other)$/.test(trouble.kind) ? 'off' : 'hollow-red'} decorative></fd-lamp>
    <span><b>${trouble.whole ? trouble.message : 'GitHub’s answer could not be read'}.</b> ${trouble.whole ? '' : `${trouble.detail}. `}${at ? `What you see was read ${ago(at) === 'now' ? 'just now' : ago(at)}.` : ''}</span>
    ${helps(page, trouble)}
  </div>`
}
