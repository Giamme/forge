// graphql.mjs: enough of GraphQL to answer the questions an extension asks: fields with arguments, names of
// their own, fragments, and `... on Type`. The answer holds what was asked for and nothing else, so a page that
// reads a field its question lacks fails here as it would on GitHub.

const TOKEN = /\s+|,|#[^\n]*|(\.\.\.|[{}()[\]:!$=@|&])|("(?:[^"\\]|\\.)*")|(-?\d+(?:\.\d+)?)|([A-Za-z_]\w*)/y

function tokensOf(text) {
  const tokens = []
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < text.length) {
    const from = TOKEN.lastIndex
    const m = TOKEN.exec(text)
    if (!m) throw new Error(`the question cannot be read at: ${text.slice(from, from + 40)}`)
    if (m[1] || m[2] || m[3] || m[4]) tokens.push(m[1] ?? m[2] ?? m[3] ?? m[4])
  }
  return tokens
}

// parse answers {kind, fields, fragments}: the one operation of a text and the fragments it uses.
export function parse(text) {
  const tokens = tokensOf(text)
  let at = 0
  const take = (wanted) => {
    if (wanted && tokens[at] !== wanted) throw new Error(`${wanted} was expected before ${tokens.slice(at, at + 5).join(' ')}`)
    return tokens[at++]
  }
  const value = () => {
    const token = take()
    if (token === '$') return { variable: take() }
    if (token === '[') {
      const all = []
      while (tokens[at] !== ']') all.push(value())
      take(']')
      return { list: all }
    }
    if (token === '{') return { object: pairs('}') }
    if (token[0] === '"') return { value: JSON.parse(token) }
    if (/^-?\d/.test(token)) return { value: Number(token) }
    return { value: { true: true, false: false, null: null }[token] ?? token }
  }
  const pairs = (end) => {
    const all = {}
    while (tokens[at] !== end) {
      const name = take()
      take(':')
      all[name] = value()
    }
    take(end)
    return all
  }
  const fields = () => {
    take('{')
    const all = []
    while (tokens[at] !== '}') {
      if (tokens[at] === '...') {
        take()
        if (tokens[at] === 'on') {
          take()
          all.push({ on: take(), fields: fields() })
        } else all.push({ fragment: take() })
        continue
      }
      const name = take()
      const own = tokens[at] === ':' ? (take(), take()) : name
      const args = tokens[at] === '(' ? (take(), pairs(')')) : {}
      const only = tokens[at] === '@' ? { [(take(), take())]: (take('('), pairs(')')).if } : {} // @include(if: …) or @skip(if: …)
      all.push({ as: name, name: own, args, only, fields: tokens[at] === '{' ? fields() : null })
    }
    take('}')
    return all
  }
  const out = { kind: null, fields: null, fragments: {} }
  while (at < tokens.length) {
    if (tokens[at] === 'fragment') {
      take()
      const name = take()
      take('on')
      out.fragments[name] = { on: take(), fields: fields() }
      continue
    }
    out.kind = tokens[at] === '{' ? 'query' : take()
    while (tokens[at] !== '{' && tokens[at] !== '(') take()
    // What the variables are is GitHub's to check.
    if (tokens[at] === '(') while (take() !== ')');
    out.fields = fields()
  }
  return out
}

const plain = (arg, variables) => {
  if ('variable' in arg) return variables[arg.variable] ?? null
  if (arg.list) return arg.list.map((one) => plain(one, variables))
  if (arg.object) return Object.fromEntries(Object.entries(arg.object).map(([name, one]) => [name, plain(one, variables)]))
  return arg.value
}

// answer runs an operation on a root: an object whose fields are values, or functions of their arguments.
export function answer(text, variables, root) {
  const { fields, fragments } = parse(text)
  const pick = (value, asked) => {
    if (Array.isArray(value)) return value.map((one) => pick(one, asked))
    if (value === null || value === undefined) return null
    if (!asked) return value
    const out = {}
    for (const one of asked) {
      const part = one.fragment ? fragments[one.fragment] : one.on ? one : null
      if (part) Object.assign(out, value.__typename && part.on !== value.__typename ? {} : pick(value, part.fields))
      else if ((one.only.include && !plain(one.only.include, variables)) || (one.only.skip && plain(one.only.skip, variables))) continue
      else {
        if (!(one.name in value)) throw new Error(`Field '${one.name}' doesn't exist on type '${value.__typename ?? 'here'}'`)
        const own = value[one.name]
        const args = Object.fromEntries(Object.entries(one.args).map(([name, arg]) => [name, plain(arg, variables)]))
        out[one.as] = pick(typeof own === 'function' ? own(args) : own, one.fields)
      }
    }
    return out
  }
  return pick(root, fields)
}
