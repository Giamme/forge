// switches.js: the modes of the board's tokens in the page: the choice of one for each group, which the whole canvas then shows and
// the tokens' values are of; the modes that there are, to make, copy, rename and take away; and what a frame shows by itself.
import { html, live, nothing } from '../~kit/html.js'
import { latin } from '../~kit/names.js'
import { SCHEME, setMode } from '../doc/modes.js'
import { calledMode, changedBy, dropMode, GROUPS, newMode, renameMode } from '../doc/switching.js'
import { openSheet } from './sheet.js'

const count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
const worded = (text) => latin(text).trim().toLowerCase().replace(/[^a-z0-9_]+/g, '-').replace(/^-+|-+$/g, '')

// modeRow is the choice of a group's mode for the whole canvas, with what can be done with it.
export function modeRow(studio, { id, names }) {
  const now = studio.modes[id] ?? ''
  const title = calledMode(id)
  return html`<div class="mode-row">
    <span>${title}</span>
    <fd-select label=${title} .options=${[{ value: '', title: 'As it is' }, ...names.map(({ name, changes }) => ({ value: name, title: `${calledMode(name)} (${changes})` }))]} .value=${live(now)} @change=${({ detail }) => studio.setLook(id, detail.value || null)}></fd-select>
    <button type="button" class="fd-tool" aria-label=${`More about ${title}`} @click=${(event) => studio.bridge.menu(event.currentTarget, modeEntries(studio, id, names, now))}><fd-icon name="ellipsis-vertical" size="14"></fd-icon></button>
  </div>`
}

function modeEntries(studio, id, names, now) {
  const { readOnly, tokens } = studio
  const act = (title, work) => () => studio.attempt(() => studio.act(title, work))
  const called = calledMode(now)
  const n = now ? changedBy(tokens, id, now).length : 0
  return [
    { title: `New mode of ${calledMode(id)}`, icon: 'plus', disabled: readOnly, run: () => studio.attempt(() => askMode(studio, id)) },
    ...(now
      ? [
          { title: `Copy ${called}`, icon: 'copy', disabled: readOnly, run: () => studio.attempt(() => askMode(studio, id, now)) },
          { title: `Rename ${called}`, icon: 'pencil', disabled: readOnly, run: () => studio.attempt(() => rename(studio, id, now)) },
          null,
          {
            title: `Delete ${called}${n ? `, and the ${count(n, 'value')} it has` : ''}`, icon: 'trash', danger: true, disabled: readOnly,
            run: () => {
              studio.setLook(id, null)
              act(`Delete ${called}`, (draft) => dropMode(draft, id, now))()
            },
          },
        ]
      : names.length ? [null, { title: 'Choose one to copy, rename or delete it', disabled: true, run: () => {} }] : []),
  ]
}

async function rename(studio, id, name) {
  const { value } = await studio.bridge.ui.prompt({ title: `Rename ${calledMode(name)}`, text: 'The frames that show it, and the pages that name it, go along.', label: 'Its name', value: name, confirm: 'Rename' })
  const to = value === null ? '' : worded(value)
  if (!to || to === name) return
  const isOn = studio.modes[id] === name
  await studio.act(`Rename ${calledMode(name)} to ${calledMode(to)}`, (draft) => renameMode(draft, id, name, to))
  if (isOn) studio.setLook(id, to)
}

// askMode is the form of a new mode: of which group, what it is called, and which one it starts from.
export function askMode(studio, group = null, from = null) {
  const { tokens } = studio
  const said = { group: group ?? '', other: '', name: '', from: from ?? '' }
  const groups = [...tokens.groups.map(({ id }) => ({ id, title: calledMode(id) })), ...GROUPS.filter(({ id }) => !tokens.groups.some((one) => one.id === id))]
  said.group ||= groups[0].id
  const idOf = () => (said.group === '*' ? worded(said.other) : said.group)
  const names = () => tokens.groups.find(({ id }) => id === idOf())?.names ?? []
  const set = (name) => (event) => {
    said[name] = event.target.value
    if (name === 'group') said.from = ''
    sheet.draw()
  }
  const sheet = openSheet(studio, {
    title: from ? `Copy ${calledMode(from)}` : 'New mode',
    body: () => html`<fd-field label="Of what" help="Of each group one mode holds at a time: a theme, and how close things stand, are two groups."><select .value=${live(said.group)} @change=${set('group')}>${groups.map(({ id, title }) => html`<option value=${id} ?selected=${id === said.group}>${title}</option>`)}<option value="*">Something else</option></select></fd-field>
      ${said.group === '*' ? html`<fd-field label="The group’s name"><input required maxlength="40" placeholder="Platform" .value=${live(said.other)} @input=${set('other')} /></fd-field>` : nothing}
      <fd-field label="Its name"><input required maxlength="40" placeholder=${idOf() === 'density' ? 'Compact' : idOf() === 'contrast' ? 'More' : 'Ocean'} .value=${live(said.name)} @input=${set('name')} /></fd-field>
      ${names().length ? html`<fd-field label="It starts"><select @change=${set('from')}><option value="">With nothing changed</option>${names().map(({ name }) => html`<option value=${name} ?selected=${name === said.from}>As ${calledMode(name)}</option>`)}</select></fd-field>` : nothing}`,
    foot: () => html`<button type="submit" class="fd-key" data-variant="primary" ?disabled=${!worded(said.name) || !idOf()}>Make it</button><p class="fd-caption">Then the values that you set are of this mode.</p>`,
    async done() {
      const [id, name] = [idOf(), worded(said.name)]
      await studio.act(`New mode ${calledMode(name)}`, (draft) => newMode(draft, id, name, { from: said.from || null }))
      studio.setLook(id, name)
    },
  })
  sheet?.dialog.querySelector('input').focus()
}

// framePart says which modes a frame shows by itself, whatever the canvas is switched to when it says none.
export function framePart(pane, frames) {
  const { studio } = pane
  const { tokens, readOnly } = studio
  if (!tokens.groups.length && !tokens.dark && !frames.some(({ modes }) => modes)) return nothing
  const groups = [...(tokens.dark || frames.some(({ modes }) => modes?.[SCHEME]) ? [{ id: SCHEME, title: 'Light or dark', names: ['light', 'dark'] }] : []), ...tokens.groups.map(({ id, names }) => ({ id, title: calledMode(id), names: names.map(({ name }) => name) }))]
  const ids = frames.map(({ id }) => id)
  return pane.part(
    'What it shows',
    () => html`<div class="fd-props">${groups.map(({ id, title, names }) => {
      const all = frames.map(({ modes }) => modes?.[id] ?? '')
      const value = all.every((one) => one === all[0]) ? all[0] : null
      // One that the tokens have no more stands in the board still.
      const options = [{ value: '', title: 'As the canvas' }, ...[...new Set([...names, ...(value ? [value] : [])])].map((name) => ({ value: name, title: calledMode(name) }))]
      return html`<label class="mode-row fd-wide"><span>${title}</span><fd-select label=${title} placeholder="Mixed" ?disabled=${readOnly} .options=${options} .value=${live(value)} @change=${({ detail }) => studio.attempt(() => studio.act(detail.value ? `Show ${calledMode(detail.value)}` : `${title} as the canvas`, (draft) => setMode(draft, ids, id, detail.value || null)))}></fd-select></label>`
    })}</div>`,
    // The light and the dark alone are for few frames.
    { shut: tokens.groups.length || frames.some(({ modes }) => modes) ? null : 'modes' },
  )
}
