// rest.js: the languages of which a pattern or two says it all.
import { address, answers, bodyOf, each, under } from './each.js'

const list = (pattern, more = () => {}) => (text, lines, out) => {
  each(text, lines, pattern, (match, line) => out.use(line, match.slice(1).find((part) => part !== undefined)))
  more(text, lines, out)
}

export function elixir(text, lines, out) {
  each(text, lines, /^\s*defmodule\s+([\w.]+)/gm, ([, name], line) => {
    out.says.push(name)
    out.name(line, name)
  })
  each(text, lines, /^\s*(?:alias|import|use|require)\s+([A-Z][\w.]*?)(?:\.\{([^}]*)\}|(?![\w.]))/gm, ([, name, inside], line) => {
    if (inside) for (const one of inside.split(',')) out.use(line, `${name}.${one.trim()}`)
    else out.use(line, name)
  })
  each(text, lines, /^\s*schema\s+"(\w+)"\s+do/gm, ([, name], line) => out.offer(line, 'table', name))
  if (/\bscope\s+"/.test(text) || /\brouter\.ex$/.test(out.path)) {
    const at = under(text, [...text.matchAll(/^[ \t]*scope\s+"([^"\n]*)"/gm)].map((one) => [lines.at(one.index), one[1]]))
    each(text, lines, /^\s*(get|post|put|patch|delete|live)\s+"([^"\n]*)"\s*,/gm, ([, method, path], line) => (method === 'live' ? out.offer(line, 'page', address(at(line), path)) : out.offer(line, 'route', answers(method, at(line), path))))
    each(text, lines, /^\s*resources\s+"([^"\n]*)"/gm, ([, path], line) => out.offer(line, 'route', answers('any', at(line), path)))
  }
}

// Words of C itself, and what every program calls.
const CALLS = new Set('if for while switch return sizeof defined assert printf fprintf snprintf sprintf memcpy memset memmove memcmp strlen strcmp strncmp strcpy strncpy strcat strdup strchr strstr malloc calloc realloc free exit abort open close read write'.split(' '))
const languageOfC = (path) => /\.c$/i.test(path)
// <math.h> is that of the system, also where a library that came along has one of that name.
const SYSTEM = 'assert complex ctype errno fenv float inttypes iso646 limits locale math setjmp signal stdalign stdarg stdatomic stdbool stddef stdint stdio stdlib stdnoreturn string strings tgmath threads time uchar wchar wctype unistd fcntl pthread sched dirent dlfcn poll regex termios netdb syslog getopt memory malloc alloca endian'
const INCLUDES = new RegExp(String.raw`^[ \t]*#[ \t]*(?:include|import)[ \t]*(?:"([^"\n]+)"|<(?!(?:${SYSTEM.replaceAll(' ', '|')})\.h>|(?:sys|net|netinet|arpa|linux|mach)/)([^>\n]+)>)`, 'gm')
export const c = list(INCLUDES, (text, lines, out) => {
  // What it defines for the files it is linked with, and what it calls: the header it includes only says that there is
  // such a function, not where.
  for (const match of text.matchAll(/^(?!(?:static|typedef|return|else|if|for|while|switch|do|case|goto|extern|using|namespace|class|struct|enum|union)\b)[A-Za-z_][^\n;={}()]{0,200}?\b(\w+)[ \t]*\((?!\s*\*)/gm)) {
    if (bodyOf(text, match.index + match[0].length - 1) > 0) out.name(lines.at(match.index), match[1])
  }
  if (languageOfC(out.path)) each(text.replace(/"(?:\\.|[^"\\\n])*"/g, (said) => ' '.repeat(said.length)), lines, /(?<![\w.>#]|\bdefined\s?)([a-z_]\w{2,})[ \t]*\(/gi, ([, name], line) => CALLS.has(name) || out.word(line, name))
})

// The files of a Swift module know each other's types with no import, as those of C# do.
export const swift = list(/^[ \t]*(?:@\w+\s+)*import\s+(?:(?:class|struct|enum|protocol|func|var|let|typealias)\s+)?(\w+)/gm, (text, lines, out) => {
  each(text, lines, /^(?:@\w+(?:\([^)\n]*\))?\s+)*(?:(?:public|open|internal|package|final|indirect|nonisolated)\s+)*(?:class|struct|enum|protocol|actor|typealias|func)\s+(\w+)/gm, ([, name], line) => out.name(line, name))
  const code = text.replace(/"(?:\\.|[^"\\\n])*"/g, (said) => ' '.repeat(said.length))
  each(code, lines, /(?<![.\w@])([A-Z]\w+)\b/g, ([, name], line) => out.word(line, name))
})
export const dart = list(/^[ \t]*(?:import|export|part)\s+['"]([^'"\n]+)/gm, (text, lines, out) => {
  each(text, lines, /^(?:(?:abstract|sealed|base|final|interface|mixin)\s+)*(?:class|enum|mixin|extension|typedef)\s+(\w+)/gm, ([, name], line) => !name.startsWith('_') && out.name(line, name))
  each(text, lines, /\bGoRoute\(\s*(?:name\s*:\s*[^,\n]+,\s*)?path\s*:\s*['"]([^'"\n]+)/g, ([, path], line) => out.offer(line, 'page', address(path)))
  each(text, lines, /^class\s+(\w+)\s+extends\s+Table\b/gm, ([, name], line) => out.offer(line, 'table', name))
})
export const lua = list(/\brequire\s*\(?\s*['"]([^'"\n]+)/g)
export const zig = list(/@import\(\s*"([^"\n]+)"/g)
export const haskell = list(/^import\s+(?:qualified\s+)?([A-Z][\w.]*)/gm, (text, lines, out) => each(text, lines, /^module\s+([\w.]+)/gm, ([, name]) => out.says.push(name)))
export const perl = list(/^\s*(?:use|require)\s+([A-Z][\w:]*)/gm, (text, lines, out) => each(text, lines, /^\s*package\s+([\w:]+)/gm, ([, name]) => out.says.push(name)))
export const css = list(/@(?:import|use|forward)\s+(?:url\(\s*)?['"]?([^'")\s;]+)/g)
export const proto = list(/^\s*import\s+(?:public\s+|weak\s+)?"([^"\n]+)"/gm, (text, lines, out) => {
  let service = ''
  each(text, lines, /\bservice\s+(\w+)|\brpc\s+(\w+)/g, ([, name, method], line) => {
    if (name) service = name
    else out.offer(line, 'rpc', `${service}.${method}`)
  })
})
export const terraform = list(/^\s*source\s*=\s*"(\.[^"\n]*)"/gm)
export const graphql = list(/^#\s*import\s+(?:.*?from\s+)?["']([^"'\n]+)/gm)

export function shell(text, lines, out) {
  each(text, lines, /(?:^|[;&|({\s])(?:source|\.)[ \t]+(?:"([^"\n]+)"|'([^'\n]+)'|([^\s"';&|)]+))/gm, (match, line) => {
    const spec = match[1] ?? match[2] ?? match[3]
    if (/[\w)}]\.?\w*$/.test(spec)) out.use(line, spec)
  })
  each(text, lines, /((?:[\w.${}@-]+\/)*[\w-]+\.(?:sh|bash|py|mjs|cjs|js|rb|pl|ps1))(?![\w.-])/g, ([, spec], line) => out.use(line, spec, 'name'))
}

export function sql(text, lines, out) {
  each(text, lines, /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?["'`[]?([\w.]+)/gi, ([, name], line) => out.offer(line, 'table', name.replace(/^(public|dbo)\./i, '')))
}
export function prisma(text, lines, out) {
  each(text, lines, /^\s*model\s+(\w+)\s*\{/gm, ([, name], line) => out.offer(line, 'table', name))
}
