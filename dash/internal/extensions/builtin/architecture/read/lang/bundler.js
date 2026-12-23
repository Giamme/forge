// bundler.js: the short ways to folders that the settings of a bundler or of a framework give: resolve.alias of Vite,
// webpack and SvelteKit, module-resolver of Babel. Such a file is a program that is not run here, only looked at: what it
// works out from anything but words that stand in it stays unknown.
import { bare } from '../bare.js'
import { closing, pieces } from './each.js'

const LONG = 40_000 // letters of one list of short ways
// alias: { ... }, alias = [ ... ], const aliases = { ... }
const LISTS = /\b\w*[aA]lias(?:es)?["']?\s*(?::(?!:)[^={[(\n]*=|:(?!:)|=(?![=>]))\s*(?:[\w$.]+\(\s*)?(?=[{[])/g
// config.resolve.alias.set('@', resolve('src')).set(...) and alias['@'] = ...
const SETS = /\balias\s*(?=\.\s*set\s*\()/g
const PUTS = /\balias\s*(?:\.\s*([\w$]+)|\[\s*(['"`])([^'"`\n]+)\2\s*\])\s*=(?![=>])\s*/g
const FOLDERS = /\bmodules\s*:\s*(?=\[)/g
// These stand for the folder of the file, or say nothing of a path.
const HERE = /^(?:__dirname|__filename|process|cwd|import|meta|url|dirname|new|URL|path|resolve|join|fileURLToPath|pathname|await|as|const)$/

// what a pattern finds, where it is only a word in another writing: /^@\/(.*)$/ is @/.
function wordOf(pattern) {
  const word = pattern.replace(/^\^/, '').replace(/(?:\(?\.[*+]\??\)?)?\$?$/, '').replaceAll('\\/', '/').replace(/\\([.$-])/g, '$1')
  return /[\\()[\]{}*+?|^]/.test(word) ? null : word
}

// bundler answers { kind, ways: [[name, path]], folders: [path] }, each path as it is seen from the file, or null.
export function bundler(text) {
  const code = bare(text, 'slashes')
  // pathOf is the path an expression makes, path.resolve(root, '../ui', 'src'); null where a name in it is not known.
  const pathOf = (said, deep = 0) => {
    const steps = []
    for (const [, quote, words, name] of said.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1|([A-Za-z_$][\w$]*)(?![\w$]|\s*\()/g)) {
      if (quote) {
        const filled = quote === '`' ? words.replace(/\$\{([^{}]*)\}/g, (_, inner) => pathOf(inner, deep + 1) ?? '\n') : words
        if (filled.includes('\n')) return null
        steps.push(filled)
      } else if (!HERE.test(name)) {
        const [, value] = (deep < 3 && new RegExp(String.raw`\b(?:const|let|var)\s+${name.replaceAll('$', String.raw`\$`)}\s*(?::[^=\n]+)?=\s*([^;\n]+(?:\([^()]*\))?)`).exec(code)) || []
        const path = value === undefined ? null : pathOf(value, deep + 1)
        if (path === null) return null
        steps.push(path)
      }
    }
    return steps.filter(Boolean).join('/').replace(/\/?\$1$/, '/').replace(/\/{2,}/g, '/')
  }

  const ways = []
  const add = (name, said) => {
    const path = name && said ? pathOf(said) : null
    if (path) ways.push([name, path])
  }
  // split takes a piece of a list apart: its name and what follows.
  const NAME = /^\s*(?:(['"`])([^'"`\n]+)\1|([\w$]+))\s*:\s*/
  const list = (from) => {
    const to = closing(code, from, LONG)
    for (const [a, b] of to < 0 ? [] : (pieces(code, from + 1, to) ?? [])) {
      const one = code.slice(a, b)
      const [head, , quoted, plain] = NAME.exec(one) ?? []
      if (head && code[from] === '{') add(quoted ?? plain, one.slice(head.length))
      else if (code[from] === '[') {
        const [, , words, pattern] = /\bfind\s*:\s*(?:(['"`])([^'"`\n]+)\1|\/((?:\\.|[^/\\\n])+)\/)/.exec(one) ?? []
        const [, path] = /\breplacement\s*:\s*([\s\S]*?)(?:,\s*(?:find|customResolver)\b[\s\S]*)?\}?\s*$/.exec(one) ?? []
        add(words ?? (pattern && wordOf(pattern)), path)
      }
    }
  }
  for (const { index, 0: head } of code.matchAll(LISTS)) list(index + head.length)
  for (const { index, 0: head } of code.matchAll(SETS)) {
    for (let at = index + head.length, open; (open = /^\s*\.\s*(?:set|delete)\s*\(/.exec(code.slice(at, at + 200))); ) {
      const to = closing(code, at + open[0].length - 1)
      if (to < 0) break
      const [, , name, path] = /^\s*(['"`])([^'"`\n]+)\1\s*,([\s\S]*)$/.exec(code.slice(at + open[0].length, to)) ?? []
      add(name, path)
      at = to + 1
    }
  }
  for (const { index, 0: head, 1: plain, 3: quoted } of code.matchAll(PUTS)) add(quoted ?? plain, /^[^;\n]*/.exec(code.slice(index + head.length))[0])

  const folders = []
  for (const { index, 0: head } of code.matchAll(FOLDERS)) {
    const from = index + head.length
    const to = closing(code, from, LONG)
    for (const [a, b] of to < 0 ? [] : (pieces(code, from + 1, to) ?? [])) {
      const path = pathOf(code.slice(a, b))
      if (path && !/node_modules/.test(path)) folders.push(path)
    }
  }
  return ways.length || folders.length ? { kind: 'bundler', ...(ways.length && { ways }), ...(folders.length && { folders }) } : null
}
