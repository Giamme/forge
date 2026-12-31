// bring.js: tokens that come from elsewhere and go there: a form that has what the project says already, or what somebody pastes or drops
// there, with what would become of the board's own; what the project changed since; and a form to copy or save the board's as others read
// them. What the forms are is doc/bringing.js, and the project is looked over by doc/project.js.
import { html, live, nothing } from '../~kit/html.js'
import { slug } from '../doc/board.js'
import { compare, FORMS, give, GIVES, readTokens, takeIn } from '../doc/bringing.js'
import { componentsOf } from '../doc/components.js'
import { besides, bringIn, inOrder, lookAgain, lookIn, lookOf } from '../doc/project.js'
import { calledMode } from '../doc/switching.js'
import { resolve } from '../doc/tokens.js'
import { zipOf } from '../doc/zip.js'
import { askFiles, takeIn as takeFiles } from './files.js'
import { named } from './look.js'
import { openSheet } from './sheet.js'

const FILES = '.css,.json,.tokens,.scss,.sass,.less,.md,.js,.cjs,.mjs,.ts'
const LARGE = 4 << 20 // bytes of a file of tokens
const FEW = 200 // rows of a list shown
const STATES = [
  { id: 'clash', title: 'Clashes' },
  { id: 'changed', title: 'Changed' },
  { id: 'new', title: 'New' },
  { id: 'gone', title: 'Not in the project any more' },
]
const count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`

async function textsOf(files) {
  const large = files.find(({ size }) => size > LARGE)
  if (large) throw new Error(`${large.name} is too large for a file of tokens`)
  return Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() })))
}

// bringFrom takes tokens of the project, with the typefaces that they name, in one step.
async function bringFrom(studio, title, what) {
  await bringIn(studio.own, studio.board, {
    ...what,
    title,
    take: (files, into) => takeFiles(studio, files, into),
    commit: (words, work) => studio.act(words, work)?.saved,
  })
  studio.brought++
  studio.draw()
}

// Coming is what a form to bring tokens in holds: the way that they come, project, paste or files, what was read and what of it is left
// out. draw is called once something of that is another.
class Coming {
  constructor(studio, draw) {
    this.studio = studio
    this.tokens = studio.tokens
    this.draw = draw
    this.way = 'project'
    this.found = null // the files of the project that say tokens (doc/project.js), null while it is looked over
    this.chosen = new Set() // the paths of those that are read
    this.text = ''
    this.files = []
    this.asked = 0
    this.none()
  }

  none() {
    Object.assign(this, { read: null, look: null, rows: [], error: null, off: new Set() })
  }

  // lookOver goes over the project. Where it says nothing, somebody has to bring them.
  async lookOver() {
    const found = await lookIn(this.studio.own).catch(() => [])
    this.found = found
    this.chosen = new Set(found.filter(({ take }) => take).map(({ path }) => path))
    if (!found.length && this.way === 'project') this.way = 'paste'
    await this.go()
  }

  go(what = {}) {
    Object.assign(this, what)
    const mine = ++this.asked
    const tell = (rows, more) => {
      if (mine !== this.asked) return
      this.none()
      // What clashes is left out until somebody wants it.
      Object.assign(this, { rows, off: new Set(rows.filter(({ state }) => state === 'clash').map(({ token }) => token.name)), ...more })
      this.draw()
    }
    const fail = (error) => tell([], { error: error.message })
    if (this.way === 'project') {
      const found = this.found?.filter(({ path }) => this.chosen.has(path)) ?? []
      if (!found.length) return tell([], {})
      return lookOf(this.studio.own, inOrder(found), { now: this.tokens, beside: besides(found) }).then((look) => tell(compare(this.tokens, look.tokens), { look, read: { tokens: look.tokens, problems: look.problems } }), fail)
    }
    const from = this.way === 'files' ? this.files : this.text.trim() ? [{ text: this.text }] : null
    if (!from) return tell([], {})
    try {
      const read = readTokens(from, this.tokens)
      return tell(compare(this.tokens, read.tokens), { read })
    } catch (error) {
      return fail(error)
    }
  }

  get taken() {
    return this.rows.filter(({ token, state }) => state !== 'same' && !this.off.has(token.name))
  }
}

// bringTokens opens the form to bring tokens in: what the project says already, and else what somebody pastes or has as files, which
// come first where some were let go of on the pane.
export async function bringTokens(studio, files = null) {
  const system = studio.tokens.sheets.find((sheet) => sheet.system)?.path ?? null
  const coming = new Coming(studio, () => sheet?.draw())
  let into = ''
  const add = (list) => studio.attempt(async () => coming.go({ files: await textsOf(list), way: 'files' }))
  if (files) coming.go({ files: await textsOf(files), way: 'files' })
  const sheet = openSheet(studio, {
    title: 'Bring in tokens',
    wide: true,
    body: () => html`${ways(coming)}
      ${coming.error ? html`<p class="fd-caption" role="alert" data-lamp="red">${coming.error}</p>` : nothing}
      ${coming.read ? preview(coming) : nothing}
      ${system && coming.read ? html`<fd-field label="New ones go"><select @change=${(event) => (into = event.target.value)}><option value="">On this board</option><option value=${system}>Into the design system, for every board</option></select></fd-field>` : nothing}`,
    foot: () => {
      const n = coming.taken.length
      return html`<button type="submit" class="fd-key" data-variant="primary" value="take" ?disabled=${!n}>${n ? `Take ${count(n, 'token')}` : 'Take them'}</button><button type="button" class="fd-key" @click=${() => askFiles(FILES, add)}>Choose files</button>`
    },
    async done() {
      const { taken: rows, look } = coming
      if (!rows.length) return true
      const title = `Bring in ${count(rows.length, 'token')}`
      if (look) await bringFrom(studio, title, { look, rows, into: into || null })
      else await studio.act(title, (draft) => takeIn(draft, rows, into || null))
      return false
    },
  })
  if (!sheet) return
  coming.lookOver()
  sheet.dialog.addEventListener('dragover', (event) => event.preventDefault())
  sheet.dialog.addEventListener('drop', (event) => {
    event.preventDefault()
    const list = [...event.dataTransfer.files]
    if (list.length) add(list)
  })
}

// ways is where they come from: the files of the project, each to be read or not, or what somebody has.
function ways(coming) {
  const { way, found, chosen, files } = coming
  const other = (to, words) => html`<button type="button" class="more" @click=${() => coming.go({ way: to })}>${words}</button>`
  if (way === 'files') return html`<p class="from"><fd-icon name="file" size="14"></fd-icon><span>${files.map(({ name }) => name).join(', ')}</span><button type="button" class="fd-tool" aria-label="Take something else" @click=${() => coming.go({ files: [], way: found?.length === 0 ? 'paste' : 'project' })}><fd-icon name="x" size="14"></fd-icon></button></p>`
  if (way === 'paste') {
    return html`${found?.length === 0 ? html`<p class="fd-caption">No stylesheet and no token file of this project says any that can be read.</p>` : nothing}
      <fd-field label="Paste them, or let files go here" help="CSS variables, an @theme or a config of Tailwind, design tokens as JSON, variables of Sass or Less, or a DESIGN.md."><textarea class="code" rows=${coming.read ? 4 : 9} spellcheck="false" .value=${live(coming.text)} @input=${(event) => coming.go({ text: event.target.value })}></textarea></fd-field>
      ${found?.length ? other('project', 'Take them from this project') : nothing}`
  }
  if (!found) return html`<p class="fd-caption" role="status">Looking through this project’s stylesheets and token files…</p>${other('paste', 'Paste them instead')}`
  const turn = (path, isOn) => {
    if (isOn) chosen.add(path)
    else chosen.delete(path)
    coming.go()
  }
  return html`<fieldset class="found"><legend>In this project</legend>
      ${found.slice(0, MANY).map(({ path, form, count: n, why }) => html`<label><input type="checkbox" .checked=${live(chosen.has(path))} @change=${(event) => turn(path, event.target.checked)} /><b>${path}</b><small>${[`${count(n, 'token')}, ${FORMS[form]}`, why].filter(Boolean).join('; ')}</small></label>`)}
    </fieldset>${other('paste', 'Paste them instead')}`
}
const MANY = 12 // files of the project listed

// followTokens opens what the project's files say otherwise than when the board took its tokens from them, to take it in one step.
export async function followTokens(studio) {
  const past = await lookAgain(studio.own, studio.board)
  if (!past) return
  const { look, missing, files } = past
  if (!past.rows.length) {
    const gone = missing.length ? `${named(missing)} ${missing.length > 1 ? 'are' : 'is'} not there any more.` : ''
    studio.bridge.ui.toast({ title: gone && !look.files.length ? gone : 'Nothing new in the project', description: look.files.length ? `${named(look.files)} ${look.files.length > 1 ? 'say' : 'says'} what the board has from there. ${gone}`.trim() : 'Bring in tokens looks for others.', lamp: gone ? 'amber' : 'green' }).catch(() => {})
    return
  }
  const coming = new Coming(studio, () => sheet?.draw())
  Object.assign(coming, { rows: past.rows, look, read: { tokens: look.tokens, problems: look.problems }, off: new Set(past.rows.filter(({ state }) => state === 'clash').map(({ token }) => token.name)) })
  const sheet = openSheet(studio, {
    title: 'What changed in the project',
    wide: true,
    body: () => html`<p class="from"><fd-icon name="file" size="14"></fd-icon><span>${named(files, 4)}</span></p>${missing.length ? html`<p class="fd-caption" data-lamp="amber">${named(missing)} ${missing.length > 1 ? 'are' : 'is'} not there any more: what came from there stays.</p>` : nothing}${preview(coming)}`,
    foot: () => html`<button type="submit" class="fd-key" data-variant="primary" value="take" ?disabled=${!coming.taken.length}>${coming.taken.length ? `Take ${count(coming.taken.length, 'change')}` : 'Take them'}</button>`,
    async done() {
      const rows = coming.taken
      if (!rows.length) return true
      const names = new Set(rows.map(({ token }) => token.name))
      await bringFrom(studio, `Follow ${count(rows.length, 'token')} of the project`, { look, rows, but: past.rows.map(({ token }) => token.name).filter((name) => !names.has(name)), into: past.into })
      return false
    },
  })
}

// preview lists what would come of it, each to be left out.
function preview(coming) {
  const { tokens, read, look, rows, off } = coming
  const same = rows.filter(({ state }) => state === 'same').length
  const both = { list: [...read.tokens.filter(({ value }) => value !== null).map((token) => ({ ...token, says: null })), ...tokens.list.filter(({ name }) => !read.tokens.some((token) => token.name === name))] }
  const turn = (names, on) => {
    for (const name of names) if (on) off.delete(name)
      else off.add(name)
    coming.draw()
  }
  // fn is the function that the numbers of a colour stand in, where the board has them so.
  const swatch = (value, fn = null) => {
    const said = value === null ? '' : resolve(both, value)
    const shows = fn && !CSS.supports('color', said) ? `${fn}(${said})` : said
    return !/var\(/.test(shows) && CSS.supports('color', shows) ? html`<i class="swatch" style="--of: ${shows}"></i>` : nothing
  }
  const row = ({ token, was, modes, why, state, isRing }) => {
    const value = token.value ?? Object.values(token.modes)[0]
    const isValue = !was || (token.value !== null && token.value !== was.value)
    if (state === 'gone') return html`<label class="coming" ?data-off=${off.has(token.name)}><input type="checkbox" .checked=${live(!off.has(token.name))} @change=${(event) => turn([token.name], event.target.checked)} /><b>${token.name.slice(2)}</b><span>${swatch(was.value, was.fn)}<s>${was.value}</s></span></label>`
    return html`<label class="coming" ?data-off=${off.has(token.name)}>
      <input type="checkbox" ?disabled=${isRing} .checked=${live(!off.has(token.name))} @change=${(event) => turn([token.name], event.target.checked)} />
      <b>${token.name.slice(2)}</b>
      <span>${was && isValue ? html`${swatch(was.value, was.fn)}<s>${was.value}</s><fd-icon name="arrow-right" size="11"></fd-icon>` : nothing}${isValue ? html`${swatch(value, was?.fn)}${value}` : token.about && !modes.length ? token.about : nothing}${(state === 'new' ? Object.keys(token.modes) : modes).map((key) => html`<em>${key.split('&').map((word) => calledMode(word.split('=').at(-1))).join(', ')} ${swatch(token.modes[key], was?.fn)}${token.modes[key]}</em>`)}</span>
      ${why ? html`<small>${why.replace(/^./, (first) => first.toUpperCase())}.</small>` : nothing}
    </label>`
  }
  return html`<div class="preview">
    ${STATES.map(({ id, title }) => {
      const list = rows.filter(({ state }) => state === id)
      if (!list.length) return nothing
      const names = list.filter(({ isRing }) => !isRing).map(({ token }) => token.name)
      const all = names.every((name) => !off.has(name))
      return html`<section><h3>${title} <small>${list.length}</small><span class="fd-spacer"></span><button type="button" class="more" ?disabled=${!names.length} @click=${() => turn(names, !all)}>${all ? 'None of them' : 'All of them'}</button></h3>${list.slice(0, FEW).map(row)}${list.length > FEW ? html`<p class="fd-caption">And ${list.length - FEW} more.</p>` : nothing}</section>`
    })}
    ${rows.some(({ state }) => state === 'gone') ? html`<p class="fd-caption">Where one that goes is used, its value stands in its place.</p>` : nothing}
    <p class="fd-caption">${[read.form && `${FORMS[read.form]}.`, same && `${count(same, 'token')} ${same === 1 ? 'says' : 'say'} what the board says already.`, look?.aliases.length && `${count(look.aliases.length, 'name')} that only Tailwind needs ${look.aliases.length === 1 ? 'is' : 'are'} left out.`].filter(Boolean).join(' ')}</p>
    ${read.problems.length ? html`<details><summary>${count(read.problems.length, 'thing')} could not be read</summary><ul>${read.problems.slice(0, FEW).map(({ where, text }) => html`<li><b>${where}</b> ${text}</li>`)}</ul></details>` : nothing}
  </div>`
}

// giveTokens opens the form to copy the board's tokens or save them, in one of the forms that others read.
export function giveTokens(studio) {
  const { board, tokens, bridge } = studio
  const said = { form: 'css', at: 0, was: null, made: null, error: null }
  const make = () => {
    said.error = null
    said.made = { files: [], left: [] }
    try {
      said.made = give(said.form, { tokens, board, name: board.title, about: board.data.about ?? '', components: componentsOf(board), was: said.form === 'design' ? said.was : null })
    } catch (error) {
      said.error = error.message
    }
    said.at = Math.min(said.at, Math.max(0, said.made.files.length - 1))
  }
  const change = (what) => {
    Object.assign(said, what)
    make()
    sheet.draw()
  }
  make()
  const sheet = openSheet(studio, {
    title: 'Copy or save the tokens',
    wide: true,
    body() {
      const { files, left, changed, added, gone } = said.made
      return html`<div class="gives" role="radiogroup" aria-label="As what">${GIVES.map(({ id, title, about }) => html`<label><input type="radio" name="form" value=${id} .checked=${live(id === said.form)} @change=${() => change({ form: id, at: 0 })} /><b>${title}</b><small>${about}</small></label>`)}</div>
        ${said.form === 'design' ? html`<div class="was"><button type="button" class="fd-key" data-size="small" @click=${() => askFiles('.md', (list) => studio.attempt(async () => change({ was: (await textsOf(list))[0].text })), { multiple: false })}>Bring one up to date</button>${said.was === null ? html`<span class="fd-caption">Choose the DESIGN.md that you have: only its values change, no word of its text.</span>` : html`<span class="fd-caption">${[changed?.length && `${count(changed.length, 'value')} changed`, added?.length && `${added.length} new`, gone?.length && `${count(gone.length, 'name')} that the board does not have stay: ${gone.slice(0, 4).join(', ')}`].filter(Boolean).join(', ') || 'It says what the board says already'}.</span><button type="button" class="more" @click=${() => change({ was: null })}>Write a new one</button>`}</div>` : nothing}
        ${said.error ? html`<p class="fd-caption" role="alert" data-lamp="red">${said.error}</p>` : nothing}
        ${files.length > 1 ? html`<fd-select label="Which file" .options=${files.map(({ name }, i) => ({ value: String(i), title: name }))} .value=${live(String(said.at))} @change=${({ detail }) => ((said.at = Number(detail.value)), sheet.draw())}></fd-select>` : nothing}
        <pre class="code" tabindex="0" aria-label="What it says">${files[said.at]?.text ?? ''}</pre>
        ${left?.length ? html`<p class="fd-caption">It has no word for ${left.slice(0, 6).map((name) => name.slice(2)).join(', ')}${left.length > 6 ? ` and ${left.length - 6} more` : ''}${said.form === 'figma' ? ': they are left out' : ', which only Design reads again'}.</p>` : nothing}`
    },
    foot: () => html`<button type="submit" class="fd-key" data-variant="primary" value="copy" ?disabled=${!said.made.files.length}>Copy</button><button type="submit" class="fd-key" value="save" ?disabled=${!said.made.files.length}>${said.made.files.length > 1 ? `Save ${said.made.files.length} files` : 'Save'}</button>`,
    async done(key) {
      const { files } = said.made
      if (key !== 'save') await studio.canvas.oncopy(files[said.at].text)
      else if (files.length === 1) await bridge.ui.save({ name: files[0].name.replace(/\.tokens$/, '.tokens.json'), text: files[0].text })
      else await bridge.ui.save({ name: `${slug(board.title) || 'tokens'}-tokens.zip`, data: zipOf(files).buffer })
      return key !== 'save'
    },
  })
}
