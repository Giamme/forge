// beside.js: the files that belong together where components are kept, on a board or in the design system of the project: a page
// for each, what dresses them, and what is said of them. Each is found from the page of one component.
import { fileOf } from './home.js'
import { SHEET } from './links.js'

const folderOf = (file) => file.split('/').slice(0, -2)
const lastOf = (path) => path.split('/').at(-1)

// pageBeside is the page of another component, by its name, in the folder of one.
export const pageBeside = (file, name) => [...file.split('/').slice(0, -1), lastOf(fileOf(name))].join('/')
// sheetFor is the stylesheet that dresses a component, and wordsFor the file with what is said of it.
export const sheetFor = (file) => [...folderOf(file), SHEET].join('/')
export const wordsFor = (file) => [...folderOf(file), 'components.json'].join('/')
// isDressing says that a stylesheet is one that dresses components.
export const isDressing = (path) => !!path && lastOf(path) === SHEET
export const calledIn = (file) => lastOf(file).replace(/\.html$/, '')
