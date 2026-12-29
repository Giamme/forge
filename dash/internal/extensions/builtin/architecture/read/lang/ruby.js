// ruby.js: Ruby, where Rails finds a file by the names in it, with no word of it in the code. A name is looked for in the
// modules around it first, so it is kept with them: 'Admin::Settings BaseController' is said in module Admin::Settings.
import { blank } from '../bare.js'
import { each } from './each.js'
import { isRoutes, rails, singles } from './rails.js'

// plain is the code without what its texts say: a word there is no name of a class. What a text fills in, "#{Order.all}",
// is code.
const FILLED = String.raw`#\{(?:[^{}"\n]|"(?:\\.|[^"\\\n])*"|\{[^{}\n]*\})*\}`
const TEXT = new RegExp(String.raw`<<[~-]?(["'${'`'}]?)([A-Z_]\w*)\1[^\n]*\n[\s\S]*?\n[ \t]*\2\b|%[wWiIqQ]?(?:\[[^\]]*\]|\([^)]*\)|\{[^}]*\})|"(?:\\.|${FILLED}|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`, 'g')
const FILLS = new RegExp(FILLED, 'g')
export function plain(text) {
  return text.replace(TEXT, (said, quote, mark) => {
    // After the mark that opens a long text the line goes on with code: raise Wrong, <<~WORDS if late
    const from = mark ? said.indexOf('\n') : 0
    let out = said.slice(0, from)
    let at = from
    if (quote !== "'" && said[0] !== "'") {
      for (const { 0: fill, index } of said.matchAll(FILLS)) {
        if (index < from) continue
        out += blank(said.slice(at, index)) + plain(fill)
        at = index + fill.length
      }
    }
    return out + blank(said.slice(at))
  })
}

const OPENS = /^([ \t]*)(?:class|module)\s+(?:::)?([A-Z]\w*(?:::[A-Z]\w*)*)(.*)$/
const LAST = /(?:^|[\s;])end\s*$/
// standing tells of every line in which modules and classes it stands, the outermost first, and what the file defines by
// its whole name. A module that only holds others is a name for all of them, and no file's own.
function standing(lines) {
  const around = []
  const defines = []
  let open = []
  for (const said of lines) {
    const [, room, name, rest] = OPENS.exec(said) ?? []
    const deep = /^[ \t]*/.exec(said)[0].length
    if (name) open = open.filter((one) => one.deep < room.length)
    around.push(open.map((one) => one.name))
    if (name) {
      const one = { name, deep, whole: [...open.map((over) => over.name), name].join('::'), own: false, inner: false }
      if (open.length) open.at(-1).inner = true
      defines.push(one)
      if (!LAST.test(rest)) open.push(one)
    } else if (deep < said.length) {
      if (LAST.test(said) && open.some((one) => one.deep === deep)) open = open.filter((one) => one.deep < deep)
      else if (open.length) open.at(-1).own = true
    }
  }
  return { around, defines: defines.filter((one) => one.own || !one.inner).map((one) => one.whole) }
}

const WHOLE = String.raw`(?:::)?[A-Z]\w*(?:::[A-Z]\w*)+|(?:[A-Z]+[a-z\d]+){2,}`
const NAMED = new RegExp(String.raw`(['"])(${WHOLE})\1|(?:_type|\bklass)(?::|\s*=>|\s*==?)\s*(['"])([A-Z][a-z\d]+)\3`, 'g')
const SURE = new RegExp(`^(?:${WHOLE})$`)

// classesIn tells of each name of a class in some code: say(line, name). What its texts say, and the name of a field,
// { Authorization: 'x' }, is none.
export function classesIn(code, lines, say) {
  each(plain(code), lines, /(?<![\w:.@$\\/])((?:::)?[A-Z]\w*(?:::[A-Z]\w*)*)(?!\w|:(?!:))/g, ([, name], line) => /^[A-Z0-9_]+$/.test(name) || say(line, name))
}

// What Ruby says itself before something, and what pages of Rails ask of Rails on every line: none of the project's own.
const SAID = new Set('if unless else elsif end do while until case when then and or not in nil true false self return next break yield super begin rescue ensure redo retry def class module alias undef lambda proc raise puts p require include extend link_to render content_for content_tag concat tag t l h raw params session flash json'.split(' '))
const HELPS = /(^|\/)app\/helpers\/|\.jbuilder$/
// helped tells of the names in some code that may be helpers: a page of Rails calls all of them, and one the other, with
// no word of where they stand, = display_name(account). A name of one word, title, is as often what the page was handed:
// it counts only where something is given to it.
export function helped(code, lines, out) {
  const bare = plain(code)
  const own = new Set()
  for (const [, kept, block, given] of bare.matchAll(/(?<![\w.:@$])([a-z_]\w*)\s*(?:\|\||&&)?=(?![=~>])|\|([^|\n]+)\||\bdef\s+(?:self\.)?\w+[?!]?\s*\(([^)]*)\)/g)) for (const name of (kept ?? block ?? given).match(/[a-z_]\w*/g) ?? []) own.add(name)
  each(bare, lines, /(?<![\w.:@$&])([a-z_]\w*[?!]?)(?![\w:])/g, ({ index, 0: name }, line) => {
    if (SAID.has(name) || own.has(name)) return
    if (/^[a-z\d]+$/.test(name) && !/^(?:\(|[ \t]+(?!(?:if|unless|and|or|do|then|while|until|in|rescue|end)\b)[@:'"\w[{])/.test(code.slice(index + name.length, index + name.length + 40))) return
    out.word(line, name)
  })
}
// asked are those that others call by saying so: helpers.display_name(account).
const ASKED = /\b(?:helpers|view_context)\.([a-z_]\w*[?!]?)/g

export function ruby(text, lines, out) {
  each(text, lines, /^\s*require_relative\s+['"]([^'"\n]+)/gm, ([, spec], line) => out.use(line, `./${spec}`))
  each(text, lines, /^\s*(?:require|load)\s+['"]([^'"\n]+)/gm, ([, spec], line) => out.use(line, spec))
  each(text, lines, /^\s*(?:class|module)\s+([A-Z][\w:]*)/gm, ([, name], line) => out.name(line, name))
  const code = plain(text)
  const { around, defines } = standing(code.split('\n'))
  out.says.push(...new Set(defines))
  const seen = new Set()
  const use = (line, name, over) => {
    const said = [...over, name].join(' ')
    if (seen.has(said) || seen.size > 400) return
    seen.add(said)
    out.use(line, said, 'const')
  }
  // What a file defines it does not use.
  classesIn(code.replace(/^([ \t]*(?:class|module)\s+)([\w:]+)/gm, (_, word, name) => word + blank(name)), lines, (line, name) => use(line, name, around[line - 1]))
  // What a model of Rails belongs to or has is another one: has_many :orders, class_name: 'Shop::Order'.
  if (/(^|\/)models\//.test(out.path)) {
    each(text, lines, /^[ \t]*(belongs_to|embedded_in|has_one|has_many|has_and_belongs_to_many|embeds_one|embeds_many)[ \t(]+:(\w+)((?:[^\n]*,[ \t]*\n)*[^\n]*)/gm, ([, how, name, rest], line) => {
      const [, other] = /\bclass_name(?::|\s*=>)\s*['"]([\w:]+)['"]/.exec(rest) ?? []
      const [, source] = /\bsource(?::|\s*=>)\s*:(\w+)/.exec(rest) ?? []
      if (other || !/\bpolymorphic(?::|\s*=>)\s*true/.test(rest)) use(line, other ?? (source || /many$/.test(how) ? singles(source ?? name).join('|') : name), around[line - 1].flatMap((one) => one.split('::')))
    })
  }
  // A text that is the name of a class and no more speaks of that class: sender_type: 'Captain::Assistant'. So does a
  // word of a list, %w[AgentBot User]; one that may be any word, User, only where it is said to be a type.
  each(text, lines, NAMED, ([, , name, , short], line) => out.use(line, name ?? short, 'name'))
  each(text, lines, /%w(?:\[([^\]]*)\]|\(([^)]*)\)|\{([^}]*)\})/g, ([, ...words], line) => {
    for (const word of words.join(' ').split(/\s+/)) if (SURE.test(word)) out.use(line, word, 'name')
  })
  if (isRoutes(out.path)) rails(text, lines, out)
  // What it gives to the pages: all of a helper, and what a controller says is one.
  if (HELPS.test(out.path)) helped(text, lines, out)
  else each(code, lines, ASKED, ([, name], line) => out.word(line, name))
  const defined = [...code.matchAll(/^[ \t]*def[ \t]+([a-z_]\w*[?!]?)/gm)].map(({ 0: all, 1: name, index }) => [name, lines.at(index + all.length)])
  const shared = /(^|\/)app\/helpers\//.test(out.path) ? null : new Set([...code.matchAll(/^[ \t]*helper_method[ \t(]+((?::\w+[?!]?[,\s]*)+)/gm)].flatMap(([, names]) => names.match(/\w+[?!]?/g)))
  for (const [name, line] of defined) if (!shared || shared.has(name)) out.name(line, name)
  // What a controller answers with is public; its helpers stand after the word private.
  if (/(^|\/)app\/controllers\//.test(out.path)) each(text.replace(/^\s*(?:private|protected)\s*$[\s\S]*/m, ''), lines, /^\s+def\s+(\w+)/gm, ([, name], line) => out.offer(line, 'action', name))
  each(text, lines, /\bcreate_table\s+[:"'](\w+)/g, ([, name], line) => out.offer(line, 'table', name))
  each(text, lines, /\bENV(?:\.fetch\(|\[)\s*['"](\w+)/g, ([, name], line) => out.offer(line, 'setting', name))
  if (/\.rake$|(^|\/)Rakefile$/.test(out.path)) each(text, lines, /^\s*task\s+:?['"]?(\w+)/gm, ([, name], line) => out.offer(line, 'command', name))
}
