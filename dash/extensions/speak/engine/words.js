// words.js: from what is written to what is to be said. The signs of Markdown go, and the words that a project says its own
// way, its names and short forms, become what stands for them: {"kubectl": "cube control"} has every kubectl said so, in
// any case; one with a capital in it only where it is written the same.

// plain takes the signs of Markdown out of a text: **so**, `code`, [a link](to somewhere), a picture's name.
export const plain = (text) =>
  text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/<((?:https?:\/\/|mailto:)[^>]+)>/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/(^|[^\p{L}\p{N}*])\*(?=\S)([^*\n]*\S)\*(?!\*)/gu, '$1$2')
    .replace(/(^|[^\p{L}\p{N}_])_(?=\S)([^_\n]*\S)_(?![\p{L}\p{N}_])/gu, '$1$2')
    .replace(/~~(?=\S)([^~]*\S)~~/g, '$1')
    .replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, '$2')
    .replace(/&(amp|lt|gt|quot|nbsp);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' })[name])

// isAddress tells of a written word that it is one, or a path: that is spelled out, and no name to be learned. "CI/CD" is a
// word like others.
export const isAddress = (word) => /:\/\/|\w@\w|^(?:~|\.{1,2})?\/|\.[\w-]+\/|\/.*[./]/.test(word)

// USUAL are words that developers write and the voices would get wrong by themselves. What a project says goes before them.
export const USUAL = {
  AIs: 'A I’s',
  async: 'a sink',
  btn: 'button',
  'C#': 'C sharp',
  chmod: 'change mod',
  cmd: 'command',
  codex: 'code ex',
  ctx: 'context',
  cwd: 'C W D',
  esbuild: 'E S build',
  'F#': 'F sharp',
  gitignore: 'git ignore',
  idx: 'index',
  jsx: 'J S X',
  localhost: 'local host',
  mjs: 'M J S',
  monorepo: 'mono repo',
  msg: 'message',
  nginx: 'engine X',
  pkg: 'package',
  pytest: 'pie test',
  req: 'request',
  rustc: 'rust C',
  shadcn: 'shad C N',
  src: 'source',
  ssh: 'S S H',
  stderr: 'standard error',
  stdin: 'standard in',
  stdout: 'standard out',
  str: 'string',
  tailwind: 'tail wind',
  tmp: 'temp',
  tsconfig: 'T S config',
  tsx: 'T S X',
  ubuntu: 'oo boon too',
  ux: 'U X',
  vitest: 'vee test',
  webpack: 'web pack',
  zsh: 'zee shell',
}

const safe = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const inside = '\\p{L}\\p{N}_'
const pattern = (words) => new RegExp(`(?<![${inside}])(?:${words.toSorted((a, b) => b.length - a.length).map(safe).join('|')})(?![${inside}])`, 'giu')

const cased = (word) => word !== word.toLowerCase()

// sayAs answers a function that puts what is said in the place of what is written.
export function sayAs(words) {
  const all = Object.keys(words)
  if (!all.length) return plain
  const known = new Map(Object.entries(words))
  const low = new Map(all.filter((word) => !cased(word)).map((word) => [word, words[word]]))
  const find = pattern(all)
  return (text) => plain(text).replace(find, (word) => known.get(word) ?? low.get(word.toLowerCase()) ?? word)
}

// wordsIn has those of the words that a text uses: the others have nothing to do with how it sounds.
export function wordsIn(words, text) {
  const all = Object.keys(words)
  if (!all.length) return {}
  const there = new Set(text.match(pattern(all)) ?? [])
  const lower = new Set([...there].map((word) => word.toLowerCase()))
  return Object.fromEntries(all.filter((word) => there.has(word) || (!cased(word) && lower.has(word))).sort().map((word) => [word, words[word]]))
}
