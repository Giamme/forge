// jvm.js: Java, Kotlin, Scala and Groovy.
import { address, answers, each, under } from './each.js'

export function jvm(text, lines, out) {
  each(text, lines, /^\s*package\s+([\w.]+)/gm, ([, name]) => out.says.length || out.says.push(name))
  each(text, lines, /^[ \t]*import\s+(static\s+)?(\w+(?:\.(?!_\b)\w+)*)(\.\*|\._|\.\{([^}]*)\})?/gm, ([, fixed, name, many, inside], line) => {
    if (inside) for (const one of inside.split(',')) out.use(line, `${name}.${one.trim().split(/\s/)[0]}`)
    else out.use(line, fixed && !many ? name.replace(/\.\w+$/, '') : many ? `${name}.*` : name)
  })
  each(text, lines, /^[ \t]*(?:(?:public|open|data|sealed|abstract|final|case|internal)\s+)*(?:class|interface|enum(?:\s+class)?|record|object|trait)\s+(\w+)/gm, ([, name], line) => out.name(line, name))
  // A function of Kotlin may stand by itself, and is imported by its name.
  each(text, lines, /^(?:(?:public|internal|inline|suspend|override|infix|operator|tailrec|expect|actual)\s+)*fun\s+(?:<[^>]*>\s*)?(?:[\w<>?,.]+\.)?(\w+)\s*\(/gm, ([, name], line) => out.name(line, name))
  const all = /@RequestMapping\(\s*(?:(?:value|path)\s*=\s*)?\{?\s*"([^"\n]*)"[^)]*\)\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:public\s+|open\s+)*class/.exec(text)?.[1] ?? /@Path\(\s*"([^"\n]*)"\s*\)\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:public\s+|open\s+)*class/.exec(text)?.[1] ?? ''
  each(text, lines, /@(Get|Post|Put|Patch|Delete)Mapping(?:\(\s*(?:(?:value|path)\s*=\s*)?\{?\s*(?:"([^"\n]*)")?)?/g, ([, method, path = ''], line) => out.offer(line, 'route', answers(method, all, path)))
  if (/\bja(?:karta|vax)\.ws\.rs\b/.test(text)) each(text, lines, /@(GET|POST|PUT|PATCH|DELETE)\b(?:\s*@(?!Path\b)\w+(?:\([^)]*\))?)*(?:\s*@Path\(\s*"([^"\n]*)")?/g, ([, method, path = ''], line) => out.offer(line, 'route', answers(method, all, path)))
  if (/\bio\.ktor\b/.test(text)) {
    const at = under(text, [...text.matchAll(/\broute\(\s*"([^"\n]*)"[^{\n]*\{/g)].map((one) => [lines.at(one.index), one[1]]))
    each(text, lines, /(?<![.\w])(get|post|put|patch|delete)(?:<[^>\n]*>)?(?:\(\s*"([^"\n]*)"\s*\))?\s*\{/g, ([, method, path = ''], line) => {
      const said = address(at(line), path)
      if (path || at(line)) out.offer(line, 'route', `${method.toUpperCase()} ${said}`)
    })
  }
  each(text, lines, /@Table\(\s*(?:name\s*=\s*)?"(\w+)"|@Entity\([^)]*?\btableName\s*=\s*"(\w+)"/g, ([, name, other], line) => out.offer(line, 'table', name ?? other))
  if (!/@Table\(/.test(text)) each(text, lines, /@Entity(?:\(\s*\))?\s+(?:@\w+(?:\((?:[^()]|\([^()]*\))*\))?\s+)*(?:(?:public|open|data|final|abstract)\s+)*class\s+(\w+)/g, ([, name], line) => out.offer(line, 'table', name))
  // What a controller of Spring returns is the name of a template.
  if (/@Controller\b/.test(text)) each(text, lines, /(?:\breturn|=)\s+"((?:[\w-]+\/)*[\w-]+)"\s*;/g, ([, name], line) => out.use(line, `${name}.html`, 'name'))
  each(text, lines, /\bgetenv\(\s*"(\w+)"/g, ([, name], line) => out.offer(line, 'setting', name))
  each(text, lines, /\bcomposable(?:<[^>\n]*>)?\(\s*(?:route\s*=\s*)?"([^"\n]+)"/g, ([, path], line) => out.offer(line, 'page', path.startsWith('/') ? path : `/${path}`))
  // composable<OrderRoute> { ... }, entry<OrderNavKey> { ... }: a screen has the name of what leads to it.
  each(text, lines, /\b(?:composable|dialog|entry)\s*<\s*(\w+?)(?:NavKey|Route|Key|Screen|Destination)?\s*>\s*(?=[({])/g, ([, name], line) => out.offer(line, 'page', name))
}
