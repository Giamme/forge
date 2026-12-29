// file.js: a workflow's file with its lines numbered and its words in a few tones. What it holds is read by
// hub/flows.js; here it only shows.
import { html, nothing } from '../~kit/html.js'
import { icon, part, tool } from './bits.js'

const KEY = /^(\s*(?:- )*)("[^"]*"|'[^']*'|[\w.\-/$ ]+?)(?=:(?:\s|$))/
const PART = /(\$\{\{.*?\}\})|((?:^|\s)#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')|(\b\d+(?:\.\d+)?\b(?![\w.-]))|(\b(?:true|false|null)\b)/g

// toned cuts a line into [text, tone]. inside says that the line belongs to a longer text, such as a script.
export function toned(line, inside = false) {
  const pieces = []
  let at = 0
  const name = inside ? null : KEY.exec(line)
  if (name && !/^\s*#/.test(line)) {
    pieces.push([name[1], null], [name[2], 'name'])
    at = name[0].length
  }
  PART.lastIndex = at
  for (let found = PART.exec(line); found; found = PART.exec(line)) {
    const [all, held, remark, text, number, word] = found
    if (inside && !held) continue
    pieces.push([line.slice(at, found.index), null], [all, held ? 'held' : remark ? 'remark' : text ? 'text' : number || word ? 'number' : null])
    at = found.index + all.length
  }
  pieces.push([line.slice(at), null])
  return pieces.filter(([text]) => text)
}

// linesOf says of each line whether it stands inside a longer text: what follows "run: |" and is indented further.
export function linesOf(text) {
  let block = null
  return text.replace(/\n$/, '').split('\n').map((line) => {
    const indent = line.search(/\S/)
    if (block !== null && indent >= 0 && indent <= block) block = null
    const inside = block !== null
    if (!inside && /(?::|^\s*-)\s+[|>][+-]?\d*\s*(?:#.*)?$/.test(line)) block = indent
    return { text: line, inside }
  })
}

export function fileView(page, { path, ref, says = nothing, mark = null }) {
  const { desk } = page
  if (!path.startsWith('.github/')) return html`<fd-empty heading="GitHub made this workflow itself" description="It has no file in the repository."></fd-empty>`
  const entry = desk.file(path, ref)
  return html`<section class="file">
    <header>${icon('file-code', 15)}<b class="mono">${path}</b><span>${says}</span><span class="fd-spacer"></span>
      ${tool('copy', 'Copy the file', () => page.copy(entry.value.text), { size: 14, disabled: !entry.value })}
      ${tool('external-link', 'Open it on GitHub', () => page.visit(`${desk.repo.url}/blob/${ref}/${path}`), { size: 14 })}</header>
    ${part(page, entry, ({ text, problem, faults }) => html`${faults.length ? html`<div class="faults"><p><fd-lamp state="red" decorative></fd-lamp><b>${problem ? 'It cannot be read as a workflow' : 'This may keep GitHub from running it'}</b></p>${faultRows(page, faults)}</div>` : nothing}
      <div class="code" role="group" aria-label=${path} tabindex="0">${linesOf(text).map((line, i) => html`<div class="code-line" ?data-wrong=${faults.some(({ line: at }) => at === i + 1)} ?data-mark=${faults.some(({ line: at }) => at === i + 1) || (mark && i + 1 >= mark[0] && i + 1 <= mark[1])}><span class="log-no">${i + 1}</span><code>${toned(line.text, line.inside).map(([words, tone]) => (tone ? html`<i data-tone=${tone}>${words}</i>` : words))}</code></div>`)}</div>`, { title: 'The file could not be read', lines: [40, 30, 52, 46, 60, 38] })}
  </section>`
}

// faultRows name the mistakes in a file, each with the way to its line. go is what a press does.
export const faultRows = (page, faults, go = (line) => page.toFileLine(line)) => html`<ul class="fault-rows">${faults.map(({ line, says }) => html`<li>${line ? html`<button type="button" class="place-key" data-tip="Show the line" @click=${() => go(line)}>line ${line}</button>` : nothing}<span>${says}</span></li>`)}</ul>`
