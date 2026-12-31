// system.js: what a person does with the project's design system: begin one, have the open board use it or be what it is
// made of, and move components there and back (doc/system.js). The page of all boards, the board's menu and pane, and a
// component's menu do it through here.
import { html, live } from '../~kit/html.js'
import { at, SYSTEM } from '../doc/board.js'
import { sheets } from '../doc/begin.js'
import { makeSystem, NAME, needsOf, newSystem, share, toBoard, toSystem, useSystem } from '../doc/system.js'
import { bytesIn } from './files.js'
import { ownLook } from './look.js'
import { openSheet } from './sheet.js'

const many = (n, one, more) => `${n === 1 ? 'one' : n} ${n === 1 ? one : more}`

// hasSystem says that the project has one. canUse and canMake say what the open board can do about it.
export const hasSystem = ({ boards }) => !!boards?.some((one) => one.system && !one.broken)
export const canUse = (studio) => !!studio.board && !studio.board.isSystem && !studio.board.system && hasSystem(studio)
export const canMake = (studio) => !!studio.board && !studio.board.isSystem && !studio.board.system && !studio.boards?.some((one) => one.system)

// begin makes a design system with the look that the project has, or with the tokens of every new board, and calls then with its name
// among the boards.
export function begin(studio, then) {
  if (studio.readOnly) throw new Error('The app runs read-only: nothing can be changed')
  const said = { title: NAME }
  const look = ownLook(studio, () => sheet?.draw())
  const sheet = openSheet(studio, {
    title: 'Start a design system',
    body: () => html`<p class="fd-caption">Colours, type and components that every board of the project uses. It is a folder like a board’s, ${SYSTEM}, and git keeps it with your code.</p>
      <fd-field label="Its name"><input required maxlength="80" .value=${live(said.title)} @input=${(event) => (said.title = event.target.value)} /></fd-field>
      ${look.row()}`,
    foot: () => html`<button type="submit" class="fd-key" data-variant="primary">Start it</button>`,
    async done() {
      const title = said.title.trim()
      if (!title) return true
      const name = await newSystem(studio.own, { title, sheets: await sheets() })
      await look.take(name)
      await then(name)
      return false
    },
  })
  sheet?.dialog.querySelector('input').select()
}

// step makes one step of a change that the design system is a part of: work gets a draft, and what it answers is told by says.
// files are those of the board that go there first.
async function step(studio, title, files, work, says) {
  const { board } = studio
  await board.meetSystem(async () => {
    const added = await share(board, files(board), bytesIn(board))
    let got
    try {
      const done = studio.act(title, (draft) => (got = work(draft, added)))
      await done?.saved.catch(() => {}) // the page has said so
    } catch (error) {
      for (const path of added) await studio.own.files.remove(at(board.name, path)).catch(() => {}) // it stays among the pictures
      throw error
    }
    const { title: head, text } = says(got)
    studio.bridge.ui.toast({ title: head, description: text, lamp: 'green' }).catch(() => {})
  })
  await studio.list()
}
const none = () => []

// use has the open board use the design system.
export const use = (studio) =>
  step(studio, 'Use the design system', none, useSystem, ({ dropped, kept }) => ({
    title: 'This board uses the design system now',
    text: [dropped.length ? `${many(dropped.length, 'token', 'tokens')} said the same here and ${dropped.length === 1 ? 'comes' : 'come'} from there now.` : '', kept.length ? `${many(kept.length, 'token says', 'tokens say')} something else here and ${kept.length === 1 ? 'stays' : 'stay'} this board’s own.` : ''].filter(Boolean).join(' ') || 'Its components are among the assets.',
  }))

// make has the design system begin as how the open board looks.
export async function make(studio) {
  const { board } = studio
  const { value: title } = await studio.bridge.ui.prompt({
    title: 'Make this board’s look the design system',
    text: `Its tokens and components go to ${SYSTEM}, with the pictures and typefaces they name, for every board to use. This board looks as it did.`,
    label: 'What the design system is called',
    value: NAME,
    confirm: 'Make it',
  })
  if (!title?.trim() || board !== studio.board) return undefined
  const { own, components } = await sheets()
  return step(studio, 'Make its look the design system', needsOf, (draft, added) => makeSystem(draft, { title: title.trim().slice(0, 80), added, sheets: { own, components } }), (names) => ({
    title: `${title.trim()} is there`,
    text: `The tokens of this board${names.length ? ` and ${many(names.length, 'component', 'components')}` : ''} are for every board now. Another board takes them with Use the design system.`,
  }))
}

// give moves a component of the open board to the design system, and keep makes one of the design system the board's own.
export const give = (studio, name) =>
  step(studio, `Move ${name} to the design system`, (board) => needsOf(board, name), (draft, added) => toSystem(draft, name, { added }), ({ names, others }) => ({
    title: `${names.length > 1 ? `${names.join(' and ')} are` : `${name} is`} in the design system now`,
    text: others.length ? `${others.slice(0, 6).join(', ')} ${others.length === 1 ? 'is' : 'are'} said otherwise there than on this board: it looks a little different on others.` : 'Every board that uses it can have copies.',
  }))
export const keep = (studio, name) =>
  studio.act(`Make ${name} this board’s own`, (draft) => toBoard(draft, name))
