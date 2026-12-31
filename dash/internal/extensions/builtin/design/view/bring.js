// bring.js: tokens that come from elsewhere and go there: a form to paste or drop them in, with what would become of the board's own,
// and one to copy or save the board's as others read them. What the forms are is doc/bringing.js.
import { html, live, nothing } from '../~kit/html.js'
import { slug } from '../doc/board.js'
import { compare, FORMS, give, GIVES, readTokens, takeIn } from '../doc/bringing.js'
import { componentsOf } from '../doc/components.js'
import { calledMode } from '../doc/switching.js'
import { resolve } from '../doc/tokens.js'
import { zipOf } from '../doc/zip.js'
import { askFiles } from './files.js'
import { openSheet } from './sheet.js'

const FILES = '.css,.json,.tokens,.scss,.sass,.less,.md,.js,.cjs,.mjs,.ts'
const LARGE = 4 << 20 // bytes of a file of tokens
const FEW = 200 // rows of a list shown
const STATES = [
  { id: 'clash', title: 'Clashes' },
  { id: 'changed', title: 'Changed' },
  { id: 'new', title: 'New' },
]
const count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`

async function textsOf(files) {
  const large = files.find(({ size }) => size > LARGE)
  if (large) throw new Error(`${large.name} is too large for a file of tokens`)
  return Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() })))
}

// bringTokens opens the form to bring tokens in, with files where some were let go of on the pane.
export async function bringTokens(studio, files = null) {
  const { tokens } = studio
  const system = tokens.sheets.find((sheet) => sheet.system)?.path ?? null
  const said = { text: '', files: files ? await textsOf(files) : null, read: null, rows: [], error: null, off: new Set(), into: '' }
  const readIt = () => {
    said.read = said.error = null
    said.rows = []
    const from = said.files ?? (said.text.trim() ? [{ text: said.text }] : null)
    if (!from) return
    try {
      said.read = readTokens(from, tokens)
      said.rows = compare(tokens, said.read.tokens)
      // What clashes is left out until somebody wants it.
      said.off = new Set(said.rows.filter(({ state }) => state === 'clash').map(({ token }) => token.name))
    } catch (error) {
      said.error = error.message
    }
  }
  readIt()
  const chosen = () => said.rows.filter(({ token, state }) => state !== 'same' && !said.off.has(token.name))
  const add = (list) => studio.attempt(async () => {
    said.files = await textsOf(list)
    readIt()
    sheet.draw()
  })
  const sheet = openSheet(studio, {
    title: 'Bring in tokens',
    wide: true,
    body: () => html`${said.files
      ? html`<p class="from"><fd-icon name="file" size="14"></fd-icon><span>${said.files.map(({ name }) => name).join(', ')}</span><button type="button" class="fd-tool" aria-label="Take something else" @click=${() => ((said.files = null), readIt(), sheet.draw())}><fd-icon name="x" size="14"></fd-icon></button></p>`
      : html`<fd-field label="Paste them, or let files go here" help="CSS variables, an @theme or a config of Tailwind, design tokens as JSON, variables of Sass or Less, or a DESIGN.md."><textarea class="code" rows=${said.read ? 4 : 9} spellcheck="false" .value=${live(said.text)} @input=${(event) => ((said.text = event.target.value), readIt(), sheet.draw())}></textarea></fd-field>`}
      ${said.error ? html`<p class="fd-caption" role="alert" data-lamp="red">${said.error}</p>` : nothing}
      ${said.read ? preview(tokens, said, () => sheet.draw()) : nothing}
      ${system && said.read ? html`<fd-field label="New ones go"><select @change=${(event) => (said.into = event.target.value)}><option value="">On this board</option><option value=${system}>Into the design system, for every board</option></select></fd-field>` : nothing}`,
    foot: () => {
      const n = chosen().length
      return html`<button type="submit" class="fd-key" data-variant="primary" value="take" ?disabled=${!n}>${n ? `Take ${count(n, 'token')}` : 'Take them'}</button><button type="button" class="fd-key" @click=${() => askFiles(FILES, add)}>Choose files</button>`
    },
    async done() {
      const rows = chosen()
      if (!rows.length) return true
      await studio.act(`Bring in ${count(rows.length, 'token')}`, (draft) => takeIn(draft, rows, said.into || null))
      return false
    },
  })
  if (!sheet) return
  sheet.dialog.addEventListener('dragover', (event) => event.preventDefault())
  sheet.dialog.addEventListener('drop', (event) => {
    event.preventDefault()
    const list = [...event.dataTransfer.files]
    if (list.length) add(list)
  })
  sheet.dialog.querySelector('textarea')?.focus()
}

// preview lists what would come of it, each to be left out.
function preview(tokens, said, draw) {
  const { read, rows, off } = said
  const same = rows.filter(({ state }) => state === 'same').length
  const both = { list: [...read.tokens.filter(({ value }) => value !== null).map((token) => ({ ...token, says: null })), ...tokens.list.filter(({ name }) => !read.tokens.some((token) => token.name === name))] }
  const turn = (names, on) => {
    for (const name of names) if (on) off.delete(name)
      else off.add(name)
    draw()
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
    <p class="fd-caption">${FORMS[read.form]}.${same ? ` ${count(same, 'token')} ${same === 1 ? 'says' : 'say'} what the board says already.` : ''}</p>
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
