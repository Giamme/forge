// names.js: what a picture is called: by the first words that say what is on it.
const SMALL = new Set('a an the of on in at by to for and with from is its his her their this that some as into over under near very un una il lo la i gli le di da del della con su per e ed'.split(' '))
const LONG = 40

const plain = (words) => words.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

// fileName is a name for a file: "A red enamel kettle on a wooden table" is red-enamel-kettle-wooden. Words that are in no
// Latin script stay as they are.
export function fileName(words) {
  const all = plain(words.split(/[.,;:!?\n]/)[0]).match(/[\p{L}\p{N}]+/gu) ?? []
  const some = all.filter((word) => !SMALL.has(word))
  let name = ''
  for (const word of (some.length ? some : all).slice(0, 4)) {
    if (name && name.length + word.length + 1 > LONG) break
    name += `${name && '-'}${word}`
  }
  return name.slice(0, LONG) || 'picture'
}

// titleOf is a line that says which picture it is.
export function titleOf(words, long = 60) {
  const line = words.replace(/\s+/g, ' ').trim()
  if (line.length <= long) return line
  const cut = line.slice(0, long)
  return `${cut.slice(0, Math.max(long * 0.6, cut.lastIndexOf(' '))).replace(/[\s,;:.]+$/, '')}…`
}

// free is a path that taken does not have: a number goes before the ending until it is so.
export function free(path, taken) {
  const [, name, ending] = /^(.*?)(\.[^./]*)?$/s.exec(path)
  for (let n = 1; ; n++) {
    const one = n === 1 ? path : `${name}-${n}${ending ?? ''}`
    if (!taken(one)) return one
  }
}

// made is the name of a file that is made of the picture at a path: the same with its own ending, and with its width when
// it is smaller. One that stands in the place of the old one may have its very name.
export function made(path, { kind, width, was, instead = false }, taken) {
  const bare = path.replace(/\.[^./]+$/, '')
  const plain = `${bare}.${kind}`
  if (instead && plain.toLowerCase() === path.toLowerCase()) return path
  const small = `${bare}-${width}.${kind}`
  if (!instead && width < was) return free(small, taken)
  return taken(plain) ? free(small, taken) : plain
}
