// tokenwork.js: what a person does with a token beside setting it: make one, call it otherwise, let go of what it says in a mode or
// on this board, delete it. The tokens pane, the sheet of one and the page of a design system do it through here.
import { tokensFile } from '../doc/links.js'
import { keyOf } from '../doc/modes.js'
import { calledMode } from '../doc/switching.js'
import { addTokens, dropOwn, dropToken, isSaidIn, renameToken, setToken, unsetToken, usesOf } from '../doc/tokens.js'
import { modeOf, named } from './values.js'

// What a board without tokens starts with.
const FIRST = [
  ['--surface', '#ffffff', '#16181c'],
  ['--surface-raised', '#f6f6f7', '#1f2228'],
  ['--border', '#e2e2e5', '#33373f'],
  ['--text', '#1b1b1f', '#eceef2'],
  ['--text-quiet', '#5d5d66', '#a3a8b3'],
  ['--accent', '#2f5fd0', '#8fb0ff'],
  ['--accent-text', '#ffffff', '#0d1a38'],
  ['--space-2', '8px'],
  ['--space-4', '16px'],
  ['--space-6', '24px'],
  ['--radius', '8px'],
]

// begin gives a board its first tokens, and links them from its pages.
export function begin(studio) {
  studio.act('Start with a set of tokens', (draft) => {
    const file = tokensFile(draft)
    const text = draft.text(file)
    if (text?.trim()) {
      addTokens(draft, file, FIRST.map(([name, value]) => [name, value]))
      addTokens(draft, file, FIRST.filter((token) => token[2]).map(([name, , dark]) => [name, dark]), 'dark')
      return
    }
    const lines = (at) => FIRST.filter((token) => token[at]).map((token) => `  ${token[0]}: ${token[at]};`).join('\n')
    draft.write(file, `/* The board's design tokens: every frame links this file, so a change here changes every screen. */\n:root {\n${lines(1)}\n}\n\n@media (prefers-color-scheme: dark) {\n  :root {\n${lines(2).replace(/^/gm, '  ')}\n  }\n}\n`)
  })
}

// newToken asks for the name of a new one of a kind (KINDS of values.js), and answers it once it is there.
export async function newToken(studio, kind) {
  const { value } = await studio.bridge.ui.prompt({ title: kind.id === 'type' ? 'New text style' : 'New token', text: 'Name what it is for, not what it looks like.', label: 'Its name', placeholder: kind.name, confirm: 'Add it' })
  if (value === null) return null
  const name = named(value.trim() || kind.name)
  const called = kind.id === 'type' && !/^--(type|text)-/.test(name) ? `--type-${name.slice(2)}` : name
  if (studio.tokens.list.some((token) => token.name === called)) throw new Error(`There is a token ${called} already`)
  const font = kind.id === 'type' && studio.tokens.list.find((token) => token.kind === 'font')
  studio.act(`New token ${called.slice(2)}`, (draft) => setToken(draft, tokensFile(draft), called, font ? `650 28px/1.2 ${font.use}` : kind.value))
  return called
}

// renameIt asks for another name of a token. renamed is told of it before the board has it.
async function renameIt(studio, token, renamed) {
  const { value } = await studio.bridge.ui.prompt({ title: `Rename ${token.name.slice(2)}`, text: `Wherever ${token.system || studio.board.isSystem ? 'a board' : 'the board'} uses it, it gets the new name.`, label: 'Its name', value: token.name, confirm: 'Rename' })
  if (value === null || !value.trim() || value.trim() === token.name) return
  const to = named(value)
  renamed(token.name, to)
  studio.act(`Rename ${token.name.slice(2)} to ${to.slice(2)}`, (draft) => renameToken(draft, studio.tokens.path, token.name, to))
}

// menuOf lists that for a token.
export function menuOf(studio, token, { renamed = () => {} } = {}) {
  const { readOnly, tokens } = studio
  const { name } = token
  const uses = usesOf(studio.board).get(name) ?? 0
  const act = (title, work) => () => studio.attempt(() => studio.act(title, work))
  const mode = modeOf(studio, token)
  const key = keyOf(mode)
  const called = Object.values(mode).map(calledMode).join(', ').toLowerCase()
  return [
    { title: 'Rename', icon: 'pencil', disabled: readOnly, run: () => studio.attempt(() => renameIt(studio, token, renamed)) },
    { title: 'Copy its name', icon: 'copy', run: () => studio.canvas.oncopy(token.use) },
    token.dark !== null && { title: 'Same in the dark', icon: 'contrast', disabled: readOnly, run: act(`${name.slice(2)} the same in the dark`, (draft) => unsetToken(draft, name, 'dark')) },
    key !== 'base' && key !== 'dark' && isSaidIn(token, key) && { title: `As it is without ${called}`, icon: 'undo-2', disabled: readOnly, run: act(`${name.slice(2)} as it is without ${called}`, (draft) => unsetToken(draft, name, key)) },
    token.system && { title: 'Another value on this board', icon: 'pen-tool', disabled: readOnly, run: act(`${name.slice(2)} of this board`, (draft) => setToken(draft, null, name, token.value, 'base', { own: true, exact: true })) },
    token.over && { title: 'As the design system has it', icon: 'undo-2', disabled: readOnly, run: act(`${name.slice(2)} as the design system has it`, (draft) => dropOwn(draft, name)) },
    null,
    !token.over && { title: `Delete${token.system ? ' for every board' : ''}${uses ? `, and write its value in ${uses === 1 ? 'its place' : `${uses} places`}` : ''}`, icon: 'trash', danger: true, disabled: readOnly, run: act(`Delete ${name.slice(2)}`, (draft) => dropToken(draft, tokens.path, name)) },
  ].filter((one) => one !== false)
}
