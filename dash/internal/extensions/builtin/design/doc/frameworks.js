// frameworks.js: how React and Vue write what written.js has read of a page: the tags, their attributes, the lists, and the file
// around them. Each gives {name, files: [{name, text}], text}, text being all of it as one, to paste.

const WIDE = 100 // letters of a line
const indent = (text, by = '  ') => text.replace(/^(?=.)/gm, by)
const isPlain = (word) => /^[A-Za-z_$][\w$]*$/.test(word)

// ---- values in a script

const quoted = (text) => (text.includes("'") && !/["\\\n\r\t\u00a0\u2028\u2029]/.test(text) ? `"${text}"` : `'${JSON.stringify(text).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'").replace(/\u00a0/g, '\\u00a0').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')}'`)
const keyed = (name) => (isPlain(name) ? name : quoted(name))
const object = (entries) => `{ ${entries.map(([name, said]) => `${keyed(name)}: ${said}`).join(', ')} }`

// ---- what stands in a tag

// asText is a text between tags: braces and the signs of HTML stand for themselves.
const asText = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\u00a0/g, '&nbsp;')
const inQuotes = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/\u00a0/g, '&nbsp;')

// Markup writes elements with what a framework has of its own:
// text(text), exact(text) where every space counts, and field(name) between tags; dynamic(name) for a tag that a field names;
// attribute(attr, one) as [words of the tag]; list(list, inner); slots(one) for what a component takes as elements by a name;
// mayPart(a, b), that a new line between two things changes nothing, and edge(line), a line with its first and last space.
class Markup {
  constructor(own) {
    Object.assign(this, own)
  }

  said(one) {
    if (one.text?.is === 'field') return this.field(one.text.name)
    return one.isExact ? this.exact(one.text) : this.text(one.text)
  }

  // one gives an element, a text or a list, over as many lines as it needs.
  one(it) {
    if (it.is === 'text') return this.said(it)
    if (it.is === 'list') return this.list(it, (key) => this.element(it.template, key))
    return this.element(it)
  }

  element(it, more = []) {
    const tag = it.tag.is === 'field' ? this.dynamic(it.tag.name) : { open: it.tag, more: [] }
    const attrs = [...tag.more, ...more, ...it.attrs.flatMap((attr) => this.attribute(attr, it))]
    const slots = this.slots(it)
    const isOneLine = attrs.every((attr) => !attr.includes('\n')) && attrs.join(' ').length + tag.open.length < WIDE
    const open = isOneLine ? ['<' + tag.open, ...attrs].join(' ') : `<${tag.open}\n${attrs.map((attr) => indent(attr)).join('\n')}\n`
    const { kids } = it
    if (!kids.length && !slots.length) return this.isVoid(it) ? `${open}${isOneLine ? ' ' : ''}/>` : `${open}></${tag.open}>`
    return `${open}>${this.content(kids, slots, it, !isOneLine)}</${tag.open}>`
  }

  // content is what stands between two tags, on lines of its own where it is long, or the tag before it is.
  content(kids, slots, it, isApart = false) {
    const all = [...slots, ...kids.map((kid) => this.one(kid))]
    const first = slots.length
    const line = all.join('')
    const isWords = kids.every((kid) => kid.is === 'text' || (kid.is === 'el' && kid.flows))
    if (it.isExact || (isWords && !first && !isApart && !line.includes('\n') && (line.length < WIDE || all.length === 1))) return line
    const kidAt = (i) => kids[i - first] ?? null
    if (it.flows && [kidAt(first), kidAt(all.length - 1)].some((kid) => kid && !this.mayPart(null, kid))) return line
    const lines = []
    all.forEach((text, i) => {
      const [before, kid] = [i > first ? kidAt(i - 1) : null, kidAt(i)]
      if (before && !this.mayPart(before, kid)) lines[lines.length - 1] += text
      else lines.push(text)
    })
    return `\n${indent(lines.map(this.edge).join('\n'))}\n`
  }
}

// ---- React

const JSX_NAMES = Object.fromEntries(
  'acceptCharset accessKey allowFullScreen autoCapitalize autoComplete autoCorrect autoFocus autoPlay cellPadding cellSpacing charSet colSpan contentEditable crossOrigin dateTime encType enterKeyHint fetchPriority formAction formEncType formMethod formNoValidate formTarget frameBorder hrefLang httpEquiv imageSizes imageSrcSet inputMode itemID itemProp itemRef itemScope itemType keyParams marginHeight marginWidth maxLength mediaGroup minLength noModule noValidate playsInline popoverTarget popoverTargetAction radioGroup readOnly referrerPolicy rowSpan spellCheck srcDoc srcLang srcSet tabIndex useMap'
    .split(' ')
    .map((name) => [name.toLowerCase(), name]),
)
Object.assign(JSX_NAMES, { class: 'className', for: 'htmlFor', 'accept-charset': 'acceptCharset', 'http-equiv': 'httpEquiv' })
const NUMBERS = /^(tabindex|maxlength|minlength|colspan|rowspan|rows|cols|size|span|start)$/
const VOID = /^(area|base|br|col|embed|hr|img|input|source|track|wbr)$/
const isKept = (name) => /^(data|aria)-/.test(name)
const jsxName = (name, { svg }) => (isKept(name) ? name : (JSX_NAMES[name] ?? (svg || name.includes(':') ? name.replace(/[-:]([a-z])/g, (_, letter) => letter.toUpperCase()) : name)))
const styleName = (name) => (name.startsWith('--') ? name : name.replace(/^-ms-/, 'ms-').replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()))
// A field that a page only draws is a person's to fill in: React keeps to what it is given as value and checked.
const begins = (name, { tag, isCode, attrs }) => {
  if (isCode || tag !== 'input') return name
  const type = attrs.find((one) => one.name === 'type')?.value ?? 'text'
  if (name === 'checked') return 'defaultChecked'
  return name === 'value' && !/^(checkbox|radio|button|submit|reset|hidden|image)$/.test(type) ? 'defaultValue' : name
}

function react({ name, imports, lists, tree, css, dressed, notes }) {
  const module = css ? `${name}.module.css` : null
  const styled = (one) => (isPlain(one) ? `styles.${one}` : `styles[${quoted(one)}]`)
  const isOwn = (one) => !!module && dressed.has(one)
  const classed = (list) => {
    if (!list.some(isOwn)) return quoted(list.join(' '))
    return list.length === 1 ? styled(list[0]) : `\`${list.map((one) => (isOwn(one) ? `\${${styled(one)}}` : one.replace(/[`\\]|\$\{/g, '\\$&'))).join(' ')}\``
  }
  const styleOf = (decls) => object(decls.map(([key, said]) => [styleName(key), quoted(said)]))
  const valueOf = (said) => {
    if (said === undefined) return 'undefined'
    if (typeof said === 'string') return quoted(said)
    if (said?.is === 'class') return classed(said.list)
    if (said?.is === 'style') return styleOf(said.decls)
    if (said?.is === 'values') return `[${said.list.map(quoted).join(', ')}]`
    return said?.is === 'icon' ? said.name : String(said)
  }
  const markup = new Markup({
    text: (text) => asText(text).replace(/[{}]/g, (brace) => `{'${brace}'}`),
    exact: (text) => (/[\n\t{}]| {2}|^ | $/.test(text) ? `{${quoted(text)}}` : asText(text)),
    field: (field) => `{item.${field}}`,
    dynamic: (field) => ({ open: `item.${field}`, more: [] }),
    isVoid: () => true,
    slots: () => [],
    mayPart: () => true,
    edge: (text) => text.replace(/^ /, "{' '}").replace(/ $/, "{' '}"),
    attribute({ name: own, value: said, isProp }, it) {
      const word = isProp ? own : begins(jsxName(own, it), it)
      if (said === true) return [word]
      if (typeof said === 'string') {
        if (!isProp && NUMBERS.test(own) && /^-?\d+$/.test(said)) return [`${word}={${Number(said)}}`]
        return [/[\n\r\t]/.test(said) ? `${word}={${quoted(said)}}` : `${word}="${inQuotes(said)}"`]
      }
      if (said?.is === 'field') return [said.first?.is === 'icon' ? `${word}={<item.${said.name} />}` : `${word}={item.${said.name}}`]
      if (said?.is === 'class' && !said.list.some(isOwn)) return [`${word}="${inQuotes(said.list.join(' '))}"`]
      if (said?.is === 'icon') return [`${word}={<${said.name} />}`]
      if (said?.is === 'nodes') {
        const text = said.kids.length ? this.wrapped(said.kids) : ''
        return text ? [`${word}={${text.includes('\n') ? `\n${indent(text)}\n` : text}}`] : []
      }
      return [`${word}={${valueOf(said)}}`]
    },
    list({ called, names, rows, key }, element) {
      const by = key ? `item.${key}` : 'i'
      const inner = element([`key={${by}}`])
      const head = names.length ? `{${called}.map((item${key ? '' : ', i'}) => (` : `{Array.from({ length: ${rows.length} }, (_, i) => (`
      return `${head}\n${indent(inner)}\n))}`
    },
    wrapped: (list) => (list.length === 1 && list[0].is === 'el' ? markup.one(list[0]) : `<>${markup.content(list, [], { flows: false })}</>`),
  })
  const body = tree.length ? markup.wrapped(tree) : 'null'
  const head = [...imports, ...(module ? [`import styles from './${module}'`] : [])]
  const text = `${[head.join('\n'), ...dataOf(lists, valueOf), `export function ${name}() {\n  return (\n${indent(body, '    ')}\n  )\n}`].filter(Boolean).join('\n\n')}\n`
  const jsx = `${noteOf(notes)}${text}`
  const files = [{ name: `${name}.jsx`, text: jsx }, ...(module ? [{ name: module, text: css }] : [])]
  return { name, files, text: module ? `${jsx}\n/* ${module}\n\n${css.replace(/\*\//g, '* /')}*/\n` : jsx }
}

const dataOf = (lists, valueOf) => lists.map(({ called, names, rows }) => `const ${called} = [\n${rows.map((row) => `  ${object(names.filter((name) => row.get(name) !== undefined).map((name) => [name, valueOf(row.get(name))]))},\n`).join('')}]`)
const noteOf = (notes) => (notes.length ? `${notes.map((note) => `// ${note.replace(/\s+/g, ' ')}\n`).join('')}\n` : '')

// ---- Vue

// Two braces begin an expression: those of a text stand in one.
const vueText = (text) => text.split('{{').map(asText).join("{{ '{{' }}")
const vueQuotes = (text) => inQuotes(text).replace(/\r?\n/g, '&#10;').replace(/\t/g, '&#9;')
const firstOf = ({ text }) => (typeof text === 'string' ? text : '')

function vue({ name, imports, lists, tree, css, notes }) {
  const styleText = (decls) => decls.map(([key, said, isStrong]) => `${key}: ${said}${isStrong ? ' !important' : ''}`).join('; ')
  const valueOf = (said) => {
    if (typeof said === 'string') return quoted(said)
    if (said?.is === 'class') return quoted(said.list.join(' '))
    if (said?.is === 'style') return quoted(styleText(said.decls))
    return said?.is === 'icon' ? said.name : String(said)
  }
  const isBreak = (kid) => kid.is !== 'text' && !kid.flows
  const markup = new Markup({
    text: vueText,
    exact: (text) => (/[\n\t]| {2}|^ | $/.test(text) ? `{{ ${asText(quoted(text)).replace(/\}(?=\})/g, "}' + '")} }}` : vueText(text)),
    field: (field) => `{{ item.${field} }}`,
    dynamic: (field) => ({ open: 'component', more: [`:is="item.${field}"`] }),
    isVoid: ({ tag, isCode, svg }) => isCode || svg || tag.is === 'field' || VOID.test(tag),
    // A line between two things is a space there, unless both are elements.
    mayPart: (a, b) => (a !== null && isBreak(a)) || isBreak(b) || (b.is !== 'text' && a?.is !== 'text') || (a !== null && (/ $/.test(firstOf(a)) || /^ /.test(firstOf(b)))),
    edge: (text) => (text === ' ' ? "{{ ' ' }}" : text.trim() || text),
    attribute({ name: own, value: said, isProp }, it) {
      if (said === true) return [own]
      if (said === false) return [`:${own}="false"`]
      if (typeof said === 'number') return [`:${own}="${said}"`]
      if (typeof said === 'string') return [`${own}="${vueQuotes(said)}"`]
      if (said.is === 'field') return [`:${own}="item.${said.name}"`]
      if (said.is === 'class') return [`class="${vueQuotes(said.list.join(' '))}"`]
      if (said.is === 'style') return [`style="${vueQuotes(styleText(said.decls))}"`]
      if (said.is === 'icon') return [`:${own}="${said.name}"`]
      return isProp && it.isCode ? [] : [`${own}="${vueQuotes(String(said))}"`]
    },
    slots({ attrs }) {
      return attrs.filter(({ value: said }) => said?.is === 'nodes' && said.kids.length).map(({ name: own, slot, value: said }) => `<template #${/^[a-z][\w-]*$/i.test(slot ?? '') ? slot : own}>${this.content(said.kids, [], { flows: false })}</template>`)
    },
    list({ called, names, rows, key }, element) {
      if (!names.length) return element([`v-for="i in ${rows.length}"`, ':key="i"'])
      return element([key ? `v-for="item in ${called}"` : `v-for="(item, i) in ${called}"`, `:key="${key ? `item.${key}` : 'i'}"`])
    },
  })
  const body = tree.length === 1 ? markup.one(tree[0]) : markup.content(tree, [], { flows: false }).replace(/^\n|\n$/g, '').replace(/^ {2}/gm, '')
  const script = [imports.join('\n'), ...dataOf(lists, valueOf)].filter(Boolean).join('\n\n')
  const parts = [
    ...(script || notes.length ? [`<script setup>\n${noteOf(notes)}${script}${script ? '\n' : ''}</script>`] : []),
    `<template>\n${indent(body)}\n</template>`,
    ...(css ? [`<style scoped>\n${css}</style>`] : []),
  ]
  const text = `${parts.join('\n\n')}\n`
  return { name, files: [{ name: `${name}.vue`, text }], text }
}
export const FRAMEWORKS = { react, vue }
export const AS = { react: 'React', vue: 'Vue' } // what they are called
