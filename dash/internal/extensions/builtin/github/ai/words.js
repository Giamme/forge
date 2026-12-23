// words.js: pull requests, issues and their changes as an AI reads them: plain lines, each with what to call the
// thing by in the next tool call.
import { toldOf, WRITTEN } from '../hub/diff.js'
import { wrongAt } from '../hub/failed.js'
import { wayInto, waysInto, whyOf } from '../hub/next.js'
import { stateWord } from '../hub/shapes.js'
import { asShown } from '../hub/shown.js'
import { openThreads, talkOf } from '../hub/talk.js'
import { runState } from '../hub/ties.js'
import { ago, clip, due, lasted, listed, plural, short } from '../hub/words.js'

export const MOST = 60_000 // characters of one answer

const said = (parts) => parts.filter(Boolean).join(' ')
const names = (labels) => labels.map(({ name }) => name).join(', ')
const why = (pull, me) => listed(whyOf(pull, me, { asked: `waits for a review by ${me}` }))

export const cut = (text, how) => (text.length > MOST ? `${text.slice(0, MOST)}\n… cut here, ${text.length - MOST} characters more. ${how}` : text)

const PARTS = { checks: 'Its checks', threads: 'The conversations on its lines', events: 'What happened to it' }

// ref is an issue or a pull request that another one names, with its repository where that is another.
const ref = ({ number, away }) => `${away ?? ''}#${number}`
const pullRef = (one) => `${ref(one)}${one.state ? ` (${one.state})` : ''}`
const closing = ({ closes = [], closesAway = [] }) => [...closes.map((n) => `#${n}`), ...closesAway.map(ref)]

// ---- rows

export function rowOf(item, me) {
  if (item.kind === 'milestone') return `- milestone ${item.number} "${item.title}": ${item.done} of ${item.open + item.done} done${item.state === 'closed' ? ', closed' : item.due ? `, ${due(item.due)}` : ''}`
  const live = item.state === 'open' || item.state === 'draft'
  return said([
    `- #${item.number} "${item.title}" by ${item.author}, ${stateWord(item)}, changed ${ago(item.at)}.`,
    item.kind === 'pr' && `${item.head} into ${item.base}, +${item.plus} −${item.minus}${live ? `: ${why(item, me)}` : ''}.`,
    item.people.length && `Assigned to ${listed(item.people)}.`,
    item.labels.length && `Labels: ${names(item.labels)}.`,
    item.milestone && `Milestone: ${item.milestone.title}.`,
    closing(item).length && `Closes ${listed(closing(item))}.`,
    item.pulls?.length && `${item.pulls.length === 1 ? 'Pull request' : 'Pull requests'} ${listed(item.pulls.map(pullRef))}.`,
  ])
}

export const runOf = (run) => {
  const state = runState(run)
  return `- run ${run.run_id ?? run.key} "${clip(state.title, 100)}", ${state.done} of ${state.all} tasks done`
}

// ---- one of them, whole

// takes is what the base branch wants before it takes a pull request in, and the ways to merge it.
function takes(pull, repo) {
  const { base, rules } = pull
  const wants = [
    rules.approvals && `with ${plural(rules.approvals, 'approval')}`,
    rules.checks.length && `once ${listed(rules.checks)} ${rules.checks.length === 1 ? 'has' : 'have'} passed`,
    rules.threads && 'once every conversation on its lines is resolved',
  ].filter(Boolean)
  const ways = waysInto(pull, repo)
  return said([wants.length && `${base} takes it ${listed(wants)}.`, ways.length > 1 ? `Ways to merge it: ${listed(ways)}, usually ${wayInto(pull, repo)}.` : `The only way to merge it is ${ways[0]}.`])
}

function headOf(item, me, repo) {
  const pull = item.kind === 'pr'
  return [
    `# #${item.number} ${item.title}`,
    said([`${pull ? 'A pull request' : 'An issue'} by ${item.author}, ${stateWord(item)}, opened ${ago(item.created)}.`, item.mergedBy && `Merged by ${item.mergedBy} ${ago(item.merged)}.`, item.url]),
    pull && `Branch ${item.head} into ${item.base}, last commit ${item.sha}. +${item.plus} −${item.minus} in ${plural(item.files, 'file')}, ${plural(item.sum, 'commit')}.`,
    pull && (item.state === 'open' || item.state === 'draft') && `Where it stands: ${why(item, me)}. ${takes(item, repo)}`,
    said([
      `Assigned to ${item.people.length ? listed(item.people) : 'nobody'}.`,
      `Labels: ${item.labels.length ? names(item.labels) : 'none'}.`,
      `Milestone: ${item.milestone ? `${item.milestone.title} (number ${item.milestone.number})` : 'none'}.`,
      pull && item.asked.length && `Asked for a review: ${listed(item.asked)}.`,
      pull && item.verdicts.length && `Reviews: ${listed(item.verdicts.map(({ who, state }) => `${who} ${VERDICT[state]}`))}.`,
      closing(item).length && `It closes ${listed(closing(item))}.`,
      item.pulls?.length && `Pull requests that close it: ${listed(item.pulls.map(pullRef))}.`,
    ]),
    pull && item.checks?.length && checksLine(item.checks),
    item.locked && 'Its conversation is locked: only those who may write to the repository can comment.',
    ...Object.entries(item.lacks).filter(([, wrong]) => wrong).map(([name, wrong]) => `${PARTS[name]} could not be read: ${wrong.detail || wrong.message}.`),
    `For the tools: noun ${item.kind}, number ${item.number}, host ${repo.host}, repo ${repo.slug}${pull ? `, sha ${item.sha}` : ''}.`,
  ].filter(Boolean).join('\n')
}

const VERDICT = { approved: 'approved', changes: 'asked for changes', comment: 'commented', dismissed: 'gave a verdict that was set aside', pending: 'is writing' }

const hint = (hunk) => {
  const lines = hunk.split('\n').slice(1)
  return lines.slice(-3).map((line) => `    ${line}`).join('\n')
}

// read is what somebody wrote. Where a part of it does not show on the page, that is said: the person does not know it.
const read = (text) => asShown(text, (words) => `[this does not show on the page: ${words.trim()}]\n`).trim()

function threadOf(one) {
  const where = one.whole ? 'the whole file' : one.old ? `line ${one.was} of an older version` : `line ${one.from && one.from !== one.line ? `${one.from} to ${one.line}` : one.line}${one.side === 'old' ? ' as it was before' : ''}`
  return [
    `  [conversation ${one.id}] ${one.path}, ${where}, ${one.done ? `resolved by ${one.by ?? 'someone'}` : 'open'}`,
    one.hunk && !one.done ? hint(one.hunk) : '',
    ...one.comments.map((comment) => `  [comment ${comment.number}] ${comment.who}, ${ago(comment.at)}:\n${inset(comment.body, 4)}`),
  ].filter(Boolean).join('\n')
}
const inset = (text, by) => read(text).split('\n').map((line) => (line ? ' '.repeat(by) + line : '')).join('\n')

const ENTRY = {
  comment: (one) => `[comment ${one.number}] ${one.who}, ${ago(one.at)}${one.hidden ? ` (hidden: ${one.hidden})` : ''}:\n${inset(one.body, 2)}`,
  review: (one) => [`[review] ${one.who} ${VERDICT[one.state]}, ${ago(one.at)}${one.body.trim() ? `:\n${inset(one.body, 2)}` : ''}`, ...one.threads.map(threadOf)].join('\n'),
  threads: (one) => one.threads.map(threadOf).join('\n'),
  commits: (one) => `${one.who} pushed ${plural(one.commits.length, 'commit')}, ${ago(one.at)}: ${one.commits.map(({ sha, title }) => `${short(sha)} ${title}`).join('; ')}`,
  event: (one) => `${one.who} ${one.labels ? listed(one.labels.map(({ say, label }) => `${say} ${label.name}`)) : `${one.say}${one.label ? ` the label ${one.label.name}` : ''}`}${one.from ? ` from "${one.from}" to "${one.to}"` : ''}${one.about ? ` ${ref(one.about)} ${one.about.title}` : one.sha ? ` in ${short(one.sha)}` : ''}, ${ago(one.at)}`,
}

// conversation is a pull request or an issue as one text: its head, its description, and what was said and done
// since, each entry with its number. from is the entry to begin with; without one, what does not fit is left out at
// the beginning, since the end says how things stand.
export function conversation(item, me, repo, { from = null } = {}) {
  const head = headOf(item, me, repo)
  const body = `## Its description\n\n${read(item.body) || '(none)'}`
  const entries = talkOf(item).map((entry, i) => `${i + 1}. ${ENTRY[entry.what](entry)}`)
  const open = openThreads(item).length
  const tail = open ? `\n\n${plural(open, 'conversation')} on its lines ${open === 1 ? 'is' : 'are'} still open.` : ''
  if (!entries.length) return cut(`${head}\n\n${body}\n\nNothing was said or done since.`, '')
  const room = Math.max(8_000, MOST - head.length - body.length - 600)
  let [first, size] = [from ? Math.min(from, entries.length) - 1 : entries.length, 0]
  let last = entries.length
  if (from) {
    last = first
    while (last < entries.length && size + entries[last].length <= room) size += entries[last++].length + 1
    last = Math.max(last, first + 1)
  } else {
    while (first > 0 && size + entries[first - 1].length <= room) size += entries[--first].length + 1
    first = Math.min(first, entries.length - 1)
  }
  const left = [first > 0 && `Entries 1 to ${first} are left out: read them with from 1.`, last < entries.length && `Entries ${last + 1} to ${entries.length} are left out: read them with from ${last + 1}.`].filter(Boolean).join(' ')
  return cut(`${head}\n\n${body}\n\n## What was said and done since\n\n${left ? `${left}\n\n` : ''}${entries.slice(first, last).join('\n\n')}${tail}`, 'Read it with a later from.')
}

export function milestoneText(stone, me) {
  const rows = (items) => items.map((item) => rowOf(item, me)).join('\n')
  return cut([
    `# Milestone ${stone.number}: ${stone.title}`,
    `${stone.done} of ${stone.open + stone.done} done, ${stone.state}${stone.due ? `, ${due(stone.due)}` : ', no day set'}. ${stone.url}`,
    read(stone.about),
    stone.issues.length && `## Its issues\n\n${rows(stone.issues)}`,
    stone.pulls.length && `## Its pull requests\n\n${stone.pulls.map((pull) => `- #${pull.number} "${pull.title}" by ${pull.author}, ${stateWord(pull)}`).join('\n')}`,
    stone.more > 0 && `And ${stone.more} more that did not fit.`,
  ].filter(Boolean).join('\n\n'), '')
}

// ---- checks

const RANK = { red: 0, amber: 1, green: 2, off: 3 }
const counts = (checks) => {
  const n = (lamp) => checks.filter((check) => check.lamp === lamp).length
  return listed([[n('red'), 'failed'], [n('amber'), 'under way'], [n('green'), 'passed'], [n('off'), 'left out']].filter(([count]) => count).map(([count, word]) => `${count} ${word}`))
}
const checksLine = (checks) => `Checks: ${counts(checks)}.${checks.some(({ lamp }) => lamp === 'red') ? ` Failed: ${listed(checks.filter(({ lamp }) => lamp === 'red').map(({ name }) => name))}.` : ''}`

const checkLine = (one) => `- ${one.name}: ${one.word}${one.from && one.to ? `, ${lasted(one.from, one.to)}` : ''}${one.group ? ` (${one.group})` : ''}${one.needed ? ', required' : ''}${one.job ? `, job ${one.job}` : one.url ? `, ${one.url}` : ''}`

const MANY = 20 // checks that passed, or files whose lines are left out; of more only the first are named, or none

export function checksText(checks) {
  const passed = checks.filter(({ lamp }) => lamp === 'green')
  const told = passed.length > MANY ? checks.filter((check) => !passed.includes(check)) : [...checks]
  const names = told.length < checks.length && `Passed: ${passed.slice(0, MANY).map(({ name }) => name).join(', ')} and ${passed.length - MANY} more.`
  return [`${plural(checks.length, 'check')}: ${counts(checks)}.`, ...told.sort((a, b) => RANK[a.lamp] - RANK[b.lamp]).map(checkLine), names].filter(Boolean).join('\n')
}

// logText is what a check wrote that failed: so many lines, with the first that says what went wrong, and with its end
// where there is room for both.
export function logText({ name }, { step, lines }, most) {
  const end = Math.max(0, lines.length - most)
  const from = Math.min(end, Math.max(0, wrongAt(lines) < 0 ? end : wrongAt(lines)))
  const shown = lines.slice(from, from + most)
  const where = shown.length < lines.length ? `lines ${from + 1} to ${from + shown.length} of ${lines.length}` : plural(lines.length, 'line')
  return `What ${name} wrote${step ? ` in "${step}", where it failed` : ' before it failed'} (${where}):\n\n${shown.join('\n')}`
}

// ---- changes

export const fileLine = (file) => `- ${file.from ? `${file.from} → ` : ''}${file.path}${file.kind === 'changed' ? '' : `, ${file.kind}`}, +${file.plus} −${file.minus}${file.binary ? ', not a text' : ''}${toldOf(file).warns.length ? ', with letters that are not what they look like' : ''}`

// linesText is a file's change with the numbers of its lines, as a comment on a line takes them: the ones before
// the change on the left, those after it on the right.
function linesText(file) {
  if (file.binary) return `${file.path}: not a text, there are no lines to show.`
  if (file.cut) return `${file.path}: GitHub does not give the lines of a change this large.`
  const { facts, warns } = toldOf(file)
  if (!file.hunks.length) return `${file.path}: ${facts.join(' ')}`
  const wide = Math.max(3, ...file.hunks.map((hunk) => String(Math.max(hunk.old, hunk.new) + hunk.lines.length).length))
  const at = (n) => (n === null ? '' : String(n)).padStart(wide)
  const hunks = file.hunks.map((hunk) => `@@ ${hunk.about || 'lines'}\n${hunk.lines.map((line) => `${at(line.old)} ${at(line.new)} ${line.kind}${line.text}`).join('\n')}`)
  return `### ${fileLine(file).slice(2)}\n${[...facts, ...warns, ...hunks].join('\n')}`
}

const FILES = 300 // files of a change that are named one by one
const FOLDERS = 40 // folders likewise, of the files after those

// filesText are the files of a change: of very many the first, and the others by their folders.
export function filesText(files) {
  const rest = Map.groupBy(files.slice(FILES), ({ path }) => path.split('/').slice(0, -1).slice(0, 3).join('/') || '.')
  const folders = [...rest].map(([folder, own]) => `- ${folder}/: ${plural(own.length, 'file')}, +${sum(own, 'plus')} −${sum(own, 'minus')}`)
  return [files.slice(0, FILES).map(fileLine).join('\n'), first(folders, FOLDERS) && `And ${files.length - FILES} more, by their folders:\n\n${first(folders, FOLDERS)}`].filter(Boolean).join('\n\n')
}
const sum = (files, key) => files.reduce((n, file) => n + file[key], 0)

// first are the first so many rows, and how many more there are, with how to come to those.
export const first = (rows, most, how = '') => `${rows.slice(0, most).join('\n')}${rows.length > most ? `\n\nAnd ${rows.length - most} more.${how ? ` ${how}` : ''}` : ''}`

export function changesText(files, { cut: some = false, only = null } = {}) {
  const all = `${plural(files.length, 'file')}, +${sum(files, 'plus')} −${sum(files, 'minus')}.${some ? ' GitHub gave only a part of it.' : ''}`
  const how = 'Each line shows its number before the change, its number after it, then a space, + or −. A comment on a line takes the number after the change (side new), or for a line that was taken away the number before it (side old).'
  if (only) return cut(`${how}\n\n${linesText(only)}`, `Read the rest with the tool file.`)
  const names = filesText(files)
  let left = Math.max(MOST / 4, MOST - 4_000 - names.length)
  const shown = []
  const rest = []
  for (const file of files) {
    const text = linesText(file)
    if (text.length > left || WRITTEN.test(file.path)) rest.push(file)
    else {
      left -= text.length
      shown.push(text)
    }
  }
  const others = rest.length > MANY ? `The lines of ${rest.length} files are not shown here` : `Not shown here: ${listed(rest.map(({ path }) => path))}`
  return [all, names, shown.length && how, shown.join('\n\n'), rest.length && `${others}. Ask for one with file.`].filter(Boolean).join('\n\n')
}

// rangesSay is ranges of lines in words: 3 to 9 and 12.
export const rangesSay = (ranges) => (ranges.length ? listed(ranges.map(([a, b]) => (a === b ? String(a) : `${a} to ${b}`))) : 'none')
