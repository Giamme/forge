// tools.js: what an AI reads of the project's GitHub, and what it writes into the page for the person to read and
// send. Each tool is in forge-extension.json under its name, with what it takes. What changes something on GitHub
// is not here: those tools are actions of the manifest, and the app asks the person about each.
import { linesOn } from '../hub/diff.js'
import { Drafts, empty } from '../hub/draft.js'
import { awayOf, fits, parseQuery, toSearch } from '../hub/filter.js'
import { troubleIn } from '../hub/gh.js'
import { NO_WAITS, STAGES, stageOf, waitsForMe, withWaits } from '../hub/next.js'
import { branchesFor } from '../hub/ties.js'
import { ago, clip, listed, plural } from '../hub/words.js'
import { changesText, checksText, conversation, cut, filesText, first, logText, milestoneText, rangesSay, rowOf, runOf } from './words.js'

const ROWS = 40 // of a list, when no other number is asked for
const WAITS = 20 // of what waits for the person that the overview names
const STAGE = 10 // of the pull requests of a stage, likewise
const LINES = 400 // of a file
const LOG = 80 // of a log
const KINDS = { pull_requests: 'pr', issues: 'issue', milestones: 'milestone' }
const TABS = { conversation: 'talk', changes: 'changes', checks: 'checks', commits: 'commits' }
const FORMS = { issue: 'issue', pull_request: 'pull', milestone: 'milestone' }

const wrong = (error) => {
  const trouble = troubleIn(error)
  const help = { 'signed-out': 'The person signs in with `gh auth login` in a terminal.', missing: 'The person installs gh from https://cli.github.com.', 'no-repo': '`gh repo create --source . --push` puts the project there: ask the person first.' }[trouble.kind]
  return new Error([`${trouble.message}.`, trouble.detail && trouble.detail !== trouble.message ? trouble.detail : '', help].filter(Boolean).join(' '))
}

// toolsOf gives the handlers, by the tools' names. readers read GitHub for a call (reader.js), and screen asks the
// page the person has before them (screen.js).
export function toolsOf(readers, screen) {
  const on = (work) => async (input, call) => {
    try {
      return await work(await readers.of(call), input, call)
    } catch (error) {
      throw wrong(error)
    }
  }

  // pull is a pull request by its number, and says so when the number is an issue's.
  const pull = async (reader, number) => {
    if ((await reader.kindOf(number)) !== 'pr') throw new Error(`#${number} is an issue, not a pull request`)
    return reader.pull(number)
  }

  // left keeps a draft and brings it before the person: it opens where they are to read it.
  async function left(reader, call, id, part, where, what) {
    if ((await reader.repo()).archived) throw new Error('The repository is archived: GitHub takes nothing new in it. Give the person your words in the chat')
    const drafts = new Drafts(call.store, { wait: 0 })
    await drafts.load()
    drafts.set(id, part)
    await drafts.save()
    const there = await screen.show(call, reader.project, where)
    return `${what} is written into the GitHub page, not sent. ${there ? 'The person has it before them, reads it and sends it.' : NOTICE}`
  }

  // free is a draft that may be written over: one of the person's own may not, unless they said so.
  async function free(call, id, replace, theirs) {
    const drafts = await new Drafts(call.store).load()
    const own = drafts.get(id)
    const typed = theirs(own)
    if (typed && !replace) throw new Error(`The person is writing there themselves: "${clip(typed.replace(/\s+/g, ' '), 400)}". Give them your words in the chat, or pass replace when they want yours in place of theirs`)
    return own
  }

  return {
    overview: on(async (reader) => {
      const repo = await reader.repo()
      const [pulls, issues, further, stones, lone] = await Promise.all([reader.list('pr'), repo.issues ? reader.list('issue') : { items: [], total: 0 }, reader.waits().catch(() => NO_WAITS), reader.milestones(), reader.lone().catch(() => [])])
      const { me } = pulls
      const rows = (items, most = items.length, how) => first(items.map((item) => rowOf(item, me)), most, how)
      const open = withWaits(pulls.items, 'pr', further)
      const waits = waitsForMe({ pulls: open, issues: withWaits(issues.items, 'issue', further), me })
      const yours = new Set(waits.map(({ item }) => item))
      const stages = STAGES.map(({ id, title }) => [id === 'you' ? '' : title, open.filter((one) => !yours.has(one) && stageOf(one, me) === id)]).filter(([title, own]) => title && own.length)
      return cut([
        `# ${repo.slug}${repo.about ? `: ${repo.about}` : ''}`,
        [`${repo.url}.`, me ? `The person is signed in as ${me} and ${repo.writes ? 'may write to it' : 'may not write to it'}.` : '', `Its main branch is ${repo.base}. Pull requests are merged by ${listed(repo.methods)}, usually ${repo.method}.`, repo.archived ? 'It is archived: nothing can change.' : ''].filter(Boolean).join(' '),
        `For the tools: host ${repo.host}, repo ${repo.slug}.`,
        `## What waits for ${me ?? 'the person'}\n\n${waits.length ? rows(waits.map(({ item }) => item), WAITS, 'list finds them, with review-requested:@me, assignee:@me or author:@me, and everywhere.') : 'Nothing.'}`,
        ...stages.map(([title, own]) => `## Pull requests: ${title.toLowerCase()}\n\n${rows(own, STAGE)}`),
        pulls.next && `These are the ${pulls.items.length} pull requests changed last, of ${pulls.total}: list finds the others.`,
        `## Issues\n\n${plural(issues.total, 'open issue')}${issues.items.length ? `, the last changed:\n\n${rows(issues.items.filter((one) => !yours.has(one)).slice(0, 10))}` : '.'}`,
        stones.some(({ state }) => state === 'open') && `## Milestones\n\n${rows(stones.filter(({ state }) => state === 'open'))}`,
        lone.length && `## Finished runs of forge without a pull request\n\n${lone.map((run) => `${runOf(run)}, branch forge/${run.run_id}-integration`).join('\n')}`,
      ].filter(Boolean).join('\n\n'), 'Use list.')
    }),

    list: on(async (reader, { kind: which, state = 'open', find = '', everywhere = false, most = ROWS }) => {
      const kind = KINDS[which]
      if (kind === 'milestone') {
        const all = (await reader.milestones()).filter((one) => one.state === state && one.title.toLowerCase().includes(find.toLowerCase()))
        return all.length ? all.map((one) => rowOf(one)).join('\n') : `No ${state} milestone${find ? ` has "${find}" in its name` : ''}.`
      }
      const query = parseQuery(find)
      const repo = await reader.repo()
      if (awayOf(query, repo.slug)) throw new Error(`That is about ${query.repo}: these tools know only ${repo.slug}`)
      const me = await reader.me()
      const read = await reader.list(kind, { state })
      const apps = new Set(read.items.filter(({ app }) => app).map(({ author }) => author.toLowerCase()))
      const page = everywhere && find ? await reader.find(toSearch(query, { slug: repo.slug, kind, state, apps })) : read
      const items = page === read ? page.items.filter((item) => fits(item, query, me)) : page.items
      const noun = kind === 'pr' ? 'pull request' : 'issue'
      if (!items.length) return `No ${state} ${noun} ${find ? `fits "${find}"${everywhere ? '' : ` among the ${page.items.length} changed last. With everywhere GitHub's own search looks through all of them, and in their texts`}` : 'is there'}.`
      const left = Math.max(0, items.length - most) + (page.next ? page.total - page.items.length : 0)
      return cut(`${items.slice(0, most).map((item) => rowOf(item, me)).join('\n')}${left ? `\n\nThere are ${left} more: narrow it with find, or with everywhere.` : ''}`, 'Narrow it with find.')
    }),

    read: on(async (reader, { number, milestone, from }) => {
      if (milestone) return milestoneText(await reader.milestone(milestone), await reader.me())
      if (!number) throw new Error('Say which: a number, or a milestone')
      const [item, me, repo] = [await reader.whole(number), await reader.me(), await reader.repo()]
      return conversation(item, me, repo, { from })
    }),

    changes: on(async (reader, { number, file, commit }) => {
      const [one, threads] = await Promise.all([pull(reader, number), reader.threads(number).catch(() => [])])
      const sha = commit && one.commits.find((own) => own.sha.startsWith(commit))?.sha
      if (commit && !sha) throw new Error(`#${number} has no commit ${commit}. Its commits: ${one.commits.map((own) => `${own.sha.slice(0, 7)} ${own.title}`).join('; ')}`)
      const { files, cut: some } = await reader.diff(number, sha)
      const only = file ? fileIn(files, file, number) : null
      const talks = threads.filter(({ done, path }) => !done && (!only || path === only.path)).length
      return changesText(files, { cut: some, only }) + (talks && !sha ? `\n\n${plural(talks, 'conversation')} on these lines ${talks === 1 ? 'is' : 'are'} open: read has ${talks === 1 ? 'it' : 'them'}.` : '')
    }),

    file: on(async (reader, { number, path, from = 1, to }) => {
      const { sha, head } = await pull(reader, number)
      const lines = (await reader.file(path, sha)).split('\n')
      if (lines.at(-1) === '') lines.pop()
      const end = Math.min(lines.length, to ?? from + LINES - 1)
      if (from > lines.length) throw new Error(`${path} has ${plural(lines.length, 'line')} on ${head}`)
      const wide = String(end).length
      return cut(`${path} on ${head}, lines ${from} to ${end} of ${lines.length}:\n\n${lines.slice(from - 1, end).map((line, i) => `${String(from + i).padStart(wide)}  ${line}`).join('\n')}`, 'Read fewer lines at once.')
    }),

    checks: on(async (reader, { number, check, lines = LOG }) => {
      await pull(reader, number)
      const checks = await reader.checks(number)
      if (!checks.length) return `No checks ran on #${number}.`
      const failed = checks.filter(({ lamp, job }) => lamp === 'red' && job)
      const one = check ? checks.find(({ job, name }) => job === check || name === check) ?? checks.find(({ name }) => name.toLowerCase().includes(check.toLowerCase())) : failed[0]
      if (check && !one) throw new Error(`#${number} has no check ${check}. Its checks: ${checks.slice(0, ROWS).map(({ name }) => name).join(', ')}${checks.length > ROWS ? ` and ${checks.length - ROWS} more` : ''}`)
      const text = checksText(checks)
      if (!one) return text
      if (one.lamp !== 'red') return `${text}\n\n${one.name} did not fail: this shows the log of those that did.`
      if (!one.job) return `${text}\n\n${one.name} is not of GitHub Actions: its log is at ${one.url}.`
      const log = await reader.log(one.job)
      return cut(`${text}\n\n${logText(one, log, lines)}`, 'Ask for fewer lines.')
    }),

    choices: on(async (reader) => {
      const { labels, people, milestones, issueForms, pullForms } = await reader.choices()
      const forms = (all) => all.map(({ name, about, body }) => `### ${name}${about ? `: ${about}` : ''}\n\n${body.trim()}`).join('\n\n')
      return cut([
        `## Labels\n\n${labels.map(({ name, about }) => `- ${name}${about ? `: ${about}` : ''}`).join('\n') || 'None.'}`,
        `## People who can be assigned and asked\n\n${people.map(({ login, name }) => `- ${login}${name ? ` (${name})` : ''}`).join('\n') || 'Nobody.'}`,
        `## Open milestones\n\n${milestones.map(({ number, title, due }) => `- ${title} (number ${number})${due ? `, due ${due.slice(0, 10)}` : ''}`).join('\n') || 'None.'}`,
        issueForms.length && `## Templates for an issue\n\n${forms(issueForms)}`,
        pullForms.length && `## Templates for a pull request\n\n${forms(pullForms)}`,
      ].filter(Boolean).join('\n\n'), '')
    }),

    branches: on(async (reader, { branch, into }) => {
      const [repo, known, pulls] = [await reader.repo(), await reader.branches(branch), await reader.list('pr')]
      const base = into ?? repo.base
      if (branch) {
        const every = branchesFor({ ...known, base, pulls: [] })
        const one = every.find(({ name }) => name === branch)
        if (!one) throw new Error(`There is no branch ${branch}. The branches: ${every.slice(0, 30).map(({ name }) => name).join(', ') || 'none'}`)
        const { ahead, behind, commits, files, cut: some } = await reader.between(base, one, known.local)
        if (!ahead) return `${branch} has nothing that ${base} does not have.`
        const its = pulls.items.find(({ head }) => head === branch)
        return cut(`${branch} is ${plural(ahead, 'commit')} ahead of ${base}${behind ? ` and ${behind} behind` : ''}.${its ? ` Its pull request is #${its.number}.` : ''}\n\n## Its commits\n\n${commits.map(({ sha, title, text }) => `- ${sha.slice(0, 7)} ${title}${text ? `\n${text.replace(/^/gm, '  ')}` : ''}`).join('\n')}\n\n## What they change\n\n${changesText(files, { cut: some })}`, 'Read the files in the project.')
      }
      const all = branchesFor({ ...known, base, pulls: pulls.items })
      const where = { here: 'only on this computer: push_branch puts it on GitHub', behind: 'GitHub has an older one: push_branch brings it up to date', there: 'on GitHub', unsure: 'on this computer, and may be on GitHub, which has more branches than were read: ask for this one by its name' }
      const lone = await reader.lone().catch(() => [])
      return [
        all.length ? `Branches without an open pull request, for one into ${base}:\n\n${all.slice(0, 60).map((one) => `- ${one.name}, ${where[one.state]}, last commit ${ago(one.at)}${one.title ? `: ${one.title}` : ''}`).join('\n')}` : 'Every branch has a pull request already.',
        lone.length && `Finished runs of forge without a pull request:\n\n${lone.map((run) => `${runOf(run)}, branch forge/${run.run_id}-integration`).join('\n')}`,
      ].filter(Boolean).join('\n\n')
    }),

    selection: on(async (reader, _input, call) => {
      const [at, drafts] = await Promise.all([screen.where(reader.project), new Drafts(call.store).load()])
      const written = Object.entries(drafts.all).filter(([, draft]) => !empty(draft)).map(([id, draft]) => `### ${called(id)}\n\n${draftText(draft)}`)
      return cut([at ?? 'The person does not have the GitHub page of this project before them.', written.length ? `## Written in the page and not sent\n\n${written.join('\n\n')}` : 'Nothing is written in the page that was not sent.'].join('\n\n'), '')
    }),

    show: on(async (reader, { number, milestone, tab, file, line, side = 'new', form }, call) => {
      if (form) return shown(await screen.show(call, reader.project, { form: FORMS[form] }))
      if (milestone) return shown(await screen.show(call, reader.project, { milestone }))
      if (!number) throw new Error('Say what to show: a number, a milestone or a form')
      const kind = await reader.kindOf(number)
      return shown(await screen.show(call, reader.project, { [kind]: number, ...(kind === 'pr' && { tab: TABS[file ? 'changes' : tab] ?? 'talk', file, line, side }) }))
    }),

    // ---- drafts

    draft_comment: on(async (reader, { number, text, replace }, call) => {
      const kind = await reader.kindOf(number)
      await free(call, String(number), replace, (own) => !own.by && own.text?.trim())
      return left(reader, call, String(number), { text, by: call.by || 'An AI' }, { [kind]: number, tab: 'talk' }, `A comment on #${number}`)
    }),

    draft_review: on(async (reader, { number, text = '', comments = [], verdict = 'comment', replace }, call) => {
      await pull(reader, number)
      const by = call.by || 'An AI'
      const id = String(number)
      const own = await free(call, id, replace, ({ review }) => !review?.by && review?.text?.trim())
      const { files } = comments.length ? await reader.diff(number) : { files: [] }
      const lines = comments.map((one) => ({ ...placed(files, one, number), body: one.body.trim(), by }))
      // What the person wrote on a line stays, and so does what they changed of an earlier draft.
      const kept = (own.lines ?? []).filter((one) => !one.by)
      const say = { comment: 'COMMENT', approve: 'APPROVE', request_changes: 'REQUEST_CHANGES' }[verdict]
      return left(reader, call, id, { review: { text, verdict: say, by }, lines: [...kept, ...lines] }, { pr: number, tab: 'changes', review: true, ...(lines[0] && { file: lines[0].path, line: lines[0].line, side: lines[0].side }) }, `A review of #${number}${lines.length ? ` with ${plural(lines.length, 'comment')} on its lines` : ''}`)
    }),

    draft_issue: on(async (reader, { title, body, labels = [], people = [], milestone = null, replace }, call) => {
      const repo = await reader.repo()
      if (!repo.issues) throw new Error(`${repo.slug} has its issues switched off`)
      const known = labels.length || people.length || milestone ? await reader.choices() : null
      const unknown = [
        ...labels.filter((name) => !known.labels.some((one) => one.name === name)).map((name) => `no label ${name} (it has ${listed(known.labels.map((one) => one.name))})`),
        ...people.filter((login) => !known.people.some((one) => one.login === login)).map((login) => `nobody called ${login}`),
        ...(milestone && !known.milestones.some((one) => one.title === milestone) ? [`no open milestone ${milestone} (it has ${listed(known.milestones.map((one) => one.title)) || 'none'})`] : []),
      ]
      if (unknown.length) throw new Error(`The repository has ${listed(unknown)}`)
      await free(call, 'issue', replace, (own) => !own.by && [own.title, own.body].filter((one) => one?.trim()).join(': '))
      return left(reader, call, 'issue', { title, body, labels, people, milestone, by: call.by || 'An AI', finding: null, mark: null }, { form: 'issue' }, 'A new issue')
    }),

    draft_pull_request: on(async (reader, { branch, base, title, body, draft = false, replace }, call) => {
      const [repo, known, pulls] = [await reader.repo(), await reader.branches(branch), await reader.list('pr')]
      const into = base ?? repo.base
      const all = branchesFor({ ...known, base: into, pulls: pulls.items })
      const one = all.find(({ name }) => name === branch)
      if (!one) {
        const open = pulls.items.find(({ head }) => head === branch)
        throw new Error(open ? `${branch} has a pull request already: #${open.number}` : `There is no branch ${branch}. The branches: ${all.slice(0, 30).map(({ name }) => name).join(', ') || 'none without a pull request'}`)
      }
      await free(call, 'pull', replace, (own) => !own.by && [own.title, own.body].filter((words) => words?.trim()).join(': '))
      const answer = await left(reader, call, 'pull', { branch, base: into, title, body, asDraft: draft, by: call.by || 'An AI' }, { form: 'pull' }, `A pull request of ${branch} into ${into}`)
      return one.state === 'there' ? answer : `${answer} ${one.state === 'here' ? 'The branch is only on this computer' : 'GitHub has an older version of the branch'}: the page has a key that pushes it, or push_branch does.`
    }),
  }
}

const NOTICE = 'The person is elsewhere in the app, or writes in the page: a notice offers to show it to them.'
const shown = (there) => (there ? 'The person has it before them.' : NOTICE)

const called = (id) => ({ issue: 'A new issue', pull: 'A new pull request', milestone: 'A new milestone' })[id] ?? (/^\d+$/.test(id) ? `On #${id}` : /^thread /.test(id) ? `An answer in the conversation ${id.slice(7)}` : id)

function draftText({ title, body, text, review, lines = [], branch, base, labels, people, milestone, by }) {
  const whose = (one) => (one ? `written by ${one}` : 'typed by the person')
  return [
    title !== undefined && `Title (${whose(by)}): ${title || '(none)'}${branch ? `\nBranch: ${branch}${base ? ` into ${base}` : ''}` : ''}`,
    body?.trim() && `Text:\n${body.trim()}`,
    labels?.length && `Labels: ${labels.join(', ')}`,
    people?.length && `Assigned to: ${people.join(', ')}`,
    milestone && `Milestone: ${milestone}`,
    text?.trim() && `Comment (${whose(by)}):\n${text.trim()}`,
    review?.text?.trim() && `Review, ${{ APPROVE: 'approving', REQUEST_CHANGES: 'asking for changes' }[review.verdict] ?? 'only commenting'} (${whose(review.by)}):\n${review.text.trim()}`,
    ...lines.map((one) => `On ${one.path}, line ${one.line}${one.side === 'old' ? ' as it was' : ''} (${whose(one.by)}):\n${one.body}`),
  ].filter(Boolean).join('\n')
}

// fileIn is a file of the changes by its path, or by the end of it when only one ends so. For a path that is not among
// them the error names those that are called nearly the same, else all.
function fileIn(files, path, number) {
  const wanted = path.replace(/^\.?\//, '')
  const ends = files.filter((file) => file.path === wanted || file.path.endsWith(`/${wanted}`))
  const found = files.find((file) => file.path === wanted) ?? (ends.length === 1 ? ends[0] : null)
  if (found) return found
  if (ends.length) throw new Error(`#${number} changes ${ends.length} files called ${path}. Say which:\n${filesText(ends)}`)
  const name = wanted.split('/').at(-1).replace(/\..*$/, '').toLowerCase()
  const near = name ? files.filter((file) => file.path.toLowerCase().includes(name)) : []
  throw new Error(`#${number} does not change ${path}.${files.length ? ` It changes${near.length ? ', among others' : ''}:\n${filesText(near.length ? near : files)}` : ''}`)
}

// placed is a comment of an AI's on a line that is in the changes, as the page keeps it.
function placed(files, { path, line, from = null, side = 'new' }, number) {
  const file = fileIn(files, path, number)
  const on = file.hunks.find(({ lines }) => lines.some((one) => one[side] === line && (side === 'new' || one.kind !== '+')))
  const first = from && from !== line ? Math.min(from, line) : null
  const last = first ? Math.max(from, line) : line
  const same = on && (!first || [first, last].every((n) => on.lines.some((one) => one[side] === n)))
  if (!same) throw new Error(`${file.path} has no ${first ? `lines ${first} to ${last}` : `line ${line}`} in its changes. A comment can be on ${side === 'old' ? 'the lines that were taken away' : 'the lines after the change'}: ${rangesSay(linesOn(file, side))}${side === 'old' ? '' : '. For a line that was taken away, side is old'}`)
  // A line that did not change is on both sides: the page and GitHub count it as after the change.
  const context = side === 'old' && on.lines.find((one) => one.old === last && one.kind === ' ')
  if (context) return { path: file.path, side: 'new', line: context.new, ...(first && { from: on.lines.find((one) => one.old === first)?.new ?? context.new }) }
  return { path: file.path, side, line: last, ...(first && { from: first }) }
}
