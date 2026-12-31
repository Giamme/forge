// firsts.js: what a design system still lacks that others would miss first: something in it at all, a word on what its components and
// its colours are for, values for the dark, a way to set text. It asks the files and says what there is to do, the first first.
import { componentsOf } from './home.js'
import { contractOf } from './contract.js'
import { textStyles } from './lettering.js'
import { tokensOf } from './tokens.js'

const count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`

// firstsOf lists that: [{id, title, text, names, done, all}]. names are those that lack something, done how many of all do not.
export function firstsOf(board) {
  const { list, dark } = tokensOf(board)
  const colours = list.filter(({ kind, outdated }) => kind === 'color' && !outdated)
  const parts = componentsOf(board).map(({ name }) => name)
  const mute = parts.filter((name) => !contractOf(board, name).about)
  const plain = colours.filter(({ about }) => !about).map(({ name }) => name)
  const says = (names, all, one, more) => ({ names, done: all - names.length, all, title: `${all - names.length} of ${count(all, one, more)} ${all === 1 ? 'says' : 'say'} what ${all === 1 ? 'it is' : 'they are'} for` })
  return [
    !list.length && { id: 'tokens', title: 'No tokens yet', text: 'Colours, sizes and spacing with a name: say each once, and every frame that uses it follows.' },
    !parts.length && { id: 'components', title: 'No component yet', text: 'What stands on more than one screen is worth one: a button, a field, the header of a page.' },
    mute.length && { id: 'about', ...says(mute, parts.length, 'component'), text: 'A line tells others, and your AI, which one to take.' },
    plain.length && { id: 'colours', ...says(plain, colours.length, 'colour'), text: 'A line tells what each is for, and what not.' },
    list.length && !textStyles({ list }).length && { id: 'type', title: 'No text style yet', text: 'A size, a weight, lines and a typeface under one name: a title is set alike on every screen.' },
    colours.length > 1 && !dark && { id: 'dark', title: 'Nothing is said for the dark', text: 'Set a colour while the dark shows, and it is the value for that.' },
  ].filter(Boolean)
}
