// markdown.js: a text written in Markdown, as elements. <fd-markdown> (elements.js) is this module on a page.
// It reads what people write on GitHub: headings, lists in lists, tasks, tables, quotes, alerts, code, notes,
// pictures, links and bare addresses. The elements are made one by one and words are set as text, so a text from
// anywhere is safe to show: no script, no style, and no link but http, https and mailto comes through.
//
//   element.append(...markdown(text, { comment: true, picture, reference }))
//
// comment: a new line is a new line, as in GitHub's comments, and the tags people write there are drawn
//   (details, img, table, kbd, sub, br ...); of any other tag only the words stay. Without it a tag is text.
// picture(address): where a picture is loaded from, or a promise of it; null draws a link in its place. A page
//   of an extension loads nothing from another host, so it fetches the picture itself (forge.net.fetch).
// reference({kind, ...}): what @ada (person), #12 (issue), a commit's number or a bare address stands for:
//   {href, title, text, ref}, or null for plain words. A press tells the page first (elements.js, 'reference').
// link(address): an address that is not whole, made whole, or null.
// tasks: the boxes of a task list can be ticked; each carries data-line, the line of the text it is on.
//
// A text may come from a stranger, so no text takes long to read: every search looks at a part once or is
// bounded, and what is nested too deep shows as it is written.

const DEEP = 24 // how many blocks, tags and links may stand in one another
const EMPHASES = 8 // and how many emphases
const LONG = 2000 // the longest address or title of a link
const RUNS = 6000 // the most pieces between which emphasis is looked for

const BLANK = /^\s*$/
const FENCE = /^( {0,3})(`{3,}(?!`)(?=[^`]*$)|~{3,})[ \t]*(\S*)/
const HEADING = /^ {0,3}(#{1,6})([ \t].*)?$/
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const QUOTE = /^ {0,3}> ?/
const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])( +|$)/
const UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/
const DIVIDER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/
const DEFINED = /^ {0,3}\[([^\]\n]{1,200})\]:[ \t]*<?([^\s>]+)>?(?:[ \t]+(?:"([^"]*)"|'([^']*)'|\(([^)]*)\)))?[ \t]*$/
const NOTE = /^ {0,3}\[\^([^\]\s]{1,60})\]:[ \t]?(.*)$/
const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i
const TASK = /^\[([ xX])\](?=\s|$)[ \t]*/
const TAGGED = /^ {0,3}<(\/?)([a-z][a-z0-9]*)(?=[\s>/]|$)/i
const ATTRIBUTE = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z_:][\w:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/y
const ENTITY = /&(#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/
const OUTSIDE = /^(https?:\/\/|mailto:)/i
const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const SPACE = /\s/
const SIGN = /[\p{P}\p{S}]/u

const LEFTWARD = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/ // Hebrew, Arabic and their like

const names = (text) => new Set(text.split(' '))
// The tags of a comment that begin a block, which goes to the next empty line.
const BLOCKS = names('address article aside blockquote center dd details div dl dt figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main nav ol p picture pre section table tbody td tfoot th thead tr ul')
// The tags drawn as they are; h1 to h6 come one lower, since the page has a title of its own.
const DRAWN = names('b blockquote br code dd del details dl dt em hr i ins kbd li ol p pre q s samp strong sub summary sup table tbody td tfoot th thead tr ul var')
// The tags whose words do not show either.
const SILENT = names('audio canvas embed form head iframe input math noscript object script select style svg template textarea title video')
const BARE = names('br hr img source wbr')
// Of these the words show. What is no tag of HTML at all, as in Array<string>, stays as it is written.
const PLAIN = names('a abbr bdi big cite dfn font mark picture rp rt ruby small span strike time tt u')
// The blocks that can run from right to left. The items of a list go with the list.
const WAYS = names('blockquote dd dt h2 h3 h4 h5 h6 ol p summary td th ul')
const isTag = (name) => [DRAWN, BLOCKS, SILENT, BARE, PLAIN].some((set) => set.has(name))
const isBlock = (tag) => !!tag && BLOCKS.has(tag[2].toLowerCase())

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»', larr: '←', rarr: '→', uarr: '↑', darr: '↓', harr: '↔', times: '×', middot: '·', bull: '•', check: '✓', deg: '°' }
// The few of GitHub's :names: that come up in pull requests; any other stays as it is written.
const EMOJI = { '+1': '👍', '-1': '👎', tada: '🎉', rocket: '🚀', warning: '⚠️', white_check_mark: '✅', heavy_check_mark: '✔️', x: '❌', bug: '🐛', sparkles: '✨', fire: '🔥', eyes: '👀', heart: '❤️', smile: '😄', thinking: '🤔', construction: '🚧', memo: '📝', bulb: '💡', lock: '🔒', zap: '⚡', recycle: '♻️', wrench: '🔧', package: '📦', art: '🎨', boom: '💥', pray: '🙏', wave: '👋', clap: '👏', ship: '🚢', red_circle: '🔴', green_circle: '🟢', yellow_circle: '🟡', information_source: 'ℹ️', question: '❓', exclamation: '❗', point_right: '👉', arrow_right: '➡️' }

export function markdown(text, options = {}) {
  const lines = String(text)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line, at) => ({ at, text: line.replace(/^[ \t]+/, (space) => space.replace(/\t/g, '    ')) }))
  const nodes = new Reader(options).all(lines)
  // With letters that run from right to left in it, each block runs the way its own first letter does.
  if (LEFTWARD.test(text)) for (const node of nodes) for (const block of [node, ...node.querySelectorAll('*')]) if (WAYS.has(block.localName)) block.dir = 'auto'
  return nodes
}

// tick is the text with the box on a line ticked or not; 'task' of <fd-markdown> tells the line.
export function tick(text, line, on) {
  const lines = String(text).split('\n')
  if (lines[line] !== undefined) lines[line] = lines[line].replace(/\[[ xX]\]/, on ? '[x]' : '[ ]')
  return lines.join('\n')
}

// tasksIn counts the boxes of a text and how many are ticked.
export function tasksIn(text) {
  let fence = null
  let [all, done] = [0, 0]
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (fence ? closes(line, fence) : FENCE.test(line)) fence = fence ? null : FENCE.exec(line)
    const box = !fence && /^[ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]+\[([ xX])\](?=\s|$)/.exec(line)
    if (!box) continue
    all++
    if (box[1] !== ' ') done++
  }
  return { all, done }
}

class Reader {
  constructor(options) {
    this.options = options
    this.links = new Map() // [name]: its address
    this.notes = new Map() // [^name]: its lines
    this.noted = [] // the notes the text names, in order
    this.depth = 0
  }

  all(lines) {
    const nodes = this.blocks(this.define(lines))
    if (!this.noted.length) return nodes
    const list = make('ol')
    // A note may name another, which then joins the list.
    for (let i = 0; i < this.noted.length; i++) list.append(make('li', {}, ...unwrapped(this.blocks(this.notes.get(this.noted[i])))))
    return [...nodes, make('section', { class: 'fd-notes' }, list)]
  }

  // define takes the definitions of links and notes out of the lines, but not out of code.
  define(lines) {
    const kept = []
    let fence = null
    for (let i = 0; i < lines.length; i++) {
      const { at, text } = lines[i]
      const mark = FENCE.exec(text)
      const note = !fence && !mark && NOTE.exec(text)
      const link = !fence && !mark && !note && DEFINED.exec(text)
      if (fence ? closes(text, fence) : mark) fence = fence ? null : mark
      if (note) {
        const own = [{ at, text: note[2] }]
        const further = (n) => /^ {2,}\S/.test(lines[n]?.text ?? '')
        while (further(i + 1) || (lines[i + 1] && BLANK.test(lines[i + 1].text) && further(i + 2))) own.push({ at: lines[++i].at, text: lines[i].text.trimStart() })
        this.notes.set(label(note[1]), own)
      } else if (link) {
        if (!this.links.has(label(link[1]))) this.links.set(label(link[1]), { address: link[2], title: link[3] ?? link[4] ?? link[5] })
      } else kept.push(lines[i])
    }
    return kept
  }

  // within goes one step in; past DEEP the answer is what is there, as plain words.
  within(work, instead) {
    if (this.depth >= DEEP) return instead()
    this.depth++
    try {
      return work()
    } finally {
      this.depth--
    }
  }

  // ---- blocks

  blocks(lines) {
    return this.within(
      () => this.read(lines),
      () => [make('p', {}, lines.map(({ text }) => text).join(' '))],
    )
  }

  read(lines) {
    const nodes = []
    for (let i = 0; i < lines.length; ) {
      if (BLANK.test(lines[i].text)) {
        i++
        continue
      }
      // Each answers what it made and the line after it, or nothing when the lines are not its kind.
      const [made, next] = this.code(lines, i) ?? this.heading(lines, i) ?? this.quote(lines, i) ?? this.list(lines, i) ?? this.table(lines, i) ?? this.tagged(lines, i) ?? this.words(lines, i)
      nodes.push(...made)
      i = next
    }
    return nodes
  }

  // starts says whether a line begins something of its own, which ends the words before it.
  starts({ text }) {
    if (FENCE.test(text) || HEADING.test(text) || RULE.test(text) || QUOTE.test(text)) return true
    const item = ITEM.exec(text)
    // Of a list with numbers only the first may do so: a year at the start of a line stays a year.
    if (item && item[3] && (!/\d/.test(item[2]) || /^1[.)]$/.test(item[2]))) return true
    return !!this.options.comment && (/^ {0,3}<!--/.test(text) || isBlock(TAGGED.exec(text)))
  }

  code(lines, i) {
    const fence = FENCE.exec(lines[i].text)
    const own = []
    let j = i
    if (fence) {
      const indent = new RegExp(`^ {0,${fence[1].length}}`)
      for (j++; j < lines.length && !closes(lines[j].text, fence); j++) own.push(lines[j].text.replace(indent, ''))
      return [[codeOf(own.join('\n'), fence[3])], j + 1]
    }
    if (indentOf(lines[i].text) < 4) return null
    for (; j < lines.length && (indentOf(lines[j].text) >= 4 || BLANK.test(lines[j].text)); j++) own.push(lines[j].text.slice(4))
    return [[codeOf(own.join('\n').trimEnd())], j]
  }

  heading(lines, i) {
    const { text } = lines[i]
    if (RULE.test(text)) return [[make('hr')], i + 1]
    const found = HEADING.exec(text)
    if (!found) return null
    const words = (found[2] ?? '').trim().replace(/(^|[ \t])#+$/, '')
    return [[make(`h${Math.min(6, found[1].length + 1)}`, {}, ...this.inline(words.trimEnd()))], i + 1]
  }

  quote(lines, i) {
    if (!QUOTE.test(lines[i].text)) return null
    const own = []
    let j = i
    for (; j < lines.length; j++) {
      const { at, text } = lines[j]
      if (QUOTE.test(text)) own.push({ at, text: text.replace(QUOTE, '') })
      else if (BLANK.test(text) || BLANK.test(own.at(-1).text) || this.starts(lines[j])) break
      else own.push(lines[j]) // the words go on without their sign
    }
    const alert = ALERT.exec(own[0].text.trim())
    if (!alert) return [[make('blockquote', {}, ...this.blocks(own))], j]
    const kind = alert[1].toLowerCase()
    const title = make('p', { class: 'fd-alert-title' }, kind[0].toUpperCase() + kind.slice(1))
    return [[make('div', { class: 'fd-alert', role: 'note', 'data-kind': kind }, title, ...this.blocks(own.slice(1)))], j]
  }

  list(lines, i) {
    const first = ITEM.exec(lines[i].text)
    if (!first) return null
    const numbered = /\d/.test(first[2])
    const next = (text) => {
      const sign = ITEM.exec(text)
      return sign && /\d/.test(sign[2]) === numbered && !RULE.test(text) ? sign : null
    }
    const items = []
    let loose = false // an empty line between two items, or in one, sets them apart
    let j = i
    for (let sign = first; sign; sign = j < lines.length ? next(lines[j].text) : null) {
      const base = sign[1].length
      // The words begin after the sign; with five spaces and more they are code.
      const inner = base + sign[2].length + (sign[3] && sign[3].length < 5 ? sign[3].length : 1)
      // Further in is in the item. By two spaces too: so most people write a list in a numbered one.
      const isIn = (text) => indentOf(text) >= inner || (indentOf(text) >= base + 2 && !next(text))
      const own = [{ at: lines[j].at, text: lines[j].text.slice(inner) }]
      let fence = FENCE.exec(own[0].text)
      let open = !BLANK.test(own[0].text) // whether words may go on without being further in
      for (j++; j < lines.length; j++) {
        const { at, text } = lines[j]
        if (BLANK.test(text)) {
          let after = j
          while (after < lines.length && BLANK.test(lines[after].text)) after++
          if (after === lines.length || !isIn(lines[after].text)) {
            loose ||= after < lines.length && !!next(lines[after].text)
            j = after
            break
          }
          loose ||= !fence && !ITEM.test(lines[after].text.trimStart())
          for (; j < after; j++) own.push({ at: lines[j].at, text: '' })
          j--
          open = false
        } else if (isIn(text)) {
          const line = text.slice(Math.min(indentOf(text), inner))
          if (fence ? closes(line, fence) : FENCE.test(line)) fence = fence ? null : FENCE.exec(line)
          own.push({ at, text: line })
          open = true
        } else if (!open || ITEM.test(text) || this.starts(lines[j])) break
        else own.push({ at, text: text.trimStart() })
      }
      items.push(own)
    }
    const from = numbered ? parseInt(first[2], 10) : 1
    return [[make(numbered ? 'ol' : 'ul', { start: from === 1 ? null : from }, ...items.map((own) => this.item(own, loose)))], j]
  }

  item(lines, loose) {
    const contents = (own) => (loose ? this.blocks(own) : unwrapped(this.blocks(own)))
    const [{ at, text }, ...rest] = lines
    const task = TASK.exec(text)
    if (!task) return make('li', {}, ...contents(lines))
    const words = text.slice(task[0].length)
    const box = make('input', { type: 'checkbox', checked: task[1] !== ' ', disabled: !this.options.tasks, 'data-line': at, 'aria-label': plain(words) || 'A task' })
    return make('li', { class: 'fd-task' }, box, ...contents([{ at, text: words }, ...rest]))
  }

  // tableAt is how the columns of a table stand that begins on a line, or null.
  tableAt(lines, i) {
    if (!lines[i].text.includes('|') || !lines[i + 1] || !DIVIDER.test(lines[i + 1].text)) return null
    const sides = cells(lines[i + 1].text).map((cell) => (/^:-+:$/.test(cell) ? 'center' : /-:$/.test(cell) ? 'right' : null))
    return cells(lines[i].text).length === sides.length ? sides : null
  }

  table(lines, i) {
    const sides = this.tableAt(lines, i)
    if (!sides) return null
    const row = ({ text }, tag) => {
      const own = cells(text).slice(0, sides.length)
      return make('tr', {}, ...own.map((cell, n) => make(tag, { 'data-align': sides[n], scope: tag === 'th' ? 'col' : null }, ...this.inline(cell))))
    }
    const rows = []
    let j = i + 2
    for (; j < lines.length && !BLANK.test(lines[j].text) && !this.starts(lines[j]); j++) rows.push(row(lines[j], 'td'))
    return [[boxed(make('table', {}, make('thead', {}, row(lines[i], 'th')), make('tbody', {}, ...rows)))], j]
  }

  // tagged is a block of a comment that begins with a tag: what folds, what is hidden, a table, or the lines
  // up to the next empty one.
  tagged(lines, i) {
    if (!this.options.comment) return null
    if (/^ {0,3}<!--/.test(lines[i].text)) {
      let j = i
      while (j < lines.length && !lines[j].text.includes('-->')) j++
      if (j === lines.length) return [[], j]
      const { at, text } = lines[j]
      return [this.blocks([{ at, text: text.slice(text.indexOf('-->') + 3) }]), j + 1]
    }
    const tag = TAGGED.exec(lines[i].text)
    if (!isBlock(tag)) return null
    const name = tag[2].toLowerCase()
    if (name === 'details' && !tag[1]) return this.folded(lines, i)
    let j = i
    if (name === 'table' || name === 'pre') {
      const end = new RegExp(`</${name}\\s*>`, 'i')
      while (j < lines.length && !end.test(lines[j].text)) j++
    }
    while (j + 1 < lines.length && !BLANK.test(lines[j + 1].text)) j++
    return [this.tags(lines.slice(i, j + 1).map(({ text }) => text).join('\n')), j + 1]
  }

  // folded is a <details>: its title, and what is in it as Markdown again.
  folded(lines, i) {
    const own = []
    let depth = 1
    let j = i
    for (; j < lines.length && depth; j++) {
      const { at, text } = lines[j]
      const from = j === i ? text.indexOf('>') + 1 || text.length : 0
      let end = text.length
      for (const mark of text.slice(from).matchAll(/<(\/?)details\b/gi)) {
        depth += mark[1] ? -1 : 1
        if (depth) continue
        end = from + mark.index
        break
      }
      own.push({ at, text: text.slice(from, end) })
    }
    // What is left after the title keeps the number of each line, for its tasks.
    const summary = /^\s*<summary\b[^>]*>([\s\S]*?)<\/summary\s*>/i.exec(own.map(({ text }) => text).join('\n'))
    const title = summary?.[0].split('\n') ?? ['']
    const rest = own.slice(title.length - 1)
    rest[0] = { at: rest[0].at, text: rest[0].text.slice(title.at(-1).length) }
    const open = /^ {0,3}<details\b[^>]*\sopen\b/i.test(lines[i].text)
    return [[make('details', { open }, make('summary', {}, ...(summary ? this.inline(summary[1].trim()) : ['Details'])), ...this.blocks(rest))], j]
  }

  words(lines, i) {
    const own = [lines[i].text.trim()]
    const inOne = () => this.inline(own.join('\n'))
    let j = i + 1
    for (; j < lines.length && !BLANK.test(lines[j].text); j++) {
      const under = UNDERLINE.exec(lines[j].text)
      if (under) return [[make(under[1][0] === '=' ? 'h2' : 'h3', {}, ...inOne())], j + 1]
      if (this.starts(lines[j]) || this.tableAt(lines, j)) break
      // Two spaces at the end of a line are a new line, so they stay.
      if (lines[j - 1].text.endsWith('  ')) own[own.length - 1] += '  '
      own.push(lines[j].text.trim())
    }
    return [[make('p', {}, ...inOne())], j]
  }

  // ---- words

  // inline is a text's words as nodes: code, emphasis, links, pictures and what the page knows by name.
  // linked is for the words of a link, in which there is no other.
  inline(source, linked = false) {
    return this.within(
      () => emphasis(this.pieces(source, linked)),
      () => [source],
    )
  }

  // pieces are the nodes and the texts of a source, and the runs of * _ ~ that may turn out to be emphasis.
  pieces(source, linked) {
    const { comment, reference } = this.options
    const parts = []
    const dead = new Set() // the ticks and the tags that nothing further on ends
    let ends = null // where each [ of the source ends, once one is met
    let words = ''
    let i = 0
    const put = (end, ...nodes) => {
      if (words) parts.push(words)
      words = ''
      parts.push(...nodes)
      i = end
    }
    const say = (text, length = text.length) => {
      words += text
      i += length
    }
    const at = (pattern) => {
      pattern.lastIndex = i
      return pattern.exec(source)
    }
    while (i < source.length) {
      const c = source[i]
      const before = source[i - 1] ?? ''
      if (c === '\\') {
        const next = source[i + 1] ?? ''
        if (next === '\n') put(i + 2, make('br'))
        else if (/[!-/:-@[-`{-~]/.test(next)) say(next, 2)
        else say(c)
      } else if (c === ' ' || c === '\n') {
        const [space] = at(/ *\n? */y)
        const line = space.indexOf('\n')
        if (line < 0) say(space)
        else if (comment || line > 1) put(i + space.length, make('br'))
        else say('\n', space.length)
      } else if (c === '`') {
        const code = codeAt(source, i, dead)
        if (code) put(code.end, make('code', {}, code.text))
        else say(at(/`+/y)[0])
      } else if (c === '&') {
        const found = ENTITY.exec(source.slice(i, i + 34))
        if (found?.index === 0) say(entity(found), found[0].length)
        else say(c)
      } else if (c === '[' || (c === '!' && source[i + 1] === '[')) {
        ends ??= brackets(source)
        const from = c === '!' ? i + 1 : i
        const note = c === '[' && at(/\[\^([^\]\s]{1,60})\]/y)
        const link = (c === '!' || !linked) && this.linkAt(source, from, ends.get(from))
        if (note && this.notes.has(label(note[1]))) put(i + note[0].length, make('sup', { class: 'fd-note' }, String(this.note(label(note[1])))))
        else if (!link) say(c)
        else if (c === '!') put(link.end, this.picture(link.address, plain(link.text), { title: link.title }))
        else put(link.end, ...this.link(link.address, this.inline(link.text, true), link.title))
      } else if (c === '<') {
        const address = at(/<((?:https?:\/\/|mailto:)[^\s<>]+)>/iy)
        const tag = !address && comment && this.tagAt(source, i, linked, dead)
        if (address) put(i + address[0].length, ...this.link(address[1], [address[1].replace(/^mailto:/i, '')]))
        else if (tag) put(tag.end, ...tag.nodes)
        else say(c)
      } else if (c === '*' || c === '_' || c === '~') {
        const run = runAt(source, i)
        if (c === '~' && run.count > 2) say(c.repeat(run.count))
        else put(i + run.count, run)
      } else if (c === ':' && comment && !/\w/.test(before)) {
        const name = at(/:([a-z0-9_+-]{1,30}):/y)
        if (name && Object.hasOwn(EMOJI, name[1])) say(EMOJI[name[1]], name[0].length)
        else say(c)
      } else {
        const free = !linked && !/[\w/@#`-]/.test(before)
        const address = free && (c === 'h' || c === 'w') ? addressAt(source, i) : ''
        const name = free && !address && reference && /[\w@#]/.test(c) && this.named(source, i)
        if (address) {
          const known = reference?.({ kind: 'address', address })
          put(i + address.length, ...(known ? [refTo(known, address)] : this.link(address.startsWith('www.') ? `https://${address}` : address, [address])))
        } else if (name) put(name.end, name.node)
        else say(at(/[a-zA-Z0-9][a-zA-Z0-9.-]*/y)?.[0] ?? c) // a whole word: nothing begins in the middle of one
      }
    }
    put(i)
    return parts
  }

  // note is the number of a note: they count as the text names them.
  note(name) {
    if (!this.noted.includes(name)) this.noted.push(name)
    return this.noted.indexOf(name) + 1
  }

  // named is @ada, #12, acme/shop#12 or a commit's number, where the page knows what it stands for.
  named(source, i) {
    const kinds = [
      [/@([a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38})(?![a-zA-Z0-9/-])/y, (m) => ({ kind: 'person', login: m[1] })],
      [/(?:([\w-]{1,60}\/[\w.-]{1,100}))?#(\d{1,8})(?![a-zA-Z0-9])/y, (m) => ({ kind: 'issue', repo: m[1] ?? null, number: Number(m[2]) })],
      [/[0-9a-f]{7,40}(?![a-zA-Z0-9-])/y, (m) => ({ kind: 'commit', sha: m[0] })],
    ]
    for (const [pattern, meant] of kinds) {
      pattern.lastIndex = i
      const m = pattern.exec(source)
      const known = m && this.options.reference(meant(m))
      if (known) return { node: refTo({ ref: meant(m), ...known }, m[0]), end: i + m[0].length }
    }
    return null
  }

  // linkAt reads [words](address "title"), [words][name] or [name], from its bracket to where that ends.
  linkAt(source, i, close) {
    if (close === undefined) return null
    const text = source.slice(i + 1, close)
    const target = source[close + 1] === '(' ? targetAt(source, close + 1) : null
    if (target) return { text, ...target }
    const pattern = /\[([^\]\n]{0,200})\]/y
    pattern.lastIndex = close + 1
    const named = pattern.exec(source)
    const name = named?.[1] || text
    const defined = name.length <= 200 && this.links.get(label(name))
    return defined ? { text, ...defined, end: close + 1 + (named?.[0].length ?? 0) } : null
  }

  // link is words that open an address; only the words, where a browser should not follow it.
  link(address, words, title) {
    const whole = OUTSIDE.test(address) ? address : this.options.link?.(address)
    if (!whole || !OUTSIDE.test(whole)) return words
    return [make('a', { href: whole, title: title || null, 'data-outside': true }, ...words.map((node) => (node.tagName === 'A' ? make('span', { class: 'fd-picture' }, ...node.childNodes) : node)))]
  }

  picture(address, alt, { title, width, height } = {}) {
    const whole = address.startsWith('//') ? `https:${address}` : SCHEME.test(address) ? address : (this.options.link?.(address) ?? address)
    const image = make('img', { alt, title: title || null, width: pixels(width), height: pixels(height) })
    if (!/^https?:/i.test(whole)) {
      // One of the page's own, or bytes it holds.
      if (SCHEME.test(whole) && !/^(blob:|data:image\/)/i.test(whole)) return document.createTextNode(alt)
      image.src = whole
      return image
    }
    const instead = (linked) => make(linked ? 'span' : 'a', { class: 'fd-picture', href: linked ? null : whole, 'data-outside': !linked }, alt || 'A picture')
    const asked = this.options.picture?.(whole)
    if (!asked) return instead(false)
    const waits = make('span', { class: 'fd-picture', 'data-waits': true }, alt || 'A picture')
    const fail = () => waits.replaceWith(instead(!!waits.closest('a')))
    const show = (src) => {
      image.onload = () => waits.replaceWith(image)
      image.onerror = fail
      image.dataset.address = whole
      image.src = src
    }
    Promise.resolve(asked)
      .then((src) => (src ? show(src) : fail()))
      .catch(fail)
    return waits
  }

  // ---- the tags of a comment

  // tagAt reads one tag among words, with all up to its end: <kbd>Ctrl</kbd>, <br>, <img src="…">.
  tagAt(source, i, linked, dead) {
    if (source.startsWith('<!--', i)) {
      const end = source.indexOf('-->', i)
      return { nodes: [], end: end < 0 ? source.length : end + 3 }
    }
    TAG.lastIndex = i
    const tag = TAG.exec(source)
    const name = tag?.[2].toLowerCase()
    if (!tag || !isTag(name)) return null
    const after = i + tag[0].length
    if (tag[1]) return { nodes: [], end: after } // the end of a tag that never began
    if (BARE.has(name)) return { nodes: this.drawn(name, attributesOf(tag[3]), []), end: after }
    const end = new RegExp(`</${name}\\s*>`, 'gi')
    end.lastIndex = after
    const close = dead.has(name) ? null : end.exec(source)
    if (!close) {
      dead.add(name)
      return { nodes: [], end: after }
    }
    const stop = close.index + close[0].length
    if (SILENT.has(name)) return { nodes: [], end: stop }
    if (name === 'picture') return { nodes: this.tags(source.slice(i, stop)), end: stop }
    return { nodes: this.drawn(name, attributesOf(tag[3]), this.inline(source.slice(after, close.index), linked || name === 'a')), end: stop }
  }

  // tags draws a piece of HTML. The browser reads it into a document of its own, where nothing runs or loads,
  // and what may show is made again here.
  tags(source) {
    const { body } = new DOMParser().parseFromString(source, 'text/html')
    const copied = (node) => {
      if (node.nodeType === 3) return [node.data]
      if (node.nodeType !== 1 || SILENT.has(node.localName)) return []
      if (node.localName === 'picture') return copied(pictured(node))
      const attributes = Object.fromEntries([...node.attributes].map(({ name, value }) => [name, value]))
      return this.drawn(node.localName, attributes, [...node.childNodes].flatMap(copied))
    }
    return [...body.childNodes].flatMap(copied).filter((node) => typeof node !== 'string' || node.trim())
  }

  drawn(name, attributes, children) {
    if (name === 'img') return attributes.src ? [this.picture(attributes.src, attributes.alt ?? '', attributes)] : []
    if (name === 'a') return attributes.href ? this.link(attributes.href, children, attributes.title) : children
    if (name === 'p' && !children.length) return []
    const side = name === 'center' ? 'center' : (/^(center|right)$/i.exec(attributes.align ?? '')?.[0].toLowerCase() ?? null)
    const heading = /^h([1-6])$/.exec(name)
    if (heading) return [make(`h${Math.min(6, Number(heading[1]) + 1)}`, { 'data-align': side }, ...children)]
    if (name === 'div' || name === 'center' || name === 'figure') return [make('div', { 'data-align': side }, ...children)]
    if (!DRAWN.has(name)) return children
    const number = (value) => (/^\d{1,3}$/.test(value ?? '') ? value : null)
    const own = { colspan: number(attributes.colspan), rowspan: number(attributes.rowspan), open: name === 'details' && 'open' in attributes, start: name === 'ol' ? number(attributes.start) : null }
    const node = make(name, { 'data-align': side, ...own }, ...children)
    return [name === 'table' ? boxed(node) : node]
  }
}

// ---- making

function make(tag, attributes = {}, ...children) {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) if (value !== undefined && value !== null && value !== false) node.setAttribute(name, value === true ? '' : value)
  node.append(...children)
  return node
}

const boxed = (table) => make('div', { class: 'fd-table-box', tabindex: '0', role: 'group', 'aria-label': 'Table' }, table)
// unwrapped are blocks without the paragraphs around their words, as in a list whose items stand close.
const unwrapped = (nodes) => nodes.flatMap((node) => (node.tagName === 'P' ? [...node.childNodes] : [node]))

function codeOf(text, language) {
  const code = make('code', { 'data-language': language || null })
  if (/^(diff|patch)$/i.test(language ?? '')) {
    const kind = (line) => (/^(\+\+\+|---|diff |index |@@)/.test(line) ? 'hunk' : line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : null)
    code.append(...text.split('\n').map((line) => make('span', { 'data-line': kind(line) }, `${line}\n`)))
  } else code.append(text)
  return make('div', { class: 'fd-code' }, make('pre', { tabindex: '0' }, code), make('button', { type: 'button', class: 'fd-copy', 'aria-label': 'Copy this code' }, 'Copy'))
}

// refTo is a link to something the page knows; ref says what, for the page that a press tells first.
function refTo({ href, title, text, ref }, words) {
  return make('a', { href, title: title || null, 'data-outside': true, 'data-ref': ref ? JSON.stringify(ref) : null }, text ?? words)
}

// ---- small readings

const indentOf = (text) => text.length - text.trimStart().length
const label = (text) => text.trim().replace(/\s+/g, ' ').toLowerCase()
const pixels = (value) => (/^\d{1,4}(px)?$/.test(value ?? '') ? parseInt(value, 10) : null)
const attributesOf = (text) => Object.fromEntries([...text.matchAll(ATTRIBUTE)].map((m) => [m[1].toLowerCase(), readable(m[2] ?? m[3] ?? m[4] ?? '')]))

// closes says whether a line ends a fence: as many of its signs, or more, and nothing else.
function closes(text, [, , sign]) {
  const own = text.trim()
  return own.length >= sign.length && indentOf(text) < 4 && own === sign[0].repeat(own.length)
}

function entity([all, name]) {
  if (name[0] !== '#') return Object.hasOwn(NAMED, name) ? NAMED[name] : all
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
  return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '\ufffd'
}

// readable is an address or an attribute without its escapes.
const readable = (text) => text.replace(/\\([!-/:-@[-`{-~])/g, '$1').replace(new RegExp(ENTITY, 'g'), (...m) => entity(m))

// plain is a text without its signs, for what a picture shows and a task is called.
const plain = (text) => text.slice(0, 300).replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]*>/g, '').replace(/[*_`~]+/g, '').trim()

// cells are the ones of a table's row, cut at each | that is not escaped.
function cells(text) {
  const row = text.trim().replace(/^\|/, '').replace(/(^|[^\\])\|$/, '$1')
  return row.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'))
}

// codeAt reads `code` from its first tick on: as many ticks end it as began it. dead keeps the counts of
// ticks that nothing further on ends, so that no text is searched twice for the same.
function codeAt(source, i, dead) {
  let from = i
  while (source[from] === '`') from++
  const sign = source.slice(i, from)
  let end = dead.has(sign.length) ? -1 : source.indexOf(sign, from)
  while (end >= 0) {
    let after = end
    while (source[after] === '`') after++
    if (after - end === sign.length) {
      const text = source.slice(from, end).replace(/\n/g, ' ')
      return { text: text.length > 2 && text[0] === ' ' && text.at(-1) === ' ' && text.trim() ? text.slice(1, -1) : text, end: after }
    }
    end = source.indexOf(sign, after)
  }
  dead.add(sign.length)
  return null
}

// brackets says for each [ of a source where it ends; what is escaped or in code does not count.
function brackets(source) {
  const ends = new Map()
  const open = []
  const dead = new Set()
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (c === '\\') i++
    else if (c === '[') open.push(i)
    else if (c === ']' && open.length) ends.set(open.pop(), i)
    else if (c === '`') {
      const code = codeAt(source, i, dead)
      if (code) i = code.end - 1
      else while (source[i + 1] === '`') i++
    }
  }
  return ends
}

// targetAt reads (address "title") from its bracket on.
function targetAt(source, from) {
  let at = from + 1
  const skip = () => {
    const start = at
    while (at < source.length && source[at] <= ' ') at++
    return at > start
  }
  // The text up to a sign, which is passed too.
  const until = (sign) => {
    const start = ++at
    while (at < source.length && at < start + LONG && source[at] !== sign) at += source[at] === '\\' ? 2 : 1
    return source[at] === sign ? readable(source.slice(start, at++)) : null
  }
  skip()
  let address
  if (source[at] === '<') address = until('>')
  else {
    const start = at
    for (let depth = 0; at < source.length && at < start + LONG && source[at] > ' '; at++) {
      if (source[at] === '\\') at++
      else if (source[at] === '(') depth++
      else if (source[at] === ')' && --depth < 0) break
    }
    address = readable(source.slice(start, at))
  }
  let title = ''
  if (skip() && /["'(]/.test(source[at] ?? '')) {
    title = until(source[at] === '(' ? ')' : source[at])
    skip()
  }
  return address !== null && title !== null && source[at] === ')' ? { address, title, end: at + 1 } : null
}

// addressAt is a bare address among words, without the signs that belong to the sentence around it.
function addressAt(source, i) {
  const pattern = /(?:https?:\/\/|www\.)[^\s<>"`]+/y
  pattern.lastIndex = i
  const found = pattern.exec(source)?.[0] ?? ''
  let end = found.length
  let spare = 0 // how many ) have no ( before them
  for (const c of found) spare += c === ')' ? 1 : c === '(' ? -1 : 0
  for (; end; end--) {
    if (found[end - 1] === ')' && spare > 0) spare--
    else if (!/[?!.,:;*_~'\]]/.test(found[end - 1])) break
  }
  const address = found.slice(0, end)
  return /^(https?:\/\/[^\s/?#.]|www\.[^\s.]+\.[^\s.])/.test(address) ? address : ''
}

// pictured is the <img> of a <picture>, with the address meant for the theme the page has now.
function pictured(node) {
  const image = node.querySelector('img') ?? node.ownerDocument.createElement('img')
  const mode = document.documentElement.dataset.theme ?? 'dark'
  const fits = [...node.querySelectorAll('source')].find((source) => (source.getAttribute('media') ?? '').includes(`prefers-color-scheme: ${mode}`))
  const address = fits?.getAttribute('srcset')?.trim().split(/[\s,]/)[0]
  if (address) image.setAttribute('src', address)
  return image
}

// ---- emphasis: which runs of * _ ~ begin and end something, by the rules of CommonMark

function runAt(source, i) {
  const mark = source[i]
  let end = i
  while (source[end] === mark) end++
  const [before, after] = [source[i - 1] ?? ' ', source[end] ?? ' ']
  const left = !SPACE.test(after) && (!SIGN.test(after) || SPACE.test(before) || SIGN.test(before))
  const right = !SPACE.test(before) && (!SIGN.test(before) || SPACE.test(after) || SIGN.test(after))
  const count = end - i
  // An underscore in the middle of a word is a letter of it.
  return { mark, count, whole: count, opens: left && (mark !== '_' || !right || SIGN.test(before)), ends: right && (mark !== '_' || !left || SIGN.test(after)) }
}

const isRun = (part) => typeof part === 'object' && !(part instanceof Node)
const shown = (part) => (isRun(part) ? part.mark.repeat(part.count) : part)

function pairs(opener, closer) {
  if (!isRun(opener) || opener.mark !== closer.mark || !opener.opens || !opener.count) return false
  if (closer.mark === '~') return opener.count === closer.count
  return !((opener.ends || closer.opens) && (opener.whole + closer.whole) % 3 === 0 && (opener.whole % 3 || closer.whole % 3))
}

function emphasis(parts) {
  const depths = new Map()
  for (let c = 0; c < parts.length && parts.length < RUNS; c++) {
    const closer = parts[c]
    while (isRun(closer) && closer.ends && closer.count) {
      let o = c - 1
      while (o >= 0 && !pairs(parts[o], closer)) o--
      const depth = o < 0 ? 0 : 1 + parts.slice(o + 1, c).reduce((most, part) => Math.max(most, depths.get(part) ?? 0), 0)
      if (!depth || depth > EMPHASES) break
      const n = closer.mark === '~' ? closer.count : Math.min(2, parts[o].count, closer.count)
      const node = make(closer.mark === '~' ? 'del' : n === 2 ? 'strong' : 'em', {}, ...parts.splice(o + 1, c - o - 1).map(shown))
      depths.set(node, depth)
      parts.splice(o + 1, 0, node)
      parts[o].count -= n
      closer.count -= n
      c = o + 2
    }
  }
  // A run that was no emphasis is the signs it is; words that stand together become one text.
  const nodes = []
  for (const part of parts.map(shown)) {
    if (typeof part === 'string' && typeof nodes.at(-1) === 'string') nodes[nodes.length - 1] += part
    else if (part !== '') nodes.push(part)
  }
  return nodes
}
