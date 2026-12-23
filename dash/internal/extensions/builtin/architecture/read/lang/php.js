// php.js: PHP.
import { address, answers, each, under } from './each.js'

// What a resource of Laravel answers.
const RESOURCE = { index: ['GET', ''], create: ['GET', '/create'], store: ['POST', ''], show: ['GET', '/{id}'], edit: ['GET', '/{id}/edit'], update: ['PUT', '/{id}'], destroy: ['DELETE', '/{id}'] }

export function php(text, lines, out) {
  each(text, lines, /^\s*namespace\s+([\w\\]+)\s*[;{]/gm, ([, name]) => out.says.length || out.says.push(name))
  each(text, lines, /^[ \t]*use\s+(?:function\s+|const\s+)?([\w\\]+(?:\s+as\s+\w+)?(?:\s*,\s*[\w\\]+(?:\s+as\s+\w+)?)*|[\w\\]+\\\{[^}]*\})\s*;/gm, ([, tree], line) => {
    const [, head, inside] = /^([\w\\]+\\)\{([^}]*)\}/.exec(tree) ?? [null, '', tree]
    for (const one of inside.split(',')) if (one.trim()) out.use(line, head + one.trim().split(/\s/)[0].replace(/^\\/, ''))
  })
  each(text, lines, /\b(?:require|include)(?:_once)?\s*\(?\s*(?:__DIR__\s*\.\s*)?(['"])([^'"\n]+\.php)\1/g, ([, , spec], line) => out.use(line, `./${spec.replace(/^\.?\//, '')}`))
  each(text, lines, /^\s*(?:(?:abstract|final|readonly)\s+)*(?:class|interface|trait|enum)\s+(\w+)/gm, ([, name], line) => out.name(line, name))
  if (/\bRoute::/.test(text)) {
    // [OrderController::class, 'show'], OrderController::class or 'OrderController@show' says who answers it.
    const uses = new Map(out.uses.map(([, spec]) => [spec.split('\\').pop(), spec]))
    for (const [, spec, name] of text.matchAll(/^[ \t]*use\s+([\w\\]+)\s+as\s+(\w+)\s*;/gm)) uses.set(name, spec)
    const by = (rest) => {
      const [, pair, method, alone, old, act] = /^\s*(?:\[\s*([\w\\]+)::class\s*,\s*['"](\w+)['"]\s*\]|([\w\\]+)::class|['"]([\w\\]+)@(\w+)['"])/.exec(rest) ?? []
      const name = pair ?? alone ?? old
      return name && `${uses.get(name) ?? name.replace(/^\\/, '')}#${method ?? act ?? '__invoke'}`
    }
    // One that is only named, 'OrderController@show', is no less used here.
    const used = (line, who) => {
      const name = who?.replace(/#.*$/, '')
      if (name && ![...uses.values()].includes(name)) out.use(line, name, 'by')
      return who
    }
    // Route::prefix('api')->group(function () { ... }) holds for all that stands in it.
    const at = under(text, [...text.matchAll(/\b(?:Route::|->)prefix\(\s*['"]([^'"\n]*)['"]\s*\)(?=[^;{]*(?:->|::)group\()|\bRoute::group\(\s*\[[^\]]*['"]prefix['"]\s*=>\s*['"]([^'"\n]*)['"]/g)].map((one) => [lines.at(one.index), one[1] ?? one[2]]))
    each(text, lines, /(?:\bRoute::|->)(get|post|put|patch|delete|any|match|view|inertia|livewire)\(\s*(?:\[[^\]]*\]\s*,\s*)?(['"])([^'"\n]*)\2\s*,/g, ({ 0: all, 1: method, 3: path, index }, line) => {
      const said = address(at(line), path)
      out.offer(line, 'route', `${/^(match|view|inertia|livewire)$/.test(method) ? (method === 'match' ? 'ANY' : 'GET') : method.toUpperCase()} ${said}`, used(line, by(text.slice(index + all.length, index + all.length + 300))))
    })
    each(text, lines, /(?:\bRoute::|->)(api)?[rR]esource\(\s*(['"])([^'"\n]*)\2\s*,?/g, ({ 0: all, 1: api, 3: path, index }, line) => {
      const said = used(line, by(text.slice(index + all.length, index + all.length + 300)))?.replace(/#.*$/, '')
      const own = path.split('.').map((one, i, steps) => (i < steps.length - 1 ? `${one}/{${one.replace(/s$/, '')}}` : one)).join('/')
      if (!said) out.offer(line, 'route', `ANY ${address(at(line), own)}`)
      else for (const [action, [method, more]] of Object.entries(RESOURCE)) if (!api || !/^(create|edit)$/.test(action)) out.offer(line, 'route', `${method} ${address(at(line), own + more)}`, `${said}#${action}`)
    })
  }
  if (/controller/i.test(out.path)) each(text, lines, /^\s*public\s+function\s+(\w+)\s*\(/gm, ([, name], line) => out.offer(line, 'action', name))
  // Symfony writes them on the methods: #[Route('/orders', methods: ['GET'])].
  const all = /#\[Route\(\s*(?:path\s*:\s*)?['"]([^'"\n]*)['"][^\]]*\]\s*(?:#\[[^\]]*\]\s*)*(?:(?:abstract|final)\s+)*class\b/.exec(text)?.[1] ?? ''
  each(text, lines, /#\[Route\(\s*(?:path\s*:\s*)?['"]([^'"\n]*)['"]([^\n]*)\][^\n]*\n\s*(?:#\[[^\n]*\n\s*)*(?=public\b)/g, ([, path, more], line) => {
    for (const method of /methods\s*:\s*(\[[^\]]*\]|['"]\w+['"])/.exec(more)?.[1].match(/\w+/g) ?? ['ANY']) out.offer(line, 'route', answers(method, all, path))
  })
  each(text, lines, /\bSchema::create\(\s*['"](\w+)/g, ([, name], line) => out.offer(line, 'table', name))
  each(text, lines, /#\[ORM\\Table\(\s*(?:name\s*:\s*)?['"]`?(\w+)/g, ([, name], line) => out.offer(line, 'table', name))
  each(text, lines, /\b(?:getenv|env)\(\s*['"]([A-Z]\w+)/g, ([, name], line) => out.offer(line, 'setting', name))
  each(text, lines, /\bprotected\s+\$signature\s*=\s*['"]\s*([\w:-]+)/g, ([, name], line) => out.offer(line, 'command', name))
}
