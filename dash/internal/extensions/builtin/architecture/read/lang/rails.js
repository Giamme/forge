// rails.js: the addresses of a Rails application, as config/routes.rb and the files beside it write them. One block
// stands in another, and each adds to the address and to where the controller is, so they are read line by line. An
// address says who answers it: 'api/v1/accounts#show' is show in app/controllers/api/v1/accounts_controller.rb.
import { address, each, extents } from './each.js'

export const isRoutes = (path) => /(^|\/)config\/routes(\/.*)?\.rb$/.test(path)
// controllerOf is the file of a controller, from the file its address is written in: undefined when that is no such one.
export const controllerOf = (path, by) => (isRoutes(path) && by ? `${path.replace(/(^|\/)config\/routes.*$/, '$1')}app/controllers/${by.replace(/#.*$/, '')}_controller.rb` : undefined)

// What a resource answers when nothing more is said, in the plural and in the singular.
const MANY = { index: ['GET', ''], create: ['POST', ''], show: ['GET', '/:id'], update: ['PATCH', '/:id'], destroy: ['DELETE', '/:id'], new: ['GET', '/new'], edit: ['GET', '/:id/edit'] }
const ONE = { create: ['POST', ''], show: ['GET', ''], update: ['PATCH', ''], destroy: ['DELETE', ''], new: ['GET', '/new'], edit: ['GET', '/edit'] }

const single = (name) => (/ies$/.test(name) ? name.replace(/ies$/, 'y') : /(s|x|ch|sh)es$/.test(name) ? name.slice(0, -2) : name.replace(/([^s])s$/, '$1'))
// singles are what one of many may be called, the likeliest first: of statuses, status or statuse. Which it is, the
// project's own names tell.
const ODD = { people: 'person', children: 'child', men: 'man', women: 'woman', media: 'medium', criteria: 'criterion', indices: 'index', matrices: 'matrix', vertices: 'vertex', quizzes: 'quiz' }
export function singles(name) {
  const [, head = '', last] = /^(.*_)?([^_]*)$/.exec(name)
  const some = ODD[last]
    ? [ODD[last]]
    : /ies$/.test(last)
      ? [last.replace(/ies$/, 'y'), last.slice(0, -1)]
      : /ves$/.test(last)
        ? [last.slice(0, -1), last.replace(/ves$/, 'f'), last.replace(/ves$/, 'fe')]
        : /(?:ss|sh|ch|x|zz|us|is)es$/.test(last)
          ? [last.slice(0, -2), last.slice(0, -1)]
          : /[^s]s$/.test(last)
            ? [last.slice(0, -1)]
            : []
  return [...some, last].map((one) => head + one)
}
const plural = (name) => (/s$/.test(name) ? name : name.replace(/([^aeiou])y$/, '$1ie').replace(/(x|ch|sh)$/, '$1e') + 's')
// option reads one of what stands after the name: only: [:index, :show], controller: 'trends/tags'.
const option = (said, name) => {
  const [, value] = new RegExp(String.raw`(?:\b${name}:|:${name}\s*=>)\s*(\[[^\]]*\]|%[iw]\[[^\]]*\]|:\w+|'[^']*'|"[^"]*")`).exec(said) ?? []
  return value?.match(/[\w/#-]+/g)?.filter((one) => !/^%?[iw]$/.test(one))
}

export function rails(text, lines, out) {
  const { lines: all, end } = extents(text)
  let open = [] // the blocks a line stands in, the outermost first
  const at = (more = '') => {
    const parts = []
    open.forEach((one, i) => {
      if (one.path) parts.push(one.path)
      if (!one.many) return
      const next = open.slice(i + 1).find((other) => other.of || other.path)
      if (next?.of !== 'collection') parts.push(next?.of === 'member' ? ':id' : `:${single(one.path)}_id`)
    })
    return address(...parts, more)
  }
  const within = (name) => [...open.flatMap((one) => one.module ?? []), name].join('/')
  // What answers an address is used where the address is written: once on a line, for all that a resource answers.
  let last = ''
  const use = (line, who) => {
    if (who && last !== `${line} ${who}`) out.use(line, who, 'by')
    last = `${line} ${who}`
  }
  const answer = (line, method, path, by) => {
    out.offer(line, 'route', `${method.toUpperCase()} ${path}`, by)
    use(line, by?.replace(/#.*$/, ''))
  }
  // devise_for :users, controllers: { sessions: 'auth/sessions' }
  each(text, lines, /\bcontrollers:\s*\{([^}]*)\}/g, ([all, names], line) => {
    const from = all.indexOf(names)
    for (const { index, 1: who } of names.matchAll(/['"]([\w/]+)['"]/g)) use(line + all.slice(0, from + index).split('\n').length - 1, who)
  })

  const read = (said, line) => {
    const [, word, rest] = /^\s*(namespace|scope|resources?|member|collection|get|post|put|patch|delete|match|root|with_options)\b\s*\(?(.*)$/.exec(said) ?? []
    const frame = {}
    if (word === 'namespace') {
      const [name] = rest.match(/[\w/-]+/) ?? ['']
      Object.assign(frame, { path: option(rest, 'path')?.[0] ?? name, module: option(rest, 'module')?.[0] ?? name })
    } else if (word === 'scope') {
      Object.assign(frame, { path: option(rest, 'path')?.[0] ?? /^\s*(?:['"]\/?([^'"]*)['"]|:(\w+))/.exec(rest)?.slice(1).find(Boolean), module: option(rest, 'module')?.[0] })
    } else if (word === 'member' || word === 'collection') frame.of = word
    else if (word === 'with_options') frame.to = option(rest, 'to')?.[0]
    else if (word === 'resources' || word === 'resource') {
      const names = /^\s*((?::\w+|['"][\w/-]+['"])(?:\s*,\s*(?::\w+\b(?!\s*=>)|['"][\w/-]+['"]))*)/.exec(rest)?.[1].match(/[\w/-]+/g) ?? []
      const kinds = word === 'resources' ? MANY : ONE
      const [only, except] = [option(rest, 'only') ?? (/\bonly:\s*\[\s*\]/.test(rest) ? [] : null), option(rest, 'except') ?? []]
      for (const name of names) {
        const path = option(rest, 'path')?.[0] ?? name
        const box = option(rest, 'module')?.[0]
        const controller = option(rest, 'controller')?.join('/') ?? (word === 'resources' ? name : plural(name))
        const by = [...open.flatMap((one) => one.module ?? []), ...(box ? [box] : []), controller].join('/')
        for (const [action, [method, more]] of Object.entries(kinds)) if ((only ?? Object.keys(kinds)).includes(action) && !except.includes(action)) answer(line, method, at(path + more), `${by}#${action}`)
        Object.assign(frame, { path, module: box, by, many: word === 'resources' })
      }
    } else if (word === 'root') answer(line, 'get', '/', option(rest, 'to')?.[0] ?? /['"]([\w/]+#\w+)['"]/.exec(rest)?.[1])
    else if (word) {
      const [, quoted, named] = /^\s*(?:['"]([^'"\n]*)['"]|:(\w+))/.exec(rest) ?? []
      const path = (quoted ?? named ?? '').replace(/\(.*$/, '')
      const holder = open.findLast((one) => one.by)
      const said = option(rest, 'to')?.[0] ?? /=>\s*['"]([\w/]+#\w+)['"]/.exec(rest)?.[1] ?? open.findLast((one) => one.to)?.to
      const by = said?.includes('#') ? within(said) : holder ? `${holder.by}#${said ?? path.replace(/^.*\//, '')}` : undefined
      const on = option(rest, 'on')?.[0]
      if (on) open.push({ of: on })
      for (const method of word === 'match' ? (option(rest, 'via') ?? ['any']) : [word]) answer(line, method === 'all' ? 'any' : method, at(path), by)
      if (on) open.pop()
    }
    return frame
  }

  all.forEach((said, i) => {
    const line = i + 1
    open = open.filter((one) => one.last >= line)
    // member { get :download } is a block on one line.
    const [, head, inner] = /^(\s*(?:member|collection)\s*)\{\s*(.*?)\s*\}\s*$/.exec(said) ?? []
    if (head) {
      open.push({ ...read(head, line), last: line })
      for (const one of inner.split(';')) read(one, line)
      return
    }
    const frame = read(said, line)
    if (/\bdo\s*(\|[^|]*\|)?\s*$|\{\s*(\|[^|]*\|)?\s*$/.test(said)) open.push({ ...frame, last: end(line) })
  })
}
