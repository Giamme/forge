// members.js: what a system is made of, on the page: its repositories with the branch each is shown at and how old that
// is, those that are not on this computer, and which of them a service is that the code only calls by a name. Here one
// makes a system too, and changes which repositories belong to it.
import { html, live, nothing } from '../~kit/html.js'
import { clonesOf, foldersFor, SystemDesk, systemsOf } from '../system.js'
import { plain } from '../desk.js'
import { ago, partKey, plural } from './words.js'

const BRANCHES = 40

// membersOf lists them in the pane on the right, while nothing is picked.
export function membersOf(studio) {
  const { desk, atlas, readOnly } = studio
  const row = (one) => {
    const { id, project, stands } = one
    const there = project && atlas.at(id) === id
    const note = !project ? 'not on this computer' : stands ? [stands.name.replace(/^origin\//, ''), stands.now ? '' : stands.time && ago(stands.time)].filter(Boolean).join(', ') : ''
    return html`<li>
      ${there ? partKey(studio, id, { note }) : html`<span class="use plain" title=${one.repo}><fd-icon name=${project ? 'folder' : 'cloud-off'} size="14"></fd-icon><span>${id}</span><small>${project ? 'nothing to map' : note}</small></span>`}
      ${readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label=${`More about ${id}`} aria-haspopup="menu" @click=${(event) => studio.attempt(() => more(studio, one, event.currentTarget))}><fd-icon name="ellipsis" size="14"></fd-icon></button>`}
    </li>`
  }
  const away = desk.members.filter(({ project }) => !project)
  return html`<ul class="members">${desk.members.map(row)}</ul>
    ${away.length ? html`<p class="fd-caption">${away.length === 1 ? 'One of them is' : `${away.length} of them are`} not among the app’s projects here, so what goes to ${away.length === 1 ? 'it' : 'them'} can’t be judged. Clone ${away.length === 1 ? 'it' : 'them'} and add the ${away.length === 1 ? 'folder' : 'folders'} to the app.</p>` : nothing}
    ${desk.locked ? html`<p class="fd-caption">${desk.locked}</p>` : html`<div class="keys"><button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${(event) => studio.ask('system', event.currentTarget)}><fd-icon name="plus" size="13"></fd-icon>Choose repositories</button></div>`}`
}

async function more(studio, { id, ref, desk, repo }, at) {
  const refs = desk ? await desk.refs() : []
  const names = [...new Set(refs.filter(({ kind, name }) => kind !== 'tag' && !name.startsWith('forge/')).map(plain))].slice(0, BRANCHES)
  const say = (title, value) => () => studio.attempt(() => studio.say(title, [[['members', id, 'ref'], value]]))
  studio.forge.menu(at, [
    { title: repo, disabled: true },
    names.length > 0 && { title: 'Show it at', icon: 'git-branch', items: [{ title: 'The branch its others start from', checked: !ref, run: say('Choose a branch', undefined) }, ...names.map((name) => ({ title: name, checked: ref === name, run: say('Choose a branch', name) }))] },
    null,
    { title: 'Take it out of the system', icon: 'x', danger: true, run: () => studio.attempt(() => studio.say('Take a repository out', [[['members', id], undefined]])) },
  ])
}

// whoseOf asks which repository a service is that the code calls by a name nobody goes by: '' says that it is none.
export function whoseOf(studio, id) {
  const service = /^system:service (.+)$/.exec(id)?.[1]
  if (!studio.system || !service) return nothing
  const { names } = studio.book
  const options = [{ value: '?', title: 'Not said' }, ...studio.desk.members.map((one) => ({ value: one.id, title: one.id })), { value: '', title: 'None of them' }]
  return html`<div class="fd-section"><h3>It is the repository<span class="fd-spacer"></span><fd-select label="Which repository it is" ?disabled=${studio.readOnly} .options=${options} .value=${names[service] ?? '?'} @change=${({ detail }) => studio.attempt(() => studio.say('Say which repository a service is', [[['names', service], detail.value === '?' ? undefined : detail.value]]))}></fd-select></h3></div>`
}

// ---- making one

// choicesOf are the repositories one can take: those of the system, and the app's other projects. Those of the same owner
// as the picked project are proposed for a new one.
export async function choicesOf(studio) {
  const { forge, project, system, desk } = studio
  const clones = await clonesOf(forge)
  const own = system ? desk.members.map(({ id, repo }) => ({ id, repo, on: true, name: id, here: clones.has(repo) })) : []
  const mine = [...clones].find(([, all]) => all.some(({ root }) => root === project.root))?.[0] ?? ''
  const owner = mine.slice(0, mine.lastIndexOf('/') + 1)
  const others = [...clones].filter(([repo]) => !own.some((one) => one.repo === repo)).map(([repo, all]) => ({ id: '', repo, on: !system && repo.startsWith(owner), name: all[0].name, here: true }))
  return [...own, ...others.sort((a, b) => b.on - a.on || (a.repo < b.repo ? -1 : 1))]
}

export function systemForm(forms) {
  const { studio, choices, typed, wrong } = forms
  const { system } = studio
  const count = choices?.filter(({ on }) => on).length ?? 0
  return html`<form class="system" @submit=${(event) => make(forms, event)}>
    <h2>${system ? `The repositories of ${studio.title}` : 'Make a system'}</h2>
    ${system ? nothing : html`<p class="fd-caption">Several repositories on one map, with what goes from one to the other. Which ones is kept in this project, in docs/architecture/system.json.</p>
      <fd-field label="Its name"><input name="title" autocomplete="off" .value=${live(typed.title ?? '')} @input=${(event) => (typed.title = event.target.value)} required /></fd-field>`}
    <div class="choices" role="group" aria-label="Its repositories">${choices
      ? choices.map((one) => html`<label class="fd-line check"><input type="checkbox" .checked=${live(one.on)} @change=${(event) => { one.on = event.target.checked; forms.again() }} /><span>${one.name}<small>${one.repo}${one.here ? '' : ', not on this computer'}</small></span></label>`)
      : html`<p class="fd-caption">Looking which projects the app has …</p>`}</div>
    ${wrong ? html`<p class="wrong" role="alert">${wrong}</p>` : nothing}
    <div class="keys"><button type="submit" class="fd-key" data-size="small" data-variant="primary" ?disabled=${count < 2}>${system ? 'Keep' : `Make it of ${plural(count, 'repository', 'repositories')}`}</button><button type="button" class="fd-key" data-size="small" @click=${() => forms.close()}>Cancel</button></div>
  </form>`
}

// membersFrom are the members for those that were chosen: who was there keeps its folder and its branch.
export function membersFrom(chosen, old = []) {
  const kept = old.filter(({ repo }) => chosen.includes(repo))
  const news = chosen.filter((repo) => !old.some((one) => one.repo === repo))
  const ids = foldersFor(news, kept.map(({ id }) => id))
  return [...kept, ...news.map((repo, i) => ({ id: ids[i], repo }))]
}

async function make(forms, event) {
  event.preventDefault()
  const { studio, choices, typed } = forms
  const { forge, project, system } = studio
  const chosen = choices.filter(({ on }) => on).map(({ repo }) => repo)
  forms.close()
  return studio.attempt(async () => {
    if (system) return studio.say('Choose the repositories', [[['members'], membersFrom(chosen, studio.book.members)]])
    if (studio.mute) throw new Error('The app was started to look only: nothing can be written')
    const { book } = new SystemDesk(forge, { home: project })
    await book.read()
    await book.change({ title: 'Make a system', edits: [[['title'], typed.title.trim()], [['members'], membersFrom(chosen, book.data.members)]] })
    return studio.turn((await systemsOf(forge, project)).find(({ own }) => own))
  })
}
