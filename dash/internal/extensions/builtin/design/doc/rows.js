// rows.js: rows that are built alike, as those of a list or of a table, in a tree that written.js has read: one of them says how all are
// built, with fields for what each says for itself.
import { camel } from './incode.js'

const MANY = 5 // rows that are a list
const HTML_LISTS = /^(li|tr|option|dt|dd)$/

// freeName is a name that nothing has yet: rows, then rows2.
export const freeName = (name, isTaken) => {
  for (let n = 1; ; n++) if (!isTaken(n > 1 ? `${name}${n}` : name)) return n > 1 ? `${name}${n}` : name
}

// shapeOf is how an element is built, whatever it says.
const shapeOf = (one) => {
  if (one.is === 'text') return 'text'
  const places = one.attrs.filter((said) => said.value?.is === 'nodes').map((said) => `${said.name}(${said.value.kids.map(shapeOf)})`)
  return `${one.isIcon ? 'icon' : one.tag}[${places}](${one.kids.map(shapeOf)})`
}
const namesOf = (one) => one.attrs.find(({ name }) => name === 'class')?.value.list ?? []
const isRow = (one) => one.is === 'el' && !one.svg && !one.isIcon && one.tag !== 'br' && (one.isCode || HTML_LISTS.test(one.tag) || namesOf(one).length > 0 || one.kids.some((kid) => kid.is === 'el'))
const isKin = (a, b) => shapeOf(a) === shapeOf(b) && (namesOf(a).length ? namesOf(b).includes(namesOf(a)[0]) : !namesOf(b).length)

// Lists turns rows into lists: {is: 'list', called, item, rows, key, template}, and all are those that say something of each row.
export class Lists {
  constructor(taken) {
    this.taken = new Set(taken)
    this.all = []
  }

  into(one) {
    if (one.is !== 'el' || one.svg) return one
    const attrs = one.attrs.map((said) => (said.value?.is === 'nodes' ? { ...said, value: { ...said.value, kids: this.within(said.value.kids) } } : said))
    return { ...one, attrs, kids: one.isExact ? one.kids : this.within(one.kids, one) }
  }

  within(kids, parent = null) {
    const list = []
    for (let i = 0; i < kids.length; ) {
      let end = i + 1
      while (isRow(kids[i]) && end < kids.length && kids[end].is === 'el' && isKin(kids[i], kids[end])) end++
      if (end - i >= MANY) list.push(this.listOf(kids.slice(i, end), parent))
      else list.push(...kids.slice(i, end).map((kid) => this.into(kid)))
      i = end
    }
    return list
  }

  listOf(rows, parent) {
    const fields = new Fields(rows.length)
    fields.row = rows[0]
    const template = fields.joined(rows)
    const names = [...fields.rows[0].keys()]
    const word = rows[0].called ?? (rows[0].isCode ? rows[0].tag : (parent?.called ?? null))
    const plain = camel(word ?? '') || { tr: 'row', option: 'option' }[rows[0].tag] || 'item'
    const called = freeName(plain.endsWith('s') ? plain : /(x|z|ch|sh)$/.test(plain) ? `${plain}es` : `${plain.replace(/([^aeiou])y$/, '$1ie')}s`, (name) => this.taken.has(name))
    if (names.length) this.taken.add(called)
    const isAlone = (name) => new Set(fields.rows.map((row) => row.get(name))).size === rows.length && fields.rows.every((row) => typeof row.get(name) === 'string')
    const list = { is: 'list', called, names, rows: fields.rows, key: names.find(isAlone) ?? null, template, flows: rows[0].flows }
    if (names.length) this.all.push(list)
    return list
  }
}

// Fields are what the rows of a list say each for itself.
class Fields {
  constructor(count) {
    this.rows = Array.from({ length: count }, () => new Map())
  }

  // field has the rows say a value each, and gives what stands for it in the one that they are all made from.
  field(called, values) {
    const same = [...(this.rows[0]?.keys() ?? [])].find((name) => this.rows.every((row, i) => JSON.stringify(row.get(name)) === JSON.stringify(values[i])))
    const name = same ?? freeName(called, (one) => this.rows[0].has(one))
    if (!same) this.rows.forEach((row, i) => row.set(name, values[i]))
    return { is: 'field', name, first: values.find((one) => one !== undefined) }
  }

  // joined is several elements of one shape as one, with a field wherever they differ.
  joined(ones, around = '') {
    const [first] = ones
    const isSame = (values) => values.every((one) => JSON.stringify(one) === JSON.stringify(values[0]))
    if (first.is === 'text') return isSame(ones.map(({ text }) => text)) ? first : { ...first, text: this.field(around || 'text', ones.map(({ text }) => text)) }
    const own = first === this.row ? '' : this.nameFor(first, around)
    const attrs = [...new Set(ones.flatMap((one) => one.attrs.map(({ name }) => name)))].map((name) => {
      const said = ones.map((one) => one.attrs.find((it) => it.name === name))
      const [sample] = said.filter(Boolean)
      const values = said.map((one) => one?.value)
      if (sample.value?.is === 'nodes') return { ...sample, value: { is: 'nodes', kids: sample.value.kids.map((_, i) => this.joined(values.map(({ kids }) => kids[i]), camel(name))) } }
      return isSame(values) ? sample : { ...sample, value: this.field(name === 'class' ? 'look' : camel(name) || 'value', values) }
    })
    const icon = first.isIcon && !isSame(ones.map(({ tag }) => tag)) ? { tag: this.field('icon', ones.map(({ tag }) => ({ is: 'icon', name: tag }))) } : {}
    return { ...first, ...icon, attrs, kids: first.kids.map((_, i) => this.joined(ones.map(({ kids }) => kids[i]), own)) }
  }

  // nameFor is what the words of an element are called: by its class, without that of the row, or by its tag.
  nameFor({ called, tag, isCode }, around) {
    const word = this.row.called && called?.startsWith(`${this.row.called}-`) ? called.slice(this.row.called.length + 1) : called
    return camel(word ?? '') || around || (isCode ? 'label' : { b: 'title', strong: 'title', h2: 'title', h3: 'title', h4: 'title', a: 'label', button: 'label', time: 'time' }[tag] || 'text')
  }
}
