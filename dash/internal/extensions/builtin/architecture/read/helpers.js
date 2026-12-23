// helpers.js: the files that help tests and do not say so by their names: a made-up shop beside a hundred *.test.js, a
// stand-in for the app that they talk to. On the map they would look like a part of the project, and what they send or
// ask for like something the project does.
import { isTest, languageOf } from './languages.js'
import { dirOf } from './resolve.js'

// A folder is one of tests when nearly all in it are. Code and its tests side by side are half and half at most.
const NEARLY = 0.75
const FEW = 4

// helpersOf answers them, a Set of paths: of the folders of tests what only tests use, or others of these. files are all
// that were read, links: [{from, to}].
export function helpersOf(files, links) {
  const folders = new Map()
  for (const path of files) {
    if (!languageOf(path)) continue
    const one = folders.get(dirOf(path)) ?? folders.set(dirOf(path), { tests: 0, others: [] }).get(dirOf(path))
    if (isTest(path)) one.tests++
    else one.others.push(path)
  }
  const maybe = new Set([...folders.values()].flatMap(({ tests, others }) => (tests >= FEW && tests >= NEARLY * (tests + others.length) ? others : [])))
  if (!maybe.size) return maybe
  const users = Map.groupBy(links.filter(({ to }) => maybe.has(to)), ({ to }) => to)
  // One that something else uses is none, and neither is then what it uses itself.
  const none = (path) => !users.has(path) || users.get(path).some(({ from }) => !isTest(from) && !maybe.has(from))
  for (let gone = [null]; gone.length; gone.forEach((path) => maybe.delete(path))) gone = [...maybe].filter(none)
  return maybe
}
