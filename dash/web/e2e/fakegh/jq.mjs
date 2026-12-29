// jq.mjs: as much of jq as the lines of our extensions use: paths, [ ], { }, |, //, == and !=, and the functions
// below. gh runs jq on what GitHub answers, so the stand-in does too, and a line that is wrong fails here as well.

const FUNCTIONS = {
  length: () => (value) => [value === null ? 0 : value.length],
  map: (f) => (value) => [value.flatMap((one) => f(one))],
  select: (f) => (value) => f(value).flatMap((yes) => (yes ? [value] : [])),
  split: (f) => (value) => f(value).map((by) => value.split(by)),
}
const WORDS = { true: true, false: false, null: null }

export function jq(text, input) {
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|\d+|\/\/|[!=]=|[A-Za-z_]\w*|[.[\](){}|,:?]/g) ?? []
  let at = 0
  const next = (wanted) => (tokens[at] === wanted ? !!++at : false)
  const must = (wanted) => {
    if (!next(wanted)) throw new Error(`jq: ${wanted} is missing at "${tokens.slice(at, at + 4).join(' ')}"`)
  }

  function pipe() {
    const first = either()
    if (!next('|')) return first
    const rest = pipe()
    return (value) => first(value).flatMap(rest)
  }
  function either() {
    let left = equal()
    while (next('//')) {
      const [had, other] = [left, equal()]
      left = (value) => {
        const good = had(value).filter((one) => one !== null && one !== false)
        return good.length ? good : other(value)
      }
    }
    return left
  }
  function equal() {
    const left = path()
    const sign = next('==') ? '==' : next('!=') ? '!=' : null
    if (!sign) return left
    const right = path()
    return (value) => right(value).flatMap((b) => left(value).map((a) => (JSON.stringify(a) === JSON.stringify(b)) === (sign === '==')))
  }
  function path() {
    let own = one()
    for (;;) {
      const before = own
      if (next('.')) {
        const name = tokens[at++]
        own = (value) => before(value).map((had) => field(had, name))
      } else if (next('[')) {
        if (next(']')) own = (value) => before(value).flatMap((had) => [...had])
        else {
          const index = pipe()
          must(']')
          own = (value) => before(value).flatMap((had) => index(value).map((n) => had?.[n] ?? null))
        }
      } else return own
    }
  }
  const field = (had, name) => {
    if (had !== null && typeof had !== 'object') throw new Error(`jq: error: Cannot index ${typeof had} with "${name}"`)
    return had?.[name] ?? null
  }
  function one() {
    const token = tokens[at++]
    if (token === '.') {
      const name = /^[A-Za-z_]/.test(tokens[at] ?? '') ? tokens[at++] : null
      return (value) => [name ? field(value, name) : value]
    }
    if (token === '(') {
      const own = pipe()
      must(')')
      return own
    }
    if (token === '[') {
      if (next(']')) return () => [[]]
      const own = pipe()
      must(']')
      return (value) => [own(value)]
    }
    if (token === '{') return made()
    if (/^"/.test(token)) return () => [JSON.parse(token)]
    if (/^\d/.test(token)) return () => [Number(token)]
    if (token in WORDS) return () => [WORDS[token]]
    if (!(token in FUNCTIONS)) throw new Error(`jq: the stand-in does not know ${token}`)
    if (!next('(')) return FUNCTIONS[token]()
    const own = pipe()
    must(')')
    return FUNCTIONS[token](own)
  }
  function made() {
    const parts = []
    while (!next('}')) {
      const name = tokens[at++]
      parts.push([name, next(':') ? either() : (value) => [field(value, name)]])
      if (tokens[at] !== '}') must(',')
    }
    return (value) => [Object.fromEntries(parts.map(([name, own]) => [name, own(value)[0]]))]
  }

  const own = pipe()
  if (at < tokens.length) throw new Error(`jq: what is "${tokens.slice(at, at + 4).join(' ')}"?`)
  return own(input).map((one_) => (typeof one_ === 'string' ? one_ : JSON.stringify(one_))).join('\n')
}
