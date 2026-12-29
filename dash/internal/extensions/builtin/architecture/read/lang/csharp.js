// csharp.js: C#. Its files name each other's types with no word of where they are, so the words that may be the name
// of one are kept too: which of them are, is known once all files are read.
import { address, answers, each } from './each.js'

// What comes with .NET, and is said in nearly every file.
const THEIRS = new Set(
  'Action Any Append Array Assert Async Attribute Boolean Build Byte CancellationToken Char Combine Concat ConfigureAwait Console Contains Convert Count DateTime DateTimeOffset Decimal Dictionary Dispose DisposeAsync Double Enum Enumerable Equals Exception First FirstOrDefault FirstOrDefaultAsync Format FromResult Func GetHashCode GetType Guid HashSet ICollection IDictionary IDisposable IEnumerable IList ILogger IReadOnlyList IServiceCollection IServiceProvider Include Int32 Int64 InvalidOperationException IsNullOrEmpty IsNullOrWhiteSpace Join Last Length List LogDebug LogError LogInformation LogTrace LogWarning Math Max Min Nullable Object Of Or OrderBy OrderByDescending Parse Path Random Remove Replace Select SelectMany Single SingleOrDefault SingleOrDefaultAsync Skip Split StartsWith String StringBuilder Substring Sum Take Task ThrowIfNull TimeSpan ToArray ToDictionary ToList ToListAsync ToLower ToString ToUpper Trim TryGetValue TryParse Tuple Type Uri ValueTask Where'.split(' '),
)

// ACTION is the name of the method that stands after a mark, [HttpPost], with others between them; PLAIN one that has no
// such mark: what it gives says that it answers somebody.
const ACTION = /^[^\]\n]*\](?:\s*\[[^\n]*\])*\s*public\s+(?:(?:async|virtual|override)\s+)*[\w<>[\],.?]+\s+(\w+)\s*\(/
const PLAIN = /((?:^[ \t]*\[[^\n]*\][ \t]*\n)*)^[ \t]*public\s+(?:(?:async|virtual|override)\s+)*(?:Task<|ValueTask<)?(?:IActionResult|ActionResult|ViewResult|PartialViewResult|JsonResult|RedirectResult|RedirectToActionResult|FileResult|ContentResult)(?:<[^\n(]*>)?>?\s+(\w+)\s*\(/gm

export function csharp(text, lines, out) {
  each(text, lines, /^\s*namespace\s+([\w.]+)/gm, ([, name]) => out.says.includes(name) || out.says.push(name))
  // A global using holds for all files of its project.
  each(text, lines, /^[ \t]*(global\s+)?using\s+(static\s+)?(?:\w+\s*=\s*)?([\w.]+)\s*;/gm, ([, all, fixed, name], line) => out.use(line, fixed ? name.replace(/\.\w+$/, '') : name, all ? 'global' : ''))
  // A page of Razor says @using, and may name a type with all that stands before it: @inject Shop.Services.Orders Orders.
  each(text, lines, /^[ \t]*@using\s+(static\s+)?([\w.]+)/gm, ([, fixed, name], line) => out.use(line, fixed ? name.replace(/\.\w+$/, '') : name))
  each(text, lines, /^[ \t]*@(?:inject|inherits|implements|model)\s+((?:\w+\.)+)[A-Z]/gm, ([, space], line) => out.use(line, space.slice(0, -1)))
  each(text, lines, /^[ \t]*@namespace\s+([\w.]+)/gm, ([, name]) => out.says.push(name))
  each(text, lines, /^[ \t]*(?:public|internal|file)?\s*(?:(?:static|sealed|abstract|partial|readonly|ref|unsafe)\s+)*(?:class|interface|enum|record(?:\s+(?:struct|class))?|struct)\s+(\w+)/gm, ([, name], line) => out.name(line, name))
  each(text, lines, /^[ \t]*(?:public|internal)\s+static\s+(?:async\s+)?[^\n(;={]+?\s(\w+)(?:<[^>\n]*>)?\s*\(\s*this\s/gm, ([, name], line) => out.name(line, name))
  // The names of types stand by themselves; what stands after a dot is a method, one of those that are added to a type.
  const code = text.replace(/"(?:\\.|[^"\\\n])*"|^[ \t]*(?:global\s+)?(?:using\s+(?:static\s+)?|namespace\s+)[\w.= ]+;?/gm, (said) => ' '.repeat(said.length))
  each(code, lines, /(?<![.\w@])([A-Z]\w+)\b(?!\s*:(?!:))|\.([A-Z]\w+)(?=\s*(?:<[^<>()\n]*>)?\()/g, ([, type, method], line) => {
    if (!THEIRS.has(type ?? method)) out.word(line, type ?? `.${method}`)
  })
  const all = /\[Route\(\s*"([^"\n]*)"/.exec(text)?.[1].replace(/\[controller\]/i, (/class\s+(\w+)Controller/.exec(text)?.[1] ?? '').toLowerCase()) ?? ''
  // Where neither the class nor the method says an address, it is made of their names: /Order/Pay.
  const [, own] = /\bclass\s+(\w+)Controller\b[^{\n]*:\s*(?:Controller|ControllerBase)\b/.exec(text) ?? []
  const named = (name) => (name === 'Index' ? (own === 'Home' ? '/' : `/${own}`) : `/${own}/${name.replace(/Async$/, '')}`)
  each(text, lines, /\[Http(Get|Post|Put|Patch|Delete)(?:\(\s*(?:template\s*:\s*)?"([^"\n]*)")?/g, ({ index, 0: said, 1: method, 2: path = '' }, line) => {
    const [, name] = (own && !all && !path && ACTION.exec(text.slice(index + said.length, index + said.length + 600))) || []
    out.offer(line, 'route', name ? answers(method, named(name)) : path.startsWith('/') ? answers(method, path) : answers(method, all, path))
  })
  if (own && !all) each(text, lines, PLAIN, ({ index, 1: marks, 2: name }) => /\[(?:Http\w+|Route|NonAction|AcceptVerbs)\b/.test(marks) || out.offer(lines.at(index + marks.length), 'route', answers('any', named(name))))
  const groups = new Map()
  for (const [, name, of, prefix] of text.matchAll(/\b(\w+)\s*=\s*(\w+)[^;"]*?\.MapGroup\(\s*"([^"\n]*)"/g)) groups.set(name, address(groups.get(of) ?? '', prefix))
  each(text, lines, /\b(\w+)?\s*\.Map(Get|Post|Put|Patch|Delete)\(\s*"([^"\n]*)"/g, ([, of, method, path], line) => out.offer(line, 'route', answers(method, groups.get(of) ?? '', path)))
  each(text, lines, /^\s*@page\s+"([^"\n]+)"/gm, ([, path], line) => out.offer(line, 'page', path))
  each(text, lines, /\bDbSet<\w+>\s+(\w+)/g, ([, name], line) => out.offer(line, 'table', name))
  each(text, lines, /\bGetEnvironmentVariable\(\s*"(\w+)"/g, ([, name], line) => out.offer(line, 'setting', name))
}
