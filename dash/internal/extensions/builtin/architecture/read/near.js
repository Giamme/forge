// near.js: what files of one folder use of each other in languages that need no import for it: the files of a Go
// package, with the methods that stand in another file than their type, the classes of a Java package or of a PHP
// namespace. It takes the words of all of them at once, so it is read when somebody opens the folder, not with the scan.
import { bare, linesOf } from './bare.js'
import { elsewhere } from './lang/go.js'
import { isTest, languageOf, LANGUAGES } from './languages.js'

// What each defines for the others beside it: the pattern's first group is the name, or a block of lines that each
// begin with one.
const DEFINES = {
  go: [/^func\s+(\w+)/gm, /^(?:type|var|const)\s+(\w+)/gm, /^(?:type|var|const)\s*\(\n([\s\S]*?)^\)/gm],
  jvm: [/^[ \t]*(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|protected|private|open|data|sealed|abstract|final|static|internal|case|inner|value|annotation|enum)\s+)*(?:class|interface|enum|record|object|trait|@interface)\s+(\w+)/gm, /^(?:(?:public|internal|private|inline|suspend|override|infix|operator)\s+)*fun\s+(?:<[^>]*>\s*)?(?:[\w<>?,.]+\.)?(\w+)\s*\(/gm],
  php: [/^\s*(?:(?:abstract|final|readonly)\s+)*(?:class|interface|trait|enum)\s+(\w+)/gm],
}
const FAMILY = { go: 'go', java: 'jvm', kt: 'jvm', scala: 'jvm', groovy: 'jvm', php: 'php' }
const METHOD = /^func\s+\(\s*(?:\w+\s+)?\*?(\w+)(?:\[[^\]\n]*\])?\s*\)\s*(\w+)/gm

export const isNear = (path) => languageOf(path) in FAMILY

// nearBy reads some files that stand side by side, [{path, text}]: { links }, [{from, to, at: [[line, 'near', names]]}].
export function nearBy(files) {
  const known = files
    .filter(({ path }) => isNear(path))
    .map(({ path, text }) => {
      const language = languageOf(path)
      const blank = (said) => said.replace(/[^\n]/g, ' ')
      return { path, family: FAMILY[language], test: isTest(path), text: bare(text, LANGUAGES[language].comments).replace(language === 'go' ? /"(?:[^"\\\n]|\\.)*"|`[^`]*`/g : /"(?:[^"\\\n]|\\.)*"/g, blank), lines: linesOf(text) }
    })
  // family + name to the path that defines it; null when two do. Go has a name twice only for two systems.
  const defined = new Map()
  for (const file of known) {
    for (const pattern of DEFINES[file.family]) {
      for (const [, said] of file.text.matchAll(pattern)) {
        for (const name of said.includes('\n') ? [...said.matchAll(/^\t(\w+)/gm)].map((one) => one[1]) : [said]) {
          if (name === 'init' || name === 'main' || name.length < 3) continue
          const key = `${file.family} ${name}`
          const had = defined.get(key)
          if (had === undefined || (file.family === 'go' && elsewhere(had))) defined.set(key, file.path)
          else if (file.family !== 'go' && had !== file.path) defined.set(key, null)
        }
      }
    }
  }
  const goes = known.filter(({ family }) => family === 'go')
  const mates = {} // the methods that stand in another file than their type: {type: {method: path}}
  for (const { path, text } of goes) {
    for (const [, type, name] of text.matchAll(METHOD)) {
      const at = defined.get(`go ${type}`)
      if (at && at !== path) ((mates[type] ??= {})[name] ??= path)
    }
  }
  const links = []
  for (const file of known) {
    const to = new Map()
    const seen = new Set()
    // A word after a dot belongs to something else, except where that is the package's own.
    for (const match of file.text.matchAll(/(?<![.\w$])[A-Za-z_]\w{2,}/g)) {
      const [name] = match
      if (seen.has(name)) continue
      const path = defined.get(`${file.family} ${name}`)
      if (!path || path === file.path || (isTest(path) && !file.test)) continue
      seen.add(name)
      to.get(path)?.push([file.lines.at(match.index), 'near', [name]]) ?? to.set(path, [[file.lines.at(match.index), 'near', [name]]])
    }
    if (file.family === 'go') {
      for (const { path, name, index } of asked(file, mates, goes)) {
        if (path === file.path || seen.has(`.${name} ${path}`)) continue
        seen.add(`.${name} ${path}`)
        to.get(path)?.push([file.lines.at(index), 'near', [name]]) ?? to.set(path, [[file.lines.at(index), 'near', [name]]])
      }
    }
    for (const [path, at] of to) links.push({ from: file.path, to: path, at: at.sort((a, b) => a[0] - b[0]).slice(0, 40) })
  }
  return { links }
}

// asked are the methods a Go file asks for that stand apart from their type, s.newChat: by what s is said to be in the
// function, or in the file. [{ path, name, index }]
function* asked({ text }, mates, all) {
  if (!Object.keys(mates).length) return
  const gives = (all.gives ??= new Map(all.flatMap((one) => [...one.text.matchAll(/^func\s+(\w+)\((?:[^()]|\([^()]*\))*\)\s*\(?\s*\*?(\w+)/gm)].map(([, name, type]) => [name, type]))))
  const saidIn = (part) => {
    const out = new Map()
    const put = (name, type) => type in mates && (out.get(name)?.add(type) ?? out.set(name, new Set([type])))
    for (const [, name, type] of part.matchAll(/\b([A-Za-z_]\w*)[ \t]+\*?([A-Za-z_]\w*)\b/g)) put(name, type)
    for (const [, name, type] of part.matchAll(/\b(\w+)\s*:?=\s*&?([A-Za-z_]\w*)\{/g)) put(name, type)
    for (const [, name, by] of part.matchAll(/\b(\w+)(?:\s*,\s*\w+)*\s*:?=\s*([A-Za-z_]\w*)\(/g)) put(name, gives.get(by) ?? '')
    return out
  }
  const whole = saidIn(text)
  if (!whole.size) return
  const heads = [...text.matchAll(/^func\b/gm)].map(({ index }) => index)
  for (const [i, from] of [0, ...heads].entries()) {
    const part = text.slice(from, heads[i] ?? text.length)
    const own = saidIn(part)
    for (const { index, 1: of, 2: name } of part.matchAll(/\b([A-Za-z_]\w*)(?=\.([A-Za-z_]\w*))/g)) {
      const paths = new Set([...(own.get(of) ?? whole.get(of) ?? [])].map((type) => Object.hasOwn(mates[type], name) && mates[type][name]).filter(Boolean))
      if (paths.size === 1) yield { path: [...paths][0], name, index: from + index }
    }
  }
}
