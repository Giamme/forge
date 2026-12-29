// markup.js: the code in what a component of Vue, Svelte or Astro shows: the tags of other components, what stands in
// braces, and what is bound to a tag. It is written as React has it, <PayButton {sum} {pay}>, so that what follows the
// one follows the others too. Words, styles and plain tags are blanked out, and each thing stays in its place.
import { bareScript, blank } from './bare.js'
import { closing } from './lang/each.js'

const LONG = 60_000 // letters of one expression
// Comments, what is read elsewhere, tags, and where words are filled in.
const NEXT = {
  vue: /<!--[\s\S]*?(?:-->|$)|<(?:script|style)\b[\s\S]*?(?:<\/(?:script|style)\s*>|$)|<\/?[A-Za-z][\w.:-]*|\{\{/g,
  other: /<!--[\s\S]*?(?:-->|$)|<(?:script|style)\b[\s\S]*?(?:<\/(?:script|style)\s*>|$)|<\/?[A-Za-z][\w.:-]*|\{/g,
}
// {#each orders as order}, {:else if paid}, {@render row(order)}: the first word is Svelte's own.
const SAID = /^\{\s*(?:[#:]\w+(?:\s+if\b)?|\/\w+|@\w+)/
// What is bound to a tag of Vue, but for what only gives names: #item="{ order }".
const BOUND = /^(?::|@|v-(?!slot|pre$|cloak$))/
// use:tooltip, transition:fade: what stands after the colon is a name of the script.
const NAMED = /^(?:use|transition|in|out|animate):(?=[\w$])/

// codeIn is a text as long as the whole, line by line, with nothing left of it but that code.
export function codeIn(language, raw) {
  const vue = language === 'vue'
  let out = ''
  let done = 0
  const hide = (to) => {
    out += blank(raw.slice(done, to))
    done = to
  }
  const keep = (to, how = (said) => said) => {
    out += how(raw.slice(done, to))
    done = to
  }
  // braces keeps an expression that opens at a place, and answers where it ends.
  const braces = (at) => {
    const end = closing(raw, at, LONG)
    if (end < 0) return at + 1
    hide(at)
    keep(end + 1, (said) => bareScript(said.replace(SAID, (first) => `{${blank(first.slice(1))}`)))
    return end + 1
  }
  // quoted keeps what is bound to a tag in Vue, its quotes as braces.
  const quoted = (from, to) => {
    hide(from)
    keep(to + 1, (said) => `{${bareScript(said.slice(1, -1))}}`)
  }

  // tag goes through the attributes of one, and answers where it ends.
  const tag = (from) => {
    let i = from
    while (i < raw.length && raw[i] !== '>') {
      if (raw[i] === '{') i = braces(i)
      else if (/[\s/"'=]/.test(raw[i])) i++
      else {
        const [name] = /^[^\s=>{}]+/.exec(raw.slice(i, i + 200)) ?? [raw[i]]
        const action = !vue && NAMED.exec(name)
        if (action) {
          hide(i + action[0].length)
          keep(i + /^[\w$.:]+/.exec(name)[0].length)
        }
        i += name.length
        const [gap] = /^\s*=\s*/.exec(raw.slice(i, i + 200)) ?? []
        if (!gap) continue
        i += gap.length
        const quote = raw[i]
        if (quote === '"' || quote === "'") {
          const end = raw.indexOf(quote, i + 1)
          if (end < 0) return raw.length
          if (vue && BOUND.test(name)) quoted(i, end)
          // class="row {wide}", as Svelte has it
          else if (language === 'svelte') for (let at = raw.indexOf('{', i); at > 0 && at < end; at = raw.indexOf('{', braces(at)));
          i = end + 1
        } else if (quote === '{') i = braces(i)
        else i += /^[^\s>]*/.exec(raw.slice(i, i + 2000))[0].length
      }
    }
    return Math.min(i + 1, raw.length)
  }

  const next = NEXT[vue ? 'vue' : 'other']
  const from = vue ? /<template\b[^>]*>/.exec(raw) : null
  const last = vue ? raw.lastIndexOf('</template>') : raw.length
  if (vue && (!from || /\blang=["'](?!html)/.test(from[0]))) return blank(raw)
  // What stands over the page of Astro is its script.
  const [head] = (language === 'astro' && /^\s*---\n[\s\S]*?\n---/.exec(raw)) || ['']
  next.lastIndex = from ? from.index + from[0].length : head.length
  for (let match = next.exec(raw); match && match.index < last; match = next.exec(raw)) {
    const [found] = match
    const { index } = match
    if (found === '{' || found === '{{') next.lastIndex = Math.max(index + found.length, braces(index))
    else if (/^<[A-Za-z]/.test(found) && !/^<(?:script|style)\b/.test(found)) {
      const name = found.slice(1)
      // <pay-button> is PayButton in the script.
      const own = vue && /^[a-z][\w]*-/.test(name) ? name.split('-').map((part) => part.slice(0, 1).toUpperCase() + part.slice(1)).join('') : name
      if (/^[A-Z]/.test(own)) {
        hide(index)
        keep(index + found.length, () => `<${own.padEnd(name.length)}`)
      }
      next.lastIndex = tag(index + found.length)
    }
  }
  hide(raw.length)
  return out
}
