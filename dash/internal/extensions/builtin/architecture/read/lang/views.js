// views.js: the pages a server draws, and who shows them. A template is named by where it stands among the views, mostly
// without its end; Rails, ASP.NET and Phoenix say no word of it: what answers an address shows what has its name. Each
// such name is a use of the kind 'view' (read/drawn.js finds it): 'orders/show', './form' for one beside the file itself,
// 'orders/* show new' for all in a folder but those two, 'asset:app.js' for what a page loads; the first of 'a|b' that is
// there counts.
import { blank } from '../bare.js'
import { each } from './each.js'
import { singles } from './rails.js'
import { classesIn, helped } from './ruby.js'

const view = (out, line, ...names) => out.use(line, names.join('|'), 'view')
const stem = (path) => path.replace(/^.*\//, '').replace(/\..*$/, '')
// only keeps what the first group of a pattern holds, and blanks the rest: each thing stays in its place, and nothing is
// said on in the next one.
function only(text, pattern) {
  let out = ''
  const rest = (to) => (out && text[out.length] !== '\n' ? `;${blank(text.slice(out.length + 1, to))}` : blank(text.slice(out.length, to)))
  for (const { index, 0: all, 1: code = '' } of text.matchAll(pattern)) {
    const at = index + all.lastIndexOf(code)
    if (at > out.length) out += rest(at)
    out += code
  }
  return out.length < text.length ? out + rest(text.length) : out
}

// ---- Ruby: what a controller or a mailer shows, and its templates

const PLACE = /(?:^|\/)app\/(?:controllers|mailers)\/(?!concerns\/)(.+?)(?:_controller)?\.rb$/
const HOW = '(?:action|template|partial|layout)'
const SHOWS = new RegExp(String.raw`\brender(?:_to_string)?[ \t]*\(?[ \t]*(?:(?:(${HOW}):|:(${HOW})[ \t]*=>)[ \t]*)?(?:(['"])([\w./-]+)\3|:(\w+)\b(?![ \t]*=>))|\b(${HOW}):[ \t]*(['"])([\w./-]+)\7|\bpartial![ \t]*\(?[ \t]*(['"])([\w./-]+)\9`, 'g')
const EITHER = /\brender\b[^\n'"]*\?[ \t]*(['"])([\w./-]+)\1[ \t]*:[ \t]*(['"])([\w./-]+)\3/g
// render @orders, or render form: the part has the name of what is handed to it.
const HANDED = /\brender[ \t]*\(?[ \t]*@?([a-z_]\w*)\b(?![ \t]*[:(.]|[ \t]+do\b)/g
// render "errors/#{code}" may be any of a folder.
const ANY = /\brender\b[^\n"]*"([\w-]+(?:\/[\w-]+)*)\/#\{/g
const LOADS = /\b\w*(?:javascript|typescript|stylesheet)\w*_tags?\b[ \t(]*((?:['"][\w./@~-]+['"][ \t]*,?[ \t]*)+)/g

function rendered(text, lines, out, place) {
  // Rails looks for a part of a page beside the page, and then among those of all pages around it.
  const [, own] = /(?:^|\/)views\/(?:layouts\/)?(.*)\/[^/]*$/.exec(out.path) ?? []
  const steps = (place === '.' ? (own ?? '') : place).split('/')
  const wide = steps.map((_, i) => [...steps.slice(0, steps.length - 1 - i), 'application'].join('/'))
  if (own) wide.unshift(`${own}/application`)
  const show = (line, said, ...first) => view(out, line, ...first, ...(said.includes('/') ? [said] : [`${place}/${said}`, ...wide.map((folder) => `${folder}/${said}`), said]))
  each(text, lines, SHOWS, ([, how, old, , name, action, more, , other, , last], line) => {
    const said = name ?? action ?? other ?? last
    show(line, said, ...((how ?? old ?? more) === 'layout' ? [`layouts/${said}`] : []))
  })
  each(text, lines, EITHER, ([, , one, , other], line) => {
    show(line, one)
    show(line, other)
  })
  each(text, lines, HANDED, ([, name], line) => {
    for (const one of new Set(singles(name).slice(0, 2))) view(out, line, `${place}/${one}`, ...(steps.length > 1 ? [`${steps.slice(0, -1).join('/')}/${name}/${one}`] : []), `${name}/${one}`)
  })
  each(text, lines, ANY, ([, folder], line) => view(out, line, `${folder}/*`))
  each(text, lines, /(['"])((?:[\w.-]+\/)*[\w.-]+\.(?:erb|haml|slim|liquid|jbuilder))\1/g, ([, , name], line) => view(out, line, `./templates/${name}`, name))
}

function ruby(text, lines, out) {
  if (/\.jbuilder$/.test(out.path)) return rendered(text, lines, out, '.')
  const [, place] = PLACE.exec(out.path) ?? []
  if (place) {
    const mine = []
    each(text.replace(/^[ \t]*(?:private|protected)[ \t]*$[\s\S]*/m, ''), lines, /^[ \t]+def[ \t]+(\w+)/gm, ([, name], line) => {
      mine.push(name)
      view(out, line, `${place}/${name}`)
    })
    // What it has from the class it is made after shows the rest of the folder that has its name.
    const [head] = /^[ \t]*class[ \t][^\n]*/m.exec(text) ?? []
    const line = head === undefined ? 1 : lines.at(text.indexOf(head) + head.search(/\S/))
    view(out, line, `${place}/* ${mine.join(' ')}`.slice(0, 280).replace(/ \S*$/, (last) => (mine.join(' ').endsWith(last.trim()) ? last : '')))
    if (place === 'application') view(out, line, 'layouts/application')
    each(text, lines, /^[ \t]*layout[ \t(]+(['"])([\w/-]+)\1/gm, ([, , name], at) => view(out, at, `layouts/${name}`))
  }
  if (/(^|\/)components\//.test(out.path)) view(out, 1, `./${stem(out.path)}`)
  // A field of Administrate has a part for each page it stands on.
  const [, field] = /(?:^|\/)app\/fields\/(.+)\.rb$/.exec(out.path) ?? []
  if (field) view(out, 1, `fields/${field}/_*`)
  if (/\brender|\bpartial|\.(?:erb|haml|slim|liquid|jbuilder)\b/.test(text)) rendered(text, lines, out, place ?? '.')
}

const inErb = (text) => only(text, /<%(?![#%])[-=]*([\s\S]*?)-?%>/g)
const FILLED = /#\{([^}\n]*)\}/g
// inLines keeps the Ruby of Haml and Slim, where a mark at the head of a line, or after the tag on it, begins the code.
function inLines(text) {
  let more = false
  let within = -1 // how far the lines are indented that hold a script or plain words
  return text
    .split('\n')
    .map((line) => {
      const deep = line.search(/\S/)
      if (deep < 0) return line
      if (within >= 0 && deep > within) return only(line, FILLED)
      within = -1
      if (more) {
        more = /,\s*$/.test(line)
        return line
      }
      const [, filter] = /^\s*:(\w+)\s*$|^\s*\w+:\s*$/.exec(line) ?? []
      if (filter && filter !== 'ruby') {
        within = deep
        return blank(line)
      }
      let at = /^\s*(?:[%.#]?[\w:-]+(?:[.#][\w:-]+)*)?/.exec(line)[0].length
      if (/^\s*[-=!&~]/.test(line)) at = deep
      const from = at
      // The brackets after a tag hold code too.
      while (/[{([]/.test(line[at] ?? '')) {
        const ends = { '{': '}', '(': ')', '[': ']' }[line[at]]
        let open = 0
        const opens = line[at]
        do {
          if (line[at] === opens) open++
          else if (line[at] === ends) open--
          at++
        } while (open && at < line.length)
      }
      const code = /^[<>]*\s?(?:[!&]?={1,2}|~|-(?!#))/.exec(line.slice(at))
      if (code || (at > from && at >= line.length)) {
        more = /,\s*$/.test(line)
        return blank(line.slice(0, from)) + line.slice(from)
      }
      return blank(line.slice(0, from)) + line.slice(from, at) + only(line.slice(at), FILLED)
    })
    .join('\n')
}
const RUBY = { erb: inErb, haml: inLines, slim: inLines }
// rubyIn is what a page of Ruby holds of code, each thing in its place; null for the others.
export const rubyIn = (language, text) => RUBY[language]?.(text) ?? null
const rubyPage = (codeOf) => (text, lines, out) => {
  const code = codeOf(text)
  classesIn(code, lines, (line, name) => out.use(line, name, 'const'))
  helped(code, lines, out)
  rendered(code, lines, out, '.')
  each(code, lines, LOADS, ([, names], line) => {
    for (const [, name] of names.matchAll(/['"]([^'"]+)['"]/g)) view(out, line, `asset:${name}`)
  })
}
export const erb = rubyPage(inErb)
export const haml = rubyPage(inLines)

// ---- PHP: Laravel's views by their dots, Symfony's by their paths, and the pages of Inertia

const dots = (name) => name.replace(/^\w+::/, '').replaceAll('.', '/')
const words = (name) => name.split('/').map((step) => step.replace(/(^|-)(\w)/g, (_, dash, letter) => letter.toUpperCase())).join('/')
const inertia = (name) => ['Pages', 'pages'].flatMap((folder) => ['vue', 'tsx', 'jsx', 'svelte'].map((end) => `${folder}/${name}.${end}`))
const INERTIA = /\b(?:Inertia::render|(?:Route::|->)inertia|inertia)\(\s*(?:\w+\s*,\s*|['"][^'"\n]*['"]\s*,\s*(?=['"]))?(['"])([\w./-]+)\1/g

// WordPress puts a page together from files of the theme: get_template_part('parts/content', 'page'), get_header().
const PARTS = /\bget_(?:template_part|(header|footer|sidebar))\(\s*(?:(['"])([\w./-]+)\2)?(?:\s*,\s*(['"])([\w-]+)\4)?/g

function php(text, lines, out) {
  each(text, lines, /\bview\(\s*(['"])([\w-]+(?:\.[\w-]+)*)\.(?:\1\s*\.|\{?\$)/g, ([, , name], line) => view(out, line, `${dots(name)}/*`))
  each(text, lines, /(?:\bview|\bView::make|\bRoute::view\(\s*['"][^'"\n]*['"]\s*,|->(?:view|markdown|text))\s*\(?\s*(['"])([\w.:-]+)\1/g, ([, , name], line) => view(out, line, dots(name)))
  each(text, lines, /(['"])@?((?:[\w.:-]+\/)*[\w.-]+\.twig)\1/g, ([, , name], line) => view(out, line, name, name.replace(/^[^/]*\//, '')))
  // render('blog/index.' . $format . '.twig') may be each of its forms.
  each(text, lines, /->render\w*\(\s*(['"])((?:[\w-]+\/)*[\w-]+)\.\1\s*\./g, ([, , name], line) => view(out, line, name))
  each(text, lines, INERTIA, ([, , name], line) => view(out, line, ...inertia(name)))
  each(text, lines, PARTS, ([, own, , name, , kind], line) => {
    const [first, more] = own ? [own, name] : [name, kind]
    if (first) view(out, line, ...(more ? [`${first}-${more}.php`] : []), `${first}.php`)
  })
  // Blade in a text, as tests have it.
  each(text, lines, /@(?:extends|include)\(\s*(['"])([\w.:/-]+)\1/g, ([, , name], line) => view(out, line, dots(name)))
  // A component of Livewire or of Blade shows the view that has its name.
  const [, sort, path] = /(?:^|\/)(Livewire|View\/Components)\/(.+)\.php$/.exec(out.path) ?? []
  if (path) view(out, 1, `${sort === 'Livewire' ? 'livewire' : 'components'}/${path.replace(/([a-z\d])([A-Z])/g, '$1-$2').toLowerCase()}`)
}

export function blade(text, lines, out) {
  each(text, lines, /@(?:extends|include(?:If|First|Isolated)?|component|each)\(\s*\[?\s*(['"])([\w.:/-]+)\1|@include(?:When|Unless)\([^'"\n]*,\s*(['"])([\w.:/-]+)\3/g, ([, , name, , other], line) => view(out, line, dots(name ?? other)))
  each(text, lines, /<x-(?!slot\b)([\w.-]+)(?!::)/g, ([, name], line) => view(out, line, `components/${dots(name)}`, `components/${dots(name)}/index`, `View/Components/${words(dots(name))}.php`))
  each(text, lines, /<livewire:([\w.-]+)|@livewire\(\s*['"]([\w.-]+)['"]/g, ([, name, other], line) => view(out, line, `Livewire/${words(dots(name ?? other))}.php`, `livewire/${dots(name ?? other)}`))
  each(text, lines, /@vite\(\s*(\[[^\]]*\]|['"][^'"\n]*['"])/g, ([, names], line) => {
    for (const [, name] of names.matchAll(/['"]([^'"]+)['"]/g)) view(out, line, `asset:${name}`)
  })
  // It names classes with all that stands before them: \App\Enums\Status::Open.
  each(text, lines, /(?<![\w\\$])\\?([A-Z]\w*(?:\\[A-Z]\w*)+)\b/g, ([, name], line) => out.use(line, name))
}

// ---- the templates of the others

// Those with tags: Django, Jinja, Twig, Nunjucks and Liquid, and what Hugo and Go write in two brackets.
export function tagged(text, lines, out) {
  each(text, lines, /\{%[-~]?\s*(?:extends|include(?:_relative)?|import|from|embed|use|form_theme|render|section|layout)\s+([^%\n]*(?:\n(?![^%\n]*\{%)[^%\n]*)*)/g, ([, said], line) => {
    const names = [...said.matchAll(/(['"])@?((?:[\w.:-]+\/)*[\w.-]+)\1/g)].map(([, , name]) => name)
    const [first] = names
    if (first && !/\bwith\b/.test(said.slice(0, said.indexOf(first)))) for (const name of [first, ...names.slice(1).filter((one) => /\.(?:html?|twig|j2|jinja2?|njk|liquid)$/.test(one))]) view(out, line, name, name.replace(/^[^/]*\//, ''))
    // Jekyll writes them bare: {% include head.html %}.
    else if (!first && /^[\w./-]+\.\w+/.test(said)) view(out, line, /^[\w./-]+/.exec(said)[0])
  })
  each(text, lines, /\{\{[-~]?\s*(?:include|source)\(\s*(['"])@?((?:[\w.:-]+\/)*[\w.-]+)\1/g, ([, , name], line) => view(out, line, name, name.replace(/^[^/]*\//, '')))
  each(text, lines, /<twig:([A-Z][\w:]*)/g, ([, name], line) => view(out, line, `components/${name.replaceAll(':', '/')}`))
  each(text, lines, /\{\{-?\s*(?:template|block|partial(?:Cached)?)\s+"([\w./-]+)"/g, ([, name], line) => view(out, line, name))
  each(text, lines, /\{\{-?\s*define\s+"([\w./-]+)"/g, ([, name]) => out.says.push(name))
  // Django: the tags a page brings, and what it loads.
  each(text, lines, /\{%\s*load\s+([\w \t]+?)\s*(?:from\s+(\w+)\s*)?%\}/g, ([, names, from], line) => {
    for (const name of from ? [from] : names.trim().split(/\s+/)) view(out, line, `templatetags/${name}.py`)
  })
  each(text, lines, /\{%\s*static\s+(['"])([\w./-]+)\1/g, ([, , name], line) => view(out, line, `asset:${name}`))
  // Thymeleaf fills in a part of another: th:replace="~{fragments/header :: menu}".
  each(text, lines, /~\{\s*([\w/-]+)\s*(?:::|\})|\bth:(?:replace|insert|include|substituteby)\s*=\s*"\s*([\w/-]+)\s*(?:::|")/g, ([, name, other], line) => view(out, line, name ?? other))
}
export const handlebars = (text, lines, out) => each(text, lines, /\{\{[~]?#?>\s*([\w./-]+)/g, ([, name], line) => view(out, line, name))
export const ejs = (text, lines, out) => each(text, lines, /<%[-_=]?\s*(?:await\s+)?include\s*\(?\s*(['"])([\w./-]+)\1/g, ([, , name], line) => view(out, line, `./${name}`, name))
export const pug = (text, lines, out) => each(text, lines, /^[ \t]*(?:extends|include(?::\w+)?)[ \t]+([\w./-]+)[ \t]*$/gm, ([, name], line) => view(out, line, name[0] === '/' ? name.slice(1) : `./${name}`))
export const jsp = (text, lines, out) => {
  each(text, lines, /<%@\s*include\s+file\s*=\s*"([^"\n]+)"|<jsp:include\s+page\s*=\s*"([^"\n${<]+)"|<#(?:include|import)\s+"([^"\n]+)"/g, ([, ...names], line) => {
    const name = names.find(Boolean)
    view(out, line, `./${name}`, name.replace(/^\//, ''))
  })
}
const component = (name) => [`Components/${name}/Default`, `Shared/Components/${name}/Default`]
// razor is what a page of ASP.NET says of others: its layout, parts of a page, and components.
export function razor(text, lines, out) {
  each(text, lines, /\bPartial(?:Async)?\(\s*"([\w./~-]+)"|<partial\s+name\s*=\s*"([\w./~-]+)"|\bLayout\s*=\s*"([\w./~-]+)"/g, ([, ...names], line) => {
    const name = names.find(Boolean).replace(/^[~/]+/, '')
    view(out, line, `./${name}`, name.includes('/') ? name : `Shared/${name}`)
  })
  each(text, lines, /\bComponent\.InvokeAsync\(\s*"(\w+)"/g, ([, name], line) => view(out, line, ...component(name)))
}

// ---- who shows them, in the other languages

const js = (text, lines, out) => each(text, lines, /(?:\b(?:res|reply|response|rep|ctx)\.(?:render|view|viewAsync)|@Render)\(\s*(['"`])([\w./-]+)\1/g, ([, , name], line) => view(out, line, name))
const python = (text, lines, out) => {
  each(text, lines, /(['"])((?:[\w.-]+\/)*[\w-]+(?:\.[\w-]+)*\.(?:html?|jinja2?|j2|txt|xml|mjml))\1/g, ([, , name], line) => view(out, line, name))
  each(text, lines, INERTIA, ([, , name], line) => view(out, line, ...inertia(name)))
}
const go = (text, lines, out) => {
  each(text, lines, /(["`])((?:[\w.-]+\/)*[\w-]+(?:\.[\w-]+)*\.(?:html?|gohtml|tmpl))\1/g, ([, , name], line) => view(out, line, name))
  // const tplHome templates.TplName = "home"
  each(text, lines, /\b[tT]pl\w*[ \t]+(?:[\w.]+[ \t]+)?=[ \t]*"([\w/-]+)"/g, ([, name], line) => view(out, line, name))
}
const java = (text, lines, out) => {
  if (/@Controller\b/.test(text)) each(text, lines, /(?:\breturn|=)\s+"((?:[\w-]+\/)*[\w-]+)"\s*(?:;|$)/gm, ([, name], line) => view(out, line, name))
  each(text, lines, /\b(?:ModelAndView|setViewName)\(\s*"((?:[\w-]+\/)*[\w-]+)"/g, ([, name], line) => view(out, line, name))
}
function csharp(text, lines, out) {
  const [, place] = /(?:^|\/)(\w+)Controller\.cs$/.exec(out.path) ?? []
  if (place) {
    each(text, lines, /^[ \t]*public[ \t]+(?:(?:virtual|override|async|static)[ \t]+)*(?:[\w.]*Task[ \t]*<[ \t]*)?(?:I?ActionResult|ViewResult|PartialViewResult)(?:<[^>\n]*>)?[ \t]*>?[ \t]+(\w+)[ \t]*\(/gm, ([, name], line) => view(out, line, `${place}/${name}`))
    each(text, lines, /\b(?:Partial)?View\(\s*"([\w./~-]+)"/g, ([, name], line) => (name.includes('/') ? view(out, line, name.replace(/^[~/]+(?:Views\/)?/, '')) : view(out, line, `${place}/${name}`, `Shared/${name}`)))
  }
  each(text, lines, /\bclass\s+(\w+)ViewComponent\b/g, ([, name], line) => view(out, line, ...component(name)))
}
function elixir(text, lines, out) {
  const [, place] = /(?:^|\/)(\w+)_controller\.ex$/.exec(out.path) ?? []
  if (place) each(text, lines, /\brender(?:\(\s*conn\s*,|!?\(\s*)\s*(?::(\w+)|"(\w+)\.\w+")/g, ([, name, old], line) => view(out, line, `./${place}_html/${name ?? old}`, `${place}/${name ?? old}`))
  each(text, lines, /\bembed_templates\s*\(?\s*"([\w/-]+)\/\*/g, ([, folder], line) => view(out, line, `./${folder}/*`))
  each(text, lines, /^\s*use\s+[\w.]+\s*,\s*:live_(?:view|component)\b|^\s*use\s+Phoenix\.Live(?:View|Component)\b/gm, (_, line) => view(out, line, `./${stem(out.path)}`))
}

const SAYS = { rb: ruby, php, js, ts: js, py: python, go, java, kt: java, groovy: java, scala: java, cs: csharp, razor, ex: elixir }
// views tells which of them a file of code shows.
export const views = (language, text, lines, out) => SAYS[language]?.(text, lines, out)
