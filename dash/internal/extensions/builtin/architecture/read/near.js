// near.js: what files of one folder use of each other in languages that need no import for it: the files of a Go
// package, the classes of a Java package, the types of a Swift module. It takes the words of all of them at once, so
// it is read when somebody opens the folder, not with the scan.
import { bare, linesOf } from './bare.js'
import { languageOf, LANGUAGES } from './languages.js'

// What each defines for the others beside it: the pattern's first group is the name, or a block of lines that each
// begin with one.
const DEFINES = {
  go: [/^func\s+(\w+)/gm, /^(?:type|var|const)\s+(\w+)/gm, /^(?:type|var|const)\s*\(\n([\s\S]*?)^\)/gm],
  jvm: [/^[ \t]*(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|protected|private|open|data|sealed|abstract|final|static|internal|case|inner|value|annotation|enum)\s+)*(?:class|interface|enum|record|object|trait|@interface)\s+(\w+)/gm, /^(?:(?:public|internal|private|inline|suspend|override|infix|operator)\s+)*fun\s+(?:<[^>]*>\s*)?(?:[\w<>?,.]+\.)?(\w+)\s*\(/gm],
  cs: [/^[ \t]*(?:\[[^\]]*\]\s*)*(?:(?:public|internal|private|protected|static|sealed|abstract|partial|readonly|file)\s+)*(?:class|interface|enum|record(?:\s+struct)?|struct)\s+(\w+)/gm],
  swift: [/^[ \t]*(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|open|internal|private|fileprivate|final|indirect)\s+)*(?:class|struct|enum|protocol|actor|typealias)\s+(\w+)/gm, /^(?:(?:public|internal|private|fileprivate)\s+)?func\s+(\w+)/gm],
}
const FAMILY = { go: 'go', java: 'jvm', kt: 'jvm', scala: 'jvm', groovy: 'jvm', cs: 'cs', swift: 'swift' }

export const isNear = (path) => languageOf(path) in FAMILY

// nearLinks reads some files that stand side by side: [{from, to, at: [[line, 'near', names]]}]
//   files: [{path, text}]
export function nearLinks(files) {
  const known = files
    .filter(({ path }) => isNear(path))
    .map(({ path, text }) => {
      const language = languageOf(path)
      return { path, family: FAMILY[language], text: bare(text, LANGUAGES[language].comments).replace(/"(?:[^"\\\n]|\\.)*"/g, (word) => ' '.repeat(word.length)), lines: linesOf(text) }
    })
  const defined = new Map() // family + name to the path that defines it; null when two do
  for (const file of known) {
    for (const pattern of DEFINES[file.family]) {
      for (const [, said] of file.text.matchAll(pattern)) {
        for (const name of said.includes('\n') ? [...said.matchAll(/^\t(\w+)/gm)].map((one) => one[1]) : [said]) {
          if (name === 'init' || name === 'main' || name.length < 3) continue
          const key = `${file.family} ${name}`
          defined.set(key, defined.has(key) && defined.get(key) !== file.path ? null : file.path)
        }
      }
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
      if (!path || path === file.path) continue
      seen.add(name)
      to.get(path)?.push([file.lines.at(match.index), 'near', [name]]) ?? to.set(path, [[file.lines.at(match.index), 'near', [name]]])
    }
    for (const [path, at] of to) links.push({ from: file.path, to: path, at: at.slice(0, 40) })
  }
  return links
}
