// changes.js: what a pull request or one of its commits changes: the files as a tree, each with its lines, in one
// column or side by side. A press on a line's number writes a comment on it, which waits in the review.
import { guard, html, live, nothing, repeat } from '../~kit/html.js'
import { besides, digest, marksOf, parseDiff, toldOf, WRITTEN } from '../hub/diff.js'
import { isFor } from '../hub/draft.js'
import { spelled } from '../hub/hidden.js'
import { placed, placeOf, rangeOf, saysOf, spanOf } from '../hub/places.js'
import { pictureType } from '../hub/read.js'
import { spotOf } from '../hub/suggest.js'
import { clip, inBytes, plural } from '../hub/words.js'
import { commit, delta, icon, key, tool, trouble, unread, wait } from './bits.js'
import { fewLines, kindOf, langOf, lineOf, signOf } from './code.js'
import { prose } from './prose.js'
import { thread } from './talk.js'
import { writer } from './write.js'

const FOLDS = 400 // lines of a file that show without asking
const MANY = 2500 // lines of a change, from which on only the files near the window are drawn
const LINE = 20 // px

// printOf tells one change of a file from another, to know which the person has seen. Each is counted once.
const prints = new WeakMap()
export const printOf = (file) => {
  if (!prints.has(file)) prints.set(file, `${file.plus}.${file.minus}.${digest(file.hunks.flatMap(({ lines }) => lines.map(({ kind, text }) => `${kind}${text}`)))}`)
  return prints.get(file)
}

export function changesPane(page, pull) {
  const { desk } = page
  const sha = page.sha
  const diff = desk.changes(pull, sha)
  if (!diff.files) return html`<div class="alone">${diff.trouble ? unread(page, diff.trouble, { title: 'The changes could not be read', again: () => desk.changes(pull, sha, { again: true }) }) : wait([30, 80, 72, 64, 90, 40, 70], 'Reading the changes')}</div>`
  const { files } = diff
  const seen = page.seenOf(pull)
  const done = sha ? 0 : files.filter((file) => seen[file.path] === printOf(file)).length
  const wide = page.kept.beside && !page.slim // two columns need room
  const many = files.reduce((n, { hunks }) => n + hunks.reduce((sum, { lines }) => sum + lines.length, 0), 0) > MANY
  // What the person writes is about all of the changes: the lines of one commit have other numbers.
  const writing = sha || !page.writing ? null : placed(files, page.writing)
  const own = sha ? [] : (desk.draftOf(pull).lines ?? []).flatMap((one, i) => (isFor(page.writing, one) ? [] : [{ ...placed(files, one), i }]))
  const gone = { own: own.filter((one) => one.gone), writing: writing?.gone ? writing : null }
  return html`<div class="changes" role="tabpanel" aria-labelledby="tab-changes">
    <div class="tools">
      <span class="tree-key">${tool('folder-tree', page.kept.tree === false ? 'Show the files' : 'Hide the files', () => page.keep({ tree: page.kept.tree === false }), { on: page.kept.tree !== false })}</span>
      <button type="button" class="fd-key which" data-size="small" aria-haspopup="dialog" @click=${(event) => pickCommit(page, pull, event.currentTarget)}>${sha ? html`${commit(sha)}<span>${clip(pull.commits.find((one) => one.sha === sha)?.title ?? '', 40)}</span>` : 'All commits'}${icon('chevron-down', 13)}</button>
      <button type="button" class="sum" id="go-file" data-tip="Go to a file" data-keys="T" @click=${() => page.pickFile(files)}>${plural(files.length, 'file')} ${sha ? delta(files.reduce((n, f) => n + f.plus, 0), files.reduce((n, f) => n + f.minus, 0)) : nothing}</button>
      <span class="fd-spacer"></span>
      ${sha ? nothing : html`<span class="sum" title="Files you marked as seen">${done} of ${files.length} seen</span>`}
      ${page.slim ? nothing : html`<fd-segmented label="How the lines stand" .options=${[{ value: 'one', title: 'One column' }, { value: 'two', title: 'Side by side' }]} .value=${live(wide ? 'two' : 'one')} @change=${({ detail }) => page.keep({ beside: detail.value === 'two' })}></fd-segmented>`}
    </div>
    ${diff.trouble ? trouble(diff.trouble, { title: 'The changes could not be read again', again: () => desk.changes(pull, sha, { again: true }) }) : nothing}
    ${diff.cut ? html`<p class="notice">${icon('alert', 14)}<span>This is more than GitHub gives at once. Some of the changes do not show here.</span>${key('See them on GitHub', () => page.visit(`${pull.url}/files`), { variant: 'ghost' })}</p>` : nothing}
    <div class="board" ?data-tree=${page.kept.tree !== false}>
      ${page.kept.tree === false ? nothing : tree(page, files, seen, sha)}
      <div class="files" id="reading" tabindex="0" role="region" aria-label="The changed files" ?data-many=${many} @keydown=${(event) => walk(page, files, event)}>${lost(page, pull, null, gone)}${repeat(files, (file) => file.path, (file) => fileOf(page, pull, file, { seen: !sha && seen[file.path] === printOf(file), wide, sha, many, own: own.filter((one) => !one.gone && one.path === file.path), writing: writing?.path === file.path ? writing : null }))}</div>
    </div>
  </div>`
}

// pickCommit shows what one commit changes, or all of them together. The newest is the first, as on their own tab.
const ALL = 'all'
function pickCommit(page, pull, at) {
  const options = [
    { id: ALL, words: 'All commits together', shows: html`<b>All commits together</b>` },
    ...[...pull.commits].reverse().map(({ sha, title }) => ({ id: sha, words: `${sha} ${title}`, shows: html`<span class="path">${title}</span>${commit(sha)}` })),
  ]
  page.picker.open(at, { title: 'The changes of', options, picked: [page.sha ?? ALL], wide: true, done: (id) => page.commit(id === ALL ? null : id) })
}

// ---- the files

const KINDS = { added: ['file-plus', 'new'], deleted: ['file', 'gone'], renamed: ['file', 'renamed'], copied: ['copy', 'a copy'], changed: ['file', ''] }

// tree lays the files out by folder, folders that hold only one other in one row.
function tree(page, files, seen, sha) {
  const root = { folders: new Map(), files: [] }
  for (const file of files) {
    let at = root
    for (const name of file.path.split('/').slice(0, -1)) {
      if (!at.folders.has(name)) at.folders.set(name, { folders: new Map(), files: [] })
      at = at.folders.get(name)
    }
    at.files.push(file)
  }
  const shut = page.kept.shut
  const rows = []
  const walk = (node, path, depth) => {
    for (let [name, folder] of node.folders) {
      while (!folder.files.length && folder.folders.size === 1) {
        const [[next, inner]] = folder.folders
        ;[name, folder] = [`${name}/${next}`, inner]
      }
      const id = `${path}${name}/`
      rows.push({ id, depth, title: name, icon: shut[id] ? 'folder' : 'folder-open', open: !shut[id] })
      if (!shut[id]) walk(folder, id, depth + 1)
    }
    for (const file of node.files) {
      const saw = !sha && seen[file.path] === printOf(file)
      rows.push({ id: file.path, depth, title: spelled(file.path.split('/').at(-1)), icon: saw ? 'check' : KINDS[file.kind][0], note: file.plus || file.minus ? `+${file.plus} −${file.minus}` : '', dim: saw })
    }
  }
  walk(root, '', 0)
  return html`<fd-tree class="tree" label="The files" .rows=${rows} .selected=${page.file ? [page.file] : []} @select=${({ detail }) => (detail.id.endsWith('/') ? page.shut(detail.id) : page.toFile(detail.id))} @toggle=${({ detail }) => page.shut(detail.id)}></fd-tree>`
}

export const fileId = (path) => `file-${path}`

// isDrawn says whether the inside of a file is drawn. What somebody is sent to, or writes in, always is.
const isDrawn = (page, { path }) => page.near.has(fileId(path)) || [page.file, page.mark?.path].includes(path)

function fileOf(page, pull, file, { seen, wide, sha, many, own, writing }) {
  const id = `file ${pull.number} ${file.path}`
  const lines = file.hunks.reduce((n, hunk) => n + hunk.lines.length, 0)
  const long = lines > FOLDS || WRITTEN.test(file.path)
  const open = page.flags.has(id) ? page.flags.get(id) : !seen && !(file.kind === 'deleted' && lines > 60)
  const asked = !long || page.on(`long ${id}`)
  const notes = (pull.threads ?? []).filter((one) => one.path === file.path).map((one) => (sha ? inCommit(file, one) : one)).filter(Boolean)
  const loose = notes.filter((one) => one.line === null)
  const [, word] = KINDS[file.kind]
  const { facts, warns } = toldOf(file)
  return html`<section class="file" id=${fileId(file.path)} aria-label=${file.path} ?data-open=${open}>
    <header>
      <button type="button" class="fold" aria-expanded=${open} aria-label=${open ? `Fold ${file.path}` : `Open ${file.path}`} @click=${() => page.flag(id, !open)}>${icon(open ? 'chevron-down' : 'chevron-right', 14)}</button>
      <button type="button" class="words path" title="Copy the name" @click=${() => page.copy(file.path)}>${file.from ? html`<span>${file.from} → </span>` : nothing}${named(file.path)}</button>
      ${word ? html`<fd-badge>${word}</fd-badge>` : nothing}
      ${warns.length ? html`<fd-badge variant="warn">look twice</fd-badge>` : nothing}
      ${notes.length + own.length ? html`<span class="talks" title="Comments on its lines">${icon('message', 12)}${notes.length + own.length}</span>` : nothing}
      <span class="fd-spacer"></span>
      ${delta(file.plus, file.minus)}
      ${sha ? nothing : html`<label class="seen"><input type="checkbox" .checked=${live(seen)} @change=${(event) => page.see(pull, file, event.target.checked)} /><span>Seen</span></label>`}
      ${tool('ellipsis', 'More', (event) => fileMenu(page, pull, file, event.currentTarget, sha), { size: 15 })}
    </header>
    ${!open ? nothing : many && !writing && !isDrawn(page, file) ? html`<div class="far" style=${`height:${Math.max(LINE, page.near.room(fileId(file.path), 38 + (asked ? lines * LINE : 90)) - 38)}px`}></div>` : html`
      ${facts.length || warns.length ? html`<div class="loose">${warns.map((says) => html`<p class="notice">${icon('alert', 14)}<span>${says}</span></p>`)}${facts.length ? html`<p class="fd-caption">${facts.join(' ')}</p>` : nothing}</div>` : nothing}
      ${loose.length ? html`<div class="loose">${loose.map((one) => thread(page, pull, one))}</div>` : nothing}
      ${lost(page, pull, file, { own: own.filter((one) => one.lost), writing: writing?.lost ? writing : null })}
      ${file.binary && pictureType(file.path) ? pictures(page, pull, file, sha) : file.binary ? html`<p class="fd-caption">Not a text: there are no lines to show.</p>` : file.cut ? html`<p class="fd-caption">GitHub does not give the lines of a change this large.</p>` : !lines ? nothing : asked ? linesOf(page, pull, file, { wide, notes, own, writing, sha }) : html`<div class="long"><p>${WRITTEN.test(file.path) ? 'Programs write this file.' : 'This is a long change.'}</p>${key(`Show its ${plural(lines, 'line')}`, () => page.flag(`long ${id}`, true))}</div>`}`}
  </section>`
}

// pictures are a picture before and after the change, beside each other.
function pictures(page, pull, file, sha) {
  const was = (sha && pull.commits[pull.commits.findIndex((one) => one.sha === sha) - 1]?.sha) || pull.baseSha
  const sides = [file.kind !== 'added' && was && ['Before', file.from ?? file.path, was], file.kind !== 'deleted' && ['After', file.path, sha ?? pull.sha]].filter(Boolean)
  return html`<div class="shots">${sides.map(([title, path, at]) => {
    const shot = page.pictureAt(path, at)
    const { src, size, wide, high, trouble } = shot
    const facts = [wide && `${wide} × ${high}`, size && inBytes(size)].filter(Boolean)
    return html`<figure><div class="fd-checker">${src ? html`<img src=${src} alt=${`${path}, ${title.toLowerCase()} the change`} @load=${({ target }) => wide || (Object.assign(shot, { wide: target.naturalWidth, high: target.naturalHeight }), page.draw())} />` : html`<span class="fd-caption">${trouble ?? (src === null ? 'Too large to show here.' : 'Reading the picture')}</span>`}</div><figcaption>${title}${facts.length ? html`<span>${facts.join(', ')}</span>` : nothing}</figcaption></figure>`
  })}</div>`
}

export const named = (path) => {
  const at = path.lastIndexOf('/') + 1
  return html`<span>${lineOf(path.slice(0, at), null)}</span><b>${lineOf(path.slice(at), null)}</b>`
}

function fileMenu(page, pull, file, at, sha) {
  const { desk } = page
  const { files } = desk.changes(pull, sha)
  page.menu(at, [
    { title: 'Copy its name', icon: 'copy', run: () => page.copy(file.path) },
    { title: 'Ask the maintainer about it', icon: 'bot', run: () => page.ask(`What does #${pull.number} change in ${file.path}, and is it right?`) },
    { title: 'Open it on GitHub', icon: 'external-link', disabled: file.kind === 'deleted', run: () => page.visit(`${desk.repo.url}/blob/${pull.sha}/${file.path.split('/').map(encodeURIComponent).join('/')}`) },
    null,
    { title: 'Fold every file', icon: 'chevrons-down-up', run: () => page.foldAll(pull, files, true) },
    { title: 'Open every file', icon: 'chevrons-up-down', run: () => page.foldAll(pull, files, false) },
  ])
}

// ---- the lines

const isOn = (one, side, n) => n !== null && one.side === side && one.line === n

// linesOf draws the hunks of a file. It draws again only when something of it changed.
function linesOf(page, pull, file, { wide, notes, own, writing, sha }) {
  const more = page.between.get(`${sha ?? pull.sha} ${file.path}`)
  const changing = notes.map((one) => [one.id, one.done, one.comments.map(({ body }) => body), page.on(`thread ${one.id}`), page.on(`reply ${one.id}`), page.desk.drafts.get(`thread ${one.id}`).text])
  const mark = JSON.stringify([changing, own, writing, page.editing, page.look, more?.open, !!more?.lines, page.mark, page.picks])
  return guard([file, wide, mark, page.desk.locked], () => {
    const lang = langOf(file.path)
    return html`<div class="lines" data-wide=${wide ? '' : nothing} role="table" aria-label=${`The changes of ${file.path}`}>${file.hunks.map((hunk, i) => {
      const before = i ? file.hunks[i - 1] : null
      const from = before ? before.new + before.lines.filter(({ kind }) => kind !== '-').length : 1
      return html`${gap(page, pull, file, { from, to: hunk.new - 1, shift: hunk.new - hunk.old, about: hunk.about, more, lang, wide, sha })}${hunkRows(page, pull, file, hunk, { lang, wide, notes, own, writing, sha })}`
    })}${rest(page, pull, file, { more, lang, wide, sha })}</div>`
  })
}

function hunkRows(page, pull, file, hunk, more) {
  const { wide } = more
  const words = marksOf(hunk.lines)
  if (wide) return besides(hunk.lines).map(([a, b]) => html`<div class="pair" role="row">${half(page, pull, file, hunk.lines[a], 'old', words.get(a), more)}${half(page, pull, file, hunk.lines[b], 'new', words.get(b), more)}</div>${under(page, pull, file, hunk.lines[a], hunk.lines[b], more)}`)
  return hunk.lines.map((line, i) => html`<div class="line" role="row" data-kind=${kindOf(line)} ?data-mark=${marked(page, file, line)}>${number(page, file, line, 'old', more)}${number(page, file, line, 'new', more)}<span class="sign" role="cell">${signOf(line)}</span><code role="cell">${lineOf(line.text, more.lang, words.get(i))}${line.end ? html`<em title="The file ends without a new line">⏎</em>` : nothing}</code></div>${under(page, pull, file, line, line, more)}`)
}

const marked = (page, file, line) => page.mark && page.mark.path === file.path && (page.mark.side === 'old' ? line.kind !== '+' && line.old === page.mark.line : line.kind !== '-' && line.new === page.mark.line)

// number is the number of a line, a key that writes a comment on it. Its side is the one the line is on. Tab stops at
// the first of a file, and the arrows go on from there (walk).
function number(page, file, line, side, { sha }) {
  const n = line[side]
  if (n === null) return html`<span class="no" role="cell"></span>`
  const counts = line.kind === ' ' ? side === 'new' : true
  const may = counts && !sha && !page.desk.locked
  const picked = page.picks?.path === file.path && page.picks.side === side && n >= page.picks.from && n <= page.picks.to
  return html`<span class="no" role="cell" ?data-picked=${picked}>${may ? html`<button type="button" tabindex=${line === file.hunks[0].lines[0] ? 0 : -1} data-side=${side} aria-label=${`Write on line ${n}${side === 'old' ? ' as it was' : ''}`} @pointerdown=${(event) => page.pick(event, file, side, n)} @click=${(event) => event.detail === 0 && page.writeOn(file, { side, ...(picked ? { from: page.picks.from, line: page.picks.to } : { line: n }) })}>${n}</button>` : n}</span>`
}

// walk is a key pressed on a line's number: the arrows go from line to line, with Shift they take the lines on the way,
// as far as one comment can go on.
function walk(page, files, event) {
  const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 12, PageUp: -12, Home: -Infinity, End: Infinity }[event.key]
  const at = event.target.closest?.('.no > button')
  if (!at || !by || event.ctrlKey || event.metaKey || event.altKey) return undefined
  event.preventDefault()
  const { side } = at.dataset
  const inside = event.shiftKey || !Number.isFinite(by) // Home and End stay in the file
  const all = [...(inside ? at.closest('.lines').querySelectorAll(event.shiftKey ? `.no > button[data-side="${side}"]` : '.no > button') : event.currentTarget.querySelectorAll('.no > button'))]
  const to = all[Math.max(0, Math.min(all.length - 1, all.indexOf(at) + by))]
  if (!event.shiftKey) return page.stand(to)
  const file = files.find(({ path }) => fileId(path) === at.closest('.file').id)
  const range = rangeOf(file, side, Number(at.textContent), Number(to.textContent))
  return page.stand(all.find((el) => Number(el.textContent) === (by > 0 ? range.to : range.from)), at)
}

function half(page, pull, file, line, side, words, more) {
  if (!line) return html`<span class="no" role="cell"></span><code class="gone" role="cell"></code>`
  return html`${number(page, file, line, side, more)}<code role="cell" data-kind=${kindOf(line)} ?data-mark=${marked(page, file, line)}>${lineOf(line.text, more.lang, words)}</code>`
}

// under is what stands below a line: the conversations on it, what waits in the review, the field to write in.
function under(page, pull, file, left, right, { notes, own, writing }) {
  const here = (one) => (left && left.kind !== '+' && (left.kind === '-' || !right || right === left) && isOn(one, 'old', left.old)) || (right && right.kind !== '-' && isOn(one, 'new', right.new))
  const all = [notes.filter(here), own.filter((one) => !one.lost && here(one)), writing && !writing.lost && here(writing) ? writing : null]
  if (!all[0].length && !all[1].length && !all[2]) return nothing
  return html`<div class="under" role="row"><div role="cell">
    ${all[0].map((one) => thread(page, pull, one, { inline: true }))}
    ${all[1].map((one) => waiting(page, pull, file, one))}
    ${all[2] ? field(page, file, writing) : nothing}
  </div></div>`
}

// ---- comments that wait in the review

// onLines answers the lines of a comment, for a suggestion. GitHub takes none on a line that goes.
const onLines = (file, one) => (one.side === 'old' || one.lost ? null : () => spotOf(file, one))
const spot = (one) => `${one.gone ? `${one.path}, ` : ''}${spanOf(one)}${one.side === 'old' ? ' as it was' : ''}`

// inCommit is a conversation as it stands in one commit, or null: the same lines have other numbers there. What they say
// is at the end of the piece of the diff that goes with it.
function inCommit(file, one) {
  if (one.whole) return one
  const [piece] = parseDiff(`diff --git a/${one.path} b/${one.path}\n${one.hunk}`)
  const own = { side: one.side, line: one.was, from: one.wasFrom ?? one.was }
  const at = piece && placeOf(file, { ...own, says: saysOf(piece, own) })
  return at ? { ...one, ...at } : null
}

// lost are what the person wrote on lines that the changes lack, since the author pushed again: it stands over the file,
// or over all of them where they lack the file too.
const lost = (page, pull, file, { own, writing }) => (own.length || writing ? html`<div class="loose">
  <p class="notice">${icon('alert', 14)}<span>You wrote this on lines that are not in the changes any more. It goes into the words of your review.</span></p>
  ${own.map((one) => waiting(page, pull, file, one))}${writing ? field(page, file, writing) : nothing}
</div>` : nothing)

function waiting(page, pull, file, one) {
  const { desk } = page
  const put = (lines) => {
    desk.drafts.set(String(pull.number), { lines })
    page.draw()
  }
  const all = desk.draftOf(pull).lines
  return html`<section class="thread" data-waits aria-label="A comment that waits in your review">
    <header><b>${one.by ? `Written by ${one.by}` : 'Your comment'}</b><span>${spot(one)}</span><span class="fd-spacer"></span><fd-badge variant="warn">not sent yet</fd-badge></header>
    <div class="answer"><span></span><div>${prose(page, one.body, { on: onLines(file, one) })}</div></div>
    <footer>${key('Edit', () => page.rewrite(all[one.i]), { icon: 'pencil', variant: 'ghost' })}${key('Remove', () => put(all.filter((_line, i) => i !== one.i)), { icon: 'trash', variant: 'ghost' })}</footer>
  </section>`
}

function field(page, file, writing) {
  const { text, was } = writing
  const add = () => {
    if (!page.writing.text.trim()) return
    page.addLine()
    page.write(null)
  }
  return html`<section class="thread" data-writes>${writer(page, {
    id: 'line',
    value: text,
    label: `A comment on ${spot(writing)}`,
    placeholder: `What about ${spot(writing)}?`,
    small: true,
    on: onLines(file, writing),
    typed: (next) => page.write({ ...page.writing, text: next }, { stays: true }),
    send: add,
    leave: () => page.write(null),
    was,
    note: html`<span class="fd-caption">${spot(writing)}</span>`,
    keys: html`${key('Cancel', () => page.write(null), { variant: 'ghost' })}${key('Add to your review', add, { variant: 'primary', disabled: !text.trim(), keys: 'Ctrl Enter' })}`,
  })}</section>`
}

// ---- the lines between, which a diff leaves out

const STEP = 20

// gap is the bar above a hunk: how many lines are left out, and keys that show them.
function gap(page, pull, file, { from, to, shift, about, more, lang, wide, sha }) {
  const hidden = to - from + 1
  const plain = file.kind !== 'added' && file.kind !== 'deleted' && !sha
  const open = more?.open?.[to]
  const shown = open && more.lines ? Math.min(open, hidden) : 0
  const lines = shown ? more.lines.slice(to - shown, to) : []
  if (hidden <= shown && (shown || !about)) return lines.map((text, i) => plainLine(text, to - shown + 1 + i, shift, lang, wide))
  return html`<div class="gap" role="row"><span role="cell">${plain && hidden > shown ? html`<button type="button" class="fd-tool" aria-label=${hidden - shown > STEP ? `Show ${STEP} more lines` : `Show the ${hidden - shown} lines between`} data-tip=${hidden - shown > STEP ? `Show ${STEP} more lines of ${hidden - shown}` : `Show the ${plural(hidden - shown, 'line')} between`} ?disabled=${!!more?.busy} @click=${() => page.showBetween(pull, file, to, shown + STEP)}>${icon('chevrons-up-down', 13)}</button>` : nothing}</span><code role="cell">${about}</code></div>
    ${lines.map((text, i) => plainLine(text, to - shown + 1 + i, shift, lang, wide))}`
}

// rest is the key below the last hunk, for the lines after it.
function rest(page, pull, file, { more, lang, wide, sha }) {
  const last = file.hunks.at(-1)
  if (!last || sha || file.kind === 'added' || file.kind === 'deleted' || last.lines.at(-1)?.end) return nothing
  const from = last.new + last.lines.filter(({ kind }) => kind !== '-').length
  const shift = from - (last.old + last.lines.filter(({ kind }) => kind !== '+').length)
  const open = more?.open?.end ?? 0
  const lines = more?.lines?.slice(from - 1, from - 1 + open) ?? []
  const left = more?.lines ? more.lines.length - (from - 1) - lines.length : null
  // A hunk with fewer than three lines after its last change reaches the end of the file.
  const kept = last.lines.slice(last.lines.findLastIndex(({ kind }) => kind !== ' ') + 1).length
  if (kept < 3 || left === 0) return lines.map((text, i) => plainLine(text, from + i, shift, lang, wide))
  return html`${lines.map((text, i) => plainLine(text, from + i, shift, lang, wide))}<div class="gap" role="row"><span role="cell"><button type="button" class="fd-tool" aria-label=${`Show ${STEP} lines after this`} data-tip=${`Show ${STEP} lines after this`} ?disabled=${!!more?.busy} @click=${() => page.showBetween(pull, file, 'end', open + STEP)}>${icon('chevron-down', 13)}</button></span><code role="cell"></code></div>`
}

const plainLine = (text, n, shift, lang, wide) => {
  const cell = html`<code role="cell">${lineOf(text, lang)}</code>`
  return wide ? html`<div class="pair" role="row"><span class="no" role="cell">${n - shift}</span>${cell}<span class="no" role="cell">${n}</span>${cell}</div>` : html`<div class="line" role="row"><span class="no" role="cell">${n - shift}</span><span class="no" role="cell">${n}</span><span class="sign" role="cell"></span>${cell}</div>`
}

// hunkOf is the piece of a diff a conversation began on: its last few lines.
export function hunkOf({ hunk, path }) {
  const [file] = parseDiff(`diff --git a/${path} b/${path}\n${hunk}`)
  const lines = file?.hunks[0]?.lines.slice(-4) ?? []
  return lines.length ? fewLines(lines, langOf(path), 'The lines it is about') : nothing
}
