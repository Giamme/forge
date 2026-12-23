// php.js: PHP.
import { address, answers, each, under } from './each.js'

export function php(text, lines, out) {
  each(text, lines, /^\s*namespace\s+([\w\\]+)\s*[;{]/gm, ([, name]) => out.says.length || out.says.push(name))
  each(text, lines, /^[ \t]*use\s+(?:function\s+|const\s+)?([\w\\]+(?:\s+as\s+\w+)?(?:\s*,\s*[\w\\]+(?:\s+as\s+\w+)?)*|[\w\\]+\\\{[^}]*\})\s*;/gm, ([, tree], line) => {
    const [, head, inside] = /^([\w\\]+\\)\{([^}]*)\}/.exec(tree) ?? [null, '', tree]
    for (const one of inside.split(',')) if (one.trim()) out.use(line, head + one.trim().split(/\s/)[0].replace(/^\\/, ''))
  })
  each(text, lines, /\b(?:require|include)(?:_once)?\s*\(?\s*(?:__DIR__\s*\.\s*)?(['"])([^'"\n]+\.php)\1/g, ([, , spec], line) => out.use(line, `./${spec.replace(/^\.?\//, '')}`))
  each(text, lines, /^\s*(?:(?:abstract|final|readonly)\s+)*(?:class|interface|trait|enum)\s+(\w+)/gm, ([, name], line) => out.name(line, name))
  if (/\bRoute::/.test(text)) {
    // Route::prefix('api')->group(function () { ... }) holds for all that stands in it.
    const at = under(text, [...text.matchAll(/\b(?:Route::|->)prefix\(\s*['"]([^'"\n]*)['"]\s*\)(?=[^;{]*(?:->|::)group\()|\bRoute::group\(\s*\[[^\]]*['"]prefix['"]\s*=>\s*['"]([^'"\n]*)['"]/g)].map((one) => [lines.at(one.index), one[1] ?? one[2]]))
    each(text, lines, /(?:\bRoute::|->)(get|post|put|patch|delete|any|match|view|inertia|livewire)\(\s*(?:\[[^\]]*\]\s*,\s*)?(['"])([^'"\n]*)\2\s*,/g, ([, method, , path], line) => {
      const said = address(at(line), path)
      out.offer(line, 'route', `${/^(match|view|inertia|livewire)$/.test(method) ? (method === 'match' ? 'ANY' : 'GET') : method.toUpperCase()} ${said}`)
    })
    each(text, lines, /\bRoute::(?:api)?[rR]esource\(\s*(['"])([^'"\n]*)\1/g, ([, , path], line) => out.offer(line, 'route', `ANY ${address(at(line), path.replaceAll('.', '/'))}`))
  }
  // Symfony writes them on the methods: #[Route('/orders', methods: ['GET'])].
  const all = /#\[Route\(\s*(?:path\s*:\s*)?['"]([^'"\n]*)['"][^\]]*\]\s*(?:#\[[^\]]*\]\s*)*(?:(?:abstract|final)\s+)*class\b/.exec(text)?.[1] ?? ''
  each(text, lines, /#\[Route\(\s*(?:path\s*:\s*)?['"]([^'"\n]*)['"]([^\n]*)\][^\n]*\n\s*(?:#\[[^\n]*\n\s*)*(?=public\b)/g, ([, path, more], line) => {
    for (const method of /methods\s*:\s*(\[[^\]]*\]|['"]\w+['"])/.exec(more)?.[1].match(/\w+/g) ?? ['ANY']) out.offer(line, 'route', answers(method, all, path))
  })
  each(text, lines, /(?:\bview\(|\bView::make\(|@(?:extends|include\w*|component|each)\(\s*)\s*['"]([\w.-]+)['"]/g, ([, name], line) => out.use(line, `views/${name.replaceAll('.', '/')}.blade.php`, 'name'))
  each(text, lines, /\bSchema::create\(\s*['"](\w+)/g, ([, name], line) => out.offer(line, 'table', name))
  each(text, lines, /#\[ORM\\Table\(\s*(?:name\s*:\s*)?['"]`?(\w+)/g, ([, name], line) => out.offer(line, 'table', name))
  each(text, lines, /\b(?:getenv|env)\(\s*['"]([A-Z]\w+)/g, ([, name], line) => out.offer(line, 'setting', name))
  each(text, lines, /\bprotected\s+\$signature\s*=\s*['"]\s*([\w:-]+)/g, ([, name], line) => out.offer(line, 'command', name))
}
